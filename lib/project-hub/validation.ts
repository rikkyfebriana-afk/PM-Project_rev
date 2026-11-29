import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import { operationDate, operationPhases } from '../operations/validation.ts';

const text = (max: number) => z.string().trim().max(max).default('');
const optionalDate = z.union([z.literal(''), operationDate]).default('');
const identity = {
  id: text(128),
  projectId: z.string().min(1).max(128),
  updatedAt: text(40),
};
const code = z.string().normalize('NFKC').trim().toUpperCase().min(1).max(80);
export const maxHubQuantity = '99999999999999.9999';
export const hubQuantity = z
  .string()
  .trim()
  .regex(
    /^\d{1,14}(?:\.\d{1,4})?$/,
    'Jumlah maksimal empat desimal, gunakan titik desimal.',
  )
  .transform((value) => new Prisma.Decimal(value).toFixed(4));
const positiveQuantity = hubQuantity.refine(
  (value) => new Prisma.Decimal(value).gt(0),
  'Jumlah harus lebih dari nol.',
);
export const packageTemplates = {
  SUPPLY: ['DELIVERY'],
  FABRICATION: ['PRODUCTION', 'FAT', 'DELIVERY'],
  INSTALLATION: ['PRODUCTION', 'FAT', 'DELIVERY', 'INSTALLATION', 'BAST'],
} as const;
function version(
  value: { id: string; updatedAt: string },
  ctx: z.RefinementCtx,
) {
  if (value.id && !z.iso.datetime().safeParse(value.updatedAt).success)
    ctx.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Versi data tidak valid. Muat ulang halaman.',
    });
}
export const projectSiteSchema = z
  .object({
    ...identity,
    code,
    name: z.string().trim().min(2).max(200),
    address: text(1000),
    responsible: text(160),
    notes: text(4000),
  })
  .superRefine(version);

const phaseList = z
  .preprocess(
    (value) => {
      if (typeof value !== 'string') return value;
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    },
    z.array(z.enum(operationPhases)).min(1).max(5),
  )
  .transform((value) =>
    operationPhases.filter((phase) => value.includes(phase)),
  );
export const projectPackageSchema = z
  .object({
    ...identity,
    siteId: text(128),
    code,
    name: z.string().trim().min(2).max(200),
    unit: z.string().normalize('NFKC').trim().toUpperCase().min(1).max(32),
    quantity: positiveQuantity,
    serialNumbers: text(2000),
    responsible: text(160),
    template: z.enum(['SUPPLY', 'FABRICATION', 'INSTALLATION']),
    requiredPhases: phaseList,
    plannedStart: optionalDate,
    plannedFinish: optionalDate,
    notes: text(4000),
  })
  .superRefine((value, ctx) => {
    version(value, ctx);
    if (
      value.plannedStart &&
      value.plannedFinish &&
      value.plannedStart > value.plannedFinish
    )
      ctx.addIssue({
        code: 'custom',
        path: ['plannedFinish'],
        message: 'Tanggal rencana selesai harus sesudah mulai.',
      });
  });

