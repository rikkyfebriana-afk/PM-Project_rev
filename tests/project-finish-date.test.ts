import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '../generated/prisma/client.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import { projectFormSchema } from '../lib/projects/validation.ts';
import { loadServerModule } from './server-module-harness.ts';

function projectHarness() {
  let businessDay = '2026-12-20';
  let writes = 0,
    closeChecks = 0;
  const version = new Date('2026-12-19T00:00:00Z');
  const current = {
    id: 'fixture-project',
    code: 'QA-DATE',
    name: 'Synthetic project',
    updatedAt: version,
    projectManagerId: null,
    actualCost: new Prisma.Decimal(0),
    progressPct: new Prisma.Decimal(0),
    timePlanActive: false,
    customerPoNumber: null,
    poValue: new Prisma.Decimal(100),
    clientName: 'Synthetic customer',
  };
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async () => [{ id: current.id }],
    project: {
      findFirst: async () => current,
      create: async () => {
        writes++;
        return current;
      },
      updateMany: async () => {
        writes++;
        return { count: 1 };
      },
    },
    auditLog: {
      create: async () => {
        writes++;
      },
    },
    costEntry: { count: async () => 0 },
  };
  class ProjectHubError extends Error {}
  const api = loadServerModule<typeof import('../app/actions/projects.ts')>(
    new URL('../app/actions/projects.ts', import.meta.url),
    {
      'next/cache': { revalidatePath() {} },
      '@/generated/prisma/client': { Prisma },
      '@/lib/auth/session': {
        getCurrentUser: async () => ({
          id: 'fixture-manager',
          role: 'PROJECT_MANAGER',
        }),
        isLocalDemoMode: () => false,
      },
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/prisma': {
        prisma: {
          $transaction: async (run: (db: typeof tx) => unknown) => run(tx),
        },
      },
      '@/lib/projects/access': {
        editableProjectWhere: () => ({ deletedAt: null }),
      },
      '@/lib/project-hub/transactions': {
        assertProjectReadyToClose: async () => {
          closeChecks++;
        },
      },
      '@/lib/project-hub/validation': { ProjectHubError },
      '@/lib/projects/validation': { projectFormSchema },
      '@/lib/business-date': {
        dateOnlyInTimeZone: (_instant: Date, timeZone: string) => {
          assert.equal(timeZone, 'Asia/Jakarta');
          return new Date(`${businessDay}T00:00:00Z`);
        },
      },
    },
  );
  return {
    setDay(value: string) {
      businessDay = value;
    },
    counts: () => ({ writes, closeChecks }),
    async save(mode: 'create' | 'update', actualFinish: string) {
      const values = {
        code: 'QA-DATE',
        name: 'Synthetic project',
        clientName: 'Synthetic customer',
        status: 'CLOSED',
        phase: 'CLOSED',
        health: 'ON_TRACK',
        progressPct: '100',
        poValue: '100',
        budgetValue: '50',
        actualCost: '0',
        forecastCost: '40',
        address: '',
        latitude: '',
        longitude: '',
        plannedStart: '2026-12-01',
        plannedFinish: '2026-12-30',
        actualFinish,
        projectManagerId: '',
      };
      const form = new FormData();
      for (const [key, value] of Object.entries(values)) form.set(key, value);
      if (mode === 'update') {
        form.set('id', current.id);
        form.set('updatedAt', version.toISOString());
      }
      return mode === 'create'
        ? api.createProjectAction({ status: 'idle' }, form)
        : api.updateProjectAction({ status: 'idle' }, form);
    },
  };
}

test('future actual completion cannot create or update a Closed project or reach the invoice workflow', async () => {
  for (const mode of ['create', 'update'] as const) {
    const h = projectHarness();
    const result = await h.save(mode, '2026-12-21');
    assert.equal(result.status, 'error');
    assert.match(
      result.fieldErrors?.actualFinish?.join(' ') ?? '',
      /masa depan/,
    );
    assert.deepEqual(h.counts(), { writes: 0, closeChecks: 0 });
  }
});

test('past and current business-day completion remain valid, including a newly reached calendar day', async () => {
  for (const mode of ['create', 'update'] as const) {
    const h = projectHarness();
    assert.equal((await h.save(mode, '2026-12-19')).status, 'success');
    assert.equal((await h.save(mode, '2026-12-20')).status, 'success');
    h.setDay('2026-12-21');
    assert.equal((await h.save(mode, '2026-12-21')).status, 'success');
    assert.equal(h.counts().writes, 6);
  }
});
