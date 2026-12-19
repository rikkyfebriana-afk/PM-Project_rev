import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '../generated/prisma/client.ts';
import * as orderModel from '../lib/project-orders/model.ts';
import * as orderValidation from '../lib/project-orders/validation.ts';
import * as hubModel from '../lib/project-hub/model.ts';
import { loadServerModule } from './server-module-harness.ts';

function closureHarness(structured = true, status = 'CLOSED') {
  const version = new Date('2026-12-17T01:00:00.000Z');
  const project = { id: 'project', status, updatedAt: version };
  const pack = {
    id: 'completed-package',
    code: 'ORDER-1',
    name: 'Completed production package',
    unit: 'UNIT',
    quantity: new Prisma.Decimal(1),
    siteId: null,
    requiredPhases: ['PRODUCTION'],
    updatedAt: version,
  };
  const operations = structured
    ? [
        {
          phase: 'PRODUCTION',
          targetQty: new Prisma.Decimal(1),
          actualQty: new Prisma.Decimal(1),
          acceptedQty: new Prisma.Decimal(0),
        },
      ]
    : [];
  let writes = 0;
  const dependencies = {
    'server-only': {},
    '@/generated/prisma/client': { Prisma },
    '@/lib/auth/roles': {
      hasFullAccess: (role: string) =>
        ['ADMIN', 'PROJECT_MANAGER'].includes(role),
    },
    '@/lib/operations/transaction': {
      lockEditableProject: async () => project,
    },
    '@/lib/project-hub/model': hubModel,
    './model': orderModel,
    './validation': orderValidation,
    '@/lib/prisma': {
      prisma: {
        $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
          callback({
            $queryRaw: async () => [],
            projectPackage: {
              findFirst: async () => pack,
              findUnique: async ({
                where,
              }: {
                where: { projectId_code: { code: string } };
              }) => (where.projectId_code.code === pack.code ? pack : null),
              update: async ({ data }: { data: Partial<typeof pack> }) => {
                writes++;
                return Object.assign(pack, data);
              },
              create: async ({ data }: { data: Partial<typeof pack> }) => {
                writes++;
                return { id: 'new-package', ...data };
              },
            },
            milestone: {
              count: async ({ where }: { where: unknown }) => {
                assert.deepEqual(JSON.parse(JSON.stringify(where)), {
                  projectId: project.id,
                  packageId: { not: null },
                });
                return operations.length;
              },
              findMany: async () => operations,
            },
            project: {
              update: async () => {
                writes++;
                return project;
              },
            },
            auditLog: {
              create: async () => {
                writes++;
                return {};
              },
            },
          }),
      },
    },
  };
  const { saveProjectOrderTransaction: save } = loadServerModule<
    typeof import('../lib/project-orders/transactions.ts')
  >(
    new URL('../lib/project-orders/transactions.ts', import.meta.url),
    dependencies,
  );
  const actor = {
    id: 'manager',
    role: 'PROJECT_MANAGER',
  } as Parameters<typeof save>[0];
  const input = () => ({
    projectId: project.id,
    projectUpdatedAt: project.updatedAt.toISOString(),
    id: pack.id,
    updatedAt: pack.updatedAt.toISOString(),
    code: pack.code,
    name: pack.name,
    quantity: pack.quantity.toFixed(4),
    unit: pack.unit,
    siteId: '',
  });
  return {
    pack,
    project,
    save: (changes = {}) => save(actor, { ...input(), ...changes }),
    writes: () => writes,
  };
}

test('closed operational projects reject quantity/unit changes and new orders before any write', async () => {
  for (const changes of [
    { quantity: '2' },
    { unit: 'SET' },
    { id: '', updatedAt: '', code: 'NEW-ORDER', quantity: '1' },
  ]) {
    const fixture = closureHarness();
    await assert.rejects(fixture.save(changes), /Buka kembali proyek/);
    assert.equal(fixture.writes(), 0);
    assert.equal(fixture.pack.quantity.toFixed(4), '1.0000');
    assert.equal(fixture.project.status, 'CLOSED');
  }
});

test('closed operational projects allow descriptive corrections and unchanged retries', async () => {
  const fixture = closureHarness();
  const corrected = await fixture.save({
    code: 'CORRECTED',
    name: 'Corrected history',
  });
  assert.equal(corrected.duplicate, false);
  assert.equal(fixture.pack.quantity.toFixed(4), '1.0000');
  assert.equal(fixture.pack.unit, 'UNIT');
  assert.equal(fixture.project.status, 'CLOSED');
  const writes = fixture.writes();
  assert.equal((await fixture.save()).duplicate, true);
  assert.equal(fixture.writes(), writes);
});

test('legacy closed metadata remains editable and reopening allows an operational scope change', async () => {
  const legacy = closureHarness(false);
  assert.equal((await legacy.save({ quantity: '3' })).duplicate, false);
  assert.equal(legacy.pack.quantity.toFixed(4), '3.0000');
  assert.equal(legacy.project.status, 'CLOSED');
  const reopened = closureHarness(true, 'ACTIVE');
  assert.equal((await reopened.save({ quantity: '2' })).duplicate, false);
  assert.equal(reopened.pack.quantity.toFixed(4), '2.0000');
});
