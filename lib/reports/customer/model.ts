import { summarizeTasks } from '../../time-plan/model.ts';
import type {
  BoardColumn,
  BoardMetric,
  BoardSheet,
  BoardSlide,
} from '../board/types.ts';
import type {
  CustomerReportContext,
  CustomerReportData,
  CustomerReportProject,
  CustomerReportSource,
  CustomerReportTask,
} from './types.ts';

export const CUSTOMER_REPORT_LIMIT = 5000;
export class CustomerReportInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CustomerReportInputError';
  }
}
export function assertCustomerReportLimit(
  name: string,
  rows: readonly unknown[],
) {
  if (rows.length > CUSTOMER_REPORT_LIMIT)
    throw new CustomerReportInputError(
      `Data ${name} melebihi 5.000 baris. Pilih satu proyek sebelum membuat laporan.`,
    );
}
const phaseLabels: Record<string, string> = {
  PLANNING: 'Perencanaan',
  ENGINEERING: 'Engineering',
  PROCUREMENT: 'Pengadaan',
  PRODUCTION: 'Fabrication',
  FAT: 'FAT',
  DELIVERY: 'Delivery',
  INSTALLATION: 'Site work',
  BAST: 'Serah terima / BAST',
  CLOSED: 'Selesai',
};
const poLabels: Record<string, string> = {
  DRAFT: 'Draft',
  RECEIVED: 'Open',
  IN_PROGRESS: 'Diproses',
  COMPLETED: 'Closed',
  CANCELLED: 'Dibatalkan',
};
const projectLabels: Record<string, string> = {
  ACTIVE: 'Berjalan',
  ON_HOLD: 'Ditahan',
  CLOSED: 'Done',
};
const validDate = (value: string | null | undefined) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : null;
};
const dateLabel = (value: string | null | undefined) =>
  validDate(value)
    ? new Intl.DateTimeFormat('id-ID', {
        dateStyle: 'medium',
        timeZone: 'UTC',
      }).format(new Date(`${value}T00:00:00Z`))
    : 'Belum dicatat';
