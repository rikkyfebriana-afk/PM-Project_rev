import 'server-only';
import { createHash } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import type { CurrentUser } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { prisma } from '@/lib/prisma';
import { editableProjectWhere } from '@/lib/projects/access';
import type { BoqImportResult, BoqRemovalPayload } from './types';
import { MAX_BOQ_IMPORT_ROWS } from './types';
import { readOrderAllocations } from './order-basis';
import { orderBasisWrite } from './order-basis-server';
import {
  boqRemovalPayloadHash,
  boqRemovalRequestAuditId,
  normalizedRemovalCode,
  validateBoqRemovalPayload,
} from './removal-validation';

const CostDecimal = Prisma.Decimal.clone({ precision: 40 });
const REMOVAL_ACTION = 'BOQ_ITEM_REMOVAL_DRAFTED';

export class BoqRemovalError extends Error {
  constructor(
    message: string,
    readonly status: 'error' | 'conflict' = 'error',
  ) {
    super(message);
    this.name = 'BoqRemovalError';
  }
}

function stale(
  message = 'Revisi BoQ sudah berubah. Muat ulang halaman sebelum menghapus item.',
) {
  return new BoqRemovalError(message, 'conflict');
}

function record(value: Prisma.JsonValue | null): Prisma.JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : null;
}

function reviewUrl(projectId: string, boqId: string) {
  return `/boq?projectId=${encodeURIComponent(projectId)}&revisionId=${encodeURIComponent(boqId)}`;
}

type RemovalOutcome = {
  duplicate: boolean;
  boq: BoqImportResult;
  reviewUrl: string;
};

