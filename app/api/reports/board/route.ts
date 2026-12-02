import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { getBoardReport } from '@/lib/reports/board/queries';
import { BoardReportInputError } from '@/lib/reports/board/model';
import { boardExportSchema } from '@/lib/reports/board/validation';
import {
  renderBoardExcel,
  renderBoardPdf,
  renderBoardPowerPoint,
} from '@/lib/reports/board/render';

export const runtime = 'nodejs';
export const maxDuration = 60;

const contentTypes = {
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user)
    return NextResponse.json(
      { error: 'Silakan login terlebih dahulu.' },
      { status: 401 },
    );
  if (!hasFullAccess(user.role)) {
    return NextResponse.json(
      { error: 'Laporan BOD hanya dapat diakses Admin atau Project Manager.' },
      { status: 403 },
    );
  }
  const parsed = boardExportSchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success)
    return NextResponse.json(
      { error: 'Format atau filter laporan tidak valid.' },
      { status: 400 },
    );
  try {
    const data = await getBoardReport(user, parsed.data);
    const format = parsed.data.format;
    const bytes =
      format === 'pdf'
        ? await renderBoardPdf(data)
        : format === 'pptx'
          ? await renderBoardPowerPoint(data)
          : await renderBoardExcel(data);
    // Stream chunks so a complete board pack can exceed the buffered response
    // limit without storing private reports in public storage.
    let offset = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        const end = Math.min(offset + 64 * 1024, bytes.length);
        controller.enqueue(new Uint8Array(bytes.subarray(offset, end)));
        offset = end;
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': contentTypes[format],
        'Content-Disposition': `attachment; filename="${data.demoMode ? 'DEMO-' : ''}ASB-BOD-${data.year}-${data.today}.${format}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const safeMessage =
      error instanceof BoardReportInputError
        ? error.message
        : 'Laporan belum dapat dibuat. Coba kembali atau persempit pilihan proyek.';
    return NextResponse.json(
      { error: safeMessage },
      { status: error instanceof BoardReportInputError ? 400 : 500 },
    );
  }
}
