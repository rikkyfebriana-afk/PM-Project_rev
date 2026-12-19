import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import { costSchema, budgetSchema } from '../lib/finance/validation.ts';
import { loadServerModule } from './server-module-harness.ts';

const input = {
  projectId: 'finance-test-project',
  requestId: 'fd6d27fa-8ad5-4f32-81ad-e72b2743d5a6',
  category: 'MATERIAL',
  description: 'Synthetic panel cost',
  referenceNo: 'QA-COST-100',
  amount: '100.00',
  spentAt: '2026-01-01',
};

function financeHarness(voided = false) {
  let writes = 0;
  const existing = {
    ...input,
    id: 'finance-test-cost',
    amount: new Prisma.Decimal(input.amount),
    spentAt: new Date(`${input.spentAt}T00:00:00.000Z`),
    voidedAt: voided ? new Date('2026-01-02T00:00:00.000Z') : null,
  };
  const tx = {
    costEntry: {
      findUnique: async () => existing,
      create: async () => {
        writes++;
        assert.fail('Replay must not create a cost');
      },
    },
    project: {
      update: async () => {
        writes++;
      },
    },
    auditLog: {
      create: async () => {
        writes++;
      },
    },
  };
  const actor = { id: 'finance-test-admin', role: 'ADMIN' };
  const action = loadServerModule<typeof import('../app/actions/finance.ts')>(
    new URL('../app/actions/finance.ts', import.meta.url),
    {
      zod: { z },
      'next/cache': { revalidatePath() {} },
      '@/generated/prisma/client': { Prisma },
      '@/lib/auth/session': {
        getCurrentUser: async () => actor,
        isLocalDemoMode: () => false,
      },
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/prisma': {
        prisma: {
          $transaction: async (run: (db: typeof tx) => unknown) => run(tx),
        },
      },
      '@/lib/operations/transaction': {
        lockEditableProject: async (_tx: unknown, projectId: string) => ({
          id: projectId,
        }),
      },
      '@/lib/finance/validation': { costSchema, budgetSchema },
    },
  );
  return {
    actor,
    existing,
    get writes() {
      return writes;
    },
    async submit(changes: Partial<typeof input> = {}) {
      const form = new FormData();
      for (const [key, value] of Object.entries({ ...input, ...changes }))
        form.set(key, value);
      return action.saveCost({ status: 'idle', message: '' }, form);
    },
  };
}

test('cost retries compare exact canonical values without posting or auditing twice', async () => {
  const harness = financeHarness();
  for (const amount of ['100', '100.0', '100.00', '0100.00']) {
    const result = await harness.submit({
      amount,
      description: '  Synthetic panel cost  ',
    });
    assert.equal(result.status, 'success');
  }
  harness.actor.id = 'finance-test-manager';
  harness.actor.role = 'PROJECT_MANAGER';
  assert.equal((await harness.submit()).status, 'success');
  assert.equal(harness.writes, 0);
});

test('a reused cost request cannot acknowledge changed financial fields as saved', async () => {
  const changes: Partial<typeof input>[] = [
    { projectId: 'other-project' },
    { amount: '250.00' },
    { category: 'LABOR' },
    { description: 'Different cost description' },
    { referenceNo: 'DIFFERENT-REF' },
    { referenceNo: '' },
    { spentAt: '2026-02-02' },
  ];
  const harness = financeHarness();
  for (const change of changes) {
    const result = await harness.submit(change);
    assert.equal(result.status, 'error', JSON.stringify(change));
    assert.match(result.message ?? '', /biaya berbeda/);
    assert.equal(harness.writes, 0);
    assert.equal(harness.existing.amount.toFixed(2), '100.00');
  }
});

test('an old request for a voided cost is rejected without restoring the cost', async () => {
  const harness = financeHarness(true);
  const result = await harness.submit();
  assert.equal(result.status, 'error');
  assert.match(result.message ?? '', /sudah dibatalkan/);
  assert.equal(harness.writes, 0);
});
