import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';

import { getCurrentUser, isLocalDemoMode } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { prisma } from '@/lib/prisma';
import { accessibleProjectWhere } from '@/lib/projects/access';
import { getSupabaseAdmin } from '@/lib/storage/supabase-admin';

export const runtime = 'nodejs';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role === 'VIEWER')
    return NextResponse.json({ error: 'Viewer hanya baca.' }, { status: 403 });
  if (isLocalDemoMode()) {
    return NextResponse.json(
      { error: 'Upload dinonaktifkan pada mode demo lokal.' },
      { status: 503 },
    );
  }

  const { id } = await context.params;
  const documentWhere = {
    id,
    deletedAt: null,
    ...(hasFullAccess(user.role) ? {} : { uploadedById: user.id }),
    project: {
      is: accessibleProjectWhere(user),
    },
  };
  const document = await prisma.document.findFirst({
    where: documentWhere,
    select: {
      id: true,
      projectId: true,
      status: true,
      bucket: true,
      objectKey: true,
      mimeType: true,
      sizeBytes: true,
    },
  });

  if (!document)
    return NextResponse.json(
      { error: 'Dokumen tidak ditemukan.' },
      { status: 404 },
    );
  if (document.status === 'READY')
    return NextResponse.json({
      document: { id: document.id, status: document.status },
    });
  if (document.status === 'FAILED')
    return NextResponse.json(
      { error: 'Upload sudah dinyatakan gagal.' },
      { status: 409 },
    );

  const unavailable = () =>
    NextResponse.json(
      {
        error:
          'Penyimpanan belum dapat memverifikasi file. Coba verifikasi ulang.',
        retryable: true,
      },
      { status: 503, headers: { 'Retry-After': '3' } },
    );
  const supabase = getSupabaseAdmin();
  let fileInfo;
  try {
    const result = await supabase.storage
      .from(document.bucket)
      .info(document.objectKey);
    if (result.error || !result.data) return unavailable();
    fileInfo = result.data;
  } catch {
    return unavailable();
  }
  // Missing or malformed storage metadata is not evidence of a bad upload.
  let storedSize: bigint;
  try {
    if (
      fileInfo.size === undefined ||
      fileInfo.size === null ||
      typeof fileInfo.contentType !== 'string'
    )
      return unavailable();
    storedSize = BigInt(fileInfo.size);
    if (storedSize < 0n) return unavailable();
  } catch {
    return unavailable();
  }
  const matchesIntent =
    storedSize === document.sizeBytes &&
    fileInfo.contentType === document.mimeType;

  const result = await prisma.$transaction(async (tx) => {
    // Coordinate with project archival, then serialize completion requests for
    // this intent. Storage I/O above never holds these database locks.
    const projects = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Project"
      WHERE "id"=${document.projectId} AND "deletedAt" IS NULL FOR UPDATE
    `;
    if (!projects.length)
      return { status: 'NOT_FOUND' as const, changed: false };
    await tx.$queryRaw`
      SELECT "id" FROM "Document" WHERE "id"=${document.id} FOR UPDATE
    `;
    const current = await tx.document.findFirst({
      where: { ...documentWhere, projectId: document.projectId },
      select: { id: true, status: true },
    });
    if (!current) return { status: 'NOT_FOUND' as const, changed: false };
    if (current.status !== 'PENDING')
      return { status: current.status, changed: false };

    const status = matchesIntent ? ('READY' as const) : ('FAILED' as const);
    const updated = await tx.document.updateMany({
      where: { id: document.id, deletedAt: null, status: 'PENDING' },
      data: { status },
    });
    if (updated.count !== 1)
      throw new Error('Upload intent is no longer pending.');

    await tx.auditLog.create({
      data: {
        userId: user.id,
        projectId: document.projectId,
        action: matchesIntent
          ? 'DOCUMENT_UPLOAD_COMPLETED'
          : 'DOCUMENT_UPLOAD_REJECTED',
        entityType: 'Document',
        entityId: document.id,
      },
    });
    return { status, changed: true };
  });

  if (result.status === 'NOT_FOUND')
    return NextResponse.json(
      { error: 'Dokumen tidak ditemukan.' },
      { status: 404 },
    );
  if (result.status === 'FAILED') {
    // Only the request that rejected a pending intent may remove its object.
    // A stale metadata response must never delete a file already marked READY.
    if (result.changed) {
      try {
        await supabase.storage
          .from(document.bucket)
          .remove([document.objectKey]);
      } catch {
        // The rejected object stays inaccessible even if cleanup is unavailable.
      }
    }
    return NextResponse.json(
      { error: 'File tersimpan tidak cocok dengan izin upload.' },
      { status: 409 },
    );
  }
  revalidatePath(`/projects/${document.projectId}`);
  return NextResponse.json({
    document: { id: document.id, status: result.status },
  });
}