export const operationDetailsSchema = z.object({
  drawingRef: text(200),
  inspector: text(160),
  testResult: z
    .enum(['', 'NOT_TESTED', 'PASSED', 'PARTIAL', 'REWORK'])
    .default(''),
  carrier: text(160),
  vehicleNo: text(80),
  destination: text(500),
  recipient: text(160),
  condition: text(500),
  siteReadiness: text(1000),
  serialNumbers: text(2000),
  blocker: text(2000),
  nextAction: text(1000),
  nextActionDue: optionalDate,
  checklist: z
    .array(
      z.object({ title: z.string().trim().min(1).max(200), done: z.boolean() }),
    )
    .max(50)
    .default([]),
});
export type PackageOperationDetails = z.infer<typeof operationDetailsSchema>;
export const packageOperationSchema = z
  .object({
    ...identity,
    packageId: z.string().min(1).max(128),
    planTaskId: text(128),
    requestId: text(36),
    phase: z.enum(operationPhases),
    title: z.string().trim().min(3).max(180),
    plannedDate: operationDate,
    plannedStart: optionalDate,
    actualStart: optionalDate,
    actualFinish: optionalDate,
    targetQty: positiveQuantity,
    actualQty: hubQuantity,
    acceptedQty: hubQuantity.default('0'),
    progressPct: text(10),
    status: z.enum(['UPCOMING', 'AT_RISK', 'OVERDUE', 'COMPLETED']),
    notes: text(4000),
    referenceNo: text(100),
    responsible: text(120),
    reopenReason: text(1000),
    details: z.preprocess((value) => {
      if (typeof value !== 'string') return value;
      if (value.length > 24000) return null;
      try {
        return JSON.parse(value || '{}');
      } catch {
        return null;
      }
    }, operationDetailsSchema),
  })
  .superRefine((value, ctx) => {
    version(value, ctx);
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (!value.id && !z.uuid().safeParse(value.requestId).success)
      issue(
        'requestId',
        'Identitas permintaan tidak valid. Tutup lalu buka formulir kembali.',
      );
    const target = new Prisma.Decimal(value.targetQty),
      actual = new Prisma.Decimal(value.actualQty),
      accepted = new Prisma.Decimal(value.acceptedQty);
    if (actual.gt(target))
      issue('actualQty', 'Realisasi melebihi target batch.');
    if (accepted.gt(actual))
      issue('acceptedQty', 'Jumlah diterima melebihi jumlah dikirim.');
    if (value.phase !== 'DELIVERY' && !accepted.eq(0))
      issue('acceptedQty', 'Jumlah diterima hanya untuk Delivery.');
    const earned = value.phase === 'DELIVERY' ? accepted : actual;
    if ((value.status === 'COMPLETED') !== earned.eq(target))
      issue(
        'status',
        'Selesai harus mencapai seluruh target batch; target penuh harus berstatus selesai.',
      );
    if ((actual.gt(0) || accepted.gt(0)) && !value.actualStart)
      issue(
        'actualStart',
        'Isi tanggal mulai aktual untuk realisasi yang sudah berjalan.',
      );
    if ((value.status === 'COMPLETED') !== Boolean(value.actualFinish))
      issue(
        'actualFinish',
        'Selesai membutuhkan tanggal selesai aktual; kosongkan tanggal selesai bila belum selesai.',
      );
    if (
      value.actualFinish &&
      (!value.actualStart || value.actualFinish < value.actualStart)
    )
      issue('actualFinish', 'Tanggal aktual tidak berurutan.');
    if (value.plannedStart && value.plannedStart > value.plannedDate)
      issue('plannedDate', 'Target selesai harus sesudah rencana mulai.');
    if (
      value.phase === 'FAT' &&
      actual.gt(0) &&
      !['PASSED', 'PARTIAL'].includes(value.details.testResult)
    )
      issue(
        'details',
        'Realisasi FAT adalah jumlah lulus. Pilih hasil Lulus atau Sebagian lulus.',
      );
    if (
      value.phase === 'FAT' &&
      value.status === 'COMPLETED' &&
      value.details.testResult !== 'PASSED'
    )
      issue('details', 'FAT selesai harus memiliki hasil Lulus untuk seluruh target batch.');
    if (
      value.phase === 'DELIVERY' &&
      accepted.gt(0) &&
      (!value.details.recipient.trim() || !value.details.condition.trim())
    )
      issue(
        'details',
        'Isi nama penerima dan kondisi barang untuk jumlah Delivery yang diterima.',
      );
    if (
      value.status === 'COMPLETED' &&
      value.details.checklist.some((item) => !item.done)
    )
      issue('details', 'Selesaikan seluruh checklist sebelum menutup batch.');
  });
export type ProjectSiteInput = z.infer<typeof projectSiteSchema>;
export type ProjectPackageInput = z.infer<typeof projectPackageSchema>;
export type PackageOperationInput = z.infer<typeof packageOperationSchema>;
export class ProjectHubError extends Error {}
