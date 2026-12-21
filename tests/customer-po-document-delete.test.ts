import test from 'node:test';
import assert from 'node:assert/strict';
import { hasFullAccess } from '../lib/auth/roles.ts';
import { dateOnlyInTimeZone } from '../lib/business-date.ts';
import * as validation from '../lib/customer-po/validation.ts';
import { loadServerModule } from './server-module-harness.ts';

type Document = {
  id: string;
  projectId: string;
  originalName: string;
  category: string;
  status: string;
  deletedAt: Date | null;
};
type User = { id: string; role: string };
type Audit = {
  data: Record<string, unknown> & { metadata: Record<string, unknown> };
};

const input = {
  projectId: 'po-project',
  documentId: 'po-document-one',
  confirm: 'yes',
};

function harness() {
  let user: User | null = { id: 'po-admin', role: 'ADMIN' };
  let demo = false,
    availableProject = true,
    zeroUpdate = false,
    failAudit = false;
  let transactions = 0,
    projectLocks = 0,
    documentLocks = 0,
    reads = 0,
    updates = 0;
  let lockQueue = Promise.resolve();
  const refreshes: string[] = [];
  const events: string[] = [];
  const audits: Audit[] = [];
  const documents: Document[] = ['one', 'two'].map((suffix) => ({
    id: `po-document-${suffix}`,
    projectId: input.projectId,
    originalName: 'same-name.pdf',
    category: 'PURCHASE_ORDER',
    status: 'READY',
    deletedAt: null,
  }));
  const matches = (document: Document, where: Record<string, unknown>) =>
    Object.entries(where).every(
      ([key, value]) => document[key as keyof Document] === value,
    );
  const tx = {
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const sql = parts.join('?');
      assert.match(sql, /FROM "Document"/);
      assert.match(sql, /FOR UPDATE/);
      assert.ok(
        values.includes(input.projectId) || values.includes('other-project'),
      );
      documentLocks++;
      events.push('document-lock');
      return documents
        .filter(
          (document) =>
            values.includes(document.id) && values.includes(document.projectId),
        )
        .map((document) => ({ id: document.id }));
    },
    document: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        reads++;
        events.push('document-read');
        const document = documents.find((row) => matches(row, where));
        return document ? { ...document } : null;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: { deletedAt: Date };
      }) => {
        updates++;
        events.push('document-update');
        assert.deepEqual(
          Object.keys(data),
          ['deletedAt'],
          'Removing a PO document cannot alter its content or storage identity',
        );
        if (zeroUpdate) return { count: 0 };
        let count = 0;
        for (const document of documents)
          if (matches(document, where)) {
            document.deletedAt = data.deletedAt;
            count++;
          }
        return { count };
      },
    },
    project: {
      update: async () =>
        assert.fail('Deleting a document must not change project or PO values'),
    },
    auditLog: {
      create: async (entry: Audit) => {
        if (failAudit) throw new Error('Synthetic audit failure');
        audits.push(entry);
        return entry;
      },
    },
  };
  const api = loadServerModule<typeof import('../app/actions/customer-po.ts')>(
    new URL('../app/actions/customer-po.ts', import.meta.url),
    {
      'next/cache': { revalidatePath: (path: string) => refreshes.push(path) },
      '@/lib/auth/session': {
        getCurrentUser: async () => user,
        isLocalDemoMode: () => demo,
      },
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/business-date': { dateOnlyInTimeZone },
      '@/lib/customer-po/validation': validation,
      '@/lib/operations/transaction': {
        lockEditableProject: async (_tx: unknown, projectId: string) => {
          projectLocks++;
          events.push('project-lock');
          if (!availableProject) throw new Error('Project not found');
          assert.ok([input.projectId, 'other-project'].includes(projectId));
          return { id: projectId };
        },
      },
      '@/lib/prisma': {
        prisma: {
          $transaction: async (
            run: (client: typeof tx) => Promise<unknown>,
          ) => {
            transactions++;
            const previous = lockQueue;
            let unlock!: () => void;
            lockQueue = new Promise<void>((resolve) => {
              unlock = resolve;
            });
            await previous;
            const before = documents.map((document) => ({ ...document }));
            const beforeAudits = audits.length;
            try {
              return await run(tx);
            } catch (error) {
              documents.forEach((document, index) =>
                Object.assign(document, before[index]),
              );
              audits.splice(beforeAudits);
              throw error;
            } finally {
              unlock();
            }
          },
        },
      },
    },
  );
  return {
    documents,
    audits,
    refreshes,
    events,
    setUser: (value: User | null) => {
      user = value;
    },
    setDemo: (value: boolean) => {
      demo = value;
    },
    setAvailableProject: (value: boolean) => {
      availableProject = value;
    },
    setZeroUpdate: () => {
      zeroUpdate = true;
    },
    setAuditFailure: () => {
      failAudit = true;
    },
    counts: () => ({
      transactions,
      projectLocks,
      documentLocks,
      reads,
      updates,
    }),
    async submit(
      changes: Partial<Record<keyof typeof input, string | undefined>> = {},
    ) {
      const form = new FormData();
      for (const [key, value] of Object.entries({ ...input, ...changes }))
        if (value !== undefined) form.set(key, value);
      return api.deleteCustomerPoDocument(
        { status: 'idle', message: '' },
        form,
      );
    },
  };
}

