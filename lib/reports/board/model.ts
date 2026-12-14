import { buildMonthlyPo } from '../../dashboard/po-monthly.ts';
import { financePoGroups, financePoGroup } from '../../finance/po-summary.ts';
import {
  invoiceAmounts,
  invoiceStatusLabels,
  summarizeInvoiceAmounts,
} from '../../invoices/summary.ts';
import {
  countedPo,
  quotationLabels,
  quotationSummary,
} from '../../quotations/model.ts';
import type {
  BoardColumn,
  BoardMetric,
  BoardModelContext,
  BoardRecord,
  BoardReportData,
  BoardSheet,
  BoardSlide,
  BoardSource,
} from './types.ts';

export const BOARD_DATASET_LIMIT = 5000;
export class BoardReportInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BoardReportInputError';
  }
}
export function assertBoardDatasetLimit(
  name: string,
  rows: readonly unknown[],
) {
  if (rows.length > BOARD_DATASET_LIMIT)
    throw new BoardReportInputError(
      `Data ${name} melebihi ${BOARD_DATASET_LIMIT.toLocaleString('id-ID')} baris. Pilih satu project atau periode lebih sempit sebelum mengekspor.`,
    );
}
export function emptyBoardSource(): BoardSource {
  return {
    projects: [],
    invoices: [],
    payments: [],
    quotations: [],
    boqs: [],
    boqItems: [],
    materials: [],
    sites: [],
    packages: [],
    milestones: [],
    tasks: [],
    dailyTargets: [],
    actions: [],
    warehouse: [],
    orders: [],
    movements: [],
    costs: [],
    documents: [],
  };
}
/** Exact cents, including negative differences; never parse financial values as floating point. */
export function boardMoneyCents(value: string) {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value))
    throw new Error('Nilai finansial laporan tidak valid.');
  const negative = value.startsWith('-');
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  return (
    (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))) *
    (negative ? -1n : 1n)
  );
}
export function boardDecimal(value: bigint) {
  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}
export function boardRupiah(value: bigint) {
  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  return `${sign}Rp ${(absolute / 100n).toLocaleString('id-ID')}${absolute % 100n ? ',' + String(absolute % 100n).padStart(2, '0') : ''}`;
}
const s = (r: BoardRecord, k: string) => (r[k] == null ? '' : String(r[k]));
const n = (r: BoardRecord, k: string) => Number(r[k] || 0);
// Decimal(18,4) stock can exceed JavaScript's exact integer precision.
const quantityUnits = (row: BoardRecord, key: string) => {
  const value = s(row, key) || '0';
  if (!/^\d+(?:\.\d{1,4})?$/.test(value))
    throw new Error('Kuantitas laporan tidak valid.');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
};
const percent = (a: number, b: number) =>
  b ? `${((a / b) * 100).toFixed(1)}%` : 'Belum ada data';
const metric = (
  label: string,
  value: string | number,
  note: string,
  tone: BoardMetric['tone'] = 'neutral',
): BoardMetric => ({ label, value: String(value), note, tone });
const sumMoney = <T>(rows: T[], value: (r: T) => string) =>
  rows.reduce((total, r) => total + boardMoneyCents(value(r)), 0n);
const monthLabels = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];
const phaseLabels: Record<string, string> = {
  PLANNING: 'Perencanaan',
  ENGINEERING: 'Engineering',
  PROCUREMENT: 'Pengadaan',
  PRODUCTION: 'Fabrication',
  FAT: 'FAT',
  DELIVERY: 'Delivery',
  INSTALLATION: 'Site work',
  BAST: 'BAST',
  CLOSED: 'Closed',
};
const statusLabel = (status: string) =>
  ({
    ACTIVE: 'Aktif',
    ON_HOLD: 'Ditahan',
    CLOSED: 'Selesai',
    CANCELLED: 'Dibatalkan',
    ON_TRACK: 'On track',
    ATTENTION: 'Attention',
    CRITICAL: 'Critical',
  })[status] || status;
const column = (label: string, kind?: BoardColumn['kind']): BoardColumn => ({
  label,
  width: kind === 'money' ? 24 : kind === 'date' ? 16 : 28,
  ...(kind ? { kind } : {}),
});

