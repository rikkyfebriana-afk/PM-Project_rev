import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '../generated/prisma/client.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import * as validation from '../lib/invoices/validation.ts';
import { loadServerModule } from './server-module-harness.ts';

const input = {
  invoiceId: 'replay-invoice',
  requestId: 'e14764b2-656f-4b6b-b46a-0265cc44bf6e',
  amount: '100.00',
  paidDate: '2026-01-02',
  reference: 'TRANSFER-001',
  notes: 'Synthetic payment',
};

function harness(voided: boolean, uniqueRace = false) {
  const actor = { id: 'replay-admin', role: 'ADMIN' };
  const previous = {
    ...input,
    actorId: actor.id,
    amount: new Prisma.Decimal(input.amount),
    paidDate: new Date(`${input.paidDate}T00:00:00Z`),
    voidedAt: voided ? new Date('2026-01-03T00:00:00Z') : null,
  };
  const tx = {
    $queryRaw: async () => [{ id: input.invoiceId }],
    invoice: { findUnique: async () => ({ id: input.invoiceId }) },
    invoicePayment: { findUnique: async () => previous },
  };
  const api = loadServerModule<typeof import('../app/actions/invoices.ts')>(
    new URL('../app/actions/invoices.ts', import.meta.url),
    {
      'next/cache': { revalidatePath() {} },
      '@/generated/prisma/client': { Prisma },
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/auth/session': {
        getCurrentUser: async () => actor,
        isLocalDemoMode: () => false,
      },
      '@/lib/invoices/validation': validation,
      '@/lib/prisma': {
        prisma: {
          invoicePayment: tx.invoicePayment,
          $transaction: async (run: (tx: unknown) => unknown) => {
            if (uniqueRace) throw { code: 'P2002' };
            return run(tx);
          },
        },
      },
    },
  );
  // Any write accidentally added to the replay path fails, rather than reaching I/O.
  return {
    actor,
    previous,
    async submit(changes: Partial<typeof input> = {}) {
      const form = new FormData();
      for (const [key, value] of Object.entries({ ...input, ...changes }))
        form.set(key, value);
      return api.recordInvoicePayment({ status: 'idle', message: '' }, form);
    },
  };
}

test('invoice payment replay accepts the same canonical payment and rejects changed payloads', async () => {
  const h = harness(false);
  assert.equal((await h.submit({ amount: '0100.0' })).status, 'success');
  for (const change of [
    { invoiceId: 'other-invoice' },
    { amount: '101' },
    { paidDate: '2026-01-01' },
    { reference: 'OTHER' },
    { notes: 'Changed' },
  ])
    assert.equal((await h.submit(change)).status, 'error');
  h.actor.id = 'other-manager';
  assert.equal((await h.submit()).status, 'error');
});

test('voided invoice payment replay returns an error on both normal and unique-key race paths', async () => {
  for (const race of [false, true]) {
    const h = harness(true, race);
    const result = await h.submit();
    assert.equal(result.status, 'error');
    assert.match(result.message ?? '', /sudah dibatalkan/);
    assert.ok(h.previous.voidedAt);
  }
});
