import type { OperationPhase } from '@/lib/operations/validation';
import type { HubOperationDetails, HubTab } from '@/lib/project-hub/types';

export const phaseLabels: Record<string, string> = {
  PLANNING: 'Perencanaan',
  ENGINEERING: 'Engineering',
  PROCUREMENT: 'Pengadaan',
  PRODUCTION: 'Fabrication',
  FAT: 'FAT',
  DELIVERY: 'Delivery',
  INSTALLATION: 'Instalasi',
  BAST: 'BAST',
  CLOSED: 'Selesai',
};
export const statusLabels: Record<string, string> = {
  ACTIVE: 'Aktif',
  ON_HOLD: 'Ditunda',
  CLOSED: 'Selesai',
  CANCELLED: 'Dibatalkan',
  UPCOMING: 'Berjalan',
  AT_RISK: 'Perlu perhatian',
  OVERDUE: 'Terlambat',
  COMPLETED: 'Selesai',
  ON_TRACK: 'Sesuai rencana',
  ATTENTION: 'Perlu perhatian',
  CRITICAL: 'Kritis',
  OPEN: 'Terbuka',
  IN_PROGRESS: 'Dikerjakan',
  BLOCKED: 'Terhambat',
  RESOLVED: 'Diselesaikan',
  DRAFT: 'Draft',
  APPROVED: 'Disetujui',
  SUPERSEDED: 'Revisi terdahulu',
};
export const tabLabels: Record<HubTab, string> = {
  overview: 'Ringkasan',
  planning: 'Perencanaan & BoQ',
  fabrication: 'Fabrication',
  fat: 'FAT',
  delivery: 'Delivery',
  'site-work': 'Site Work & BAST',
  documents: 'Dokumen',
  history: 'Riwayat',
};
export const phaseTabs: Record<OperationPhase, HubTab> = {
  PRODUCTION: 'fabrication',
  FAT: 'fat',
  DELIVERY: 'delivery',
  INSTALLATION: 'site-work',
  BAST: 'site-work',
};
export const templatePhases: Record<string, OperationPhase[]> = {
  SUPPLY: ['DELIVERY'],
  FABRICATION: ['PRODUCTION', 'FAT', 'DELIVERY'],
  INSTALLATION: ['PRODUCTION', 'FAT', 'DELIVERY', 'INSTALLATION', 'BAST'],
};
export const templateLabels: Record<string, string> = {
  SUPPLY: 'Supply material',
  FABRICATION: 'Fabrication & supply',
  INSTALLATION: 'Supply & installation',
};
export const allPhases: OperationPhase[] = [
  'PRODUCTION',
  'FAT',
  'DELIVERY',
  'INSTALLATION',
  'BAST',
];
export const secondaryButton =
  'inline-flex min-h-9 items-center justify-center gap-2 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17364a] hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40';
export const emptyDetails: HubOperationDetails = {
  drawingRef: '',
  inspector: '',
  testResult: 'NOT_TESTED',
  carrier: '',
  vehicleNo: '',
  destination: '',
  recipient: '',
  condition: '',
  siteReadiness: '',
  serialNumbers: '',
  blocker: '',
  nextAction: '',
  nextActionDue: '',
  checklist: [],
};
export function qty(value: string | null | undefined) {
  if (value == null || value === '') return '—';
  const [whole, fraction = ''] = value.split('.');
  if (!/^-?\d+$/.test(whole)) return value;
  const decimal = fraction.replace(/0+$/, '');
  return `${BigInt(whole).toLocaleString('id-ID')}${decimal ? `,${decimal}` : ''}`;
}
export function date(value: string | null | undefined) {
  if (!value) return '—';
  const parsed = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}
export function scaledQuantity(value: string) {
  if (!/^\d{1,14}(?:\.\d{1,4})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
}
export function earnedProgress(actual: string, target: string) {
  const a = scaledQuantity(actual),
    t = scaledQuantity(target);
  if (a === null || t === null || t === 0n) return '0';
  const rounded = (a * 10000n + t / 2n) / t;
  const points = a >= t ? 10000n : rounded >= 10000n ? 9999n : rounded;
  return `${points / 100n}.${String(points % 100n).padStart(2, '0')}`;
}
