import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBoardReport,
  emptyBoardSource,
  boardMoneyCents,
} from '../lib/reports/board/model.ts';
import {
  boardFilterSchema,
  boardExportSchema,
  boardCurrentYear,
} from '../lib/reports/board/validation.ts';
import type { BoardProject, BoardSource } from '../lib/reports/board/types.ts';

const context = {
  generatedAt: '2026-11-30T04:00:00.000Z',
  today: '2026-11-30',
  filter: { year: 2026, projectId: '' },
};
function project(id: string, patch: Partial<BoardProject> = {}): BoardProject {
  return {
    id,
    code: `QA-${id}`,
    name: `Synthetic project ${id}`,
    clientName: 'QA customer',
    status: 'ACTIVE',
    health: 'ON_TRACK',
    phase: 'PRODUCTION',
    progressPct: '20.00',
    poValue: '100.00',
    budgetValue: '0',
    actualCost: '0',
    forecastCost: '0',
    customerPoNumber: `PO-${id}`,
    customerPoStatus: 'RECEIVED',
    customerPoDate: '2026-01-01',
    customerPoCompletedDate: null,
    customerPoDelivery: null,
    customerPoTax: '0',
    plannedStart: '2026-01-01',
    plannedFinish: '2026-12-01',
    actualFinish: null,
    manager: 'QA Manager',
    timePlanActive: true,
    createdAt: '2026-01-01',
    deletedAt: null,
    ...patch,
  };
}
function source(projects: BoardProject[] = []): BoardSource {
  return { ...emptyBoardSource(), projects };
}

test('BOD PO totals preserve exact cents, separate PO status from project health and exclude draft/missing/deleted', () => {
  const data = source([
    project('a', {
      poValue: '9999999999999999.99',
      status: 'CLOSED',
      customerPoStatus: 'IN_PROGRESS',
    }),
    project('b', {
      poValue: '0.01',
      customerPoStatus: 'COMPLETED',
      customerPoCompletedDate: '2026-02-01',
    }),
    project('c', { poValue: '200', customerPoStatus: 'DRAFT' }),
    project('d', { customerPoNumber: null }),
    project('e', { deletedAt: '2026-11-01' }),
  ]);
  const result = buildBoardReport(data, context);
  assert.equal(result.summary.confirmedPoValue, '10000000000000000.00');
  assert.equal(result.summary.confirmedPoCount, 2);
  assert.equal(result.summary.projects, 4);
  assert.equal(result.summary.forecastMarginPct, null);
  assert.ok(
    result.slides
      .find((s) => s.id === 'financial-position')
      ?.metrics.some((m) => m.value === 'Belum lengkap'),
  );
  const monthly = result.slides.find(
    (s) => s.id === 'monthly-po-count',
  )!.chart!;
  assert.equal(monthly.series[0].values[0], 2);
  assert.equal(monthly.series[1].values[1], 1);
  assert.equal(monthly.labels.length, 12);
  assert.ok(
    result.slides
      .find((s) => s.id === 'customer-po-status')
      ?.table?.rows.some(
        (row) => row.includes('In Progress') && row.includes('1'),
      ),
  );
  assert.throws(() => boardMoneyCents('1e6'));
});

test('BOD forecast margin uses only matching confirmed non-cancelled PO with positive forecast and exposes coverage', () => {
  const result = buildBoardReport(
    source([
      project('a', {
        poValue: '1000',
        forecastCost: '800',
        actualCost: '400',
        budgetValue: '900',
      }),
      project('b', { poValue: '9000', forecastCost: '0' }),
      project('c', {
        poValue: '1000',
        forecastCost: '2000',
        status: 'CANCELLED',
      }),
      project('d', { customerPoStatus: 'DRAFT', forecastCost: '100' }),
    ]),
    context,
  );
  assert.equal(result.summary.forecastMarginPct, 20);
  assert.equal(result.summary.forecastCoverageCount, 1);
  assert.equal(result.summary.forecastCoveragePoValue, '1000.00');
  assert.equal(result.summary.forecast, '900.00');
  assert.equal(result.summary.actual, '400.00');
  assert.ok(result.warnings.some((w) => w.includes('forecast')));
});

