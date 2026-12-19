import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import { activeMaterialOrderStatuses } from '../lib/material-orders/types.ts';
import * as validation from '../lib/material-orders/validation.ts';
import { loadServerModule } from './server-module-harness.ts';

type StoredDraft = {
  requestId: string;
  payloadHash: string;
  unit: string;
  quantity: Prisma.Decimal;
};

function createHarness(beforeStockRead?: () => void) {
  const orders = new Map<string, StoredDraft>();
  const stock = {
    id: 'fixture-stock',
    code: 'FIXTURE-CABLE',
    description: 'Synthetic cable',
    unit: 'M',
    quantity: new Prisma.Decimal(0),
    minQty: new Prisma.Decimal(5),
  };
  let auditCount = 0;
  const tx = {
    async $queryRaw(sql: TemplateStringsArray) {
      assert.match(sql.join(''), /WarehouseItem.*FOR UPDATE/);
      beforeStockRead?.();
      return [{ id: stock.id }];
    },
    warehouseItem: { findUnique: async () => ({ ...stock }) },
    materialOrder: {
      findUnique: async ({ where }: { where: { requestId: string } }) =>
        orders.get(where.requestId) ?? null,
      findFirst: async () => null,
      async create({ data }: { data: StoredDraft }) {
        orders.set(data.requestId, data);
        return { id: 'fixture-order', ...data };
      },
    },
    auditLog: {
      async create() {
        auditCount++;
      },
    },
  };
  const api = loadServerModule<
    typeof import('../lib/material-orders/transactions.ts')
  >(new URL('../lib/material-orders/transactions.ts', import.meta.url), {
    'server-only': {},
    'node:crypto': { createHash },
    '@/generated/prisma/client': { Prisma },
    '@/lib/auth/roles': { hasFullAccess },
    '@/lib/prisma': {
      prisma: {
        $transaction: (operation: (client: typeof tx) => Promise<unknown>) =>
          operation(tx),
      },
    },
    '@/lib/warehouse/transactions': {},
    './types': { activeMaterialOrderStatuses },
    './validation': validation,
  });
  const actor = {
    id: 'fixture-pm',
    username: 'fixture-pm',
    displayName: 'Synthetic manager',
    role: 'PROJECT_MANAGER' as const,
  };
  const input = validation.materialOrderCreateSchema.parse({
    requestId: randomUUID(),
    warehouseItemId: stock.id,
    expectedUnit: '  ｍ  ',
    quantity: '5',
    supplier: 'Synthetic supplier',
    referenceNo: 'ORDER-FIXTURE',
    expectedArrival: '',
    notes: '',
  });
  return {
    stock,
    orders,
    input,
    audits: () => auditCount,
    create: (data = input) => api.createMaterialOrderTransaction(actor, data),
  };
}

test('an order opened in metres is rejected when the warehouse unit changes before the locked read', async () => {
  const h = createHarness(() => {
    h.stock.unit = 'PCS';
  });
  await assert.rejects(h.create(), /Satuan material gudang berubah/);
  assert.equal(h.orders.size, 0);
  assert.equal(h.audits(), 0);
  assert.equal(h.stock.quantity.toString(), '0');
});

test('a fresh matching unit creates once and an exact retry survives a subsequent unit correction', async () => {
  const h = createHarness();
  assert.equal((await h.create()).duplicate, false);
  assert.equal(h.orders.get(h.input.requestId)?.unit, 'M');
  assert.equal(h.orders.get(h.input.requestId)?.quantity.toString(), '5');
  assert.equal(h.audits(), 1);

  // An unreceived draft can later be cancelled, allowing a warehouse unit edit.
  // Retrying its original create request must acknowledge the existing order.
  h.stock.unit = 'PCS';
  assert.equal((await h.create()).duplicate, true);
  assert.equal(h.orders.size, 1);
  assert.equal(h.audits(), 1);
  await assert.rejects(
    h.create({ ...h.input, expectedUnit: 'PCS' }),
    /Nomor permintaan sudah dipakai/,
  );
  assert.equal(h.orders.size, 1);
  assert.equal(h.audits(), 1);
});