const percent = (value: string) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100
    ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(number)}%`
    : 'Belum ada data';
};
const target = (p: CustomerReportProject) =>
  validDate(p.customerPoDelivery) || validDate(p.plannedFinish);
const namedPo = (p: CustomerReportProject) => p.customerPoNumber?.trim() || '';
const outstandingPo = (p: CustomerReportProject) =>
  !!namedPo(p) && ['RECEIVED', 'IN_PROGRESS'].includes(p.customerPoStatus);
const metric = (
  label: string,
  value: string | number,
  note: string,
  tone?: BoardMetric['tone'],
): BoardMetric => ({
  label,
  value: String(value),
  note,
  ...(tone ? { tone } : {}),
});
const column = (
  label: string,
  width = 28,
  kind?: BoardColumn['kind'],
): BoardColumn => ({ label, width, ...(kind ? { kind } : {}) });

function stageRows(
  project: CustomerReportProject,
  tasks: CustomerReportTask[],
) {
  const active = tasks.filter(
    (task) => task.projectId === project.id && !task.archivedAt,
  );
  const validValues = active.every(
    (task) =>
      /^\d{1,3}(?:\.\d{1,2})?$/.test(task.weight) &&
      Number(task.weight) > 0 &&
      Number(task.weight) <= 100 &&
      /^\d{1,3}(?:\.\d{1,2})?$/.test(task.progressPct) &&
      Number(task.progressPct) <= 100,
  );
  const summary =
    project.timePlanActive && validValues
      ? summarizeTasks(
          active.map((task) => ({
            ...task,
            plannedStart: '',
            actualStart: '',
            actualFinish: task.actualFinish || '',
            predecessorId: '',
          })),
        )
      : null;
  return ['PRODUCTION', 'FAT', 'DELIVERY', 'INSTALLATION'].map((phase) => {
    const stage = summary?.ready
      ? summary.stages.find((row) => row.phase === phase)
      : undefined;
    const rows = stage ? active.filter((task) => task.phase === phase) : [];
    const next = rows
      .filter((row) => Number(row.progressPct) < 100)
      .sort((a, b) => a.plannedFinish.localeCompare(b.plannedFinish))[0];
    return {
      phase: phaseLabels[phase],
      progress: stage ? percent(stage.progress) : 'Belum ada data',
      target: next
        ? dateLabel(next.plannedFinish)
        : stage
          ? 'Tidak ada target tersisa'
          : 'Belum dicatat',
      next:
        next?.title ||
        (stage && Number(stage.progress) === 100
          ? 'Pekerjaan tahap selesai'
          : 'Belum ada pekerjaan aktif'),
    };
  });
}

export function buildCustomerReport(
  source: CustomerReportSource,
  context: CustomerReportContext,
): CustomerReportData {
  for (const [name, rows] of Object.entries(source))
    assertCustomerReportLimit(name, rows);
  const customer = context.filter.customer.trim();
  if (!customer)
    throw new CustomerReportInputError(
      'Pilih satu customer sebelum membuat laporan.',
    );
  const customerProjects = source.projects.filter(
    (p) =>
      !p.deletedAt &&
      p.status !== 'CANCELLED' &&
      p.clientName?.trim() === customer,
  );
  if (
    context.filter.projectId &&
    !customerProjects.some((p) => p.id === context.filter.projectId)
  )
    throw new CustomerReportInputError(
      'Proyek tidak ditemukan pada customer yang dipilih.',
    );
  const projects = customerProjects
    .filter(
      (p) => !context.filter.projectId || p.id === context.filter.projectId,
    )
    .toSorted((a, b) => a.code.localeCompare(b.code));
  const ids = new Set(projects.map((p) => p.id));
  const tasks = source.tasks.filter(
    (task) => ids.has(task.projectId) && !task.archivedAt,
  );
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const ongoing = projects.filter((p) => p.status !== 'CLOSED');
  const stagesByProject = new Map(
    ongoing.map((p) => [p.id, stageRows(p, tasks)]),
  );
  const done = projects.filter((p) => p.status === 'CLOSED');
  const open = projects.filter(outstandingPo);
  const overdue = ongoing.filter(
    (p) => !!target(p) && target(p)! < context.today,
  );
  const summary = {
    projects: projects.length,
    openPo: projects.filter(
      (p) => !!namedPo(p) && p.customerPoStatus === 'RECEIVED',
    ).length,
    inProgressPo: projects.filter(
      (p) => !!namedPo(p) && p.customerPoStatus === 'IN_PROGRESS',
    ).length,
    closedPo: projects.filter(
      (p) => !!namedPo(p) && p.customerPoStatus === 'COMPLETED',
    ).length,
    doneProjects: done.length,
    ongoingProjects: ongoing.length,
    overdueProjects: overdue.length,
  };
  const warnings: string[] = [];
  const doneWithOpenPo = done.filter(outstandingPo).length;
  if (doneWithOpenPo)
    warnings.push(
      `${doneWithOpenPo} proyek Done masih mempunyai PO Open/Diproses. Penyelesaian proyek dan penutupan PO dicatat terpisah.`,
    );
  const otherPo = projects.filter(
    (p) =>
      !namedPo(p) ||
      !['RECEIVED', 'IN_PROGRESS', 'COMPLETED'].includes(p.customerPoStatus),
  ).length;
  if (otherPo)
    warnings.push(
      `${otherPo} proyek belum mempunyai PO bernomor dengan status Open, Diproses, atau Closed; proyek tetap tercakup pada ringkasan progres.`,
    );
  const noTarget = ongoing.filter((p) => !target(p)).length;
  if (noTarget)
    warnings.push(
      `${noTarget} proyek berjalan belum mempunyai target delivery atau selesai yang dicatat.`,
    );
  const noFinish = done.filter((p) => !validDate(p.actualFinish)).length;
  if (noFinish)
    warnings.push(
      `${noFinish} proyek Done belum mempunyai tanggal selesai aktual yang dicatat.`,
    );
  const snapshot = `Kondisi terkini per ${dateLabel(context.today)}. Status PO dan status proyek merupakan dua ukuran yang terpisah.`;
  const slides: BoardSlide[] = [
    {
      id: 'customer-cover',
      section: 'Customer progress report',
      kicker: 'Progress proyek customer',
      title: 'Laporan Progress Proyek',
      takeaway: customer,
      variant: 'cover',
      metrics: [
        metric(
          'Proyek tercatat',
          summary.projects,
          'Cakupan customer terpilih',
        ),
        metric(
          'PO masih terbuka',
          summary.openPo + summary.inProgressPo,
          'Open + Diproses',
        ),
        metric('Proyek Done', summary.doneProjects, 'Status proyek Selesai'),
      ],
      notes: [snapshot],
    },
    {
      id: 'customer-summary',
      section: 'Executive summary',
      kicker: 'Ringkasan pelaksanaan',
      title: 'Posisi PO dan penyelesaian proyek',
      takeaway: `${summary.ongoingProjects} proyek masih berjalan dan ${summary.doneProjects} proyek berstatus Done dalam cakupan laporan ini.`,
      variant: 'metrics',
      metrics: [
        metric('PO Open', summary.openPo, 'PO bernomor yang sudah diterima'),
        metric(
          'PO Diproses',
          summary.inProgressPo,
          'PO bernomor yang sedang diproses',
        ),
        metric(
          'PO Closed',
          summary.closedPo,
          'PO bernomor berstatus Selesai',
          'positive',
        ),
        metric(
          'Target lewat',
          summary.overdueProjects,
          'Proyek belum Done; target delivery/selesai telah lewat',
          summary.overdueProjects ? 'warning' : 'neutral',
        ),
      ],
      notes: [snapshot],
    },
    {
      id: 'customer-status-chart',
      section: 'Portfolio status',
      kicker: 'Status pekerjaan',
      title: 'Proyek berjalan dan proyek Done',
      takeaway: 'Jumlah proyek menurut status pelaksanaan yang tersimpan.',
      variant: 'chart',
      metrics: [],
      chart: {
        kind: 'bar',
        title: 'Status pelaksanaan proyek',
        unit: 'proyek',
        labels: ['Berjalan', 'Ditahan', 'Done'],
        series: [
          {
            name: 'Jumlah proyek',
            color: '#008C83',
            values: [
              projects.filter((p) => p.status === 'ACTIVE').length,
              projects.filter((p) => p.status === 'ON_HOLD').length,
              summary.doneProjects,
            ],
          },
        ],
      },
      notes: [
        'Done mengikuti status proyek Selesai; angka progres 100% atau PO Closed tidak menutup proyek secara otomatis.',
      ],
    },
  ];
  if (warnings.length) {
    slides.push({
      id: 'customer-data-notes',
      section: 'Catatan data',
      kicker: 'Penjelasan status dan tanggal',
      title: 'Catatan status dan kelengkapan data',
      takeaway:
        'Catatan berikut menjelaskan perbedaan status PO, penutupan proyek, dan tanggal yang belum dicatat.',
      variant: 'table',
      metrics: [],
      table: {
        columns: ['No.', 'Catatan'],
        columnWeights: [0.5, 6],
        rows: warnings.map((warning, index) => [String(index + 1), warning]),
      },
      notes: [snapshot],
    });
  }
  function addTables(
    id: string,
    section: string,
    title: string,
    takeaway: string,
    columns: string[],
    rows: string[][],
    weights: number[],
    notes: string[] = [],
  ) {
    const chunks = Math.max(1, Math.ceil(rows.length / 4));
    for (let index = 0; index < chunks; index++)
      slides.push({
        id: `${id}-${index + 1}`,
        section,
        kicker: section,
        title: chunks > 1 ? `${title} · ${index + 1}/${chunks}` : title,
        takeaway,
        variant: 'table',
        metrics: [],
        table: {
          columns,
          rows: rows.slice(index * 4, index * 4 + 4),
          columnWeights: weights,
        },
        notes: [snapshot, ...notes],
      });
  }
  const targetNote = (p: CustomerReportProject) => {
    const due = target(p);
    if (!due) return 'Belum dicatat';
    return `${dateLabel(due)}${p.status !== 'CLOSED' && due < context.today ? '\nLewat target' : ''}`;
  };
  addTables(
    'customer-open-po',
    'PO outstanding',
    'Daftar PO Open dan Diproses',
    `${open.length} PO bernomor masih berstatus Open/Diproses. Nama proyek ditampilkan bersama kode dan nomor PO.`,
    [
      'PO / tanggal',
      'Kode / nama proyek',
      'Status PO / proyek',
      'Progres / tahap',
      'Target delivery / selesai',
    ],
    open.map((p) => [
      `${namedPo(p)}\n${dateLabel(p.customerPoDate)}`,
      `${p.code}\n${p.name}`,
      `${poLabels[p.customerPoStatus]}\nProyek: ${projectLabels[p.status] || p.status}`,
      `${percent(p.progressPct)}\n${phaseLabels[p.phase] || p.phase}`,
      targetNote(p),
    ]),
    [1.3, 2.7, 1.5, 1.3, 1.4],
  );
  addTables(
    'customer-done-projects',
    'Completed projects',
    'Daftar proyek Done',
    `${done.length} proyek berstatus Selesai. Tanggal selesai ditampilkan sesuai pencatatan aktual.`,
    [
      'Kode / nama proyek',
      'Nomor PO',
      'Selesai aktual',
      'Progres tercatat',
      'Status PO',
    ],
    done.map((p) => [
      `${p.code}\n${p.name}`,
      namedPo(p) || 'Belum dicatat',
      dateLabel(p.actualFinish),
      percent(p.progressPct),
      namedPo(p)
        ? poLabels[p.customerPoStatus] || p.customerPoStatus
        : 'Belum tercatat',
    ]),
    [3, 1.3, 1.5, 1.2, 1.3],
  );
  addTables(
    'customer-progress-register',
    'Project progress',
    'Daftar progres proyek berjalan',
    `${ongoing.length} proyek berjalan/ditahan. Progres keseluruhan mengikuti nilai proyek yang tersimpan.`,
    [
      'Kode / nama proyek',
      'Nomor PO',
      'Tahap pekerjaan',
      'Progres',
      'Target delivery / selesai',
    ],
    ongoing.map((p) => [
      `${p.code}\n${p.name}`,
      namedPo(p) || 'Belum dicatat',
      phaseLabels[p.phase] || p.phase,
      percent(p.progressPct),
      targetNote(p),
    ]),
    [3, 1.3, 1.4, 1, 1.5],
  );
  const missingStages = ongoing.filter((p) =>
    stagesByProject
      .get(p.id)!
      .every((stage) => stage.progress === 'Belum ada data'),
  );
  if (missingStages.length) {
    addTables(
      'customer-stage-data-pending',
      'Stage data availability',
      'Proyek yang belum memiliki data tahapan',
      `${missingStages.length} proyek belum mempunyai data progres Fabrication, FAT, Delivery, atau Site work pada time plan aktif yang valid. Progres keseluruhan tetap ditampilkan sesuai pencatatan proyek.`,
      [
        'Kode / nama proyek',
        'Nomor PO',
        'Progres keseluruhan',
        'Target delivery / selesai',
      ],
      missingStages.map((p) => [
        `${p.code}\n${p.name}`,
        namedPo(p) || 'Belum dicatat',
        percent(p.progressPct),
        targetNote(p),
      ]),
      [3, 1.3, 1.3, 1.6],
      [
        'Data tahap yang belum tersedia tidak dianggap 0% atau selesai. Rincian semua tahap tetap disertakan pada Excel.',
      ],
    );
  }
  for (const project of ongoing.filter((p) => !missingStages.includes(p))) {
    const stages = stagesByProject.get(project.id)!;
    slides.push({
      id: `customer-project-stages-${project.id}`,
      section: 'Project detail',
      kicker: `PO ${namedPo(project) || 'belum dicatat'} · ${project.code}`,
      title: project.name,
      takeaway: `Progres keseluruhan ${percent(project.progressPct)} · ${projectLabels[project.status] || project.status} · Target ${targetNote(project).replace('\n', ' / ')}`,
      variant: 'table',
      metrics: [],
      table: {
        columns: [
          'Tahap',
          'Progres tahap',
          'Pekerjaan berikutnya',
          'Target pekerjaan',
        ],
        columnWeights: [1.2, 1.2, 3, 1.6],
        rows: stages.map((stage) => [
          stage.phase,
          stage.progress,
          stage.next,
          stage.target,
        ]),
      },
      notes: [
        'Progres tahap memakai pekerjaan aktif pada time plan yang diaktifkan dengan total bobot 100%. Tahap tanpa data tidak dianggap selesai.',
      ],
    });
  }
  const nextMilestones = source.milestones
    .filter(
      (m) =>
        ids.has(m.projectId) &&
        projectMap.get(m.projectId)?.status !== 'CLOSED' &&
        m.status !== 'COMPLETED' &&
        !m.completedAt,
    )
    .toSorted(
      (a, b) =>
        a.plannedDate.localeCompare(b.plannedDate) ||
        a.title.localeCompare(b.title),
    );
  addTables(
    'customer-milestones',
    'Next milestones',
    'Target pekerjaan berikutnya',
    'Milestone yang belum selesai, diurutkan dari tanggal target terdekat. Target yang lewat tetap ditampilkan untuk ditindaklanjuti.',
    [
      'Kode / nama proyek',
      'Nomor PO',
      'Milestone / tahap',
      'Target',
      'Progres',
    ],
    nextMilestones.map((m) => {
      const p = projectMap.get(m.projectId)!;
      return [
        `${p.code}\n${p.name}`,
        namedPo(p) || 'Belum dicatat',
        `${m.title}\n${phaseLabels[m.phase || ''] || m.phase || 'Tahap belum dicatat'}`,
        `${dateLabel(m.plannedDate)}${validDate(m.plannedDate) && m.plannedDate < context.today ? '\nLewat target' : ''}`,
        percent(m.progressPct),
      ];
    }),
    [2.7, 1.2, 2.5, 1.3, 1],
  );

  const projectColumns = [
    column('Kode proyek', 20),
    column('Nama proyek', 65),
    column('Nomor PO', 24),
    column('Status PO', 20),
    column('Status proyek', 20),
    column('Tahap', 24),
    column('Progres (%)', 18, 'number'),
    column('Tanggal PO', 18, 'date'),
    column('Target delivery', 18, 'date'),
    column('Target selesai proyek', 18, 'date'),
    column('Selesai aktual', 18, 'date'),
  ];
  const projectValues = (p: CustomerReportProject) => [
    p.code,
    p.name,
    namedPo(p),
    poLabels[p.customerPoStatus] || p.customerPoStatus,
    projectLabels[p.status] || p.status,
    phaseLabels[p.phase] || p.phase,
    Number(p.progressPct),
    validDate(p.customerPoDate),
    validDate(p.customerPoDelivery),
    validDate(p.plannedFinish),
    validDate(p.actualFinish),
  ];
  const sheets: BoardSheet[] = [
    {
      title: 'Progres proyek',
      columns: projectColumns,
      rows: projects.map(projectValues),
    },
    {
      title: 'PO Open dan Diproses',
      columns: projectColumns,
      rows: open.map(projectValues),
    },
    {
      title: 'Proyek Done',
      columns: projectColumns,
      rows: done.map(projectValues),
    },
    {
      title: 'Progres tahap',
      columns: [
        column('Kode proyek', 20),
        column('Nama proyek', 65),
        column('Nomor PO', 24),
        column('Tahap', 20),
        column('Progres tahap', 20),
        column('Pekerjaan berikutnya', 60),
        column('Target pekerjaan', 24),
      ],
      rows: ongoing.flatMap((p) =>
        stagesByProject
          .get(p.id)!
          .map((stage) => [
            p.code,
            p.name,
            namedPo(p),
            stage.phase,
            stage.progress,
            stage.next,
            stage.target,
          ]),
      ),
    },
    {
      title: 'Milestone berikutnya',
      columns: [
        column('Kode proyek', 20),
        column('Nama proyek', 65),
        column('Nomor PO', 24),
        column('Milestone', 60),
        column('Tahap', 24),
        column('Target', 18, 'date'),
        column('Progres (%)', 18, 'number'),
      ],
      rows: nextMilestones.map((m) => {
        const p = projectMap.get(m.projectId)!;
        return [
          p.code,
          p.name,
          namedPo(p),
          m.title,
          phaseLabels[m.phase || ''] || m.phase || '',
          validDate(m.plannedDate),
          Number(m.progressPct),
        ];
      }),
    },
  ];
  return {
    audience: 'customer',
    companyName: context.companyName || 'PT. Arsko Sukses Bersama',
    customer,
    customerOptions: [customer],
    generatedAt: context.generatedAt,
    today: context.today,
    year: Number(context.today.slice(0, 4)),
    scopeLabel: context.filter.projectId
      ? `${customer} · ${projects[0].code}`
      : customer,
    projectId: context.filter.projectId,
    demoMode: context.demoMode || false,
    projectOptions: customerProjects.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
    })),
    slides,
    sheets,
    warnings,
    summary,
  };
}
