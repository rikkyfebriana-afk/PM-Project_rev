import Link from 'next/link';
import { requireUser } from '@/lib/auth/require-user';
import { hasFullAccess } from '@/lib/auth/roles';
import { getBoardReport } from '@/lib/reports/board/queries';
import { BoardReportInputError } from '@/lib/reports/board/model';
import { boardFilterSchema } from '@/lib/reports/board/validation';
import { BoardReportsWorkspace } from '@/components/modules/board-reports-workspace';
import { ReportsWorkspace } from '@/components/modules/reports-workspace';
import { ReportTabs } from '@/components/modules/report-tabs';

export const metadata = { title: 'Laporan BOD' };
export const maxDuration = 60;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    year?: string | string[];
    projectId?: string | string[];
  }>;
}) {
  const user = await requireUser();
  if (!hasFullAccess(user.role)) {
    return (
      <p className="p-8">
        Laporan BOD dan ekspor data hanya dapat diakses Admin atau Project
        Manager.
      </p>
    );
  }
  const parsed = boardFilterSchema.safeParse(await searchParams);
  if (!parsed.success) {
    return (
      <div
        role="alert"
        className="m-8 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm"
      >
        <p>
          Filter laporan tidak valid. Pilih tahun antara 2000 dan 2100 serta
          satu proyek.
        </p>
        <Link href="/reports" className="font-semibold underline">
          Atur ulang filter laporan
        </Link>
      </div>
    );
  }
  let board: Awaited<ReturnType<typeof getBoardReport>>;
  try {
    board = await getBoardReport(user, parsed.data);
  } catch (error) {
    if (!(error instanceof BoardReportInputError)) throw error;
    return (
      <div
        role="alert"
        className="m-8 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm"
      >
        <p>{error.message}</p>
        <Link href="/reports" className="font-semibold underline">
          Atur ulang filter laporan
        </Link>
      </div>
    );
  }
  return (
    <>
      <ReportTabs active="board" />
      <BoardReportsWorkspace
        key={`${board.year}:${parsed.data.projectId}`}
        data={{ ...board, sheets: [] }}
      />
      <ReportsWorkspace
        data={{ projects: board.projectOptions, demoMode: board.demoMode }}
      />
    </>
  );
}