export function buildBoardReport(
  source: BoardSource,
  context: BoardModelContext,
): BoardReportData {
  for (const [name, rows] of Object.entries(source))
    assertBoardDatasetLimit(name, rows);
  const { filter, today, generatedAt } = context;
  const allProjects = source.projects.filter((p) => !p.deletedAt);
  const selected = allProjects.find((p) => p.id === filter.projectId);
  if (filter.projectId && !selected)
    throw new BoardReportInputError(
      'Project tidak ditemukan atau sudah diarsipkan.',
    );
  const projects = allProjects.filter(
    (p) => !filter.projectId || p.id === filter.projectId,
  );
  const projectIds = new Set(projects.map((p) => p.id));
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const projectRows = (rows: BoardRecord[]) =>
    rows.filter((r) => projectIds.has(s(r, 'projectId')));
  const boqs = projectRows(source.boqs),
    boqItems = projectRows(source.boqItems),
    materials = projectRows(source.materials);
  const sites = projectRows(source.sites),
    packages = projectRows(source.packages),
    milestones = projectRows(source.milestones);
  const tasks = projectRows(source.tasks).filter((r) => !r.archivedAt),
    actions = projectRows(source.actions);
  const daily = source.dailyTargets.filter(
    (r) =>
      !r.deletedAt &&
      (projectIds.has(s(r, 'projectId')) ||
        (!filter.projectId && !r.projectId)),
  );
  const costs = projectRows(source.costs).filter((r) =>
    s(r, 'spentAt').startsWith(String(filter.year)),
  );
  const documents = projectRows(source.documents).filter((r) => !r.deletedAt);
  const warehouse = filter.projectId ? [] : source.warehouse,
    orders = filter.projectId ? [] : source.orders;
  const movements = filter.projectId
    ? projectRows(source.movements)
    : source.movements;
  const quotations = filter.projectId ? [] : source.quotations;
  // Archived-project invoices remain collectible; the company view intentionally retains them.
  const invoices = source.invoices.filter(
    (i) => !filter.projectId || i.projectId === filter.projectId,
  );
  const invoiceIds = new Set(invoices.map((i) => i.id));
  const payments = source.payments.filter((p) => invoiceIds.has(p.invoiceId));
  const invoiceDetails = invoices.map((i) => ({
    ...i,
    ...invoiceAmounts(
      {
        amount: boardMoneyCents(i.amount),
        paid: sumMoney(
          payments.filter((p) => p.invoiceId === i.id && !p.voidedAt),
          (p) => p.amount,
        ),
        dueDate: i.dueDate,
        sent: !!i.sentDate,
        voided: !!i.voidedAt,
      },
      today,
    ),
  }));
  const invoiceTotals = summarizeInvoiceAmounts(invoiceDetails);
  const confirmed = projects.filter(
    (p) =>
      !!p.customerPoNumber?.trim() &&
      ['RECEIVED', 'IN_PROGRESS', 'COMPLETED'].includes(p.customerPoStatus),
  );
  const live = projects.filter((p) => ['ACTIVE', 'ON_HOLD'].includes(p.status));
  const finance = projects.filter((p) => p.status !== 'CANCELLED');
  const eligibleForecast = finance.filter(
    (p) => confirmed.includes(p) && boardMoneyCents(p.forecastCost) > 0n,
  );
  const poValue = sumMoney(confirmed, (p) => p.poValue),
    budget = sumMoney(finance, (p) => p.budgetValue),
    actual = sumMoney(finance, (p) => p.actualCost),
    forecast = sumMoney(finance, (p) => p.forecastCost);
  const coveredPo = sumMoney(eligibleForecast, (p) => p.poValue),
    coveredForecast = sumMoney(eligibleForecast, (p) => p.forecastCost);
  const margin =
    coveredPo > 0n
      ? Number(((coveredPo - coveredForecast) * 10000n) / coveredPo) / 100
      : null;
  const monthly = buildMonthlyPo(projects, filter.year);
  const months = monthly.years.find((y) => y.year === filter.year)!.months;
  const incomingCount = months.reduce((total, m) => total + m.incomingCount, 0),
    completedCount = months.reduce((total, m) => total + m.completedCount, 0);
  const yearIncoming = sumMoney(months, (m) => m.incomingValue),
    yearCompleted = sumMoney(months, (m) => m.completedValue);
  const ongoingActions = actions.filter((a) => s(a, 'status') !== 'RESOLVED');
  const overdueActions = ongoingActions.filter(
    (a) => s(a, 'dueAt') && s(a, 'dueAt').slice(0, 10) < today,
  );
  const overdueTasks = tasks.filter(
    (t) =>
      n(t, 'progressPct') < 100 &&
      s(t, 'plannedFinish') &&
      s(t, 'plannedFinish') < today,
  );
  const unfinishedDaily = daily.filter(
    (t) => !['DONE', 'CANCELLED'].includes(s(t, 'status')),
  );
  const overdueDaily = unfinishedDaily.filter(
    (t) => s(t, 'scheduledDate') < today,
  );
  const todayDaily = daily.filter(
    (t) => s(t, 'scheduledDate') === today && s(t, 'status') !== 'CANCELLED',
  );
  const yearDaily = daily.filter(
    (t) =>
      s(t, 'scheduledDate').startsWith(String(filter.year)) &&
      s(t, 'status') !== 'CANCELLED',
  );
  const currentMaterials = materials.filter(
    (m) =>
      !!m.isActive && projectMap.get(s(m, 'projectId'))?.status !== 'CANCELLED',
  );
  const measurable = currentMaterials.filter((m) => n(m, 'requiredQty') > 0);
  const readiness = measurable.length
    ? (measurable.reduce(
        (total, m) =>
          total +
          Math.min(1, Math.max(0, n(m, 'receivedQty') / n(m, 'requiredQty'))),
        0,
      ) /
        measurable.length) *
      100
    : null;
  const materialShort = currentMaterials.filter(
    (m) => quantityUnits(m, 'receivedQty') < quantityUnits(m, 'requiredQty'),
  );
  const lateMaterials = materialShort.filter(
    (m) => s(m, 'estimatedArrival') && s(m, 'estimatedArrival') < today,
  );
  const lowStock = warehouse.filter(
    (w) => quantityUnits(w, 'quantity') <= quantityUnits(w, 'minQty'),
  );
  const openOrders = orders.filter((o) =>
    ['DRAFT', 'ORDERED', 'PARTIAL'].includes(s(o, 'status')),
  );
  const lateOrders = openOrders.filter(
    (o) =>
      s(o, 'status') !== 'DRAFT' &&
      s(o, 'expectedArrival') &&
      s(o, 'expectedArrival') < today,
  );
  const incompleteDates = confirmed.filter(
    (p) =>
      !p.customerPoDate ||
      (p.customerPoStatus === 'COMPLETED' && !p.customerPoCompletedDate),
  );
  const missingBudget = finance.filter(
    (p) => boardMoneyCents(p.budgetValue) === 0n,
  );
  const missingForecast = finance.filter(
    (p) => boardMoneyCents(p.forecastCost) === 0n,
  );
  const missingManager = live.filter((p) => !p.manager.trim());
  const missingPlan = live.filter((p) => !p.plannedFinish);
  const missingPo = projects.filter((p) => !p.customerPoNumber?.trim());
  const unownedActions = ongoingActions.filter((a) => !s(a, 'assignee'));
  const warnings: string[] = [];
  if (context.demoMode)
    warnings.push('DEMO — tidak ada data operasional nyata.');
  if (missingBudget.length)
    warnings.push(
      `${missingBudget.length} project non-cancelled belum memiliki budget lebih dari nol; nilai nol perlu dikonfirmasi.`,
    );
  if (missingForecast.length)
    warnings.push(
      `${missingForecast.length} project non-cancelled belum memiliki forecast lebih dari nol; margin belum mewakili seluruh portofolio.`,
    );
  if (monthly.missingIncoming || monthly.missingCompleted)
    warnings.push(
      `Grafik bulanan mengecualikan tanggal kosong: ${monthly.missingIncoming} tanggal masuk dan ${monthly.missingCompleted} tanggal selesai PO.`,
    );
  if (missingManager.length)
    warnings.push(
      `${missingManager.length} project aktif/on hold belum memiliki Project Manager.`,
    );
  if (invoices.some((i) => i.projectDeletedAt))
    warnings.push(
      'Piutang perusahaan termasuk invoice historis dari project yang diarsipkan.',
    );
  if (filter.projectId)
    warnings.push(
      'Scope satu project: stock gudang, order pengisian gudang, dan pipeline SPH perusahaan tidak ditampilkan.',
    );
  const scopeLabel = selected
    ? `${selected.code} — ${selected.name}`
    : 'Seluruh portofolio perusahaan';
  const snapshotNote = `Snapshot status dan keuangan per ${today}; bukan posisi historis akhir ${filter.year}.`;
  const yearNote = `Tahun ${filter.year} hanya berlaku pada aktivitas bertanggal, grafik PO, dan ledger biaya.`;
  const slide = (
    id: string,
    section: string,
    title: string,
    takeaway: string,
    variant: BoardSlide['variant'] = 'metrics',
  ): BoardSlide => ({
    id,
    section,
    kicker: section.toUpperCase(),
    title,
    takeaway,
    variant,
    metrics: [],
    notes: [snapshotNote],
  });
  const slides: BoardSlide[] = [];
  // Each register is complete and carries the same stable reference on its
  // companion value pages. Dense business identities remain readable without
  // reducing a full portfolio to a small, truncated ranking.
  const register = ({
    id,
    section,
    title,
    description,
    empty,
    columns,
    columnWeights,
    rows,
    notes = [],
  }: {
    id: string;
    section: string;
    title: string;
    description: string;
    empty: string;
    columns: string[];
    columnWeights: number[];
    rows: string[][];
    notes?: string[];
  }) => {
    assertBoardDatasetLimit(title, rows);
    const pageCount = Math.max(1, Math.ceil(rows.length / 4));
    for (let page = 0; page < pageCount; page++) {
      const first = page * 4;
      const detail = slide(
        `${id}-${page + 1}`,
        section,
        `${title} • ${page + 1}/${pageCount}`,
        rows.length
          ? `${description} Baris ${first + 1}–${Math.min(first + 4, rows.length)} dari ${rows.length}.`
          : empty,
        'table',
      );
      detail.table = {
        columns,
        columnWeights,
        rows: rows.slice(first, first + 4),
      };
      detail.notes.push(...notes);
      slides.push(detail);
    }
  };
  const displayDate = (value: string | null) => value || '—';
  const poStatus = (p: {
    customerPoNumber: string | null;
    customerPoStatus: string;
    poValue: string;
  }) =>
    financePoGroups.find((group) => group.key === financePoGroup(p))?.label ||
    'Belum tercatat';
  const poIdentity = (p: { customerPoNumber: string | null; code: string }) =>
    `${p.customerPoNumber?.trim() || 'Belum ada nomor PO'}\n${p.code}`;

  const cover = slide(
    'cover',
    'Board of Directors',
    'Laporan Kinerja & Kendali Proyek',
    scopeLabel,
    'cover',
  );
  cover.metrics = [
    metric(
      'Periode aktivitas',
      String(filter.year),
      'Status portofolio tetap snapshot terkini',
    ),
    metric(
      'Project tercatat',
      projects.length,
      'Tidak termasuk project diarsipkan',
    ),
    metric('PO customer terkonfirmasi', confirmed.length, boardRupiah(poValue)),
    metric(
      'Tanggal laporan',
      today,
      context.demoMode ? 'DEMO • read-only' : 'Snapshot data tersimpan',
    ),
  ];
  cover.notes.push(
    yearNote,
    'Sumber: Project Control • PT. Arsko Sukses Bersama. Nilai rupiah ditampilkan penuh; chart nilai memakai Rp juta.',
    'Materi internal BOD. Angka belum diverifikasi sebagai laporan keuangan audit.',
  );
  slides.push(cover);

  const executive = slide(
    'executive-summary',
    'Executive summary',
    'Posisi perusahaan dalam satu pandangan',
    `${live.length} project aktif/on hold; ${ongoingActions.length} tindakan terbuka dan ${overdueTasks.length} pekerjaan Time Plan terlambat.`,
  );
  executive.metrics = [
    metric(
      'Project berjalan',
      live.length,
      `${projects.filter((p) => p.status === 'CLOSED').length} project selesai`,
    ),
    metric(
      'Nilai PO terkonfirmasi',
      boardRupiah(poValue),
      `${confirmed.length} PO berstatus Open / In Progress / Closed`,
    ),
    metric(
      'Piutang outstanding',
      boardRupiah(boardMoneyCents(invoiceTotals.totals.balance)),
      'Invoice terkirim dan non-void',
    ),
    metric(
      'Tindakan terbuka',
      ongoingActions.length,
      `${overdueActions.length} melewati jatuh tempo`,
      ongoingActions.length ? 'warning' : 'positive',
    ),
  ];
  executive.table = {
    columns: ['Fokus pimpinan', 'Kondisi', 'Arah tindak lanjut'],
    rows: [
      [
        'Pelaksanaan',
        `${live.filter((p) => p.health === 'CRITICAL').length} project critical`,
        'Konfirmasi recovery plan bersama PM',
      ],
      [
        'Cash collection',
        `${invoiceTotals.counts.OVERDUE} invoice lewat jatuh tempo`,
        'Prioritaskan follow-up invoice tertua',
      ],
      [
        'Disiplin biaya',
        `${missingBudget.length} budget / ${missingForecast.length} forecast bernilai nol`,
        'Lengkapi baseline dan estimasi biaya akhir',
      ],
    ],
  };
  executive.notes.push(
    'Arah tindak lanjut merupakan usulan untuk pembahasan BOD, bukan keputusan yang telah disetujui.',
  );
  slides.push(executive);

  const health = slide(
    'portfolio-health',
    'Portfolio',
    'Kesehatan dan status project',
    'Health hanya dihitung untuk project aktif/on hold; project selesai dan dibatalkan ditampilkan terpisah.',
    'chart',
  );
  health.metrics = [
    metric(
      'On track',
      live.filter((p) => p.health === 'ON_TRACK').length,
      'Aktif / on hold',
      'positive',
    ),
    metric(
      'Attention',
      live.filter((p) => p.health === 'ATTENTION').length,
      'Perlu tindak lanjut',
      'warning',
    ),
    metric(
      'Critical',
      live.filter((p) => p.health === 'CRITICAL').length,
      'Prioritas pemulihan',
      'critical',
    ),
    metric(
      'Project selesai',
      projects.filter((p) => p.status === 'CLOSED').length,
      `${projects.filter((p) => p.status === 'CANCELLED').length} dibatalkan`,
    ),
  ];
  health.chart = {
    kind: 'bar',
    title: 'Komposisi status project saat ini',
    unit: 'project',
    labels: ['Aktif', 'On hold', 'Selesai', 'Dibatalkan'],
    series: [
      {
        name: 'Project',
        values: ['ACTIVE', 'ON_HOLD', 'CLOSED', 'CANCELLED'].map(
          (status) => projects.filter((p) => p.status === status).length,
        ),
        color: '#0D7377',
      },
    ],
  };
  slides.push(health);

  const po = slide(
    'customer-po-status',
    'Customer PO',
    'Nilai PO menurut status komersial',
    'Open, In Progress, dan Closed mengikuti status PO customer; Closed bukan berarti invoice sudah lunas.',
    'table',
  );
  po.metrics = [
    metric('PO terkonfirmasi', confirmed.length, boardRupiah(poValue)),
    metric(
      'Project belum bernomor PO',
      missingPo.length,
      'Nilainya tidak dihitung sebagai PO terkonfirmasi',
      missingPo.length ? 'warning' : 'neutral',
    ),
  ];
  po.table = {
    columns: ['Status PO', 'Jumlah project / PO', 'Nilai sebelum PPN'],
    rows: financePoGroups.map((g) => {
      const rows = projects.filter((p) => financePoGroup(p) === g.key);
      return [
        g.label,
        String(rows.length),
        boardRupiah(sumMoney(rows, (p) => p.poValue)),
      ];
    }),
  };
  po.notes.push(
    'Satu project terhubung ke satu PO. Nilai PO sebelum PPN; Draft, Cancelled, dan tanpa nomor PO dipisahkan dari total terkonfirmasi.',
  );
  slides.push(po);
  register({
    id: 'customer-po-register',
    section: 'Customer PO • daftar rinci',
    title: 'Daftar PO Customer',
    description:
      'Daftar seluruh project dalam cakupan, termasuk PO yang belum dilengkapi.',
    empty: 'Belum ada project atau PO Customer dalam cakupan laporan ini.',
    columns: [
      'PO / project',
      'Nama project / customer',
      'Status PO',
      'Masuk / selesai',
      'Target delivery',
    ],
    columnWeights: [1.5, 3.5, 1.3, 1.9, 1.4],
    rows: projects.map((p) => [
      poIdentity(p),
      `${p.name}\n${p.clientName || 'Customer belum diisi'}`,
      `${poStatus(p)}\nProject: ${statusLabel(p.status)}`,
      `Masuk: ${displayDate(p.customerPoDate)}\nSelesai: ${displayDate(p.customerPoCompletedDate)}`,
      displayDate(p.customerPoDelivery),
    ]),
    notes: [
      'PO terkonfirmasi hanya yang memiliki nomor dan berstatus Open, In Progress, atau Closed. Tanpa nomor, Draft, dan Cancelled tetap ditampilkan untuk kelengkapan register.',
    ],
  });
  register({
    id: 'customer-po-values',
    section: 'Customer PO • nilai rinci',
    title: 'Nilai PO Customer',
    description:
      'Nilai nominal setiap project/PO menggunakan PPN yang tersimpan.',
    empty:
      'Belum ada nilai project atau PO Customer dalam cakupan laporan ini.',
    columns: [
      'PO / project',
      'Nama project',
      'Nilai sebelum PPN',
      'PPN',
      'Total termasuk PPN',
    ],
    columnWeights: [1.5, 2.7, 1.9, 1.8, 2.0],
    rows: projects.map((p) => [
      poIdentity(p),
      `${p.name}\n${confirmed.includes(p) ? 'PO terkonfirmasi' : 'Belum terkonfirmasi'}`,
      boardRupiah(boardMoneyCents(p.poValue)),
      boardRupiah(boardMoneyCents(p.customerPoTax)),
      boardRupiah(
        boardMoneyCents(p.poValue) + boardMoneyCents(p.customerPoTax),
      ),
    ]),
    notes: [
      'Total termasuk PPN = nilai sebelum PPN + nominal PPN tersimpan; laporan tidak mengasumsikan tarif pajak. Nilai project yang belum terkonfirmasi bukan tambahan pada total PO terkonfirmasi.',
    ],
  });

  const poCount = slide(
    'monthly-po-count',
    'Customer PO',
    `PO masuk dan selesai per bulan • ${filter.year}`,
    `${incomingCount} PO masuk dan ${completedCount} PO selesai berdasarkan tanggal yang tercatat.`,
    'chart',
  );
  poCount.metrics = [
    metric('PO masuk tahun ini', incomingCount, `Tanggal PO ${filter.year}`),
    metric(
      'PO selesai tahun ini',
      completedCount,
      `Tanggal penyelesaian ${filter.year}`,
    ),
    metric(
      'Tanggal belum lengkap',
      incompleteDates.length,
      'PO terkonfirmasi, seluruh periode',
      incompleteDates.length ? 'warning' : 'neutral',
    ),
  ];
  poCount.chart = {
    kind: 'bar',
    title: 'Volume PO customer',
    unit: 'PO',
    labels: monthLabels,
    series: [
      {
        name: 'PO masuk',
        values: months.map((m) => m.incomingCount),
        color: '#0D7377',
      },
      {
        name: 'PO selesai',
        values: months.map((m) => m.completedCount),
        color: '#E9A23B',
      },
    ],
  };
  poCount.notes = [
    yearNote,
    'Hanya PO bernomor dan berstatus RECEIVED, IN_PROGRESS, atau COMPLETED saat laporan dibuat.',
    'PO selesai dihitung jika status saat ini COMPLETED dan memiliki tanggal selesai. Pembukaan kembali/perubahan status dapat mengubah rekap; ini bukan histori transisi status.',
    `${monthly.missingIncoming} tanggal masuk dan ${monthly.missingCompleted} tanggal selesai kosong; tidak dialokasikan ke bulan.`,
  ];
  slides.push(poCount);

  const poAmount = slide(
    'monthly-po-value',
    'Customer PO',
    `Nilai PO masuk dan selesai • ${filter.year}`,
    'Nilai penuh tersedia pada KPI dan workbook; skala chart Rp juta untuk menjaga keterbacaan.',
    'chart',
  );
  poAmount.metrics = [
    metric(
      'Nilai PO masuk',
      boardRupiah(yearIncoming),
      'Sebelum PPN, berdasarkan tanggal PO',
    ),
    metric(
      'Nilai PO selesai',
      boardRupiah(yearCompleted),
      'Sebelum PPN, berdasarkan tanggal selesai',
    ),
  ];
  poAmount.chart = {
    kind: 'bar',
    title: 'Nilai PO customer per bulan',
    unit: 'Rp juta',
    labels: monthLabels,
    series: [
      {
        name: 'Masuk',
        values: months.map(
          (m) => Number(boardMoneyCents(m.incomingValue)) / 100_000_000,
        ),
        color: '#0D7377',
      },
      {
        name: 'Selesai',
        values: months.map(
          (m) => Number(boardMoneyCents(m.completedValue)) / 100_000_000,
        ),
        color: '#E9A23B',
      },
    ],
  };
  poAmount.notes = [
    ...poCount.notes,
    'Nilai grafik dibulatkan untuk visualisasi; total dan workbook dihitung dengan satuan sen secara tepat.',
  ];
  slides.push(poAmount);

  const financial = slide(
    'financial-position',
    'Finance',
    'Budget, biaya dan kualitas forecast',
    'Total biaya mencakup seluruh project non-cancelled dalam scope; margin memakai subset PO dengan forecast lebih dari nol.',
  );
  financial.metrics = [
    metric(
      'Budget',
      boardRupiah(budget),
      `${missingBudget.length} project masih nol`,
    ),
    metric(
      'Actual cost',
      boardRupiah(actual),
      'Snapshot biaya kumulatif project',
    ),
    metric(
      'Forecast cost',
      boardRupiah(forecast),
      `${missingForecast.length} project masih nol`,
    ),
    metric(
      'Forecast gross margin',
      margin === null ? 'Belum lengkap' : `${margin.toFixed(2)}%`,
      `Cakupan ${eligibleForecast.length} dari ${confirmed.filter((p) => p.status !== 'CANCELLED').length} PO non-cancelled`,
      margin !== null && margin < 0 ? 'critical' : 'neutral',
    ),
  ];
  financial.table = {
    columns: ['Basis perhitungan', 'Nilai / cakupan'],
    rows: [
      [
        'PO terkonfirmasi pada project non-cancelled',
        boardRupiah(
          sumMoney(
            confirmed.filter((p) => p.status !== 'CANCELLED'),
            (p) => p.poValue,
          ),
        ),
      ],
      ['PO dengan forecast > 0 (denominator margin)', boardRupiah(coveredPo)],
      ['Forecast pada subset yang sama', boardRupiah(coveredForecast)],
      [
        `Biaya ledger non-void tahun ${filter.year}`,
        boardRupiah(
          sumMoney(
            costs.filter((c) => !c.voidedAt),
            (c) => s(c, 'amount'),
          ),
        ),
      ],
    ],
  };
  financial.notes.push(
    'Budget, actual, dan forecast tidak dibatasi tahun aktivitas. Biaya ledger tahunan bukan total actual kumulatif dan tidak ditambahkan lagi ke actual.',
    'GM = (PO eligible − forecast eligible) / PO eligible. Forecast nol dianggap belum lengkap; tidak diasumsikan menghasilkan margin 100%.',
  );
  slides.push(financial);

  const invoicing = slide(
    'invoice-collection',
    'Invoice',
    'Tagihan dan realisasi pembayaran',
    `${invoiceTotals.counts.OVERDUE} invoice melewati jatuh tempo; fokus collection pada invoice terkirim dengan saldo tersisa.`,
  );
  invoicing.metrics = [
    metric(
      'Total ditagihkan',
      boardRupiah(boardMoneyCents(invoiceTotals.totals.billed)),
      'Invoice terkirim, non-void',
    ),
    metric(
      'Pembayaran',
      boardRupiah(boardMoneyCents(invoiceTotals.totals.paid)),
      'Pembayaran non-void pada invoice tersebut',
      'positive',
    ),
    metric(
      'Outstanding',
      boardRupiah(boardMoneyCents(invoiceTotals.totals.balance)),
      'Total ditagihkan dikurangi pembayaran',
    ),
    metric(
      'Overdue',
      boardRupiah(boardMoneyCents(invoiceTotals.totals.overdue)),
      `${invoiceTotals.counts.OVERDUE} invoice`,
      invoiceTotals.counts.OVERDUE ? 'critical' : 'neutral',
    ),
  ];
  invoicing.table = {
    columns: ['Status invoice', 'Jumlah'],
    rows: Object.entries(invoiceStatusLabels).map(([key, label]) => [
      label,
      String(invoiceTotals.counts[key as keyof typeof invoiceStatusLabels]),
    ]),
  };
  invoicing.notes.push(
    'Snapshot seluruh periode. Draft/void dikecualikan dari nilai ditagihkan, pembayaran, outstanding dan overdue. Pembayaran void dikecualikan.',
    filter.projectId
      ? 'Hanya invoice yang terhubung ke project terpilih.'
      : 'Mencakup invoice historis pada project diarsipkan; pengarsipan atau pembukaan kembali project tidak menghapus piutang.',
  );
  slides.push(invoicing);
  const invoiceNotes = [
    'Daftar mencakup invoice tersimpan, termasuk Draft dan Dibatalkan. Keduanya tidak dihitung dalam total ditagihkan/outstanding. Pembayaran yang dibatalkan tidak dihitung.',
    filter.projectId
      ? 'Hanya invoice yang terhubung ke project terpilih.'
      : 'Invoice historis dari project diarsipkan tetap ditampilkan dan ditandai; saldo tertagih tidak hilang karena pengarsipan project.',
  ];
  const invoiceIdentity = (i: (typeof invoiceDetails)[number]) =>
    `${i.number}\nPO: ${i.customerPoNumber || 'Belum diisi'}\n${i.projectCode}`;
  register({
    id: 'invoice-register',
    section: 'Invoice • daftar rinci',
    title: 'Daftar Invoice',
    description:
      'Nomor tagihan, identitas project/customer, jadwal, dan status pembayaran.',
    empty: 'Belum ada invoice tercatat dalam cakupan laporan ini.',
    columns: [
      'Invoice / PO',
      'Nama project / customer',
      'Terbit / kirim',
      'Jatuh tempo',
      'Status',
    ],
    columnWeights: [1.6, 3.5, 1.8, 1.4, 1.5],
    rows: invoiceDetails.map((i) => [
      invoiceIdentity(i),
      `${i.projectName}${i.projectDeletedAt ? '\nProject diarsipkan' : ''}\n${i.clientName || projectMap.get(i.projectId)?.clientName || 'Customer belum diisi'}`,
      `Terbit: ${i.issueDate}\nKirim: ${displayDate(i.sentDate)}`,
      i.dueDate,
      invoiceStatusLabels[i.status],
    ]),
    notes: invoiceNotes,
  });
  register({
    id: 'invoice-values',
    section: 'Invoice • pembayaran rinci',
    title: 'Nilai dan pembayaran Invoice',
    description:
      'Nilai setiap invoice, pembayaran sah yang tercatat, dan sisa tagihannya.',
    empty: 'Belum ada nilai invoice dalam cakupan laporan ini.',
    columns: [
      'Invoice / PO',
      'Nama project / tagihan',
      'Nilai invoice',
      'Pembayaran',
      'Sisa tagihan',
    ],
    columnWeights: [1.7, 3.6, 1.8, 1.8, 1.8],
    rows: invoiceDetails.map((i) => [
      invoiceIdentity(i),
      `${i.projectName}\n${i.description || 'Tanpa deskripsi tagihan'}\n${invoiceStatusLabels[i.status]}`,
      boardRupiah(i.amount),
      boardRupiah(i.paid),
      boardRupiah(i.balance),
    ]),
    notes: invoiceNotes,
  });

  const execution = slide(
    'project-execution',
    'Execution',
    'Kendali Fabrication → FAT → Delivery → Site work',
    'Setiap tahap diringkas berdasarkan record pekerjaan; kuantitas dengan satuan berbeda tidak dijumlahkan.',
    'table',
  );
  const executionPhases = [
    'PRODUCTION',
    'FAT',
    'DELIVERY',
    'INSTALLATION',
    'BAST',
  ];
  execution.metrics = [
    metric('Site', sites.length, 'Site terdaftar'),
    metric('Paket pekerjaan', packages.length, 'Batch / paket terdaftar'),
    metric(
      'Milestone terlambat',
      milestones.filter(
        (m) =>
          !m.completedAt &&
          s(m, 'status') !== 'COMPLETED' &&
          s(m, 'plannedDate') < today,
      ).length,
      'Belum selesai dan lewat tanggal rencana',
      'warning',
    ),
  ];
  execution.table = {
    columns: ['Tahap', 'Record', 'Selesai', 'Terlambat', 'Isu terbuka'],
    rows: executionPhases.map((phase) => {
      const rows = milestones.filter((m) => s(m, 'phase') === phase);
      const ids = new Set(rows.map((r) => s(r, 'id')));
      return [
        phaseLabels[phase],
        String(rows.length),
        String(
          rows.filter((r) => r.completedAt || s(r, 'status') === 'COMPLETED')
            .length,
        ),
        String(
          rows.filter(
            (r) =>
              !r.completedAt &&
              s(r, 'status') !== 'COMPLETED' &&
              s(r, 'plannedDate') < today,
          ).length,
        ),
        String(
          ongoingActions.filter((a) => ids.has(s(a, 'milestoneId'))).length,
        ),
      ];
    }),
  };
  execution.notes.push(
    'Record milestone dapat berupa gate maupun batch pekerjaan. Angka ini bukan jumlah barang dan bukan bukti persentase penerimaan.',
    `${ongoingActions.filter((a) => !a.milestoneId).length} isu umum project tidak terikat milestone, tetap termasuk dalam total Action Center. Semua tahap tersedia di workbook.`,
  );
  slides.push(execution);

  const supply = slide(
    'material-supply',
    'Supply chain',
    'Kesiapan material dan pengisian gudang',
    filter.projectId
      ? 'Kebutuhan dan penerimaan material project terpilih.'
      : 'Pisahkan kesiapan material project dari posisi persediaan gudang perusahaan.',
  );
  supply.metrics = [
    metric(
      'Kesiapan material',
      readiness === null ? 'Belum ada data' : `${readiness.toFixed(1)}%`,
      `Rata-rata rasio received/required per ${measurable.length} item aktif`,
    ),
    metric(
      'Item belum lengkap',
      materialShort.length,
      `${lateMaterials.length} ETA terlambat`,
      materialShort.length ? 'warning' : 'neutral',
    ),
    metric(
      'Stock ≤ minimum',
      filter.projectId ? 'Di luar scope' : lowStock.length,
      filter.projectId
        ? 'Gudang adalah scope perusahaan'
        : `${warehouse.length} item gudang`,
      !filter.projectId && lowStock.length ? 'warning' : 'neutral',
    ),
    metric(
      'Order gudang terbuka',
      filter.projectId ? 'Di luar scope' : openOrders.length,
      filter.projectId
        ? 'Tidak dialokasikan per project'
        : `${lateOrders.length} ETA terlambat`,
    ),
  ];
  supply.table = {
    columns: ['Kontrol', 'Kondisi'],
    rows: [
      [
        'BoQ approved',
        `${boqs.filter((b) => s(b, 'status') === 'APPROVED').length} revisi`,
      ],
      [
        'HPP baseline approved',
        boardRupiah(
          sumMoney(
            boqItems.filter((i) => s(i, 'boqStatus') === 'APPROVED'),
            (i) => s(i, 'lineTotal'),
          ),
        ),
      ],
      ['Material aktif', String(currentMaterials.length)],
      [
        'Item material tanpa requirement positif',
        String(currentMaterials.length - measurable.length),
      ],
    ],
  };
  supply.notes.push(
    'Rasio penerimaan per item dibatasi 0–100%, lalu dirata-rata tanpa mencampur satuan. Tidak mengukur nilai HPP maupun jumlah unit keseluruhan.',
    'Pembuatan/persetujuan BoQ tidak mengurangi stok. Saldo berkurang setelah konfirmasi pengambilan gudang.',
    filter.projectId
      ? 'Gudang dan order gudang global sengaja tidak masuk total project ini.'
      : 'Order terbuka = DRAFT / ORDERED / PARTIAL; ETA terlambat dihitung pada ORDERED/PARTIAL.',
  );
  slides.push(supply);

  const quotation = slide(
    'quotation-pipeline',
    'Commercial pipeline',
    'SPH dan konversi menjadi customer PO',
    filter.projectId
      ? 'Pipeline SPH perusahaan ditampilkan pada laporan seluruh portofolio.'
      : 'Satu SPH dapat menghasilkan beberapa PO; konversi dihitung dari PO terkonfirmasi dan project belum diarsipkan.',
    'table',
  );
  const quoteRows = quotations.map((q) => ({
    ...q,
    summary: quotationSummary(q),
  }));
  const pipeline = quoteRows.filter((q) =>
    ['SENT', 'NEGOTIATION', 'PARTIAL'].includes(q.summary.status),
  );
  quotation.metrics = filter.projectId
    ? [
        metric(
          'Cakupan SPH',
          'Di luar scope',
          'Pilih seluruh portofolio untuk pipeline perusahaan',
        ),
      ]
    : [
        metric(
          'SPH tercatat',
          quotations.length,
          'Semua status, snapshot terkini',
        ),
        metric(
          'Pipeline aktif',
          pipeline.length,
          boardRupiah(sumMoney(pipeline, (q) => q.value)),
        ),
        metric(
          'SPH sudah menghasilkan PO',
          quoteRows.filter((q) => q.summary.count > 0).length,
          'Jumlah SPH, bukan jumlah PO',
        ),
        metric(
          'Follow-up lewat waktu',
          pipeline.filter((q) => q.followUpDate && q.followUpDate < today)
            .length,
          'Tanggal follow-up sebelum hari ini',
          'warning',
        ),
      ];
  quotation.table = {
    columns: ['Status SPH', 'Jumlah', 'Nilai SPH'],
    rows: Object.entries(quotationLabels).map(([key, label]) => {
      const rows = quoteRows.filter((q) => q.summary.status === key);
      return [
        label,
        String(rows.length),
        boardRupiah(sumMoney(rows, (q) => q.value)),
      ];
    }),
  };
  quotation.notes.push(
    'Nilai SPH bukan tambahan pada revenue/PO dan tidak boleh dijumlahkan dengan nilai PO. PARTIAL dapat mencakup beberapa PO; WON mengikuti status penyelesaian konversi yang disimpan.',
    'Nilai pipeline menampilkan nilai nominal SPH, bukan probabilitas pendapatan dan bukan sisa nilai yang belum dikonversi.',
  );
  slides.push(quotation);
  const quotationEmpty = filter.projectId
    ? 'Daftar SPH perusahaan berada di luar cakupan satu project. Pilih Semua project untuk melihat daftar SPH dan relasinya ke PO.'
    : 'Belum ada SPH tercatat dalam cakupan laporan ini.';
  const quotationNotes = [
    'Nilai SPH dan nilai PO adalah dua tahap komersial yang berbeda dan tidak dijumlahkan sebagai pendapatan. Konversi hanya menghitung PO bernomor, berstatus Open/In Progress/Closed, pada project yang belum diarsipkan.',
    'Seluruh SPH tampil menurut data tersimpan saat ini; filter tahun tidak membatasi register snapshot ini.',
  ];
  register({
    id: 'quotation-register',
    section: 'SPH • daftar rinci',
    title: 'Daftar SPH',
    description:
      'Identitas penawaran, customer, pengiriman, dan penanggung jawab.',
    empty: quotationEmpty,
    columns: [
      'Nomor SPH',
      'Penawaran / customer',
      'Status SPH',
      'Terbit / kirim',
      'PIC',
    ],
    columnWeights: [1.5, 3.5, 1.9, 1.9, 1.3],
    rows: quoteRows.map((q) => [
      q.number,
      `${q.title}\n${q.clientName}`,
      `${quotationLabels[q.summary.status] || q.summary.status}${q.summary.status !== q.status ? `\nTersimpan: ${quotationLabels[q.status] || q.status}` : ''}`,
      `Terbit: ${q.issuedDate}\nKirim: ${displayDate(q.sentDate)}`,
      q.pic || 'PIC belum diisi',
    ]),
    notes: quotationNotes,
  });
  register({
    id: 'quotation-values',
    section: 'SPH • konversi dan follow-up',
    title: 'Nilai dan follow-up SPH',
    description:
      'Nilai penawaran, hasil konversi ke PO, serta tanggal tindak lanjut.',
    empty: quotationEmpty,
    columns: [
      'Nomor SPH',
      'Penawaran',
      'Nilai SPH',
      'PO terkonfirmasi',
      'Follow-up / berlaku',
    ],
    columnWeights: [1.5, 3.3, 1.8, 1.9, 2],
    rows: quoteRows.map((q) => [
      q.number,
      q.title,
      boardRupiah(boardMoneyCents(q.value)),
      `${q.summary.count} PO\n${boardRupiah(q.summary.total)}`,
      `Follow-up: ${displayDate(q.followUpDate)}\nBerlaku: ${displayDate(q.validUntil)}${q.followUpDate && q.followUpDate < today && ['SENT', 'NEGOTIATION', 'PARTIAL'].includes(q.summary.status) ? '\nFollow-up lewat waktu' : ''}`,
    ]),
    notes: quotationNotes,
  });
  register({
    id: 'quotation-po-links',
    section: 'SPH • relasi PO rinci',
    title: 'Relasi SPH ke PO',
    description:
      'Satu baris untuk setiap relasi SPH ke project/PO; satu SPH dapat memiliki beberapa PO.',
    empty: filter.projectId
      ? quotationEmpty
      : 'Belum ada relasi SPH ke project/PO yang tercatat.',
    columns: [
      'Nomor SPH',
      'PO / project',
      'Nama project',
      'Status / konversi',
      'Nilai PO',
    ],
    columnWeights: [1.5, 1.8, 3.3, 2, 1.8],
    rows: quotations.flatMap((q) =>
      q.projects.map((p) => [
        q.number,
        poIdentity(p),
        `${p.name || projectMap.get(p.id)?.name || 'Nama project belum tersedia'}${p.deletedAt ? '\nProject diarsipkan' : ''}`,
        `${poStatus(p)}\n${countedPo(p) ? 'Dihitung dalam konversi' : 'Tidak dihitung dalam konversi'}`,
        boardRupiah(boardMoneyCents(p.poValue)),
      ]),
    ),
    notes: [
      ...quotationNotes,
      'Relasi Draft, Cancelled, tanpa nomor, atau project diarsipkan tetap diperlihatkan agar dapat ditelusuri, tetapi tidak masuk jumlah/nilai PO terkonfirmasi pada SPH.',
    ],
  });

  const team = slide(
    'team-delivery',
    'Team & Time Plan',
    'Target harian dan pekerjaan yang memerlukan dorongan',
    `${todayDaily.length} target hari ini; ${overdueDaily.length} target terdahulu belum selesai.`,
  );
  team.metrics = [
    metric(
      'Target hari ini',
      todayDaily.length,
      `${todayDaily.filter((t) => s(t, 'status') === 'DONE').length} selesai`,
    ),
    metric(
      'Target tertunda',
      overdueDaily.length,
      'Belum DONE / CANCELLED sebelum hari ini',
      overdueDaily.length ? 'warning' : 'neutral',
    ),
    metric(
      'Time Plan terlambat',
      overdueTasks.length,
      `${tasks.length} pekerjaan tidak diarsipkan`,
      overdueTasks.length ? 'critical' : 'neutral',
    ),
    metric(
      `Capaian target ${filter.year}`,
      percent(
        yearDaily.filter((t) => s(t, 'status') === 'DONE').length,
        yearDaily.length,
      ),
      `${yearDaily.filter((t) => s(t, 'status') === 'DONE').length} dari ${yearDaily.length} target terjadwal`,
    ),
  ];
  const prioritizedTasks = [...overdueTasks].sort((a, b) =>
    s(a, 'plannedFinish').localeCompare(s(b, 'plannedFinish')),
  );
  team.table = {
    columns: ['Pekerjaan tertunda • prioritas 6', 'PIC', 'Target selesai'],
    rows: prioritizedTasks
      .slice(0, 6)
      .map((t) => [
        `${projectMap.get(s(t, 'projectId'))?.code || ''} • ${s(t, 'title')}`,
        s(t, 'responsible') || 'Belum ditetapkan',
        s(t, 'plannedFinish'),
      ]),
  };
  team.notes.push(
    'Capaian tahunan = jumlah target berstatus DONE / target terjadwal tahun terpilih (selain CANCELLED). Tidak menjumlahkan kuantitas dengan satuan berbeda.',
    filter.projectId
      ? 'Hanya target terkait project terpilih.'
      : 'Termasuk target umum perusahaan tanpa project. Semua target dan pekerjaan tersedia pada workbook.',
  );
  slides.push(team);

  const risks = slide(
    'risks-decisions',
    'Risks & decisions',
    'Agenda keputusan dan tindak lanjut BOD',
    'Daftar prioritas berikut adalah usulan pembahasan; PIC mengikuti data yang tersimpan.',
    'decisions',
  );
  const priorityScore: Record<string, number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
  };
  const riskActions = [...ongoingActions].sort(
    (a, b) =>
      (priorityScore[s(a, 'priority')] ?? 4) -
        (priorityScore[s(b, 'priority')] ?? 4) ||
      (s(a, 'dueAt') || '9999').localeCompare(s(b, 'dueAt') || '9999'),
  );
  risks.metrics = [
    metric(
      'Isu terbuka',
      ongoingActions.length,
      `${overdueActions.length} overdue`,
    ),
    metric(
      'Isu critical / high',
      ongoingActions.filter((a) =>
        ['CRITICAL', 'HIGH'].includes(s(a, 'priority')),
      ).length,
      'Belum RESOLVED',
      'critical',
    ),
    metric(
      'Belum ada PIC',
      unownedActions.length,
      'Perlu penetapan penanggung jawab',
      unownedActions.length ? 'warning' : 'neutral',
    ),
  ];
  risks.table = {
    columns: ['Isu prioritas • 6 teratas', 'PIC', 'Jatuh tempo', 'Status'],
    rows: riskActions
      .slice(0, 6)
      .map((a) => [
        `${projectMap.get(s(a, 'projectId'))?.code || ''} • ${s(a, 'title')}`,
        s(a, 'assignee') || 'Belum ditetapkan',
        s(a, 'dueAt').slice(0, 10) || 'Belum ditetapkan',
        s(a, 'status'),
      ]),
  };
  risks.notes.push(
    'Usulan keputusan: setujui recovery plan project critical; tetapkan PIC dan tenggat isu overdue; prioritaskan collection overdue; lengkapi budget/forecast sebelum menetapkan target margin.',
    'Tabel hanya menampilkan enam isu prioritas; daftar lengkap tanpa pemotongan tersedia pada workbook Action Center. Isu umum tetap dihitung.',
  );
  slides.push(risks);

  const quality = slide(
    'data-quality',
    'Data quality',
    'Kelengkapan data dan batas interpretasi',
    warnings.length
      ? `${warnings.length} catatan perlu ditindaklanjuti sebelum angka dijadikan komitmen.`
      : 'Tidak ada gap utama pada kontrol kelengkapan yang diperiksa.',
    'table',
  );
  quality.metrics = [
    metric(
      'PO tanpa tanggal lengkap',
      incompleteDates.length,
      'PO terkonfirmasi',
    ),
    metric('Budget nol', missingBudget.length, 'Project non-cancelled'),
    metric('Forecast nol', missingForecast.length, 'Project non-cancelled'),
    metric(
      'Manager / rencana belum lengkap',
      missingManager.length + missingPlan.length,
      'Jumlah gap; satu project dapat memiliki dua gap',
    ),
  ];
  quality.table = {
    columns: ['Kontrol data', 'Jumlah', 'Dampak'],
    rows: [
      [
        'Project tanpa nomor PO',
        String(missingPo.length),
        'Tidak masuk total PO terkonfirmasi',
      ],
      [
        'Tanggal PO masuk kosong',
        String(monthly.missingIncoming),
        'Tidak muncul pada grafik bulan masuk',
      ],
      [
        'Tanggal PO selesai kosong',
        String(monthly.missingCompleted),
        'Tidak muncul pada grafik bulan selesai',
      ],
      [
        'Project aktif tanpa manager',
        String(missingManager.length),
        'Akuntabilitas belum lengkap',
      ],
      [
        'Project aktif tanpa target akhir',
        String(missingPlan.length),
        'Keterlambatan belum dapat dinilai penuh',
      ],
      [
        'Isu terbuka tanpa PIC',
        String(unownedActions.length),
        'Tindak lanjut belum dimiliki',
      ],
    ],
  };
  quality.notes = [
    snapshotNote,
    yearNote,
    'Laporan dihitung dari satu snapshot transaksi database. Timestamp penerbitan tidak menjamin seluruh input operasional telah diperbarui.',
    'Lampiran portfolio berisi seluruh project dalam scope; workbook memuat semua baris detail yang diambil. Nilai finansial memakai decimal tepat, bukan pembulatan chart.',
    ...warnings,
  ];
  slides.push(quality);

  const prioritizedProjects = [...projects].sort(
    (a, b) =>
      (({ CRITICAL: 0, ATTENTION: 1, ON_TRACK: 2 })[a.health] ?? 3) -
        ({ CRITICAL: 0, ATTENTION: 1, ON_TRACK: 2 }[b.health] ?? 3) ||
      a.code.localeCompare(b.code),
  );
  for (let index = 0; index < prioritizedProjects.length; index += 6) {
    const page = slide(
      `portfolio-appendix-${index / 6 + 1}`,
      'Appendix • full portfolio',
      `Register project • ${index / 6 + 1}/${Math.ceil(projects.length / 6)}`,
      `${projects.length} project dalam scope; seluruh baris ditampilkan pada lampiran ini.`,
      'table',
    );
    page.table = {
      columns: [
        'Project / nama',
        'PM',
        'Tahap',
        'Progress',
        'Health / status',
        'Nilai PO',
      ],
      rows: prioritizedProjects
        .slice(index, index + 6)
        .map((p) => [
          `${p.code}\n${p.name}`,
          p.manager || 'Belum ditetapkan',
          phaseLabels[p.phase] || p.phase,
          `${Number(p.progressPct).toFixed(1)}%`,
          `${statusLabel(p.health)} / ${statusLabel(p.status)}`,
          boardRupiah(boardMoneyCents(p.poValue)),
        ]),
    };
    page.notes.push(
      'Urutan: health critical, attention, on track; lalu kode project. Nilai pada register mencakup nominal yang disimpan, termasuk PO draft/belum bernomor; total terkonfirmasi hanya pada slide Customer PO.',
    );
    slides.push(page);
  }

  const sheets: BoardSheet[] = [];
  const recordSheet = (
    title: string,
    rows: BoardRecord[],
    fields: [string, string, BoardColumn['kind']?][],
  ) => {
    sheets.push({
      title,
      columns: [
        column('Kode project'),
        column('Nama project'),
        ...fields.map(([, label, kind]) => column(label, kind)),
      ],
      rows: rows.map((r) => [
        projectMap.get(s(r, 'projectId'))?.code ||
          (r.projectId ? s(r, 'projectId') : 'UMUM'),
        projectMap.get(s(r, 'projectId'))?.name || '',
        ...fields.map(([key]) =>
          r[key] == null
            ? null
            : typeof r[key] === 'boolean'
              ? r[key]
                ? 'Ya'
                : 'Tidak'
              : (r[key] as string | number),
        ),
      ]),
    });
  };
  sheets.push({
    title: 'Metodologi',
    columns: [column('Informasi'), column('Keterangan')],
    rows: [
      ['Perusahaan', context.companyName || 'PT. Arsko Sukses Bersama'],
      ['Dibuat', generatedAt],
      ['Tanggal bisnis', today],
      ['Scope', scopeLabel],
      ['Periode aktivitas', String(filter.year)],
      ['Snapshot', snapshotNote],
      ['Tahun aktivitas', yearNote],
      [
        'Finance',
        'Budget/actual/forecast: seluruh project non-cancelled dalam scope.',
      ],
      [
        'Margin',
        'Hanya PO terkonfirmasi pada project non-cancelled dengan forecast > 0.',
      ],
      [
        'Invoice',
        filter.projectId
          ? 'Invoice project terpilih, seluruh periode.'
          : 'Invoice seluruh periode termasuk project diarsipkan.',
      ],
      [
        'Ketepatan',
        'Nilai uang berupa decimal exact. Chart Rp juta dibulatkan hanya untuk visual.',
      ],
      ...warnings.map((w) => ['Catatan', w]),
    ],
  });
  sheets.push({
    title: 'Portfolio',
    columns: [
      'Kode',
      'Nama project',
      'Customer',
      'Status project',
      'Health',
      'Tahap',
      'PM',
      'Progress %',
      'Mulai',
      'Target selesai',
      'Selesai aktual',
      'PO',
      'Status PO',
      'Nilai PO',
      'Budget',
      'Actual',
      'Forecast',
    ].map((label, i) =>
      column(
        label,
        i >= 13
          ? 'money'
          : i === 7
            ? 'number'
            : [8, 9, 10].includes(i)
              ? 'date'
              : undefined,
      ),
    ),
    rows: projects.map((p) => [
      p.code,
      p.name,
      p.clientName,
      p.status,
      p.health,
      p.phase,
      p.manager,
      p.progressPct,
      p.plannedStart,
      p.plannedFinish,
      p.actualFinish,
      p.customerPoNumber,
      p.customerPoStatus,
      p.poValue,
      p.budgetValue,
      p.actualCost,
      p.forecastCost,
    ]),
  });
  sheets.push({
    title: 'PO Customer',
    columns: [
      'Kode project',
      'Nama project',
      'Customer',
      'Nomor PO',
      'Status',
      'Tanggal masuk',
      'Tanggal selesai',
      'Target delivery',
      'Nilai sebelum PPN',
      'PPN',
      'Terkonfirmasi',
      'Total termasuk PPN',
    ].map((label, i) =>
      column(
        label,
        [8, 9, 11].includes(i)
          ? 'money'
          : [5, 6, 7].includes(i)
            ? 'date'
            : undefined,
      ),
    ),
    rows: projects.map((p) => [
      p.code,
      p.name,
      p.clientName,
      p.customerPoNumber,
      p.customerPoStatus,
      p.customerPoDate,
      p.customerPoCompletedDate,
      p.customerPoDelivery,
      p.poValue,
      p.customerPoTax,
      confirmed.includes(p) ? 'Ya' : 'Tidak',
      boardDecimal(
        boardMoneyCents(p.poValue) + boardMoneyCents(p.customerPoTax),
      ),
    ]),
  });
  sheets.push({
    title: 'PO Bulanan',
    columns: [
      column('Bulan'),
      column('Masuk', 'number'),
      column('Selesai', 'number'),
      column('Nilai masuk', 'money'),
      column('Nilai selesai', 'money'),
    ],
    rows: months.map((m) => [
      `${filter.year}-${String(m.month).padStart(2, '0')}`,
      m.incomingCount,
      m.completedCount,
      m.incomingValue,
      m.completedValue,
    ]),
  });
  recordSheet('Revisi BoQ', boqs, [
    ['version', 'Revisi', 'number'],
    ['status', 'Status'],
    ['sourceFileName', 'File sumber'],
    ['approvedAt', 'Disetujui pada', 'date'],
    ['createdAt', 'Dibuat pada', 'date'],
  ]);
  recordSheet('Item BoQ', boqItems, [
    ['boqVersion', 'Revisi', 'number'],
    ['boqStatus', 'Status revisi'],
    ['itemNo', 'No item'],
    ['itemCode', 'Kode barang'],
    ['description', 'Deskripsi'],
    ['itemType', 'Kategori'],
    ['unit', 'Satuan'],
    ['quantity', 'Qty', 'number'],
    ['unitPrice', 'HPP satuan', 'money'],
    ['lineTotal', 'HPP total', 'money'],
  ]);
  recordSheet('Material Project', materials, [
    ['code', 'Kode barang'],
    ['description', 'Material'],
    ['unit', 'Satuan'],
    ['requiredQty', 'Required', 'number'],
    ['orderedQty', 'Ordered', 'number'],
    ['receivedQty', 'Received', 'number'],
    ['installedQty', 'Installed', 'number'],
    ['warehouseIssuedQty', 'Dari gudang', 'number'],
    ['status', 'Status'],
    ['isActive', 'Aktif'],
    ['supplier', 'Supplier'],
    ['purchaseOrderNo', 'PO supplier'],
    ['needByDate', 'Dibutuhkan', 'date'],
    ['estimatedArrival', 'ETA', 'date'],
  ]);
  recordSheet('Site', sites, [
    ['code', 'Kode site'],
    ['name', 'Nama site'],
    ['address', 'Alamat'],
    ['responsible', 'PIC'],
    ['notes', 'Catatan'],
  ]);
  recordSheet('Paket Pekerjaan', packages, [
    ['code', 'Kode paket'],
    ['name', 'Nama paket'],
    ['siteName', 'Site'],
    ['responsible', 'PIC'],
    ['unit', 'Satuan'],
    ['quantity', 'Qty', 'number'],
    ['requiredPhases', 'Tahap wajib'],
    ['plannedStart', 'Mulai', 'date'],
    ['plannedFinish', 'Selesai', 'date'],
    ['serialNumbers', 'Serial'],
    ['notes', 'Catatan'],
  ]);
  recordSheet('Milestone Operasi', milestones, [
    ['title', 'Pekerjaan'],
    ['phase', 'Tahap'],
    ['packageName', 'Paket'],
    ['responsible', 'PIC'],
    ['status', 'Status'],
    ['progressPct', 'Progress %', 'number'],
    ['plannedDate', 'Target', 'date'],
    ['completedAt', 'Selesai', 'date'],
    ['targetQty', 'Target qty', 'number'],
    ['actualQty', 'Actual qty', 'number'],
    ['acceptedQty', 'Accepted qty', 'number'],
    ['referenceNo', 'Referensi'],
    ['notes', 'Catatan'],
  ]);
  recordSheet('Time Plan', tasks, [
    ['phase', 'Tahap'],
    ['title', 'Pekerjaan'],
    ['responsible', 'PIC'],
    ['weight', 'Bobot %', 'number'],
    ['progressPct', 'Progress %', 'number'],
    ['plannedStart', 'Rencana mulai', 'date'],
    ['plannedFinish', 'Rencana selesai', 'date'],
    ['actualStart', 'Aktual mulai', 'date'],
    ['actualFinish', 'Aktual selesai', 'date'],
    ['notes', 'Catatan'],
  ]);
  recordSheet('Target Harian', daily, [
    ['title', 'Target'],
    ['pic', 'PIC'],
    ['scheduledDate', 'Tanggal', 'date'],
    ['originalDate', 'Tanggal awal', 'date'],
    ['targetQty', 'Target qty', 'number'],
    ['actualQty', 'Actual qty', 'number'],
    ['unit', 'Satuan'],
    ['status', 'Status'],
    ['priority', 'Prioritas'],
    ['completedAt', 'Selesai', 'date'],
    ['notes', 'Catatan'],
  ]);
  recordSheet('Action Center', actions, [
    ['title', 'Isu'],
    ['description', 'Detail'],
    ['priority', 'Prioritas'],
    ['status', 'Status'],
    ['assignee', 'PIC'],
    ['dueAt', 'Jatuh tempo', 'date'],
    ['resolvedAt', 'Diselesaikan', 'date'],
    ['milestoneId', 'Milestone ID'],
  ]);
  const globalSheet = (
    title: string,
    rows: BoardRecord[],
    fields: [string, string, BoardColumn['kind']?][],
  ) =>
    sheets.push({
      title,
      columns: fields.map(([, label, kind]) => column(label, kind)),
      rows: rows.map((r) =>
        fields.map(([key]) =>
          r[key] == null
            ? null
            : typeof r[key] === 'boolean'
              ? String(r[key])
              : (r[key] as string | number),
        ),
      ),
    });
  globalSheet('Stock Gudang', warehouse, [
    ['code', 'Kode'],
    ['description', 'Material'],
    ['unit', 'Satuan'],
    ['location', 'Lokasi'],
    ['quantity', 'Saldo', 'number'],
    ['minQty', 'Minimum', 'number'],
    ['updatedAt', 'Diperbarui', 'date'],
  ]);
  globalSheet('Order Material Gudang', orders, [
    ['itemCode', 'Kode'],
    ['description', 'Material'],
    ['unit', 'Satuan'],
    ['quantity', 'Dipesan', 'number'],
    ['receivedQty', 'Diterima', 'number'],
    ['status', 'Status'],
    ['supplier', 'Supplier'],
    ['referenceNo', 'Referensi'],
    ['expectedArrival', 'ETA', 'date'],
    ['notes', 'Catatan'],
  ]);
  recordSheet('Mutasi Gudang', movements, [
    ['itemCode', 'Kode material'],
    ['type', 'Jenis'],
    ['quantity', 'Qty', 'number'],
    ['unit', 'Satuan'],
    ['balanceAfter', 'Saldo setelah', 'number'],
    ['referenceNo', 'Referensi'],
    ['recipient', 'Penerima'],
    ['actor', 'Petugas'],
    ['createdAt', 'Tanggal', 'date'],
    ['notes', 'Catatan'],
  ]);
  sheets.push({
    title: 'Invoice',
    columns: [
      'Kode project',
      'Nama project',
      'Nomor PO',
      'Project diarsipkan',
      'Nomor invoice',
      'Deskripsi',
      'Terbit',
      'Dikirim',
      'Jatuh tempo',
      'Status',
      'Nilai',
      'Dibayar non-void',
      'Saldo',
      'Customer',
    ].map((label, i) =>
      column(
        label,
        [10, 11, 12].includes(i)
          ? 'money'
          : [6, 7, 8].includes(i)
            ? 'date'
            : undefined,
      ),
    ),
    rows: invoiceDetails.map((i) => [
      i.projectCode,
      i.projectName,
      i.customerPoNumber,
      i.projectDeletedAt ? 'Ya' : 'Tidak',
      i.number,
      i.description,
      i.issueDate,
      i.sentDate,
      i.dueDate,
      invoiceStatusLabels[i.status],
      boardDecimal(i.amount),
      boardDecimal(i.paid),
      boardDecimal(i.balance),
      i.clientName || projectMap.get(i.projectId)?.clientName || null,
    ]),
  });
  sheets.push({
    title: 'Pembayaran Invoice',
    columns: [
      'Kode project',
      'Nama project',
      'Nomor invoice',
      'Tanggal',
      'Nilai',
      'Referensi',
      'Petugas',
      'Void',
    ].map((label, i) =>
      column(label, i === 4 ? 'money' : i === 3 ? 'date' : undefined),
    ),
    rows: payments.map((p) => {
      const i = invoices.find((i) => i.id === p.invoiceId)!;
      return [
        i.projectCode,
        i.projectName,
        i.number,
        p.paidDate,
        p.amount,
        p.reference,
        p.actor,
        p.voidedAt ? 'Ya' : 'Tidak',
      ];
    }),
  });
  recordSheet(`Ledger Biaya ${filter.year}`, costs, [
    ['spentAt', 'Tanggal', 'date'],
    ['category', 'Kategori'],
    ['description', 'Deskripsi'],
    ['referenceNo', 'Referensi'],
    ['amount', 'Nilai', 'money'],
    ['voidedAt', 'Dibatalkan', 'date'],
    ['voidReason', 'Alasan void'],
  ]);
  sheets.push({
    title: 'Quotation SPH',
    columns: [
      'Nomor',
      'Nama penawaran',
      'Customer',
      'PIC',
      'Status tersimpan',
      'Status konversi',
      'Terbit',
      'Kirim',
      'Follow-up',
      'Nilai SPH',
      'Jumlah PO',
      'Nilai PO',
      'Selisih SPH-PO',
      'Berlaku sampai',
    ].map((label, i) =>
      column(
        label,
        [9, 11, 12].includes(i)
          ? 'money'
          : [6, 7, 8, 13].includes(i)
            ? 'date'
            : i === 10
              ? 'number'
              : undefined,
      ),
    ),
    rows: quoteRows.map((q) => [
      q.number,
      q.title,
      q.clientName,
      q.pic,
      q.status,
      quotationLabels[q.summary.status] || q.summary.status,
      q.issuedDate,
      q.sentDate,
      q.followUpDate,
      q.value,
      q.summary.count,
      boardDecimal(q.summary.total),
      boardDecimal(q.summary.difference),
      q.validUntil,
    ]),
  });
  sheets.push({
    title: 'SPH ke PO',
    columns: [
      'Nomor SPH',
      'Kode project',
      'Nomor PO',
      'Status PO',
      'Project diarsipkan',
      'Nilai PO',
      'Nama project',
      'Dihitung dalam konversi',
    ].map((label, i) => column(label, i === 5 ? 'money' : undefined)),
    rows: quotations.flatMap((q) =>
      q.projects.map((p) => [
        q.number,
        p.code,
        p.customerPoNumber,
        p.customerPoStatus,
        p.deletedAt ? 'Ya' : 'Tidak',
        p.poValue,
        p.name || projectMap.get(p.id)?.name || null,
        countedPo(p) ? 'Ya' : 'Tidak',
      ]),
    ),
  });
  recordSheet('Metadata Dokumen', documents, [
    ['originalName', 'Nama file'],
    ['category', 'Kategori'],
    ['status', 'Status'],
    ['mimeType', 'Tipe file'],
    ['sizeBytes', 'Ukuran byte'],
    ['createdAt', 'Diunggah', 'date'],
    ['uploadedBy', 'Pengunggah'],
  ]);
  for (const sheet of sheets) assertBoardDatasetLimit(sheet.title, sheet.rows);
  return {
    companyName: context.companyName || 'PT. Arsko Sukses Bersama',
    generatedAt,
    today,
    year: filter.year,
    scopeLabel,
    projectId: filter.projectId,
    demoMode: !!context.demoMode,
    projectOptions: allProjects.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
    })),
    slides,
    sheets,
    warnings,
    summary: {
      projects: projects.length,
      activeProjects: live.length,
      confirmedPoCount: confirmed.length,
      confirmedPoValue: boardDecimal(poValue),
      budget: boardDecimal(budget),
      actual: boardDecimal(actual),
      forecast: boardDecimal(forecast),
      forecastMarginPct: margin,
      forecastCoverageCount: eligibleForecast.length,
      forecastCoveragePoValue: boardDecimal(coveredPo),
      invoiceBilled: invoiceTotals.totals.billed,
      invoicePaid: invoiceTotals.totals.paid,
      invoiceBalance: invoiceTotals.totals.balance,
      invoiceOverdue: invoiceTotals.totals.overdue,
      openActions: ongoingActions.length,
      overdueTasks: overdueTasks.length,
      lowStockItems: filter.projectId ? null : lowStock.length,
    },
  };
}
