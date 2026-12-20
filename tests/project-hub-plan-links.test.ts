import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type PlanTask } from '../generated/prisma/client.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import { dateOnlyInTimeZone } from '../lib/business-date.ts';
import * as planModel from '../lib/time-plan/model.ts';
import { serializeTask } from '../lib/time-plan/serialize.ts';
import * as hubModel from '../lib/project-hub/model.ts';
import * as hubValidation from '../lib/project-hub/validation.ts';
import { loadServerModule } from './server-module-harness.ts';

const date = (value: string) =>
  value ? new Date(`${value}T00:00:00.000Z`) : null;

function linkHarness(
  options: { progress?: string; start?: string; linked?: boolean } = {},
) {
  const timestamp = new Date('2026-01-01T00:00:00.000Z');
  const actor = { id: 'link-admin', role: 'ADMIN' };
  const project = {
    id: 'link-project',
    status: 'ACTIVE',
    timePlanActive: true,
    updatedAt: timestamp,
    progressPct: options.progress ?? '0',
  };
  const pack = {
    id: 'link-package',
    projectId: project.id,
    requiredPhases: ['PRODUCTION'],
    quantity: new Prisma.Decimal(10),
  };
  const task: PlanTask = {
    id: 'link-task',
    projectId: project.id,
    title: 'Synthetic fabrication',
    phase: 'PRODUCTION',
    responsible: 'Synthetic team',
    weight: new Prisma.Decimal(100),
    progressPct: new Prisma.Decimal(options.progress ?? '0'),
    sortOrder: 0,
    plannedStart: date('2026-01-01')!,
    plannedFinish: date('2026-01-31')!,
    actualStart: date(options.start ?? ''),
    actualFinish: null,
    predecessorId: null,
    notes: '',
    createdAt: timestamp,
    updatedAt: timestamp,
    archivedAt: null,
  };
  const input = hubValidation.packageOperationSchema.parse({
    id: '',
    updatedAt: '',
    projectId: project.id,
    packageId: pack.id,
    requestId: randomUUID(),
    planTaskId: task.id,
    phase: 'PRODUCTION',
    title: 'Synthetic fabrication batch',
    plannedDate: '2026-01-31',
    plannedStart: '',
    actualStart: '',
    actualFinish: '',
    targetQty: '10',
    actualQty: '0',
    acceptedQty: '0',
    status: 'UPCOMING',
    details: '{}',
  });
  const current = options.linked
    ? {
        ...input,
        id: 'existing-batch',
        updatedAt: timestamp,
        planTaskId: task.id,
        actualStart: task.actualStart,
        actualFinish: null,
        targetQty: new Prisma.Decimal(10),
        actualQty: new Prisma.Decimal(0),
        acceptedQty: new Prisma.Decimal(0),
      }
    : null;
  const rows: Record<string, unknown>[] = current ? [current] : [];
  const audits: Record<string, unknown>[] = [];
  let writes = 0;
  const tx = {
    projectPackage: { findFirst: async () => pack },
    milestone: {
      findUnique: async () => null,
      findFirst: async ({ where }: { where: { id?: unknown } }) =>
        typeof where.id === 'string' ? current : null,
      findMany: async () => rows,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        writes++;
        const row = { id: 'created-batch', ...data };
        rows.push(row);
        return row;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        writes++;
        return Object.assign(current!, data);
      },
    },
    planTask: {
      findFirst: async () => task,
      findMany: async () => [task],
      update: async ({ data }: { data: Record<string, unknown> }) => {
        writes++;
        return Object.assign(task, {
          ...data,
          progressPct: new Prisma.Decimal(String(data.progressPct)),
        });
      },
    },
    project: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        writes++;
        return Object.assign(project, data);
      },
    },
    actionItem: { count: async () => 0 },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        writes++;
        audits.push(data);
        return data;
      },
    },
  };
  const server = loadServerModule<
    typeof import('../lib/project-hub/transactions.ts')
  >(
    new URL('../lib/project-hub/transactions.ts', import.meta.url),
    {
      'server-only': {},
      'node:crypto': { createHash },
      '@/generated/prisma/client': { Prisma },
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/business-date': { dateOnlyInTimeZone },
      '@/lib/prisma': {
        prisma: { $transaction: async (run: (tx: unknown) => unknown) => run(tx) },
      },
      '@/lib/operations/transaction': {
        lockEditableProject: async () => project,
      },
      '@/lib/time-plan/model': planModel,
      '@/lib/time-plan/serialize': { serializeTask },
      '@/lib/project-orders/transactions': {
        referencedOrderIds: async () => new Set(),
      },
      './model': hubModel,
      './validation': hubValidation,
    },
  );
  return {
    project,
    task,
    rows,
    audits,
    writes: () => writes,
    submit: (changes: Record<string, unknown> = {}) =>
      server.savePackageOperationTransaction(
        actor as Parameters<typeof server.savePackageOperationTransaction>[0],
        hubValidation.packageOperationSchema.parse({
          ...input,
          ...(current
            ? { id: current.id, updatedAt: current.updatedAt.toISOString() }
            : {}),
          ...changes,
        }),
      ),
  };
}

test('a new batch link preserves an existing start date even while task progress is zero', async () => {
  for (const actualStart of ['', '2026-01-03']) {
    const fixture = linkHarness({ start: '2026-01-02' });
    const before = serializeTask(fixture.task);
    // This started, zero-percent state is permitted by the Time Plan editor.
    assert.equal(
      planModel.taskSchema.safeParse({
        ...before,
        updatedAt: fixture.project.updatedAt.toISOString(),
      }).success,
      true,
    );
    assert.equal(planModel.taskStatus(before, '2026-01-03'), 'Berjalan');
    await assert.rejects(
      fixture.submit({ actualStart }),
      /Realisasi Time Plan yang sudah berjalan harus sesuai/,
    );
    assert.deepEqual(serializeTask(fixture.task), before);
    assert.equal(fixture.writes(), 0);
    assert.equal(fixture.rows.length, 0);
    assert.equal(fixture.audits.length, 0);
  }
});

test('a matching started zero-percent task can be linked and its batch can later update realization', async () => {
  const fixture = linkHarness({ start: '2026-01-02' });
  assert.equal(
    (await fixture.submit({ actualStart: '2026-01-02' })).duplicate,
    false,
  );
  assert.equal(fixture.task.actualStart?.toISOString().slice(0, 10), '2026-01-02');
  assert.equal(fixture.task.progressPct.toFixed(2), '0.00');
  assert.equal(fixture.rows.length, 1);
  const linked = linkHarness({ start: '2026-01-02', linked: true });
  await linked.submit({ actualQty: '4', actualStart: '2026-01-03' });
  assert.equal(linked.task.actualStart?.toISOString().slice(0, 10), '2026-01-03');
  assert.equal(linked.task.progressPct.toFixed(2), '40.00');
  assert.equal(linked.project.progressPct, '40.00');
});

test('an unstarted task can import batch realization and positive-progress mismatch stays rejected', async () => {
  const fixture = linkHarness();
  await fixture.submit({ actualQty: '4', actualStart: '2026-01-02' });
  assert.equal(fixture.task.actualStart?.toISOString().slice(0, 10), '2026-01-02');
  assert.equal(fixture.task.progressPct.toFixed(2), '40.00');
  const progressed = linkHarness({ progress: '10', start: '2026-01-02' });
  await assert.rejects(
    progressed.submit({ actualStart: '2026-01-02' }),
    /Realisasi Time Plan yang sudah berjalan harus sesuai/,
  );
  assert.equal(progressed.writes(), 0);
});
