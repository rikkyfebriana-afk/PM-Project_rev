import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '../generated/prisma/client.ts';
import * as poSummary from '../lib/finance/po-summary.ts';
import * as forecast from '../lib/finance/forecast.ts';
import { buildMonthlyPo } from '../lib/dashboard/po-monthly.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import { loadServerModule } from './server-module-harness.ts';

const demoDashboardData = { demoMode: true, projects: [] };

function dashboardHarness(demo = false) {
  let snapshotReads = 0,
    overviewReads = 0;
  const base = (id: string, status = 'ACTIVE') => ({
    id,
    code: id,
    name: `Project ${id}`,
    clientName: 'Synthetic customer',
    status,
    health: 'ON_TRACK',
    phase: 'PRODUCTION',
    progressPct: new Prisma.Decimal(status === 'CLOSED' ? 100 : 20),
    poValue: new Prisma.Decimal(100),
    budgetValue: new Prisma.Decimal(100),
    actualCost: new Prisma.Decimal(10),
    forecastCost: new Prisma.Decimal(30),
    customerPoNumber: `PO-${id}`,
    customerPoStatus: 'RECEIVED',
    customerPoDate: new Date('2026-01-01'),
    customerPoCompletedDate: null,
    plannedFinish: new Date('2026-12-31'),
    address: 'Jakarta, Indonesia',
    latitude: null,
    longitude: null,
    materials: [] as {
      status: string;
      requiredQty: Prisma.Decimal;
      receivedQty: Prisma.Decimal;
    }[],
    actionItems: [] as {
      id: string;
      title: string;
      milestone: { phase: string };
    }[],
  });
  const rows = [
    base('healthy'),
    base('shortage'),
    base('critical'),
    base('closed', 'CLOSED'),
    base('cancelled', 'CANCELLED'),
    base('draft'),
  ];
  Object.assign(rows[1], {
    health: 'ATTENTION',
    poValue: new Prisma.Decimal(900),
    forecastCost: new Prisma.Decimal(0),
    plannedFinish: new Date('2026-01-01'),
    materials: [
      {
        status: 'SHORTAGE',
        requiredQty: new Prisma.Decimal(10),
        receivedQty: new Prisma.Decimal(2),
      },
    ],
    actionItems: [
      { id: 'fat-action', title: 'Punch list', milestone: { phase: 'FAT' } },
    ],
  });
  Object.assign(rows[2], {
    health: 'CRITICAL',
    forecastCost: new Prisma.Decimal(110),
  });
  rows[4].customerPoStatus = 'CANCELLED';
  rows[5].customerPoStatus = 'DRAFT';
  const deps = {
    'server-only': {},
    '@/generated/prisma/client': { Prisma },
    '@/lib/dashboard/demo-data': { demoDashboardData },
    '@/lib/auth/session': { isLocalDemoMode: () => demo },
    '@/lib/business-date': {
      dateOnlyInTimeZone: () => new Date('2026-12-19T00:00:00Z'),
    },
    '@/lib/prisma': {
      prisma: {
        $queryRaw: async ({ withSummary }: { withSummary: boolean }) => {
          snapshotReads++;
          return [
            {
              snapshot: {
                projects: rows.map((p) => ({
                  ...JSON.parse(JSON.stringify(p)),
                  customerPoDate: p.customerPoDate.toISOString().slice(0, 10),
                  customerPoCompletedDate: null,
                  plannedFinish: p.plannedFinish.toISOString().slice(0, 10),
                })),
                milestones: [],
                overview: withSummary ? {} : null,
              },
            },
          ];
        },
      },
    },
    '@/lib/auth/roles': { hasFullAccess },
    '@/lib/finance/po-summary': poSummary,
    '@/lib/finance/forecast': forecast,
    './overview': {
      buildOverview: () => {
        overviewReads++;
        return { marker: 'full overview' };
      },
    },
    './snapshot': {
      dashboardSnapshotQuery: (_today: string, withSummary: boolean) => ({
        withSummary,
      }),
    },
    './po-monthly': { buildMonthlyPo },
  };
  const api = loadServerModule<typeof import('../lib/dashboard/queries.ts')>(
    new URL('../lib/dashboard/queries.ts', import.meta.url),
    deps,
  );
  const actor = {
    id: 'fixture-manager',
    username: 'fixture',
    displayName: 'Manager',
    role: 'PROJECT_MANAGER' as const,
  };
  return {
    api,
    actor,
    rows,
    counts: () => ({ snapshotReads, overviewReads }),
  };
}

test('site categories retain the same projects and filters without reading unrelated dashboard summaries', async () => {
  const h = dashboardHarness();
  const full = await h.api.getDashboardData(h.actor);
  assert.deepEqual(h.counts(), {
    snapshotReads: 1,
    overviewReads: 1,
  });
  const sites = await h.api.getDashboardSitesData(h.actor);
  assert.deepEqual(h.counts(), {
    snapshotReads: 2,
    overviewReads: 1,
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(sites.projects)),
    JSON.parse(JSON.stringify(full.projects)),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(sites.categoryProjects)), {
    active: ['healthy', 'shortage', 'critical', 'draft'],
    'on-track': ['healthy', 'draft'],
    attention: ['shortage'],
    critical: ['critical'],
    closed: ['closed'],
    'material-shortage': ['shortage'],
    delayed: ['shortage'],
    'fat-punch-list': ['shortage'],
    'budget-risk': ['critical'],
  });
  assert.equal(Object.hasOwn(sites, 'overview'), false);
  assert.equal(sites.projects.find((p) => p.id === 'shortage')?.material, 20);
});

test('dashboard margin excludes draft and missing forecasts, and reports the covered active PO scope', async () => {
  const h = dashboardHarness();
  const data = await h.api.getDashboardData(h.actor);
  const margin = data.finance.find((row) => row.label === 'Margin');
  assert.equal(margin?.value, '30.0%');
  assert.match(margin?.change ?? '', /2 dari 3 PO aktif/);
  assert.equal(data.projects.find((row) => row.id === 'shortage')?.gm, null);
  assert.equal(data.projects.find((row) => row.id === 'draft')?.gm, null);
  for (const row of h.rows) row.forecastCost = new Prisma.Decimal(0);
  const missing = await h.api.getDashboardData(h.actor);
  assert.equal(
    missing.finance.find((row) => row.label === 'Margin')?.value,
    'Belum lengkap',
  );
  assert.equal(
    missing.finance.find((row) => row.label === 'Margin')?.direction,
    'flat',
  );
  assert.ok(missing.projects.every((row) => row.gm === null));
});

test('full dashboard query and category query reject Viewer before database reads, while demo remains read-only', async () => {
  const h = dashboardHarness();
  const viewer = { ...h.actor, role: 'VIEWER' as const };
  await assert.rejects(h.api.getDashboardData(viewer), /dashboard Viewer/);
  await assert.rejects(h.api.getDashboardSitesData(viewer), /dashboard Viewer/);
  assert.deepEqual(h.counts(), {
    snapshotReads: 0,
    overviewReads: 0,
  });
  const demo = dashboardHarness(true);
  assert.equal((await demo.api.getDashboardData(demo.actor)).demoMode, true);
  assert.equal(
    (await demo.api.getDashboardSitesData(demo.actor)).demoMode,
    true,
  );
  assert.deepEqual(demo.counts(), {
    snapshotReads: 0,
    overviewReads: 0,
  });
});
