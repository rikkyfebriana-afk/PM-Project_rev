import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { hasFullAccess } from '@/lib/auth/roles';
import { isLocalDemoMode, type CurrentUser } from '@/lib/auth/session';
import { dateOnlyInTimeZone } from '@/lib/business-date';
import { prisma } from '@/lib/prisma';
import {
  assertBoardDatasetLimit,
  BoardReportInputError,
  buildBoardReport,
  emptyBoardSource,
} from './model';
import { boardSnapshotQuery, type BoardSnapshot } from './snapshot';
import type { BoardFilter } from './types';
import { boardFilterSchema } from './validation';

export class BoardReportAccessError extends Error {
  constructor() {
    super('Laporan BOD hanya dapat diakses Admin dan Project Manager.');
    this.name = 'BoardReportAccessError';
  }
}

/** One bounded read retains the coherent report snapshot without a network
 * round trip for each dataset or nested relationship. No shared report cache.
 */
export async function getBoardReport(user: CurrentUser, input: BoardFilter) {
  if (!hasFullAccess(user.role)) throw new BoardReportAccessError();
  const filter = boardFilterSchema.parse(input);
  const now = new Date();
  const context = {
    generatedAt: now.toISOString(),
    today: dateOnlyInTimeZone(now, process.env.APP_TIME_ZONE || 'Asia/Jakarta')
      .toISOString()
      .slice(0, 10),
    filter,
    demoMode: isLocalDemoMode(),
  };
  if (context.demoMode) return buildBoardReport(emptyBoardSource(), context);
  const snapshot = await prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ snapshot: BoardSnapshot }[]>(
        boardSnapshotQuery(filter),
      );
      if (!rows[0]?.snapshot)
        throw new Error('Snapshot laporan tidak tersedia.');
      return rows[0].snapshot;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: 5000,
      timeout: 30000,
    },
  );
  if (
    filter.projectId &&
    !snapshot.source.projects.some((p) => p.id === filter.projectId)
  )
    throw new BoardReportInputError(
      'Project tidak ditemukan atau sudah diarsipkan.',
    );
  for (const [name, rows] of Object.entries(snapshot.source))
    assertBoardDatasetLimit(name, rows);
  assertBoardDatasetLimit(
    'relasi SPH ke PO',
    snapshot.source.quotations.flatMap((q) => q.projects),
  );
  return {
    ...buildBoardReport(snapshot.source, context),
    projectOptions:
      snapshot.projectOptions ??
      snapshot.source.projects.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
      })),
  };
}
