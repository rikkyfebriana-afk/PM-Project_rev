import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(
  new URL('../app/api/documents/[id]/complete/route.ts', import.meta.url),
  'utf8',
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

function completionHarness(results: Array<unknown>) {
  const document = {
    id: 'doc-1',
    projectId: 'project-1',
    status: 'PENDING',
    bucket: 'private',
    objectKey: 'intent/file.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 123n,
    deletedAt: null as Date | null,
  };
  const audit: Array<unknown> = [];
  let infoCalls = 0,
    removeCalls = 0;
  let projectActive = true;
  let lockQueue = Promise.resolve();
  const stateListeners: Array<{ status: string; resolve: () => void }> = [];
  const tx = {
    document: {
      findFirst: async () =>
        projectActive && !document.deletedAt ? { ...document } : null,
      updateMany: async ({
        where,
        data,
      }: {
        where: { status: string };
        data: { status: string };
      }) => {
        if (document.status !== where.status) return { count: 0 };
        Object.assign(document, data);
        for (const listener of stateListeners)
          if (listener.status === document.status) listener.resolve();
        return { count: 1 };
      },
    },
    auditLog: {
      create: async (data: unknown) => {
        audit.push(data);
        return data;
      },
    },
  };
  const prisma = {
    ...tx,
    $transaction: async (
      operation: (
        transaction: typeof tx & {
          $queryRaw: (
            sql: TemplateStringsArray,
          ) => Promise<Array<{ id: string }>>;
        },
      ) => Promise<unknown>,
    ) => {
      let unlock: (() => void) | undefined;
      const client = {
        ...tx,
        async $queryRaw(sql: TemplateStringsArray) {
          assert.match(sql.join(''), /FOR UPDATE/);
          if (sql.join('').includes('FROM "Project"')) {
            const previous = lockQueue;
            lockQueue = new Promise<void>((resolve) => {
              unlock = resolve;
            });
            await previous;
            return projectActive ? [{ id: document.projectId }] : [];
          }
          assert.match(sql.join(''), /FROM "Document"/);
          return [{ id: document.id }];
        },
      };
      try {
        return await operation(client);
      } finally {
        unlock?.();
      }
    },
  };
  const dependencies: Record<string, unknown> = {
    'next/server': {
      NextResponse: {
        json: (body: unknown, init?: ResponseInit) => Response.json(body, init),
      },
    },
    'next/cache': { revalidatePath() {} },
    '@/lib/auth/session': {
      getCurrentUser: async () => ({ id: 'admin', role: 'ADMIN' }),
      isLocalDemoMode: () => false,
    },
    '@/lib/auth/roles': {
      hasFullAccess: (role: string) =>
        role === 'ADMIN' || role === 'PROJECT_MANAGER',
    },
    '@/lib/prisma': { prisma },
    '@/lib/projects/access': {
      accessibleProjectWhere: () => ({ deletedAt: null }),
    },
    '@/lib/storage/supabase-admin': {
      getSupabaseAdmin: () => ({
        storage: {
          from: () => ({
            info: async () => {
              const value = results[infoCalls++];
              const result =
                typeof value === 'function' ? await value() : value;
              if (result instanceof Error) throw result;
              return result;
            },
            remove: async () => {
              removeCalls++;
              return { error: null };
            },
          }),
        },
      }),
    },
  };
  const compiledModule = {
    exports: {} as {
      POST: (
        request: Request,
        context: { params: Promise<{ id: string }> },
      ) => Promise<Response>;
    },
  };
  const run = new vm.Script(
    `(function(require,module,exports){${compiled}\n})`,
  ).runInThisContext();
  run(
    (id: string) => {
      assert.ok(Object.hasOwn(dependencies, id), `Unexpected dependency ${id}`);
      return dependencies[id];
    },
    compiledModule,
    compiledModule.exports,
  );
  return {
    complete: () =>
      compiledModule.exports.POST(
        new Request('http://localhost/api/documents/doc-1/complete', {
          method: 'POST',
        }),
        { params: Promise.resolve({ id: document.id }) },
      ),
    document,
    audit,
    archiveProject: () => {
      projectActive = false;
    },
    waitForStatus: (status: string) =>
      document.status === status
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            stateListeners.push({ status, resolve });
          }),
    counts: () => ({ infoCalls, removeCalls }),
  };
}
const validInfo = {
  data: { size: 123, contentType: 'application/pdf' },
  error: null,
};