export async function removeBoqItemInTransaction(
  tx: Prisma.TransactionClient,
  actor: CurrentUser,
  input: BoqRemovalPayload,
): Promise<RemovalOutcome> {
  if (!hasFullAccess(actor.role))
    throw new BoqRemovalError(
      'Hanya Admin atau Project Manager yang dapat menghapus item BoQ.',
    );

  const parsed = validateBoqRemovalPayload(input);
  if (!parsed.success)
    throw new BoqRemovalError(
      'Permintaan hapus tidak valid. Isi alasan dan konfirmasi penghapusan.',
    );
  input = parsed.data;
  const payloadHash = boqRemovalPayloadHash(actor.id, input);
  const auditId = boqRemovalRequestAuditId(input.requestId);
  const materialTarget = 'materialId' in input ? input : null;
  const boqTarget = 'boqId' in input ? input : null;
  const locator = materialTarget
    ? await tx.material.findUnique({
        where: { id: materialTarget.materialId },
        select: { projectId: true },
      })
    : await tx.boq.findUnique({
        where: { id: boqTarget!.boqId },
        select: { projectId: true },
      });
  if (!locator)
    throw new BoqRemovalError('Item BoQ tidak ditemukan atau akses ditolak.');

  // Match import, manual revision, approval, material and project writer lock order.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${locator.projectId}, 0))`;
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Project"
    WHERE "id" = ${locator.projectId} AND "deletedAt" IS NULL FOR UPDATE
  `;
  const project =
    locked.length === 1
      ? await tx.project.findFirst({
          where: { id: locator.projectId, ...editableProjectWhere(actor) },
          select: { id: true, status: true },
        })
      : null;
  if (!project)
    throw new BoqRemovalError(
      'Proyek tidak ditemukan atau akses edit ditolak.',
    );
  if (project.status === 'CANCELLED')
    throw new BoqRemovalError(
      'Proyek dibatalkan. Buka kembali proyek sebelum mengoreksi item BoQ.',
    );

  const previous = await tx.auditLog.findUnique({ where: { id: auditId } });
  if (previous) {
    const metadata = record(previous.metadata);
    if (
      previous.action !== REMOVAL_ACTION ||
      previous.userId !== actor.id ||
      previous.projectId !== project.id ||
      metadata?.payloadHash !== payloadHash ||
      metadata.requestId !== input.requestId ||
      !previous.entityId
    )
      throw stale(
        'Nomor permintaan sudah digunakan untuk perubahan lain. Muat ulang form.',
      );
    const correction = await tx.boq.findFirst({
      where: { id: previous.entityId, projectId: project.id },
      include: { items: { select: { lineTotal: true } } },
    });
    if (!correction || correction.sourceHash !== metadata.correctionSourceHash)
      throw stale(
        'Revisi koreksi sebelumnya tidak dapat diverifikasi. Muat ulang daftar BoQ.',
      );
    return {
      duplicate: true,
      boq: {
        id: correction.id,
        version: correction.version,
        itemCount: correction.items.length,
        totalValue: correction.items
          .reduce((sum, item) => sum.plus(item.lineTotal), new CostDecimal(0))
          .toFixed(2),
      },
      reviewUrl: reviewUrl(project.id, correction.id),
    };
  }

  const material = materialTarget
    ? await tx.material.findFirst({
        where: {
          id: materialTarget.materialId,
          projectId: project.id,
          isActive: true,
        },
      })
    : null;
  if (materialTarget && (!material || !material.boqItemId))
    throw new BoqRemovalError(
      'Material aktif yang terhubung ke BoQ tidak ditemukan.',
    );
  if (
    materialTarget &&
    material!.updatedAt.toISOString() !==
      materialTarget.expectedMaterialUpdatedAt
  )
    throw stale(
      'Material sudah berubah sejak form dibuka. Muat ulang halaman sebelum menghapus.',
    );
  const linkedItem = material
    ? await tx.boqItem.findUnique({
        where: { id: material.boqItemId! },
        select: { id: true, boqId: true },
      })
    : null;
  if (material && !linkedItem)
    throw stale('Hubungan material dengan BoQ berubah. Muat ulang halaman.');
  const source = await tx.boq.findFirst({
    where: { id: boqTarget?.boqId ?? linkedItem!.boqId, projectId: project.id },
    include: {
      items: {
        orderBy: [{ sortOrder: 'asc' }, { itemNo: 'asc' }],
        take: MAX_BOQ_IMPORT_ROWS + 1,
      },
    },
  });
  if (!source)
    throw new BoqRemovalError('BoQ sumber tidak ditemukan atau akses ditolak.');
  if (source.status === 'SUPERSEDED')
    throw stale('Revisi Superseded hanya baca. Buka revisi BoQ terbaru.');
  if (materialTarget && source.status !== 'APPROVED')
    throw stale(
      'Material tidak lagi terhubung ke baseline Approved. Buka revisi BoQ terbaru.',
    );
  if (source.items.length > MAX_BOQ_IMPORT_ROWS)
    throw new BoqRemovalError(
      'Koreksi hapus dibatasi maksimal 1.000 item per revisi.',
    );
  const removed = source.items.find(
    (item) => item.id === (boqTarget?.itemId ?? linkedItem!.id),
  );
  if (!removed)
    throw stale(
      'Item tidak ditemukan pada revisi BoQ yang dipilih. Muat ulang halaman.',
    );
  if (materialTarget && removed.itemType !== 'MATERIAL')
    throw new BoqRemovalError(
      'Material tidak terhubung ke item MATERIAL yang valid.',
    );

  const [latest, drafts] = await Promise.all([
    tx.boq.aggregate({
      where: { projectId: project.id },
      _max: { version: true },
    }),
    tx.boq.findMany({
      where: { projectId: project.id, status: 'DRAFT' },
      select: { id: true, version: true },
    }),
  ]);
  const latestVersion = latest._max.version ?? 0;
  if (boqTarget && boqTarget.expectedLatestVersion !== latestVersion)
    throw stale();
  if (source.status === 'APPROVED' && drafts.length)
    throw stale(
      `Draft versi ${Math.max(...drafts.map((draft) => draft.version))} sudah tersedia. Buka Draft tersebut untuk melanjutkan koreksi.`,
    );
  if (
    source.status === 'DRAFT' &&
    (source.version !== latestVersion ||
      drafts.some((draft) => draft.id !== source.id))
  )
    throw stale(
      'Draft yang dipilih bukan satu-satunya revisi terbaru. Muat ulang halaman.',
    );

  const removedNormalizedCode =
    removed.itemType === 'MATERIAL' && removed.itemCode
      ? normalizedRemovalCode(removed.itemCode)
      : null;
  const matchingMaterials =
    removed.itemType === 'MATERIAL'
      ? (
          await tx.material.findMany({ where: { projectId: project.id } })
        ).filter(
          (entry) =>
            entry.boqItemId === removed.id ||
            entry.id === material?.id ||
            (removedNormalizedCode !== null &&
              ((entry.normalizedCode !== null &&
                normalizedRemovalCode(entry.normalizedCode) ===
                  removedNormalizedCode) ||
                (entry.code !== null &&
                  normalizedRemovalCode(entry.code) ===
                    removedNormalizedCode))),
        )
      : [];
  if (
    matchingMaterials.some(
      (entry) =>
        entry.orderedQty.gt(0) ||
        entry.receivedQty.gt(0) ||
        entry.installedQty.gt(0) ||
        entry.warehouseIssuedQty.gt(0),
    )
  )
    throw new BoqRemovalError(
      'Item belum dapat dihapus karena memiliki jumlah dipesan, diterima, terpasang, atau pengeluaran gudang. Selesaikan koreksi transaksi material terlebih dahulu.',
    );

  const remaining = source.items.filter((item) => item.id !== removed.id);
  const originalItem = {
    quantityBasis: removed.quantityBasis,
    orderAllocations: removed.orderAllocations,
    id: removed.id,
    itemNo: removed.itemNo,
    itemCode: removed.itemCode,
    itemType: removed.itemType,
    sortOrder: removed.sortOrder,
    description: removed.description,
    unit: removed.unit,
    quantity: removed.quantity.toFixed(4),
    unitPrice: removed.unitPrice.toFixed(2),
    lineTotal: removed.lineTotal.toFixed(2),
  };
  const clonedRows = remaining.map((item) => ({
    quantityBasis: item.quantityBasis,
    orderAllocations: item.orderAllocations,
    itemNo: item.itemNo,
    itemCode: item.itemCode,
    itemType: item.itemType,
    sortOrder: item.sortOrder,
    description: item.description,
    unit: item.unit,
    quantity: item.quantity.toFixed(4),
    unitPrice: item.unitPrice.toFixed(2),
    lineTotal: item.lineTotal.toFixed(2),
  }));
  const sourceHash = createHash('sha256')
    .update(
      JSON.stringify({
        operation: 'BOQ_ITEM_REMOVAL_V1',
        actorId: actor.id,
        requestId: input.requestId,
        payloadHash,
        sourceBoqId: source.id,
        sourceHash: source.sourceHash,
        originalItem,
        remainingRows: clonedRows,
      }),
    )
    .digest('hex');
  const duplicate = await tx.boq.findUnique({
    where: { projectId_sourceHash: { projectId: project.id, sourceHash } },
    select: { id: true },
  });
  if (duplicate)
    throw stale(
      'Revisi koreksi sudah tersimpan. Muat ulang daftar BoQ untuk memeriksanya.',
    );
  const beforeTotal = source.items
    .reduce((sum, item) => sum.plus(item.lineTotal), new CostDecimal(0))
    .toFixed(2);
  const totalValue = remaining
    .reduce((sum, item) => sum.plus(item.lineTotal), new CostDecimal(0))
    .toFixed(2);

  if (source.status === 'DRAFT') {
    const superseded = await tx.boq.updateMany({
      where: { id: source.id, status: 'DRAFT' },
      data: { status: 'SUPERSEDED' },
    });
    if (superseded.count !== 1) throw stale();
  }
  const correction = await tx.boq.create({
    data: {
      projectId: project.id,
      createdById: actor.id,
      version: latestVersion + 1,
      status: 'DRAFT',
      sourceHash,
      sourceFileName: 'Koreksi hapus item web',
      sourceSheetName: 'Koreksi',
    },
    select: { id: true, version: true },
  });
  for (let offset = 0; offset < clonedRows.length; offset += 250)
    await tx.boqItem.createMany({
      data: clonedRows
        .slice(offset, offset + 250)
        .map((item) => ({
          ...item,
          ...orderBasisWrite({
            quantityBasis: item.quantityBasis,
            orderAllocations:
              item.quantityBasis === 'PER_ORDER_UNIT'
                ? readOrderAllocations(item.orderAllocations)
                : null,
          }),
          boqId: correction.id,
        })),
    });

  await tx.auditLog.create({
    data: {
      id: auditId,
      userId: actor.id,
      projectId: project.id,
      action: REMOVAL_ACTION,
      entityType: 'Boq',
      entityId: correction.id,
      metadata: {
        requestId: input.requestId,
        payloadHash,
        correctionSourceHash: sourceHash,
        source: materialTarget ? 'MATERIAL_REGISTER' : 'BOQ_COST',
        reason: input.reason,
        sourceBoqId: source.id,
        sourceVersion: source.version,
        sourceStatus: source.status,
        sourceSourceHash: source.sourceHash,
        sourceItemId: removed.id,
        removedNormalizedCode,
        originalItem,
        matchingMaterialIds: matchingMaterials.map((entry) => entry.id),
        materialId: material?.id ?? null,
        correctionBoqId: correction.id,
        version: correction.version,
        before: { itemCount: source.items.length, totalValue: beforeTotal },
        after: { itemCount: clonedRows.length, totalValue },
      },
    },
  });
  return {
    duplicate: false,
    boq: { ...correction, itemCount: clonedRows.length, totalValue },
    reviewUrl: reviewUrl(project.id, correction.id),
  };
}

export async function removeBoqItem(
  actor: CurrentUser,
  input: BoqRemovalPayload,
) {
  return prisma.$transaction(
    (tx) => removeBoqItemInTransaction(tx, actor, input),
    { timeout: 20000 },
  );
}
