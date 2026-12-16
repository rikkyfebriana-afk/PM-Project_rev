import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { getCustomerReport } from '@/lib/reports/customer/queries';
import { CustomerReportInputError } from '@/lib/reports/customer/model';
import { customerReportExportSchema } from '@/lib/reports/customer/validation';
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
  if (!hasFullAccess(user.role))
    return NextResponse.json(
      {
        error:
          'Laporan customer hanya dapat dibuat oleh Admin atau Project Manager.',
      },
      { status: 403 },
    );
  const parsed = customerReportExportSchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success)
    return NextResponse.json(
      { error: 'Pilih satu customer serta format laporan yang valid.' },
      { status: 400 },
    );
  try {
    const data = await getCustomerReport(user, parsed.data),
      format = parsed.data.format;
    const bytes =
      format === 'pdf'
        ? await renderBoardPdf(data)
        : format === 'pptx'
          ? await renderBoardPowerPoint(data)
          : await renderBoardExcel(data);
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
        'Content-Disposition': `attachment; filename="${data.demoMode ? 'DEMO-' : ''}ASB-Progress-Customer-${data.today}.${format}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof CustomerReportInputError
            ? error.message
            : 'Laporan belum dapat dibuat. Coba kembali atau pilih satu proyek.',
      },
      { status: error instanceof CustomerReportInputError ? 400 : 500 },
    );
  }
}
