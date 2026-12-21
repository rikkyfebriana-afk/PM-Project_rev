'use server';
import { revalidatePath } from 'next/cache';
import { getCurrentUser, isLocalDemoMode } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { prisma } from '@/lib/prisma';
import { lockEditableProject } from '@/lib/operations/transaction';
import type { MutationState } from '@/lib/operations/validation';
import {
  customerPoSchema,
  customerPoDocumentDeleteSchema,
} from '@/lib/customer-po/validation';
import { dateOnlyInTimeZone } from '@/lib/business-date';

class CustomerPoDocumentError extends Error {}

export async function deleteCustomerPoDocument(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode())
    return {
      status: 'error',
      message:
        'Hanya Admin atau Project Manager yang dapat menghapus dokumen PO.',
    };
  const parsed = customerPoDocumentDeleteSchema.safeParse(
    Object.fromEntries(form),
  );
  if (!parsed.success)
    return {
      status: 'error',
      message: 'Pilih dokumen PO dan konfirmasi penghapusannya.',
    };
  const { projectId, documentId } = parsed.data;
  try {
    const duplicate = await prisma.$transaction(
      async (tx) => {
        // Use the same project -> document lock order as upload completion/archival.
        // Cleanup of an uploaded PO is also allowed on Closed/Cancelled projects.
        await lockEditableProject(tx, projectId, user);
        await tx.$queryRaw`
        SELECT "id" FROM "Document"
        WHERE "id"=${documentId} AND "projectId"=${projectId} FOR UPDATE
      `;
        const document = await tx.document.findFirst({
          where: { id: documentId, projectId, category: 'PURCHASE_ORDER' },
          select: {
            id: true,
            originalName: true,
            status: true,
            deletedAt: true,
          },
        });
        if (!document || document.status !== 'READY')
          throw new CustomerPoDocumentError(
            'Dokumen PO tidak ditemukan atau belum siap.',
          );
        if (document.deletedAt) return true;
        const deletedAt = new Date();
        const result = await tx.document.updateMany({
          where: {
            id: documentId,
            projectId,
            category: 'PURCHASE_ORDER',
            status: 'READY',
            deletedAt: null,
          },
          data: { deletedAt },
        });
        if (result.count !== 1)
          throw new CustomerPoDocumentError(
            'Dokumen telah berubah. Muat ulang daftar dokumen PO.',
          );
        await tx.auditLog.create({
          data: {
            userId: user.id,
            projectId,
            entityType: 'Document',
            entityId: document.id,
            action: 'CUSTOMER_PO_DOCUMENT_DELETED',
            metadata: {
              originalName: document.originalName,
              category: 'PURCHASE_ORDER',
              deletedAt: deletedAt.toISOString(),
            },
          },
        });
        return false;
      },
      { maxWait: 10000, timeout: 15000 },
    );
    for (const path of [
      '/customer-po',
      '/dashboard',
      '/projects',
      `/projects/${projectId}`,
      '/reports',
      '/reports/customer',
    ])
      revalidatePath(path);
    return {
      status: 'success',
      message: duplicate
        ? 'Dokumen PO ini sudah dihapus.'
        : 'Dokumen PO berhasil dihapus.',
    };
  } catch (error) {
    return {
      status: 'error',
      message:
        error instanceof CustomerPoDocumentError
          ? error.message
          : 'Dokumen PO belum dapat dihapus. Muat ulang halaman lalu coba lagi.',
    };
  }
}

export async function saveCustomerPo(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode())
    return {
      status: 'error',
      message:
        'Hanya Admin atau Project Manager yang dapat memperbarui PO Customer.',
    };
  const parsed = customerPoSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: parsed.error.issues.map((i) => i.message).join(' '),
    };
  try {
    const today = dateOnlyInTimeZone(
      new Date(),
      process.env.APP_TIME_ZONE || 'Asia/Jakarta',
    )
      .toISOString()
      .slice(0, 10);
    if (parsed.data.customerPoCompletedDate > today)
      throw new Error('Tanggal selesai PO tidak boleh di masa depan.');
    await prisma.$transaction(async (tx) => {
      const { projectId, updatedAt, ...fields } = parsed.data;
      const p = await lockEditableProject(tx, projectId, user);
      if (p.updatedAt.toISOString() !== updatedAt)
        throw new Error(
          'Data proyek sudah berubah. Muat ulang sebelum menyimpan PO.',
        );
      if (p.quotationId && fields.clientName !== p.clientName)
        throw new Error('Lepaskan hubungan SPH sebelum mengganti customer PO.');
      // Update the existing project's value, never add it to previous revenue.
      await tx.project.update({
        where: { id: p.id },
        data: {
          ...fields,
          customerPoDate: new Date(`${fields.customerPoDate}T00:00:00Z`),
          customerPoCompletedDate: fields.customerPoCompletedDate
            ? new Date(`${fields.customerPoCompletedDate}T00:00:00Z`)
            : null,
          customerPoDelivery: fields.customerPoDelivery
            ? new Date(`${fields.customerPoDelivery}T00:00:00Z`)
            : null,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          projectId: p.id,
          entityType: 'CustomerPO',
          entityId: p.id,
          action: p.customerPoNumber
            ? 'CUSTOMER_PO_UPDATED'
            : 'CUSTOMER_PO_CREATED',
          metadata: {
            before: {
              customerPoNumber: p.customerPoNumber,
              customerPoCompletedDate:
                p.customerPoCompletedDate?.toISOString().slice(0, 10) ?? '',
              customerPoStatus: p.customerPoStatus,
              poValue: p.poValue.toString(),
              customerPoTax: p.customerPoTax.toString(),
              clientName: p.clientName,
              customerPoDate:
                p.customerPoDate?.toISOString().slice(0, 10) ?? '',
              customerPoDelivery:
                p.customerPoDelivery?.toISOString().slice(0, 10) ?? '',
              customerPoDescription: p.customerPoDescription,
              customerPoNotes: p.customerPoNotes,
            },
            after: fields,
          },
        },
      });
    });
    revalidatePath('/projects/[id]', 'page');
    for (const path of [
      '/customer-po',
      '/projects',
      '/dashboard',
      '/finance',
      '/reports',
      '/quotations',
      '/invoices',
    ])
      revalidatePath(path);
    return {
      status: 'success',
      message:
        'PO Customer tersimpan. Nilai proyek dan dashboard telah disinkronkan.',
    };
  } catch (e) {
    return {
      status: 'error',
      message:
        e instanceof Error && !('code' in e)
          ? e.message
          : 'PO belum dapat disimpan. Silakan coba lagi.',
    };
  }
}