test('a transient storage failure preserves the upload intent and the same document can complete on retry', async () => {
  const h = completionHarness([
    { data: null, error: { status: 503 } },
    validInfo,
  ]);
  const failed = await h.complete();
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get('Retry-After'), '3');
  assert.equal((await failed.json()).retryable, true);
  assert.equal(h.document.status, 'PENDING');
  assert.equal(h.audit.length, 0);
  assert.equal(h.counts().removeCalls, 0);
  assert.equal((await h.complete()).status, 200);
  assert.equal(h.document.status, 'READY');
  assert.equal(h.audit.length, 1);
  assert.equal((await h.complete()).status, 200);
  assert.deepEqual(h.counts(), { infoCalls: 2, removeCalls: 0 });
  assert.equal(h.audit.length, 1);
});

test('unavailable, thrown, incomplete and malformed storage metadata cannot permanently reject an upload', async () => {
  for (const unavailable of [
    new Error('timeout'),
    { data: null, error: null },
    { data: { contentType: 'application/pdf' }, error: null },
    { data: { size: 1.5, contentType: 'application/pdf' }, error: null },
  ]) {
    const h = completionHarness([unavailable, validInfo]);
    assert.equal((await h.complete()).status, 503);
    assert.equal(h.document.status, 'PENDING');
    assert.equal(h.audit.length, 0);
    assert.equal(h.counts().removeCalls, 0);
    assert.equal((await h.complete()).status, 200);
    assert.equal(h.document.status, 'READY');
  }
});

test('verified storage metadata that conflicts with the upload intent is still rejected and audited', async () => {
  const h = completionHarness([
    { data: { size: 124, contentType: 'application/pdf' }, error: null },
  ]);
  assert.equal((await h.complete()).status, 409);
  assert.equal(h.document.status, 'FAILED');
  assert.equal(h.audit.length, 1);
  assert.deepEqual(h.counts(), { infoCalls: 1, removeCalls: 1 });
  assert.equal((await h.complete()).status, 409);
  assert.deepEqual(h.counts(), { infoCalls: 1, removeCalls: 1 });
});

test('two simultaneous valid completions both succeed while transitioning and auditing only once', async () => {
  let bothChecking!: () => void;
  const barrier = new Promise<void>((resolve) => {
    bothChecking = resolve;
  });
  const h = completionHarness([
    async () => {
      await barrier;
      return validInfo;
    },
    () => {
      bothChecking();
      return validInfo;
    },
  ]);
  const responses = await Promise.all([h.complete(), h.complete()]);
  assert.deepEqual(
    responses.map((response) => response.status),
    [200, 200],
  );
  for (const response of responses)
    assert.deepEqual(await response.json(), {
      document: { id: 'doc-1', status: 'READY' },
    });
  assert.equal(h.document.status, 'READY');
  assert.equal(h.audit.length, 1);
  assert.deepEqual(h.counts(), { infoCalls: 2, removeCalls: 0 });
});

test('late conflicting metadata cannot reject or delete a document another request already completed', async () => {
  const h = completionHarness([
    validInfo,
    async () => {
      await h.waitForStatus('READY');
      return {
        data: { size: 124, contentType: 'application/pdf' },
        error: null,
      };
    },
  ]);
  const responses = await Promise.all([h.complete(), h.complete()]);
  assert.deepEqual(
    responses.map((response) => response.status),
    [200, 200],
  );
  assert.equal(h.document.status, 'READY');
  assert.equal(h.audit.length, 1);
  assert.deepEqual(h.counts(), { infoCalls: 2, removeCalls: 0 });
});

test('a late valid metadata response cannot revive a rejected intent or duplicate its audit and cleanup', async () => {
  const h = completionHarness([
    { data: { size: 124, contentType: 'application/pdf' }, error: null },
    async () => {
      await h.waitForStatus('FAILED');
      return validInfo;
    },
  ]);
  const responses = await Promise.all([h.complete(), h.complete()]);
  assert.deepEqual(
    responses.map((response) => response.status),
    [409, 409],
  );
  assert.equal(h.document.status, 'FAILED');
  assert.equal(h.audit.length, 1);
  assert.deepEqual(h.counts(), { infoCalls: 2, removeCalls: 1 });
});

test('archiving the project or deleting its document during verification blocks finalization', async () => {
  for (const change of ['archive', 'delete']) {
    const h = completionHarness([
      () => {
        if (change === 'archive') h.archiveProject();
        else h.document.deletedAt = new Date();
        return validInfo;
      },
    ]);
    assert.equal((await h.complete()).status, 404);
    assert.equal(h.document.status, 'PENDING');
    assert.equal(h.audit.length, 0);
    assert.deepEqual(h.counts(), { infoCalls: 1, removeCalls: 0 });
  }
});
