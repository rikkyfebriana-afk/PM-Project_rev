'use server';
import { revalidatePath } from 'next/cache';
import { getCurrentUser, isLocalDemoMode } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import type { MutationState } from '@/lib/operations/validation';
import { ProjectOrderError } from '@/lib/project-orders/model';
import { projectOrderSchema } from '@/lib/project-orders/validation';
import { saveProjectOrderTransaction } from '@/lib/project-orders/transactions';

export async function saveProjectOrder(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  const actor = await getCurrentUser();
  if (!actor || !hasFullAccess(actor.role) || isLocalDemoMode())
    return {
      status: 'error',
      message:
        'Perubahan pesanan hanya untuk Admin atau Project Manager dengan database aktif.',
    };
  const parsed = projectOrderSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: parsed.error.issues.map((issue) => issue.message).join(' '),
    };
  try {
    const result = await saveProjectOrderTransaction(actor, parsed.data);
    revalidatePath('/projects/[id]', 'page');
    for (const path of [
      '/projects',
      '/boq',
      '/boq/materials',
      '/reports',
      '/reports/customer',
      '/dashboard',
      '/production',
      '/fat',
      '/delivery',
      '/site-work',
    ])
      revalidatePath(path);
    return {
      status: 'success',
      message: result.duplicate
        ? 'Rincian pesanan sudah tersimpan; tidak dibuat dua kali.'
        : result.requiresBoqReview
          ? 'Rincian pesanan tersimpan. Buat dan periksa revisi kebutuhan BoQ untuk jumlah pesanan terbaru.'
          : 'Rincian pesanan tersimpan.',
    };
  } catch (error) {
    if (
      error instanceof ProjectOrderError ||
      (error instanceof Error && !('code' in error))
    )
      return { status: 'error', message: error.message };
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : 'UNKNOWN';
    if (['P2002', 'P2024', 'P2028', 'P2034'].includes(code))
      return {
        status: 'error',
        message:
          'Data bertabrakan dengan perubahan lain. Muat ulang dan periksa pesanan terbaru.',
      };
    console.error('Project order update failed', { code });
    return {
      status: 'error',
      message:
        'Pesanan belum dapat disimpan. Muat ulang halaman dan coba kembali.',
    };
  }
}
