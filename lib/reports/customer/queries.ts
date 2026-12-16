import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { hasFullAccess } from '@/lib/auth/roles';
import { isLocalDemoMode, type CurrentUser } from '@/lib/auth/session';
import { dateOnlyInTimeZone } from '@/lib/business-date';
import { prisma } from '@/lib/prisma';
import {
  assertCustomerReportLimit,
  buildCustomerReport,
  CUSTOMER_REPORT_LIMIT,
  CustomerReportInputError,
} from './model';
import { customerReportFilterSchema } from './validation';
import type { CustomerReportFilter, CustomerReportSource } from './types';

export class CustomerReportAccessError extends Error {
  constructor() {
    super('Laporan customer hanya dapat dibuat Admin atau Project Manager.');
    this.name = 'CustomerReportAccessError';
  }
}
const take = CUSTOMER_REPORT_LIMIT + 1;
const activeProjects: Prisma.ProjectWhereInput = {
  deletedAt: null,
  status: { not: 'CANCELLED' },
};
const date = (value: Date | null) => value?.toISOString().slice(0, 10) || null;
function authorize(user: CurrentUser) {
  if (!hasFullAccess(user.role)) throw new CustomerReportAccessError();
}
function bounded<T>(name: string, rows: T[]) {
  assertCustomerReportLimit(name, rows);
  return rows;
}

/** Internal form choices contain names and project identifiers, never financial fields. */
export async function getCustomerReportOptions(user: CurrentUser) {
  authorize(user);
  if (isLocalDemoMode()) return { customerOptions: [], projectOptions: [] };
  const projects = bounded(
    'pilihan proyek',
    await prisma.project.findMany({
      where: { ...activeProjects, clientName: { not: null } },
      take,
      orderBy: [{ clientName: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, name: true, clientName: true },
    }),
  );
  const projectOptions = projects
    .filter((p) => p.clientName?.trim())
    .map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      customer: p.clientName!.trim(),
    }));
  return {
    customerOptions: [...new Set(projectOptions.map((p) => p.customer))].sort(
      (a, b) => a.localeCompare(b, 'id'),
    ),
    projectOptions,
  };
}

/** One customer, one RepeatableRead snapshot, and only customer-safe columns. */
export async function getCustomerReport(
  user: CurrentUser,
  input: CustomerReportFilter,
) {
  authorize(user);
  const filter = customerReportFilterSchema.parse(input);
  if (!filter.customer)
    throw new CustomerReportInputError(
      'Pilih satu customer sebelum membuat laporan.',
    );
  const now = new Date();
  const context = {
    filter,
    generatedAt: now.toISOString(),
    today: dateOnlyInTimeZone(now, process.env.APP_TIME_ZONE || 'Asia/Jakarta')
      .toISOString()
      .slice(0, 10),
    demoMode: isLocalDemoMode(),
  };
  if (context.demoMode)
    return buildCustomerReport(
      { projects: [], tasks: [], milestones: [] },
      context,
    );
  const source = await prisma.$transaction(
    async (tx): Promise<CustomerReportSource> => {
      // Whitespace around the stored customer name is normalized; case and other
      // punctuation remain exact. Every project read is constrained to these names.
      const customers = bounded(
        'pilihan customer',
        await tx.project.findMany({
          where: { ...activeProjects, clientName: { not: null } },
          take,
          distinct: ['clientName'],
          select: { clientName: true },
        }),
      );
      const names = customers
        .map((p) => p.clientName!)
        .filter((name) => name.trim() === filter.customer);
      if (!names.length)
        throw new CustomerReportInputError(
          'Customer tidak ditemukan atau belum mempunyai proyek aktif/selesai.',
        );
      const projectWhere: Prisma.ProjectWhereInput = {
        ...activeProjects,
        clientName: { in: names },
        ...(filter.projectId ? { id: filter.projectId } : {}),
      };
      const projects = bounded(
        'proyek customer',
        await tx.project.findMany({
          where: projectWhere,
          take,
          orderBy: { code: 'asc' },
          select: {
            id: true,
            code: true,
            name: true,
            clientName: true,
            status: true,
            phase: true,
            progressPct: true,
            timePlanActive: true,
            customerPoNumber: true,
            customerPoStatus: true,
            customerPoDate: true,
            customerPoCompletedDate: true,
            customerPoDelivery: true,
            plannedStart: true,
            plannedFinish: true,
            actualFinish: true,
            updatedAt: true,
          },
        }),
      );
      if (filter.projectId && !projects.length)
        throw new CustomerReportInputError(
          'Proyek tidak ditemukan pada customer yang dipilih.',
        );
      const [tasks, milestones] = await Promise.all([
        tx.planTask
          .findMany({
            where: { project: projectWhere, archivedAt: null },
            take,
            orderBy: [{ projectId: 'asc' }, { sortOrder: 'asc' }],
            select: {
              id: true,
              projectId: true,
              title: true,
              phase: true,
              weight: true,
              progressPct: true,
              plannedFinish: true,
              actualFinish: true,
              archivedAt: true,
            },
          })
          .then((r) => bounded('pekerjaan time plan customer', r)),
        tx.milestone
          .findMany({
            where: { project: projectWhere },
            take,
            orderBy: [{ plannedDate: 'asc' }, { id: 'asc' }],
            select: {
              projectId: true,
              title: true,
              phase: true,
              plannedDate: true,
              completedAt: true,
              progressPct: true,
              status: true,
            },
          })
          .then((r) => bounded('milestone customer', r)),
      ]);
      return {
        projects: projects.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          clientName: p.clientName,
          status: p.status,
          phase: p.phase,
          progressPct: p.progressPct.toString(),
          timePlanActive: p.timePlanActive,
          customerPoNumber: p.customerPoNumber,
          customerPoStatus: p.customerPoStatus,
          customerPoDate: date(p.customerPoDate),
          customerPoCompletedDate: date(p.customerPoCompletedDate),
          customerPoDelivery: date(p.customerPoDelivery),
          plannedStart: date(p.plannedStart),
          plannedFinish: date(p.plannedFinish),
          actualFinish: date(p.actualFinish),
          updatedAt: p.updatedAt.toISOString(),
        })),
        tasks: tasks.map((t) => ({
          id: t.id,
          projectId: t.projectId,
          title: t.title,
          phase: t.phase,
          weight: t.weight.toString(),
          progressPct: t.progressPct.toString(),
          plannedFinish: date(t.plannedFinish)!,
          actualFinish: date(t.actualFinish),
          archivedAt: date(t.archivedAt),
        })),
        milestones: milestones.map((m) => ({
          projectId: m.projectId,
          title: m.title,
          phase: m.phase,
          plannedDate: date(m.plannedDate)!,
          completedAt: date(m.completedAt),
          progressPct: m.progressPct.toString(),
          status: m.status,
        })),
      };
    },
    { isolationLevel: 'RepeatableRead', timeout: 30_000, maxWait: 10_000 },
  );
  return buildCustomerReport(source, context);
}
