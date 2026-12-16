import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerReport,
  CUSTOMER_REPORT_LIMIT,
  CustomerReportInputError,
} from '../lib/reports/customer/model.ts';
import {
  customerReportExportSchema,
  customerReportFilterSchema,
} from '../lib/reports/customer/validation.ts';
import type {
  CustomerReportContext,
  CustomerReportProject,
  CustomerReportSource,
  CustomerReportTask,
} from '../lib/reports/customer/types.ts';

const context: CustomerReportContext = {
  filter: { customer: 'Customer A', projectId: '' },
  generatedAt: '2026-12-16T02:00:00.000Z',
  today: '2026-12-16',
};
const project = (
  id: string,
  overrides: Partial<CustomerReportProject> = {},
): CustomerReportProject => ({
  id,
  code: `PROJ-${id}`,
  name: `Customer project ${id}`,
  clientName: 'Customer A',
  status: 'ACTIVE',
  phase: 'PRODUCTION',
  progressPct: '55.25',
  timePlanActive: false,
  customerPoNumber: `PO-${id}`,
  customerPoStatus: 'IN_PROGRESS',
  customerPoDate: '2026-01-15',
  customerPoCompletedDate: null,
  customerPoDelivery: '2026-12-20',
  plannedStart: '2026-01-16',
  plannedFinish: '2026-12-22',
  actualFinish: null,
  updatedAt: '2026-12-15T04:00:00.000Z',
  ...overrides,
});
const source = (projects: CustomerReportProject[]): CustomerReportSource => ({
  projects,
  tasks: [],
  milestones: [],
});
const task = (
  id: string,
  overrides: Partial<CustomerReportTask> = {},
): CustomerReportTask => ({
  id,
  projectId: 'work',
  title: `Work ${id}`,
  phase: 'PRODUCTION',
  weight: '50',
  progressPct: '50',
  plannedFinish: '2026-12-21',
  actualFinish: null,
  archivedAt: null,
  ...overrides,
});

test('customer report separates outstanding PO status from Done project status', () => {
  const data = buildCustomerReport(
    source([
      project('open', {
        customerPoStatus: 'RECEIVED',
        progressPct: '100',
        phase: 'CLOSED',
      }),
      project('progress'),
      project('done-open', {
        status: 'CLOSED',
        customerPoStatus: 'IN_PROGRESS',
        actualFinish: '2026-12-14',
      }),
      project('po-closed', { customerPoStatus: 'COMPLETED' }),
      project('done', {
        status: 'CLOSED',
        customerPoStatus: 'COMPLETED',
        actualFinish: '2026-12-15',
      }),
      project('no-number', {
        customerPoNumber: '  ',
        customerPoStatus: 'COMPLETED',
      }),
      project('draft', { customerPoStatus: 'DRAFT' }),
    ]),
    context,
  );
  assert.deepEqual(data.summary, {
    projects: 7,
    openPo: 1,
    inProgressPo: 2,
    closedPo: 2,
    doneProjects: 2,
    ongoingProjects: 5,
    overdueProjects: 0,
  });
  const open = data.sheets.find((s) => s.title === 'PO Open dan Diproses')!;
  assert.equal(open.rows.length, 3);
  assert.ok(open.rows.some((row) => row[0] === 'PROJ-done-open'));
  const done = data.sheets.find((s) => s.title === 'Proyek Done')!;
  assert.deepEqual(
    done.rows.map((row) => row[0]),
    ['PROJ-done', 'PROJ-done-open'],
  );
  assert.ok(!done.rows.some((row) => row[0] === 'PROJ-open'));
  assert.ok(
    data.warnings.some((warning) =>
      warning.includes('1 proyek Done masih mempunyai PO Open/Diproses'),
    ),
  );
});

test('customer report whitelists output fields and excludes other customers, archived and cancelled projects', () => {
  const dangerous = {
    ...project('allowed', { clientName: ' Customer A ' }),
    poValue: 'SENSITIVE-PO-VALUE',
    budgetValue: 'SENSITIVE-BUDGET',
    actualCost: 'SENSITIVE-ACTUAL',
    forecastCost: 'SENSITIVE-FORECAST',
    customerPoNotes: 'SENSITIVE-PO-NOTES',
    health: 'SENSITIVE-HEALTH',
  };
  const input = source([
    dangerous,
    project('other-customer-secret', { clientName: 'Customer B' }),
    project('case-different-secret', { clientName: 'CUSTOMER A' }),
    project('archived-secret', { deletedAt: '2026-12-01' }),
    project('cancelled-secret', { status: 'CANCELLED' }),
  ]);
  input.tasks = [
    task('other-task-secret', { projectId: 'other-customer-secret' }),
  ];
  input.milestones = [
    {
      projectId: 'other-customer-secret',
      title: 'other-milestone-secret',
      phase: 'FAT',
      plannedDate: '2026-12-17',
      completedAt: null,
      progressPct: '0',
      status: 'UPCOMING',
    },
  ];
  const data = buildCustomerReport(input, context);
  assert.equal(data.summary.projects, 1);
  assert.deepEqual(data.projectOptions, [
    { id: 'allowed', code: 'PROJ-allowed', name: 'Customer project allowed' },
  ]);
  assert.deepEqual(data.customerOptions, ['Customer A']);
  const json = JSON.stringify(data);
  assert.ok(
    !/SENSITIVE|secret|Customer B|CUSTOMER A|actualCost|budgetValue|forecastCost|customerPoNotes|poValue/.test(
      json,
    ),
  );
  assert.ok(
    json.includes('Customer project allowed') && json.includes('PO-allowed'),
  );
});