test('PO document deletion requires an active Admin/PM session and explicit confirmation before database access', async () => {
  for (const user of [
    null,
    { id: 'viewer', role: 'VIEWER' },
    { id: 'unknown', role: 'UNKNOWN' },
  ]) {
    const h = harness();
    h.setUser(user);
    assert.equal((await h.submit()).status, 'error');
    assert.equal(h.counts().transactions, 0);
    assert.equal(h.audits.length, 0);
    assert.equal(h.refreshes.length, 0);
  }
  const demo = harness();
  demo.setDemo(true);
  assert.equal((await demo.submit()).status, 'error');
  assert.equal(demo.counts().transactions, 0);
  for (const changes of [
    { confirm: undefined },
    { confirm: 'no' },
    { projectId: '' },
    { documentId: '' },
    { projectId: 'x'.repeat(101) },
    { documentId: 'x'.repeat(129) },
  ]) {
    const h = harness();
    assert.equal((await h.submit(changes)).status, 'error');
    assert.equal(h.counts().transactions, 0);
    assert.equal(h.refreshes.length, 0);
    assert.equal(h.audits.length, 0);
  }
});

test('Admin and PM remove only the selected PO document, preserving another file with the same name', async () => {
  for (const role of ['ADMIN', 'PROJECT_MANAGER']) {
    const h = harness();
    const actorId = `po-${role.toLowerCase()}`;
    h.setUser({ id: actorId, role });
    const result = await h.submit();
    assert.equal(result.status, 'success', role);
    assert.ok(h.documents[0].deletedAt instanceof Date);
    assert.equal(h.documents[1].deletedAt, null);
    assert.equal(h.documents[0].status, 'READY');
    assert.equal(h.documents[0].originalName, 'same-name.pdf');
    assert.equal(h.counts().updates, 1);
    assert.equal(h.audits.length, 1);
    const audit = h.audits[0].data;
    assert.equal(audit.action, 'CUSTOMER_PO_DOCUMENT_DELETED');
    assert.equal(audit.entityType, 'Document');
    assert.equal(audit.entityId, input.documentId);
    assert.equal(audit.projectId, input.projectId);
    assert.equal(audit.userId, actorId);
    assert.ok(Object.values(audit.metadata).includes('same-name.pdf'));
    assert.equal(audit.metadata.category, 'PURCHASE_ORDER');
    assert.ok(
      Object.values(audit.metadata).includes(
        h.documents[0].deletedAt.toISOString(),
      ),
    );
    assert.ok(h.refreshes.includes('/customer-po'));
    assert.ok(
      h.events.indexOf('project-lock') < h.events.indexOf('document-lock'),
    );
    assert.ok(
      h.events.indexOf('document-lock') < h.events.indexOf('document-read'),
    );
  }
});

test('PO document deletion rejects mismatched projects, other categories, missing and unready documents without refresh or audit', async () => {
  for (const category of ['BOQ', 'FAT', 'DELIVERY_ORDER', 'BAST', 'OTHER']) {
    const h = harness();
    h.documents[0].category = category;
    assert.equal((await h.submit()).status, 'error', category);
    assert.equal(h.documents[0].deletedAt, null);
    assert.equal(h.counts().updates, 0);
    assert.equal(h.audits.length, 0);
    assert.equal(h.refreshes.length, 0);
  }
  for (const status of ['PENDING', 'FAILED']) {
    const h = harness();
    h.documents[0].status = status;
    assert.equal((await h.submit()).status, 'error', status);
    assert.equal(h.documents[0].deletedAt, null);
    assert.equal(h.counts().updates, 0);
    assert.equal(h.audits.length, 0);
    assert.equal(h.refreshes.length, 0);
  }
  for (const changes of [
    { projectId: 'other-project' },
    { documentId: 'missing' },
  ]) {
    const h = harness();
    assert.equal((await h.submit(changes)).status, 'error');
    assert.equal(h.counts().updates, 0);
    assert.equal(h.audits.length, 0);
    assert.equal(h.refreshes.length, 0);
    assert.ok(h.documents.every((document) => document.deletedAt === null));
  }
  const archived = harness();
  archived.setAvailableProject(false);
  assert.equal((await archived.submit()).status, 'error');
  assert.equal(archived.counts().documentLocks, 0);
  assert.equal(archived.audits.length, 0);
  assert.equal(archived.refreshes.length, 0);
});

test('repeated and concurrent PO deletion confirmations do not duplicate deletion or its audit', async () => {
  const h = harness();
  const results = await Promise.all([h.submit(), h.submit()]);
  assert.deepEqual(
    results.map((result) => result.status),
    ['success', 'success'],
  );
  const deletedAt = h.documents[0].deletedAt;
  assert.ok(deletedAt);
  assert.equal((await h.submit()).status, 'success');
  assert.equal(h.documents[0].deletedAt, deletedAt);
  assert.equal(h.documents[1].deletedAt, null);
  assert.equal(h.counts().updates, 1);
  assert.equal(h.audits.length, 1);
});

test('a failed guarded update or audit keeps PO document deletion unsuccessful and does not refresh the UI', async () => {
  for (const failure of ['update', 'audit']) {
    const h = harness();
    if (failure === 'update') h.setZeroUpdate();
    else h.setAuditFailure();
    assert.equal((await h.submit()).status, 'error', failure);
    assert.ok(h.documents.every((document) => document.deletedAt === null));
    assert.equal(h.audits.length, 0);
    assert.equal(h.refreshes.length, 0);
  }
});
