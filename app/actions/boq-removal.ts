'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser, isLocalDemoMode } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { BoqRemovalError, removeBoqItem } from '@/lib/boq/removal';
import { validateBoqRemovalPayload } from '@/lib/boq/removal-validation';
import type { BoqRemovalActionState, BoqRemovalPayload } from '@/lib/boq/types';

export async function removeBoqItemAction(
  input: BoqRemovalPayload,
): Promise<BoqRemovalActionState> {
  const actor = await getCurrentUser();
  if (!actor) return { status: 'error', message: 'Sesi Anda telah berakhir.' };
  if (isLocalDemoMode())
    return { status: 'error', message: 'Mode demo hanya baca.' };
  if (!hasFullAccess(actor.role))
    return {
      status: 'error',
      message:
        'Hanya Admin atau Project Manager yang dapat menghapus item BoQ.',
    };
  const parsed = validateBoqRemovalPayload(input);
  if (!parsed.success)
    return {
      status: 'error',
      message:
        'Permintaan hapus tidak valid. Isi alasan (5–1.000 karakter) dan centang konfirmasi.',
    };
  try {
    const outcome = await removeBoqItem(actor, parsed.data);
    for (const path of [
      '/boq',
      '/boq/materials',
      '/dashboard',
      '/finance',
      '/reports',
      '/warehouse',
    ])
      revalidatePath(path);
    return {
      status: outcome.duplicate ? 'duplicate' : 'success',
      message: outcome.duplicate
        ? `Permintaan ini sudah tersimpan pada revisi koreksi versi ${outcome.boq.version}. Periksa status revisinya.`
        : `Draft koreksi versi ${outcome.boq.version} tersimpan tanpa item yang dipilih. Periksa dan setujui revisi untuk memperbarui baseline serta anggaran.`,
      boq: outcome.boq,
      reviewUrl: outcome.reviewUrl,
    };
  } catch (error) {
    if (error instanceof BoqRemovalError)
      return { status: error.status, message: error.message };
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      ['P2002', 'P2034'].includes(String(error.code))
    )
      return {
        status: 'conflict',
        message:
          'Permintaan bertabrakan dengan perubahan lain. Muat ulang halaman lalu periksa revisi terbaru.',
      };
    return {
      status: 'error',
      message: 'Item belum dapat dihapus. Muat ulang halaman dan coba lagi.',
    };
  }
}
