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
  };
  const audit: Array<unknown> = [];
  let infoCalls = 0,
    removeCalls = 0;
  const tx = {
    document: {
      findFirst: async () => ({ ...document }),
      update: async ({ data }: { data: { status: string } }) =>
        Object.assign(document, data),
      updateMany: async ({
        where,
        data,
      }: {
        where: { status: string };
        data: { status: string };
      }) => {
        if (document.status !== where.status) return { count: 0 };
        Object.assign(document, data);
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
      operation:
        | ((transaction: typeof tx) => Promise<unknown>)
        | Array<Promise<unknown>>,
    ) =>
      typeof operation === 'function' ? operation(tx) : Promise.all(operation),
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
              const result = results[infoCalls++];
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
