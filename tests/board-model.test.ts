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
import type {
  BoardInvoice,
  BoardProject,
  BoardQuotation,
  BoardSource,
} from '../lib/reports/board/types.ts';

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

const detailRows = (
  report: ReturnType<typeof buildBoardReport>,
  prefix: string,
) =>
  report.slides
    .filter((slide) => slide.id.startsWith(`${prefix}-`))
    .flatMap((slide) => slide.table?.rows ?? []);
function invoice(id: string, patch: Partial<BoardInvoice> = {}): BoardInvoice {
  return {
    id,
    projectId: id,
    projectCode: `QA-${id}`,
    projectName: `Synthetic project ${id}`,
    projectDeletedAt: null,
    customerPoNumber: `PO-${id}`,
    number: `INV-${id}`,
    description: `Invoice for ${id}`,
    issueDate: '2026-01-01',
    dueDate: '2026-12-20',
    sentDate: '2026-01-02',
    amount: '100.25',
    voidedAt: null,
    ...patch,
  };
}
function quotation(
  id: string,
  patch: Partial<BoardQuotation> = {},
): BoardQuotation {
  return {
    id,
    number: `SPH-${id}`,
    title: `Penawaran peralatan dan pemasangan ${id}`,
    clientName: `Customer penawaran ${id}`,
    value: '1000.25',
    status: 'SENT',
    issuedDate: '2026-01-01',
    sentDate: '2026-01-02',
    validUntil: '2026-12-31',
    followUpDate: '2026-12-10',
    pic: `PIC ${id}`,
    projects: [],
    ...patch,
  };
}

test('BOD daily target metrics and detail sheets exclude deleted targets while retaining live work', () => {
  const data = source([project('team')]);
  const daily = {
    id: 'visible-team-target',
    projectId: 'team',
    title: 'Visible scheduled activity',
    pic: 'QA PIC',
    scheduledDate: context.today,
    originalDate: context.today,
    targetQty: '1',
    actualQty: '1',
    unit: 'aktivitas',
    status: 'DONE',
    priority: 'MEDIUM',
    completedAt: context.today,
    notes: '',
  };
  data.dailyTargets = [
    daily,
    {
      ...daily,
      id: 'deleted-today',
      title: 'HIDDEN DELETED TODAY',
      status: 'IN_PROGRESS',
      actualQty: '0',
      deletedAt: context.today,
    },
    {
      ...daily,
      id: 'deleted-backlog',
      title: 'HIDDEN DELETED BACKLOG',
      scheduledDate: '2026-01-01',
      status: 'BLOCKED',
      actualQty: '0',
      deletedAt: context.today,
    },
  ];
  const report = buildBoardReport(data, context);
  const slide = report.slides.find((item) => item.id === 'team-delivery')!;
  assert.ok(
    slide.metrics.some(
      (metric) => metric.label === 'Target hari ini' && metric.value === '1',
    ),
  );
  assert.ok(
    slide.metrics.some(
      (metric) => metric.label === 'Target tertunda' && metric.value === '0',
    ),
  );
  assert.ok(
    slide.metrics.some(
      (metric) =>
        metric.label === 'Capaian target 2026' && metric.value === '100.0%',
    ),
  );
  const sheet = report.sheets.find((item) => item.title === 'Target Harian')!;
  assert.equal(sheet.rows.length, 1);
  assert.match(sheet.rows.flat().join(' '), /Visible scheduled activity/);
  assert.doesNotMatch(sheet.rows.flat().join(' '), /HIDDEN DELETED/);
});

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

