'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser, isLocalDemoMode } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import type { MutationState } from '@/lib/operations/validation';
import {
  projectSiteSchema,
  projectPackageSchema,
  packageOperationSchema,
  ProjectHubError,
} from '@/lib/project-hub/validation';
import {
  saveProjectSiteTransaction,
  saveProjectPackageTransaction,
  savePackageOperationTransaction,
} from '@/lib/project-hub/transactions';

function refresh() {
  revalidatePath('/projects/[id]', 'page');
  for (const path of [
    '/projects',
    '/dashboard',
    '/production',
    '/fat',
    '/delivery',
    '/site-work',
    '/actions',
    '/time-plan',
    '/reports',
  ])
    revalidatePath(path);
}
function failure(error: unknown): MutationState {
  if (
    error instanceof ProjectHubError ||
    (error instanceof Error && !('code' in error))
  )
    return { status: 'error', message: error.message };
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : 'UNKNOWN';
  if (code === 'P2002')
    return {
      status: 'error',
      message:
        'Kode, permintaan, atau hubungan Time Plan sudah digunakan. Muat ulang dan periksa data terbaru.',
    };
  if (['P2028', 'P2034', 'P2024'].includes(code))
    return {
      status: 'error',
      message:
        'Data belum tersimpan karena perubahan bersamaan. Coba kembali dengan formulir yang sama.',
    };
  console.error('Project hub mutation failed', { code });
  return {
    status: 'error',
    message:
      'Rincian proyek belum dapat disimpan. Muat ulang dan coba kembali.',
  };
}
const denied: MutationState = {
  status: 'error',
  message:
    'Perubahan rincian proyek hanya untuk Admin atau Project Manager dengan database aktif.',
};

export async function saveProjectSite(
  _: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode()) return denied;
  const parsed = projectSiteSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: parsed.error.issues.map((issue) => issue.message).join(' '),
    };
  try {
    const result = await saveProjectSiteTransaction(user, parsed.data);
    refresh();
    return {
      status: 'success',
      message: result.duplicate
        ? 'Site sudah tercatat; tidak dibuat dua kali.'
        : 'Site proyek tersimpan.',
    };
  } catch (error) {
    return failure(error);
  }
}
export async function saveProjectPackage(
  _: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode()) return denied;
  const parsed = projectPackageSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: parsed.error.issues.map((issue) => issue.message).join(' '),
    };
  try {
    const result = await saveProjectPackageTransaction(user, parsed.data);
    refresh();
    return {
      status: 'success',
      message: result.duplicate
        ? 'Paket sudah tercatat; tidak dibuat dua kali.'
        : 'Paket pekerjaan tersimpan.',
    };
  } catch (error) {
    return failure(error);
  }
}
export async function savePackageOperation(
  _: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await getCurrentUser();
  if (!user || !hasFullAccess(user.role) || isLocalDemoMode()) return denied;
  const parsed = packageOperationSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      status: 'error',
      message: parsed.error.issues.map((issue) => issue.message).join(' '),
    };
  try {
    const result = await savePackageOperationTransaction(user, parsed.data);
    refresh();
    return {
      status: 'success',
      message: result.duplicate
        ? 'Batch sudah tercatat; tidak dibuat dua kali.'
        : 'Realisasi paket tersimpan. Progress dan Time Plan terkait diperbarui.',
    };
  } catch (error) {
    return failure(error);
  }
}
