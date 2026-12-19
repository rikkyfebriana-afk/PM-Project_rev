'use server';
import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  getCurrentUser,
  isLocalDemoMode,
  type CurrentUser,
} from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { prisma } from '@/lib/prisma';
import { lockEditableProject } from '@/lib/operations/transaction';
import {
  dailyTargetSchema,
  dailyTargetDeleteSchema,
} from '@/lib/team-targets/model';
import type { MutationState } from '@/lib/operations/validation';
import { Prisma, type DailyTarget } from '@/generated/prisma/client';

function snapshot(t: DailyTarget) {
  return {
    id: t.id,
    requestId: t.requestId,
    projectId: t.projectId,
    createdById: t.createdById,
    title: t.title,
    pic: t.pic,
    scheduledDate: t.scheduledDate.toISOString().slice(0, 10),
    originalDate: t.originalDate.toISOString().slice(0, 10),
    targetQty: t.targetQty.toString(),
    actualQty: t.actualQty.toString(),
    unit: t.unit,
    priority: t.priority,
    status: t.status,
    notes: t.notes,
    completedAt: t.completedAt?.toISOString() ?? null,
    deletedAt: t.deletedAt?.toISOString() ?? null,
    version: t.version,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}
type TargetInput = z.infer<typeof dailyTargetSchema>;
async function checkCreationReplay(
  tx: Prisma.TransactionClient,
  existing: DailyTarget,
  input: TargetInput,
) {
  const audit = await tx.auditLog.findFirst({
    where: {
      entityType: 'DailyTarget',
      entityId: existing.id,
      action: 'DAILY_TARGET_CREATED',
      userId: existing.createdById,
      projectId: existing.projectId,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { metadata: true },
  });
  const record = z.record(z.string(), z.unknown());
  const metadata = record.safeParse(audit?.metadata);
  const saved = metadata.success
    ? record.safeParse(metadata.data.after)
    : null;
  const after = saved?.success ? saved.data : null;
  // Creation history is immutable, so the original request remains a valid
  // retry after later realization, rescheduling, or descriptive corrections.
  // Old records without usable history can only acknowledge their current data.
  const original =
    after &&
    after.id === existing.id &&
    after.requestId === existing.requestId &&
    after.createdById === existing.createdById &&
    after.projectId === existing.projectId
      ? after
      : snapshot(existing);
  const parsed = dailyTargetSchema.safeParse({
    ...original,
    projectId: original.projectId ?? '',
    rescheduleReason: '',
  });
  if (
    !parsed.success ||
    parsed.data.projectId !== input.projectId ||
    parsed.data.title !== input.title ||
    parsed.data.pic !== input.pic ||
    parsed.data.scheduledDate !== input.scheduledDate ||
    !new Prisma.Decimal(parsed.data.targetQty).eq(input.targetQty) ||
    !new Prisma.Decimal(parsed.data.actualQty).eq(input.actualQty) ||
    parsed.data.unit !== input.unit ||
    parsed.data.priority !== input.priority ||
    parsed.data.status !== input.status ||
    parsed.data.notes !== input.notes
  )
    throw new Error(
      'Nomor permintaan sudah dipakai untuk target berbeda. Muat ulang formulir.',
    );
}
async function authorizeProject(
  tx: Prisma.TransactionClient,
  projectId: string | null,
  user: CurrentUser,
  allowClosed = false,
) {
  if (!projectId) {
    if (!hasFullAccess(user.role))
      throw new Error(
        'Aktivitas umum tanpa proyek hanya dapat dikelola Admin atau Project Manager.',
      );
    return;
  }
  const p = await lockEditableProject(tx, projectId, user);
  if (!allowClosed && ['CLOSED', 'CANCELLED'].includes(p.status))
    throw new Error(
      'Proyek sudah ditutup/dibatalkan. Buka kembali proyek sebelum mengubah target.',
    );
}
async function lockedTarget(
  tx: Prisma.TransactionClient,
  id: string,
  version: number,
  user: CurrentUser,
) {
  // Project first, then target: consistent with project operations; project cannot be reassigned.
  const found = await tx.dailyTarget.findUnique({ where: { id } });
  if (!found) throw new Error('Aktivitas tidak ditemukan atau akses ditolak.');
  await authorizeProject(tx, found.projectId, user);
  await tx.$queryRaw`SELECT "id" FROM "DailyTarget" WHERE "id"=${id} FOR UPDATE`;
  const task = await tx.dailyTarget.findUniqueOrThrow({ where: { id } });
  if (task.deletedAt)
    throw new Error('Target sudah dihapus. Muat ulang daftar aktivitas.');
  if (task.version !== version)
    throw new Error('Aktivitas sudah berubah. Muat ulang sebelum menyimpan.');
  return task;
}
function failure(e: unknown): MutationState {
  return {
    status: 'error',
    message:
      e instanceof Error && !('code' in e)
        ? e.message
        : 'Target belum dapat disimpan. Muat ulang dan coba lagi.',
  };
}
function refreshTargetViews() {
  revalidatePath('/team-targets');
  revalidatePath('/dashboard');
  revalidatePath('/projects/[id]', 'page');
  revalidatePath('/reports');
}
export async function saveDailyTarget(
  _: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode())
    return { status: 'error', message: 'Akses ubah Target Tim ditolak.' };
  const parsed = dailyTargetSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: parsed.error.issues.map((i) => i.message).join(' '),
    };
  try {
    const message = await prisma.$transaction(
      async (tx) => {
        const {
          id,
          requestId,
          version,
          projectId,
          rescheduleReason,
          ...fields
        } = parsed.data;
        const old = id ? await lockedTarget(tx, id, version, user) : null;
        if (old && (old.projectId ?? '') !== projectId)
          throw new Error(
            'Proyek aktivitas tidak dapat diganti. Batalkan aktivitas lama dan buat baru.',
          );
        if (!old) {
          await authorizeProject(tx, projectId || null, user);
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`daily:${requestId}`},0))`;
          const existing = await tx.dailyTarget.findUnique({
            where: { requestId },
          });
          if (existing) {
            if (existing.createdById !== user.id)
              throw new Error('Permintaan tidak valid. Muat ulang.');
            if (existing.deletedAt)
              throw new Error(
                'Target dari permintaan ini sudah dihapus. Muat ulang sebelum membuat target baru.',
              );
            await checkCreationReplay(tx, existing, parsed.data);
            return 'Permintaan ini sudah tersimpan. Tidak dibuat aktivitas ganda.';
          }
        }
        if (
          old &&
          old.scheduledDate.toISOString().slice(0, 10) !==
            fields.scheduledDate &&
          !rescheduleReason
        )
          throw new Error(
            'Isi alasan perubahan jadwal agar riwayat target tetap jelas.',
          );
        const data = {
          ...fields,
          scheduledDate: new Date(`${fields.scheduledDate}T00:00:00Z`),
          completedAt:
            fields.status === 'DONE' ? (old?.completedAt ?? new Date()) : null,
        };
        const saved = old
          ? await tx.dailyTarget.update({
              where: { id },
              data: { ...data, version: { increment: 1 } },
            })
          : await tx.dailyTarget.create({
              data: {
                ...data,
                requestId,
                projectId: projectId || null,
                createdById: user.id,
                originalDate: data.scheduledDate,
              },
            });
        await tx.auditLog.create({
          data: {
            userId: user.id,
            projectId: saved.projectId,
            entityType: 'DailyTarget',
            entityId: saved.id,
            action: old ? 'DAILY_TARGET_UPDATED' : 'DAILY_TARGET_CREATED',
            metadata: {
              before: old ? snapshot(old) : null,
              after: snapshot(saved),
              rescheduleReason,
            },
          },
        });
        return 'Target harian tersimpan. Progress proyek tidak diubah.';
      },
      { timeout: 15000 },
    );
    refreshTargetViews();
    return { status: 'success', message };
  } catch (e) {
    return failure(e);
  }
}
export async function completeDailyTarget(
  _: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode())
    return { status: 'error', message: 'Akses ubah Target Tim ditolak.' };
  const parsed = z
    .object({
      id: z.string().min(1).max(100),
      version: z.coerce.number().int().min(1),
      confirm: z.literal('yes'),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: 'Konfirmasi bahwa target aktivitas sudah tercapai.',
    };
  try {
    await prisma.$transaction(
      async (tx) => {
        const old = await lockedTarget(
          tx,
          parsed.data.id,
          parsed.data.version,
          user,
        );
        if (old.status === 'CANCELLED')
          throw new Error(
            'Aktivitas dibatalkan. Buka kembali melalui form ubah.',
          );
        const saved = await tx.dailyTarget.update({
          where: { id: old.id },
          data: {
            status: 'DONE',
            actualQty: Prisma.Decimal.max(old.actualQty, old.targetQty),
            completedAt: old.completedAt ?? new Date(),
            version: { increment: 1 },
          },
        });
        await tx.auditLog.create({
          data: {
            userId: user.id,
            projectId: old.projectId,
            entityType: 'DailyTarget',
            entityId: old.id,
            action: 'DAILY_TARGET_COMPLETED',
            metadata: { before: snapshot(old), after: snapshot(saved) },
          },
        });
      },
      { timeout: 15000 },
    );
    refreshTargetViews();
    return {
      status: 'success',
      message:
        'Aktivitas selesai. Realisasi minimal disamakan dengan target; progress proyek tetap.',
    };
  } catch (e) {
    return failure(e);
  }
}

export async function deleteDailyTarget(
  _: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode())
    return {
      status: 'error',
      message:
        'Hanya Admin atau Project Manager yang dapat menghapus Target Tim.',
    };
  const parsed = dailyTargetDeleteSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message:
        'Permintaan hapus tidak valid. Isi alasan minimal 5 karakter dan centang konfirmasi penghapusan.',
    };
  const input = parsed.data;
  const auditId = `daily-target-delete-${createHash('sha256').update(input.requestId).digest('hex')}`;
  const payloadHash = createHash('sha256')
    .update(
      JSON.stringify({
        operation: 'DAILY_TARGET_DELETE_V1',
        actorId: user.id,
        id: input.id,
        version: input.version,
        requestId: input.requestId,
        reason: input.reason,
        confirm: input.confirm,
      }),
    )
    .digest('hex');
  try {
    const duplicate = await prisma.$transaction(
      async (tx) => {
        const locator = await tx.dailyTarget.findUnique({
          where: { id: input.id },
          select: { projectId: true },
        });
        if (!locator)
          throw new Error('Aktivitas tidak ditemukan atau akses ditolak.');
        // Keep the project -> target order used by all other target writers.
        // Cleanup is allowed after project closure without reopening the project.
        await authorizeProject(tx, locator.projectId, user, true);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`daily-target-delete:${input.requestId}`},0))`;
        await tx.$queryRaw`SELECT "id" FROM "DailyTarget" WHERE "id"=${input.id} FOR UPDATE`;
        const target = await tx.dailyTarget.findUniqueOrThrow({
          where: { id: input.id },
        });
        const previous = await tx.auditLog.findUnique({
          where: { id: auditId },
        });
        if (previous) {
          const meta = previous.metadata;
          const record =
            meta && typeof meta === 'object' && !Array.isArray(meta)
              ? meta
              : null;
          const after = record?.after;
          const saved =
            after && typeof after === 'object' && !Array.isArray(after)
              ? after
              : null;
          if (
            previous.action !== 'DAILY_TARGET_DELETED' ||
            previous.entityType !== 'DailyTarget' ||
            previous.entityId !== target.id ||
            previous.userId !== user.id ||
            previous.projectId !== target.projectId ||
            record?.payloadHash !== payloadHash ||
            record?.requestId !== input.requestId ||
            !target.deletedAt ||
            saved?.deletedAt !== target.deletedAt.toISOString() ||
            saved?.version !== target.version
          )
            throw new Error(
              'Nomor permintaan hapus sudah dipakai untuk perubahan lain. Muat ulang form.',
            );
          return true;
        }
        if (target.deletedAt)
          throw new Error('Target sudah dihapus. Muat ulang daftar aktivitas.');
        if (target.version !== input.version)
          throw new Error(
            'Aktivitas sudah berubah. Muat ulang sebelum menghapus.',
          );
        const deleted = await tx.dailyTarget.update({
          where: { id: target.id },
          data: { deletedAt: new Date(), version: { increment: 1 } },
        });
        await tx.auditLog.create({
          data: {
            id: auditId,
            userId: user.id,
            projectId: target.projectId,
            entityType: 'DailyTarget',
            entityId: target.id,
            action: 'DAILY_TARGET_DELETED',
            metadata: {
              before: snapshot(target),
              after: snapshot(deleted),
              reason: input.reason,
              requestId: input.requestId,
              payloadHash,
            },
          },
        });
        return false;
      },
      { timeout: 15000 },
    );
    refreshTargetViews();
    return {
      status: 'success',
      message: duplicate
        ? 'Target ini sudah dihapus oleh permintaan yang sama. Riwayat tetap tersimpan.'
        : 'Target dihapus dari daftar dan ringkasan. Riwayat tetap tersimpan; progress proyek tidak diubah.',
    };
  } catch (e) {
    return failure(e);
  }
}