test('a customer is mandatory for export and selected project must belong to the customer', () => {
  assert.equal(customerReportFilterSchema.parse({}).customer, '');
  assert.equal(
    customerReportExportSchema.safeParse({ format: 'pdf' }).success,
    false,
  );
  assert.equal(
    customerReportExportSchema.safeParse({ customer: '  ', format: 'pdf' })
      .success,
    false,
  );
  assert.equal(
    customerReportExportSchema.safeParse({
      customer: ['Customer A'],
      format: 'pdf',
    }).success,
    false,
  );
  assert.equal(
    customerReportExportSchema.safeParse({
      customer: 'Customer A',
      format: 'exe',
    }).success,
    false,
  );
  assert.deepEqual(
    customerReportExportSchema.parse({
      customer: ' Customer A ',
      format: 'pdf',
    }),
    { customer: 'Customer A', projectId: '', format: 'pdf' },
  );
  assert.throws(
    () =>
      buildCustomerReport(source([]), {
        ...context,
        filter: { customer: '', projectId: '' },
      }),
    CustomerReportInputError,
  );
  assert.throws(
    () =>
      buildCustomerReport(
        source([project('b', { clientName: 'Customer B' })]),
        { ...context, filter: { customer: 'Customer A', projectId: 'b' } },
      ),
    CustomerReportInputError,
  );
  const selected = buildCustomerReport(source([project('a1'), project('a2')]), {
    ...context,
    filter: { customer: 'Customer A', projectId: 'a1' },
  });
  assert.equal(selected.summary.projects, 1);
  assert.ok(!JSON.stringify(selected.slides).includes('Customer project a2'));
});

test('stage progress uses weighted active plan rows and never treats a missing stage as complete', () => {
  const input = source([project('work', { timePlanActive: true })]);
  input.tasks = [
    task('fabrication-early', {
      weight: '20',
      progressPct: '25',
      plannedFinish: '2026-12-18',
    }),
    task('fabrication-late', {
      weight: '30',
      progressPct: '75',
      plannedFinish: '2026-12-22',
    }),
    task('fat', {
      phase: 'FAT',
      weight: '50',
      progressPct: '100',
      actualFinish: '2026-12-15',
    }),
    task('archived-secret', {
      weight: '100',
      progressPct: '100',
      archivedAt: '2026-12-01',
    }),
  ];
  const data = buildCustomerReport(input, context);
  const rows = data.slides.find((s) => s.id === 'customer-project-stages-work')!
    .table!.rows;
  assert.equal(rows.find((row) => row[0] === 'Fabrication')![1], '55%');
  assert.equal(
    rows.find((row) => row[0] === 'Fabrication')![2],
    'Work fabrication-early',
  );
  assert.equal(rows.find((row) => row[0] === 'FAT')![1], '100%');
  assert.equal(rows.find((row) => row[0] === 'Delivery')![1], 'Belum ada data');
  assert.equal(
    rows.find((row) => row[0] === 'Site work')![1],
    'Belum ada data',
  );
  assert.ok(!JSON.stringify(data).includes('archived-secret'));
  const incomplete = buildCustomerReport(
    { ...input, tasks: input.tasks.slice(0, 1) },
    context,
  );
  assert.ok(
    incomplete.slides.some((s) => s.id === 'customer-stage-data-pending-1'),
  );
  assert.ok(
    !incomplete.slides.some((s) => s.id === 'customer-project-stages-work'),
  );
  const disabled = buildCustomerReport(
    { ...input, projects: [project('work')] },
    context,
  );
  assert.ok(
    disabled.slides.some((s) => s.id === 'customer-stage-data-pending-1'),
  );
  assert.ok(
    !disabled.slides.some((s) => s.id === 'customer-project-stages-work'),
  );
  assert.ok(
    JSON.stringify(data.slides).includes('55,25%'),
    'overall project progress stays canonical',
  );
});

