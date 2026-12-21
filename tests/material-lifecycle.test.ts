import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '../generated/prisma/client.ts';
import * as validation from '../lib/materials/validation.ts';
import { loadServerModule } from './server-module-harness.ts';

function harness(status: string) {
  let writes = 0,
    audits = 0;
  const version = new Date('2026-01-01T00:00:00Z');
  const tx = {
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ id: 'material-project' }],
    project: { findFirst: async () => ({ id: 'material-project', status }) },
    material: {
      findUnique: async () => ({ projectId: 'material-project' }),
      findFirst: async () => ({
        id: 'material',
        projectId: 'material-project',
        code: 'SKU',
        requiredQty: new Prisma.Decimal(10),
        warehouseIssuedQty: new Prisma.Decimal(0),
        updatedAt: version,
      }),
      updateMany: async () => {
        writes++;
        return { count: 1 };
      },
    },
    auditLog: {
      create: async () => {
        audits++;
      },
    },
  };
  const { updateMaterialAction } = loadServerModule<
    typeof import('../app/actions/materials.ts')
  >(new URL('../app/actions/materials.ts', import.meta.url), {
    'next/cache': { revalidatePath() {} },
    '@/generated/prisma/client': { Prisma },
    '@/lib/auth/session': {
      getCurrentUser: async () => ({ id: 'manager', role: 'PROJECT_MANAGER' }),
      isLocalDemoMode: () => false,
    },
    '@/lib/materials/validation': validation,
    '@/lib/projects/access': {
      editableProjectWhere: () => ({ deletedAt: null }),
    },
    '@/lib/prisma': {
      prisma: {
        $transaction: async (run: (tx: unknown) => unknown) => run(tx),
      },
    },
  });
  return {
    counts: () => ({ writes, audits }),
    async submit() {
      const form = new FormData();
      for (const [key, value] of Object.entries({
        id: 'material',
        updatedAt: version.toISOString(),
        orderedQty: '10',
        receivedQty: '10',
        installedQty: '5',
        supplier: '',
        purchaseOrderNo: '',
        needByDate: '',
        estimatedArrival: '',
        status: 'RECEIVED',
      }))
        form.set(key, value);
      return updateMaterialAction({ status: 'idle', message: '' }, form);
    },
  };
}

test('manual material receipts and installations require reopening a Closed or Cancelled project', async () => {
  for (const status of ['CLOSED', 'CANCELLED']) {
    const h = harness(status);
    const result = await h.submit();
    assert.equal(result.status, 'error', status);
    assert.match(result.message ?? '', /buka kembali/i);
    assert.deepEqual(h.counts(), { writes: 0, audits: 0 });
  }
});

test('manual material updates remain available for Active and On Hold projects', async () => {
  for (const status of ['ACTIVE', 'ON_HOLD']) {
    const h = harness(status);
    assert.equal((await h.submit()).status, 'success', status);
    assert.deepEqual(h.counts(), { writes: 1, audits: 1 });
  }
});