test('BOD invoice snapshot retains archived receivables, excludes voids/drafts and void payments, and scopes project exports', () => {
  const data = source([project('a'), project('b')]);
  const invoice = {
    id: 'invoice-a',
    projectId: 'a',
    projectCode: 'QA-a',
    projectName: 'Synthetic project a',
    projectDeletedAt: null,
    customerPoNumber: 'PO-a',
    number: 'INV-a',
    description: 'QA invoice',
    issueDate: '2026-01-01',
    dueDate: '2026-02-01',
    sentDate: '2026-01-02',
    amount: '100.25',
    voidedAt: null,
  };
  data.invoices = [
    invoice,
    {
      ...invoice,
      id: 'archive',
      projectId: 'archived',
      projectDeletedAt: '2026-10-01',
      amount: '10',
    },
    { ...invoice, id: 'void', amount: '10000', voidedAt: '2026-10-01' },
    { ...invoice, id: 'draft', amount: '10000', sentDate: null },
  ];
  const payment = {
    id: 'pay-a',
    invoiceId: 'invoice-a',
    amount: '25.10',
    paidDate: '2026-01-03',
    reference: 'QA pay',
    actor: 'QA Admin',
    voidedAt: null,
  };
  data.payments = [
    payment,
    { ...payment, id: 'void-payment', amount: '70', voidedAt: '2026-11-01' },
  ];
  const all = buildBoardReport(data, context);
  assert.equal(all.summary.invoiceBilled, '110.25');
  assert.equal(all.summary.invoicePaid, '25.10');
  assert.equal(all.summary.invoiceBalance, '85.15');
  assert.equal(all.summary.invoiceOverdue, '85.15');
  const scoped = buildBoardReport(data, {
    ...context,
    filter: { ...context.filter, projectId: 'a' },
  });
  assert.equal(scoped.summary.invoiceBilled, '100.25');
  assert.equal(scoped.summary.invoiceBalance, '75.15');
  assert.equal(scoped.summary.projects, 1);
  assert.equal(scoped.summary.lowStockItems, null);
  assert.ok(!JSON.stringify(scoped.sheets).includes('Synthetic project b'));
  assert.throws(() =>
    buildBoardReport(data, {
      ...context,
      filter: { ...context.filter, projectId: 'missing' },
    }),
  );
});

test('BOD team completion follows DONE, material readiness averages ratios across units and appendices include every project', () => {
  const data = source(Array.from({ length: 13 }, (_, i) => project(String(i))));
  data.materials = [
    {
      projectId: '0',
      isActive: true,
      requiredQty: '1',
      receivedQty: '1',
      unit: 'PCS',
    },
    {
      projectId: '0',
      isActive: true,
      requiredQty: '1000',
      receivedQty: '0',
      unit: 'M',
    },
  ];
  data.dailyTargets = [
    {
      projectId: '0',
      status: 'DONE',
      scheduledDate: '2026-11-29',
      title: 'Finished target',
    },
    {
      projectId: '0',
      status: 'IN_PROGRESS',
      scheduledDate: '2026-11-29',
      title: 'Unfinished target',
    },
    {
      projectId: '0',
      status: 'CANCELLED',
      scheduledDate: '2026-11-29',
      title: 'Cancelled target',
    },
  ];
  const result = buildBoardReport(data, context);
  const team = result.slides.find((s) => s.id === 'team-delivery')!;
  assert.ok(team.metrics.some((m) => m.value === '50.0%'));
  assert.ok(
    team.metrics.some((m) => m.label === 'Target tertunda' && m.value === '1'),
  );
  assert.ok(
    result.slides
      .find((s) => s.id === 'material-supply')
      ?.metrics.some((m) => m.value === '50.0%'),
  );
  const appendix = result.slides.filter((s) =>
    s.id.startsWith('portfolio-appendix-'),
  );
  assert.equal(appendix.length, 3);
  assert.equal(
    appendix.reduce((sum, slide) => sum + slide.table!.rows.length, 0),
    13,
  );
});

test('BOD stock thresholds and shortage counts retain all four decimals at maximum quantity', () => {
  const data = source([project('stock')]);
  data.warehouse = [
    { quantity: '99999999999999.9999', minQty: '99999999999999.9998' },
  ];
  data.materials = [
    {
      projectId: 'stock',
      isActive: true,
      requiredQty: '99999999999999.9999',
      receivedQty: '99999999999999.9998',
    },
  ];
  const result = buildBoardReport(data, context);
  assert.equal(result.summary.lowStockItems, 0);
  assert.ok(
    result.slides
      .find((slide) => slide.id === 'material-supply')
      ?.metrics.some(
        (metric) =>
          metric.label === 'Item belum lengkap' && metric.value === '1',
      ),
  );
});

test('BOD filters validate formats and year bounds, empty/demo reports never invent money or margin', () => {
  assert.equal(boardCurrentYear(new Date('2026-12-31T18:00:00Z')), 2027);
  assert.equal(boardFilterSchema.safeParse({ year: 1999 }).success, false);
  assert.equal(
    boardExportSchema.safeParse({ year: 2026, format: 'csv' }).success,
    false,
  );
  const empty = buildBoardReport(emptyBoardSource(), {
    ...context,
    demoMode: true,
  });
  assert.equal(empty.summary.confirmedPoValue, '0.00');
  assert.equal(empty.summary.forecastMarginPct, null);
  assert.ok(empty.demoMode && empty.warnings.some((w) => w.includes('DEMO')));
  assert.ok(empty.slides.length >= 14);
});