test('missing stage data is compacted without losing projects or any Excel stage rows', () => {
  const input = source([
    ...Array.from({ length: 9 }, (_, i) => project(`pending-${i}`)),
    project('work', { timePlanActive: true }),
  ]);
  input.tasks = [
    task('fat', { phase: 'FAT', weight: '100', progressPct: '0' }),
  ];
  const data = buildCustomerReport(input, context);
  const missing = data.slides.filter((s) =>
    s.id.startsWith('customer-stage-data-pending-'),
  );
  assert.equal(
    missing.length,
    3,
    'nine unknown-stage projects use three pages instead of nine',
  );
  assert.equal(missing.flatMap((s) => s.table!.rows).length, 9);
  assert.ok(missing.every((s) => s.table!.rows.length <= 4));
  assert.ok(
    missing.every((s) =>
      s.notes.some((note) => note.includes('tidak dianggap 0% atau selesai')),
    ),
  );
  const detailed = data.slides.filter((s) =>
    s.id.startsWith('customer-project-stages-'),
  );
  assert.equal(detailed.length, 1);
  assert.equal(detailed[0].id, 'customer-project-stages-work');
  assert.equal(
    detailed[0].table!.rows.find((row) => row[0] === 'FAT')![1],
    '0%',
    'a real recorded zero remains distinct from missing data',
  );
  const stages = data.sheets.find((sheet) => sheet.title === 'Progres tahap')!;
  assert.equal(
    stages.rows.length,
    40,
    'all four stages for every ongoing project remain available in Excel',
  );
  assert.equal(
    stages.rows.filter((row) => row[0] === 'PROJ-pending-0').length,
    4,
  );
});

test('all closure, PO and missing-date warnings are also part of exportable presentation slides', () => {
  const data = buildCustomerReport(
    source([
      project('done-open', {
        status: 'CLOSED',
        customerPoStatus: 'RECEIVED',
        actualFinish: null,
      }),
      project('missing-po-and-target', {
        customerPoNumber: null,
        customerPoDelivery: null,
        plannedFinish: null,
      }),
    ]),
    context,
  );
  assert.equal(data.warnings.length, 4);
  const notes = data.slides.filter((s) => s.id === 'customer-data-notes');
  assert.equal(notes.length, 1);
  assert.deepEqual(
    notes[0].table!.rows.map((row) => row[1]),
    data.warnings,
  );
  const clean = buildCustomerReport(source([project('clean')]), context);
  assert.equal(clean.warnings.length, 0);
  assert.ok(!clean.slides.some((s) => s.id === 'customer-data-notes'));
});

test('overdue and next milestone lists respect saved completion and customer dates', () => {
  const input = source([
    project('past', { customerPoDelivery: '2026-12-15' }),
    project('today', { customerPoDelivery: '2026-12-16' }),
    project('fallback', {
      customerPoDelivery: null,
      plannedFinish: '2026-12-14',
    }),
    project('no-target', { customerPoDelivery: null, plannedFinish: null }),
    project('done', { status: 'CLOSED', customerPoDelivery: '2026-01-01' }),
  ]);
  const base = {
    projectId: 'past',
    phase: 'FAT',
    plannedDate: '2026-12-17',
    completedAt: null,
    progressPct: '50',
    status: 'UPCOMING',
  };
  input.milestones = [
    { ...base, title: 'Upcoming FAT' },
    { ...base, title: 'Earlier FAT', plannedDate: '2026-12-10' },
    { ...base, title: 'Completed status secret', status: 'COMPLETED' },
    { ...base, title: 'Completed timestamp secret', completedAt: '2026-12-15' },
    { ...base, title: 'Done project secret', projectId: 'done' },
  ];
  const data = buildCustomerReport(input, context);
  assert.equal(data.summary.overdueProjects, 2);
  const milestones = data.sheets.find(
    (s) => s.title === 'Milestone berikutnya',
  )!;
  assert.deepEqual(
    milestones.rows.map((row) => row[3]),
    ['Earlier FAT', 'Upcoming FAT'],
  );
  assert.ok(!JSON.stringify(data).includes('secret'));
  assert.ok(
    data.warnings.some((warning) =>
      warning.includes('1 proyek berjalan belum mempunyai target'),
    ),
  );
  assert.ok(
    data.warnings.some((warning) =>
      warning.includes('1 proyek Done belum mempunyai tanggal selesai aktual'),
    ),
  );
});

test('empty scope remains explicit and large customer tables paginate without truncation', () => {
  const empty = buildCustomerReport(source([]), context);
  assert.equal(empty.summary.projects, 0);
  assert.equal(empty.summary.doneProjects, 0);
  assert.equal(empty.summary.openPo, 0);
  assert.equal(empty.audience, 'customer');
  assert.ok(empty.slides.some((slide) => slide.table?.rows.length === 0));
  const input = source(Array.from({ length: 9 }, (_, i) => project(String(i))));
  const data = buildCustomerReport(input, context);
  const poSlides = data.slides.filter((slide) =>
    slide.id.startsWith('customer-open-po-'),
  );
  assert.equal(poSlides.length, 3);
  assert.equal(poSlides.flatMap((slide) => slide.table!.rows).length, 9);
  assert.equal(
    data.sheets.find((s) => s.title === 'Progres proyek')!.rows.length,
    9,
  );
  assert.throws(
    () =>
      buildCustomerReport(
        source(
          Array.from({ length: CUSTOMER_REPORT_LIMIT + 1 }, (_, i) =>
            project(String(i)),
          ),
        ),
        context,
      ),
    CustomerReportInputError,
  );
});