test('BOD commercial registers paginate every PO, SPH and invoice with full identities and no lost final record', () => {
  const projects = Array.from({ length: 13 }, (_, i) =>
    project(`detail-${String(i + 1).padStart(2, '0')}`, {
      name: `Pemasangan panel dan sistem monitoring pada beberapa site pelanggan ${i + 1} ${'uraian lengkap '.repeat(8)}AKHIR-${i + 1}`,
      clientName: `PT Customer Rinci ${i + 1}`,
      customerPoDate: '2025-01-01',
      customerPoDelivery: '2026-12-20',
      ...(i === 11 ? { customerPoStatus: 'CANCELLED' } : {}),
      ...(i === 12 ? { customerPoNumber: null } : {}),
    }),
  );
  const data = source(projects);
  data.invoices = projects.map((p) =>
    invoice(p.id, { projectName: p.name, clientName: p.clientName }),
  );
  data.quotations = projects.map((p) =>
    quotation(p.id, {
      title: `Penawaran lengkap ${p.name}`,
      clientName: p.clientName!,
    }),
  );
  const report = buildBoardReport(data, context);
  for (const prefix of [
    'customer-po-register',
    'customer-po-values',
    'invoice-register',
    'invoice-values',
    'quotation-register',
    'quotation-values',
  ]) {
    const pages = report.slides.filter((slide) =>
      slide.id.startsWith(`${prefix}-`),
    );
    assert.equal(pages.length, 4, `${prefix} paginates all thirteen records`);
    assert.ok(
      pages.every(
        (slide) =>
          slide.table &&
          slide.table.rows.length <= 4 &&
          slide.table.columns.length <= 5,
      ),
    );
    assert.equal(
      detailRows(report, prefix).length,
      13,
      `${prefix} includes its final record`,
    );
  }
  for (const p of projects) {
    const po = detailRows(report, 'customer-po-register').filter((row) =>
      row.join('\n').includes(p.name),
    );
    assert.equal(po.length, 1, `Complete PO project ${p.code} appears once`);
    assert.ok(po[0].join('\n').includes(p.clientName!));
    assert.ok(po[0].join('\n').includes(p.code));
    const inv = detailRows(report, 'invoice-register').filter((row) =>
      row.join('\n').includes(`INV-${p.id}`),
    );
    assert.equal(inv.length, 1);
    assert.ok(inv[0].join('\n').includes(p.name));
    assert.ok(inv[0].join('\n').includes(p.clientName!));
    const sph = detailRows(report, 'quotation-register').filter((row) =>
      row.join('\n').includes(`SPH-${p.id}`),
    );
    assert.equal(sph.length, 1);
    assert.ok(sph[0].join('\n').includes(`Penawaran lengkap ${p.name}`));
    assert.ok(sph[0].join('\n').includes(p.clientName!));
  }
  assert.equal(
    report.summary.confirmedPoCount,
    11,
    'Cancelled and missing PO remain listed without entering confirmed totals',
  );
  assert.equal(report.summary.confirmedPoValue, '1100.00');
});

test('BOD PO value and invoice payment detail retain exact tax, totals, paid and balance including large decimals', () => {
  const data = source([
    project('precision', {
      poValue: '9999999999999999.99',
      customerPoTax: '0.01',
      status: 'CLOSED',
      customerPoStatus: 'COMPLETED',
      customerPoCompletedDate: '2026-11-20',
    }),
  ]);
  data.invoices = [invoice('precision', { clientName: 'QA customer' })];
  data.payments = [
    {
      id: 'paid',
      invoiceId: 'precision',
      amount: '25.10',
      paidDate: '2026-11-20',
      reference: 'PAY-DETAIL',
      actor: 'QA Admin',
      voidedAt: null,
    },
    {
      id: 'void',
      invoiceId: 'precision',
      amount: '70',
      paidDate: '2026-11-20',
      reference: 'VOID-PAY',
      actor: 'QA Admin',
      voidedAt: '2026-11-21',
    },
  ];
  const report = buildBoardReport(data, context);
  const po = detailRows(report, 'customer-po-values').flat();
  assert.ok(po.includes('Rp 9.999.999.999.999.999,99'));
  assert.ok(po.includes('Rp 0,01'));
  assert.ok(po.includes('Rp 10.000.000.000.000.000'));
  const invoiceValues = detailRows(report, 'invoice-values').flat();
  assert.ok(invoiceValues.includes('Rp 100,25'));
  assert.ok(invoiceValues.includes('Rp 25,10'));
  assert.ok(invoiceValues.includes('Rp 75,15'));
  assert.ok(invoiceValues.some((value) => value.includes('Dibayar sebagian')));
  assert.equal(report.summary.invoicePaid, '25.10');
  assert.equal(report.summary.invoiceBalance, '75.15');
  const poSheet = report.sheets.find((sheet) => sheet.title === 'PO Customer')!;
  const totalColumn = poSheet.columns.findIndex((column) =>
    /total.*PPN/i.test(column.label),
  );
  assert.ok(
    totalColumn >= 0,
    'Workbook exposes tax-inclusive total beside the subtotal and PPN',
  );
  assert.equal(poSheet.rows[0][totalColumn], '10000000000000000.00');
});

