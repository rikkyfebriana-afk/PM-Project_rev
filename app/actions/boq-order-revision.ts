'use server';

import { z } from 'zod';
import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { getCurrentUser, isLocalDemoMode } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { prisma } from '@/lib/prisma';
import { lockEditableProject } from '@/lib/operations/transaction';
import type { MutationState } from '@/lib/operations/validation';
import { validateBoqImportPayload } from '@/lib/boq/validation';
import {
  loadBoqOrderPackages,
  orderBasisWrite,
} from '@/lib/boq/order-basis-server';
import { orderBasisIsStale, readOrderAllocations } from '@/lib/boq/order-basis';

const schema = z.object({
  projectId: z.string().min(1).max(128),
  boqId: z.string().min(1).max(128),
  expectedVersion: z.coerce.number().int().min(1),
  confirm: z.literal('yes'),
});

export async function refreshOrderBoqRevision(
  _: MutationState,
  form: FormData,
): Promise<MutationState & { reviewUrl?: string }> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode())
    return {
      status: 'error',
      message: 'Revisi kebutuhan hanya untuk Admin atau Project Manager.',
    };
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: 'Periksa proyek, versi BoQ, dan konfirmasi revisi kebutuhan.',
    };
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const project = await lockEditableProject(
          tx,
          parsed.data.projectId,
          user,
        );
        if (['CLOSED', 'CANCELLED'].includes(project.status))
          throw new Error(
            'Buka kembali proyek sebelum merevisi kebutuhan BoQ.',
          );
        const source = await tx.boq.findFirst({
          where: { id: parsed.data.boqId, projectId: project.id },
          include: {
            items: { orderBy: [{ sortOrder: 'asc' }, { itemNo: 'asc' }] },
          },
        });
        if (!source) throw new Error('BoQ tidak ditemukan pada proyek ini.');
        const packages = await loadBoqOrderPackages(tx, project.id);
        const payload = validateBoqImportPayload(
          {
            projectId: project.id,
            fileName: 'Revisi kebutuhan pesanan',
            sheetName: 'Order quantity revision',
            rows: source.items.map((item) => ({
              itemNo: item.itemNo,
              itemCode: item.itemCode,
              itemType: item.itemType,
              description: item.description,
              unit: item.unit,
              quantity: item.quantity.toFixed(4),
              unitPrice: item.unitPrice.toFixed(2),
              quantityBasis: item.quantityBasis,
              ...(item.quantityBasis === 'PER_ORDER_UNIT'
                ? {
                    orderAllocations: readOrderAllocations(
                      item.orderAllocations,
                    ).map((row) => ({
                      packageId: row.packageId,
                      quantityPerUnit: row.quantityPerUnit,
                    })),
                  }
                : {}),
            })),
          },
          packages,
        );
        if (!payload.success)
          throw new Error(
            payload.issues
              .slice(0, 5)
              .map((issue) => issue.message)
              .join(' '),
          );
        const sourceHash = createHash('sha256')
          .update(
            `boq-order-revision:v1\n${source.id}\n${payload.data.sourceHash}`,
          )
          .digest('hex');
        const duplicate = await tx.boq.findFirst({
          where: { projectId: project.id, sourceHash },
          select: { id: true, version: true, status: true },
        });
        if (duplicate) {
          if (!['DRAFT', 'APPROVED'].includes(duplicate.status))
            throw new Error(
              `Revisi kebutuhan tersimpan pada revisi historis BoQ versi ${duplicate.version} yang sudah tidak aktif. Buka revisi terbaru untuk melanjutkan.`,
            );
          return {
            id: duplicate.id,
            message: `Revisi kebutuhan sudah tersimpan sebagai BoQ versi ${duplicate.version} (${duplicate.status}).`,
          };
        }
        const latest = await tx.boq.findFirst({
          where: { projectId: project.id },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        if (latest?.version !== parsed.data.expectedVersion)
          throw new Error(
            'Revisi BoQ sudah berubah. Muat ulang dan periksa revisi terbaru.',
          );
        const currentDraft = await tx.boq.findFirst({
          where: { projectId: project.id, status: 'DRAFT' },
          select: { id: true },
        });
        if (
          (currentDraft && currentDraft.id !== source.id) ||
          (!currentDraft && source.status !== 'APPROVED')
        )
          throw new Error(
            'Gunakan Draft terbaru atau baseline Approved saat membuat revisi kebutuhan.',
          );
        if (
          !source.items.some((item) =>
            orderBasisIsStale(
              item.quantityBasis,
              item.orderAllocations,
              packages,
            ),
          )
        )
          throw new Error(
            'Jumlah dan satuan pesanan sudah sesuai dengan BoQ ini; tidak perlu revisi kebutuhan.',
          );
        await tx.boq.updateMany({
          where: { projectId: project.id, status: 'DRAFT' },
          data: { status: 'SUPERSEDED' },
        });
        const revision = await tx.boq.create({
          data: {
            projectId: project.id,
            version: latest.version + 1,
            status: 'DRAFT',
            createdById: user.id,
            sourceHash,
            sourceFileName: 'Revisi kebutuhan pesanan',
            sourceSheetName: 'Order quantity revision',
          },
        });
        await tx.boqItem.createMany({
          data: payload.data.rows.map((row, sortOrder) => ({
            ...row,
            ...orderBasisWrite(row),
            boqId: revision.id,
            sortOrder,
          })),
        });
        await tx.auditLog.create({
          data: {
            userId: user.id,
            projectId: project.id,
            entityType: 'Boq',
            entityId: revision.id,
            action: 'BOQ_ORDER_REQUIREMENTS_REVISED',
            metadata: {
              sourceBoqId: source.id,
              sourceVersion: source.version,
              version: revision.version,
              itemCount: payload.data.rows.length,
              totalValue: payload.data.totalValue,
            },
          },
        });
        return {
          id: revision.id,
          message: `Draft revisi kebutuhan versi ${revision.version} dibuat. Periksa jumlah material dan HPP, lalu setujui untuk memperbarui baseline dan budget.`,
        };
      },
      { timeout: 20000, maxWait: 10000 },
    );
    for (const path of [
      '/boq',
      '/boq/materials',
      '/projects',
      '/finance',
      '/materials',
      '/dashboard',
      '/reports',
    ])
      revalidatePath(path);
    return {
      status: 'success',
      message: result.message,
      reviewUrl: `/boq?projectId=${encodeURIComponent(parsed.data.projectId)}&revisionId=${encodeURIComponent(result.id)}`,
    };
  } catch (error) {
    return {
      status: 'error',
      message:
        error instanceof Error && !('code' in error)
          ? error.message
          : 'Revisi kebutuhan belum dapat dibuat. Muat ulang halaman dan coba kembali.',
    };
  }
}
