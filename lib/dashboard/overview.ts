import 'server-only';
import { dailyAchievement } from '@/lib/team-targets/model';
import {
  quotationSummary,
  quotationLabels,
  rupiah,
  moneyCents,
} from '@/lib/quotations/model';
import {
  invoiceAmounts,
  summarizeInvoiceAmounts,
} from '@/lib/invoices/summary';
import type { LinkedPo } from '@/lib/quotations/model';

type Group<K extends string> = Record<K, string | null> & {
  _count: { _all: number };
};
export type OverviewSource = {
  daily: { targetQty: string; actualQty: string; status: string }[];
  overdue: number;
  queue: {
    id: string;
    title: string;
    pic: string;
    scheduledDate: string;
    project: { code: string } | null;
  }[];
  boq: Group<'status'>[];
  plans: number;
  milestones: Group<'phase'>[];
  documents: number;
  actions: number;
  phases: Group<'phase'>[];
  quotes: { status: string; value: string; projects: LinkedPo[] }[];
  invoices: {
    amount: string;
    paid: string;
    dueDate: string;
    sent: boolean;
    voided: boolean;
  }[];
  lowStock: number;
  openOrders: number;
};

export function buildOverview(date: string, source: OverviewSource) {
  const {
    daily,
    overdue,
    queue,
    boq,
    plans,
    milestones,
    documents,
    actions,
    phases,
    quotes,
    lowStock,
    openOrders,
  } = source;
  const achievement = dailyAchievement(daily);
  const invoices = summarizeInvoiceAmounts(
    source.invoices.map((row) =>
      invoiceAmounts(
        {
          ...row,
          amount: moneyCents(row.amount),
          paid: moneyCents(row.paid),
        },
        date,
      ),
    ),
  );
  const phaseCount = (phase: string) =>
    phases.find((p) => p.phase === phase)?._count._all ?? 0;
  const pending = (phase: string) =>
    milestones.find((p) => p.phase === phase)?._count._all ?? 0;
  const quoteRows = quotes.map((q) => ({
    ...q,
    summary: quotationSummary(q),
  }));
  return {
    date,
    achievement,
    overdue,
    invoices,
    queue: queue.map((t) => ({
      ...t,
      scheduledDate: t.scheduledDate,
      project: t.project?.code ?? 'Aktivitas umum',
    })),
    modules: [
      {
        label: 'BoQ',
        value: boq
          .filter((b) => b.status === 'APPROVED')
          .reduce((s, b) => s + b._count._all, 0),
        unit: 'revisi approved',
        note: `${boq.find((b) => b.status === 'DRAFT')?._count._all ?? 0} revisi draft`,
        href: '/boq',
      },
      {
        label: 'Time Plan',
        value: plans,
        unit: 'pekerjaan terlambat',
        note: 'Proyek aktif · belum mencapai 100%',
        href: '/time-plan',
      },
      {
        label: 'Produksi',
        value: phaseCount('PRODUCTION'),
        unit: 'proyek di fase produksi',
        note: 'Proyek aktif',
        href: '/production',
      },
      {
        label: 'FAT',
        value: pending('FAT'),
        unit: 'milestone belum selesai',
        note: `${phaseCount('FAT')} proyek aktif di fase FAT`,
        href: '/fat',
      },
      {
        label: 'Delivery',
        value: pending('DELIVERY'),
        unit: 'milestone belum selesai',
        note: `${phaseCount('DELIVERY')} proyek aktif di fase delivery`,
        href: '/delivery',
      },
      {
        label: 'Site Work / BAST',
        value: pending('INSTALLATION') + pending('BAST'),
        unit: 'milestone belum selesai',
        note: `${phaseCount('INSTALLATION') + phaseCount('BAST')} proyek aktif di fase site / BAST`,
        href: '/site-work',
      },
      {
        label: 'Action Center',
        value: actions,
        unit: 'tindak lanjut terbuka',
        note: 'Proyek aktif · termasuk terhambat',
        href: '/actions',
      },
      {
        label: 'Dokumen',
        value: documents,
        unit: 'dokumen siap',
        note: 'Seluruh proyek yang dapat diakses',
        href: '/projects',
      },
      ...[
        {
          label: 'Restock Gudang',
          value: lowStock,
          unit: 'material mencapai batas minimum',
          note: 'Periksa kebutuhan pembelian gudang',
          href: '/materials',
        },
        {
          label: 'Order Material',
          value: openOrders,
          unit: 'draft / pesanan belum lengkap',
          note: 'Pantau supplier, ETA, dan penerimaan',
          href: '/materials',
        },
      ],
    ],
    quotations: quoteRows
      ? Object.entries(quotationLabels).map(([status, label]) => {
          const rows = quoteRows.filter((q) => q.summary.status === status);
          return {
            label,
            count: rows.length,
            value: rupiah(
              rows.reduce((sum, q) => sum + moneyCents(q.value), 0n),
            ),
          };
        })
      : null,
  };
}