test('BOD SPH detail lists each linked PO once and distinguishes non-confirmed links without inflating conversion', () => {
  const activeA = project('po-a', {
    poValue: '100.01',
    name: 'Site Alpha lengkap',
  });
  const activeB = project('po-b', {
    poValue: '200.02',
    name: 'Site Beta lengkap',
  });
  const draft = project('po-draft', {
    poValue: '9000',
    customerPoStatus: 'DRAFT',
  });
  const archived = project('po-archived', {
    poValue: '9000',
    deletedAt: '2026-10-01',
  });
  const cancelled = project('po-cancelled', {
    poValue: '9000',
    customerPoStatus: 'CANCELLED',
  });
  const data = source([activeA, activeB, draft, archived, cancelled]);
  data.quotations = [
    quotation('multi', {
      value: '1000.25',
      projects: [activeA, activeB, draft, archived, cancelled].map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        customerPoNumber: p.customerPoNumber,
        customerPoStatus: p.customerPoStatus,
        poValue: p.poValue,
        deletedAt: p.deletedAt,
      })),
    }),
    quotation('unconverted'),
  ];
  const report = buildBoardReport(data, context);
  const links = detailRows(report, 'quotation-po-links');
  assert.equal(links.length, 5);
  for (const p of [activeA, activeB, draft, archived, cancelled]) {
    const row = links.filter((r) =>
      r.some((cell) => cell.split('\n').includes(p.code)),
    );
    assert.equal(row.length, 1, `Link ${p.code} appears exactly once`);
    assert.ok(row[0].join('\n').includes(p.name));
    assert.ok(row[0].join('\n').includes(p.customerPoNumber!));
  }
  const sheet = report.sheets.find((sheet) => sheet.title === 'Quotation SPH')!;
  const count = sheet.columns.findIndex(
    (column) => column.label === 'Jumlah PO',
  );
  const value = sheet.columns.findIndex(
    (column) => column.label === 'Nilai PO',
  );
  const difference = sheet.columns.findIndex(
    (column) => column.label === 'Selisih SPH-PO',
  );
  const multi = sheet.rows.find((row) => row[0] === 'SPH-multi')!;
  assert.equal(multi[count], 2);
  assert.equal(multi[value], '300.03');
  assert.equal(multi[difference], '700.22');
  const values = detailRows(report, 'quotation-values').flat().join('\n');
  assert.ok(values.includes('Rp 1.000,25') && values.includes('Rp 300,03'));
});

test('BOD list scopes retain archived invoice identity, omit unrelated records and clearly handle empty lists', () => {
  const data = source([project('chosen'), project('other')]);
  data.invoices = [
    invoice('chosen'),
    invoice('other'),
    invoice('archived', {
      projectName: 'Nama project arsip yang masih ditagih',
      projectDeletedAt: '2026-10-01',
    }),
  ];
  data.quotations = [quotation('company')];
  const all = buildBoardReport(data, context);
  const archived = detailRows(all, 'invoice-register').find((row) =>
    row.join('\n').includes('INV-archived'),
  )!;
  assert.ok(
    archived.join('\n').includes('Nama project arsip yang masih ditagih'),
  );
  assert.ok(/arsip/i.test(archived.join('\n')));
  const scoped = buildBoardReport(data, {
    ...context,
    filter: { year: 2026, projectId: 'chosen' },
  });
  assert.equal(detailRows(scoped, 'customer-po-register').length, 1);
  assert.equal(detailRows(scoped, 'invoice-register').length, 1);
  assert.equal(detailRows(scoped, 'quotation-register').length, 0);
  const details = scoped.slides.filter((slide) =>
    /^(customer-po|invoice|quotation)-(register|values|po-links)-/.test(
      slide.id,
    ),
  );
  assert.ok(!JSON.stringify(details).includes('Synthetic project other'));
  assert.ok(!JSON.stringify(details).includes('INV-archived'));
  assert.ok(!JSON.stringify(details).includes('SPH-company'));
  const empty = buildBoardReport(emptyBoardSource(), context);
  for (const prefix of [
    'customer-po-register',
    'invoice-register',
    'quotation-register',
  ]) {
    const slides = empty.slides.filter((slide) =>
      slide.id.startsWith(`${prefix}-`),
    );
    assert.equal(slides.length, 1);
    assert.equal(detailRows(empty, prefix).length, 0);
    assert.match(slides[0].takeaway, /belum|tidak/i);
  }
});

test('BOD detailed SPH links refuse more than the dataset limit instead of truncating', () => {
  const data = source();
  data.quotations = [
    quotation('limit', {
      projects: Array.from({ length: 5001 }, (_, i) => ({
        id: `limit-${i}`,
        code: `LIMIT-${i}`,
        name: `Link project ${i}`,
        customerPoNumber: `PO-LIMIT-${i}`,
        customerPoStatus: 'RECEIVED',
        poValue: '1',
        deletedAt: null,
      })),
    }),
  ];
  assert.throws(() => buildBoardReport(data, context), /5[.,]?000/);
});
