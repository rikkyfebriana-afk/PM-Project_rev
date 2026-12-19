import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import * as targetModel from '../lib/team-targets/model.ts';
import { loadServerModule } from './server-module-harness.ts';

const input = {
  id: '',
  requestId: 'a3228df1-0c86-452f-9252-fd96103b3c87',
  version: '0',
  projectId: 'target-project',
  title: 'Synthetic assembly target',
  pic: 'Synthetic team member',
  scheduledDate: '2026-12-01',
  targetQty: '2',
  actualQty: '0.5',
  unit: 'PCS',
  priority: 'HIGH',
  status: 'IN_PROGRESS',
  notes: 'Original target note',
  rescheduleReason: '',
};

function replayHarness(
  options: { projectId?: string; history?: boolean } = {},
) {
  const actor = { id: 'target-manager', role: 'PROJECT_MANAGER' };
  const originalInput = {
    ...input,
    projectId: options.projectId ?? input.projectId,
  };
  const date = new Date('2026-12-01T00:00:00.000Z');
  const current = {
    ...originalInput,
    id: 'target-id',
    version: 1,
    createdById: actor.id,
    projectId: originalInput.projectId || null,
    scheduledDate: date,
    originalDate: date,
    targetQty: new Prisma.Decimal(originalInput.targetQty),
    actualQty: new Prisma.Decimal(originalInput.actualQty),
    deletedAt: null as Date | null,
    completedAt: null as Date | null,
    createdAt: date,
    updatedAt: date,
  };
  const originalSnapshot = {
    ...current,
    scheduledDate: originalInput.scheduledDate,
    originalDate: originalInput.scheduledDate,
    targetQty: current.targetQty.toString(),
    actualQty: current.actualQty.toString(),
    createdAt: date.toISOString(),
    updatedAt: date.toISOString(),
  };
  let metadata: unknown = { after: originalSnapshot, rescheduleReason: '' };
  if (options.history === false) metadata = null;
  let writes = 0;
  const tx = {
    $executeRaw: async () => 0,
    dailyTarget: {
      findUnique: async () => current,
      create: async () => {
        writes++;
        assert.fail('Retry created another target');
      },
      update: async () => {
        writes++;
        assert.fail('Retry changed the target');
      },
    },
    auditLog: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(JSON.parse(JSON.stringify(where)), {
          entityType: 'DailyTarget',
          entityId: current.id,
          action: 'DAILY_TARGET_CREATED',
          userId: current.createdById,
          projectId: current.projectId,
        });
        return metadata === null ? null : { metadata };
      },
      create: async () => {
        writes++;
        assert.fail('Retry created an audit');
      },
    },
  };
  const api = loadServerModule<typeof import('../app/actions/team-targets.ts')>(
    new URL('../app/actions/team-targets.ts', import.meta.url),
    {
      'node:crypto': { createHash },
      'next/cache': { revalidatePath() {} },
      zod: { z },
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
        lockEditableProject: async () => ({ status: 'ACTIVE' }),
      },
      '@/lib/team-targets/model': targetModel,
      '@/generated/prisma/client': { Prisma },
    },
  );
  return {
    actor,
    current,
    originalSnapshot,
    setMetadata(value: unknown) {
      metadata = value;
    },
    get writes() {
      return writes;
    },
    async submit(changes: Partial<typeof input> = {}) {
      const form = new FormData();
      for (const [key, value] of Object.entries({
        ...originalInput,
        ...changes,
      }))
        form.set(key, value);
      return api.saveDailyTarget({ status: 'idle', message: '' }, form);
    },
  };
}

test('daily target retries reject changed business fields without writing another target or audit', async () => {
  const fixture = replayHarness();
  for (const changes of [
    { projectId: 'another-project' },
    { projectId: '' },
    { title: 'Different target title' },
    { pic: 'Another team member' },
    { scheduledDate: '2026-12-02' },
    { targetQty: '2.0001' },
    { actualQty: '0.5001' },
    { unit: 'BOX' },
    { priority: 'LOW' },
    { status: 'BLOCKED' },
    { notes: 'Different target note' },
  ]) {
    const result = await fixture.submit(changes);
    assert.equal(result.status, 'error', JSON.stringify(changes));
    assert.match(result.message ?? '', /target berbeda/);
  }
  assert.equal(fixture.writes, 0);
  assert.equal(fixture.current.title, input.title);
  assert.equal(fixture.current.actualQty.toString(), input.actualQty);
});

test('canonical retries still acknowledge the original target after later edits and rescheduling', async () => {
  const fixture = replayHarness();
  Object.assign(fixture.current, {
    title: 'Corrected title',
    pic: 'New PIC',
    notes: 'Later note',
    scheduledDate: new Date('2026-12-03T00:00:00.000Z'),
    actualQty: new Prisma.Decimal('2'),
    status: 'DONE',
    version: 4,
    completedAt: new Date('2026-12-03T01:00:00.000Z'),
  });
  const result = await fixture.submit({
    title: `  ${input.title}  `,
    targetQty: '2.0000',
    actualQty: '00.5000',
  });
  assert.equal(result.status, 'success');
  assert.match(result.message ?? '', /sudah tersimpan/);
  assert.equal(
    (await fixture.submit({ title: fixture.current.title })).status,
    'error',
  );
  assert.equal(fixture.current.version, 4);
  assert.equal(fixture.current.status, 'DONE');
  assert.equal(fixture.writes, 0);
});

test('general targets retain retries and deleted or foreign-actor requests stay rejected', async () => {
  const general = replayHarness({ projectId: '' });
  assert.equal((await general.submit()).status, 'success');
  general.current.deletedAt = new Date();
  assert.match((await general.submit()).message ?? '', /sudah dihapus/);
  const foreign = replayHarness();
  foreign.actor.id = 'another-manager';
  assert.equal((await foreign.submit()).status, 'error');
  assert.equal(general.writes + foreign.writes, 0);
});

test('missing or malformed creation history only acknowledges validated matching current data', async () => {
  for (const metadata of [
    null,
    [],
    { after: null },
    { after: { id: 'wrong-target' } },
  ]) {
    const fixture = replayHarness();
    fixture.setMetadata(metadata);
    assert.equal((await fixture.submit()).status, 'success');
    assert.equal((await fixture.submit({ targetQty: '3' })).status, 'error');
    assert.equal(fixture.writes, 0);
  }
  const malformed = replayHarness();
  malformed.setMetadata({
    after: { ...malformed.originalSnapshot, targetQty: 'bad quantity' },
  });
  assert.equal((await malformed.submit()).status, 'error');
  assert.equal(malformed.writes, 0);
});
