import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { hasFullAccess } from '@/lib/auth/roles';
import { isLocalDemoMode, type CurrentUser } from '@/lib/auth/session';
import { dateOnlyInTimeZone } from '@/lib/business-date';
import { prisma } from '@/lib/prisma';
import {
  assertBoardDatasetLimit,
  BOARD_DATASET_LIMIT,
  BoardReportInputError,
  buildBoardReport,
  emptyBoardSource,
} from './model';
import type {
  BoardFilter,
  BoardProject,
  BoardRecord,
  BoardSource,
} from './types';
import { boardFilterSchema } from './validation';

export class BoardReportAccessError extends Error {
  constructor() {
    super('Laporan BOD hanya dapat diakses Admin dan Project Manager.');
    this.name = 'BoardReportAccessError';
  }
}
const take = BOARD_DATASET_LIMIT + 1;
const date = (value: Date | null) =>
  value ? value.toISOString().slice(0, 10) : null;
function bounded<T>(name: string, rows: T[]) {
  assertBoardDatasetLimit(name, rows);
  return rows;
}
function normalize(row: Record<string, unknown>): BoardRecord {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      value == null
        ? null
        : value instanceof Date
          ? value.toISOString().slice(0, 10)
          : Prisma.Decimal.isDecimal(value)
            ? value.toString()
            : typeof value === 'bigint'
              ? value.toString()
              : Array.isArray(value)
                ? value.join(', ')
                : typeof value === 'string' ||
                    typeof value === 'number' ||
                    typeof value === 'boolean'
                  ? value
                  : '',
    ]),
  );
}

/** All reads share one RepeatableRead snapshot; no report call mutates business data. */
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
      const projects = bounded(
        'portfolio',
        await tx.project.findMany({
          where: {
            deletedAt: null,
            ...(filter.projectId ? { id: filter.projectId } : {}),
          },
          take,
          orderBy: { code: 'asc' },
          select: {
            id: true,
            code: true,
            name: true,
            clientName: true,
            status: true,
            health: true,
            phase: true,
            progressPct: true,
            poValue: true,
            budgetValue: true,
            actualCost: true,
            forecastCost: true,
            customerPoNumber: true,
            customerPoStatus: true,
            customerPoDate: true,
            customerPoCompletedDate: true,
            customerPoDelivery: true,
            customerPoTax: true,
            plannedStart: true,
            plannedFinish: true,
            actualFinish: true,
            timePlanActive: true,
            createdAt: true,
            deletedAt: true,
            projectManager: { select: { displayName: true } },
          },
        }),
      );
      if (filter.projectId && !projects.some((p) => p.id === filter.projectId))
        throw new BoardReportInputError(
          'Project tidak ditemukan atau sudah diarsipkan.',
        );
      // Selector rows carry no financial data and do not consume the scoped
      // export limit. A single-project report must work on a large portfolio.
      const projectOptions = filter.projectId
        ? await tx.project.findMany({
            where: { deletedAt: null },
            orderBy: { code: 'asc' },
            select: { id: true, code: true, name: true },
          })
        : projects.map((p) => ({ id: p.id, code: p.code, name: p.name }));
      const project: Prisma.ProjectWhereInput = {
        deletedAt: null,
        ...(filter.projectId ? { id: filter.projectId } : {}),
      };
      const invoice: Prisma.InvoiceWhereInput = filter.projectId
        ? { projectId: filter.projectId }
        : {};
      const start = new Date(Date.UTC(filter.year, 0, 1)),
        end = new Date(Date.UTC(filter.year + 1, 0, 1));
      const [
        boqs,
        boqItems,
        materials,
        sites,
        packages,
        milestones,
        tasks,
        actions,
        dailyTargets,
        warehouse,
        orders,
        movements,
        invoices,
        payments,
        costs,
        quotations,
        documents,
      ] = await Promise.all([
        tx.boq
          .findMany({
            where: { project },
            take,
            orderBy: [{ projectId: 'asc' }, { version: 'desc' }],
            select: {
              id: true,
              projectId: true,
              version: true,
              status: true,
              sourceFileName: true,
              approvedAt: true,
              createdAt: true,
            },
          })
          .then((r) => bounded('revisi BoQ', r)),
        tx.boqItem
          .findMany({
            where: { boq: { project } },
            take,
            orderBy: [{ boqId: 'asc' }, { sortOrder: 'asc' }],
            select: {
              id: true,
              itemNo: true,
              itemCode: true,
              itemType: true,
              description: true,
              unit: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
              boq: { select: { projectId: true, version: true, status: true } },
            },
          })
          .then((r) => bounded('item BoQ', r)),
        tx.material
          .findMany({
            where: { project },
            take,
            orderBy: [{ projectId: 'asc' }, { description: 'asc' }],
            select: {
              id: true,
              projectId: true,
              code: true,
              description: true,
              unit: true,
              requiredQty: true,
              orderedQty: true,
              receivedQty: true,
              installedQty: true,
              warehouseIssuedQty: true,
              supplier: true,
              purchaseOrderNo: true,
              needByDate: true,
              estimatedArrival: true,
              status: true,
              isActive: true,
            },
          })
          .then((r) => bounded('material project', r)),
        tx.projectSite
          .findMany({
            where: { project },
            take,
            orderBy: [{ projectId: 'asc' }, { code: 'asc' }],
            select: {
              id: true,
              projectId: true,
              code: true,
              name: true,
              address: true,
              responsible: true,
              notes: true,
            },
          })
          .then((r) => bounded('site', r)),
        tx.projectPackage
          .findMany({
            where: { project },
            take,
            orderBy: [{ projectId: 'asc' }, { code: 'asc' }],
            select: {
              id: true,
              projectId: true,
              code: true,
              name: true,
              unit: true,
              quantity: true,
              serialNumbers: true,
              responsible: true,
              requiredPhases: true,
              plannedStart: true,
              plannedFinish: true,
              notes: true,
              site: { select: { name: true } },
            },
          })
          .then((r) => bounded('paket pekerjaan', r)),
        tx.milestone
          .findMany({
            where: { project },
            take,
            orderBy: [{ plannedDate: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              projectId: true,
              title: true,
              phase: true,
              responsible: true,
              status: true,
              progressPct: true,
              plannedDate: true,
              completedAt: true,
              targetQty: true,
              actualQty: true,
              acceptedQty: true,
              referenceNo: true,
              notes: true,
              package: { select: { name: true } },
            },
          })
          .then((r) => bounded('milestone operasi', r)),
        tx.planTask
          .findMany({
            where: { project, archivedAt: null },
            take,
            orderBy: [{ projectId: 'asc' }, { sortOrder: 'asc' }],
            select: {
              id: true,
              projectId: true,
              phase: true,
              title: true,
              responsible: true,
              weight: true,
              progressPct: true,
              plannedStart: true,
              plannedFinish: true,
              actualStart: true,
              actualFinish: true,
              notes: true,
              archivedAt: true,
            },
          })
          .then((r) => bounded('Time Plan', r)),
        tx.actionItem
          .findMany({
            where: { project },
            take,
            orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              projectId: true,
              title: true,
              description: true,
              priority: true,
              status: true,
              dueAt: true,
              resolvedAt: true,
              milestoneId: true,
              assignee: { select: { displayName: true } },
            },
          })
          .then((r) => bounded('Action Center', r)),
        tx.dailyTarget
          .findMany({
            where: {
              deletedAt: null,
              ...(filter.projectId
                ? { projectId: filter.projectId, project }
                : { OR: [{ projectId: null }, { project }] }),
            },
            take,
            orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              projectId: true,
              title: true,
              pic: true,
              scheduledDate: true,
              originalDate: true,
              targetQty: true,
              actualQty: true,
              unit: true,
              priority: true,
              status: true,
              notes: true,
              completedAt: true,
              deletedAt: true,
            },
          })
          .then((r) => bounded('target harian', r)),
        filter.projectId
          ? Promise.resolve([])
          : tx.warehouseItem
              .findMany({
                take,
                orderBy: { code: 'asc' },
                select: {
                  id: true,
                  code: true,
                  description: true,
                  unit: true,
                  location: true,
                  quantity: true,
                  minQty: true,
                  updatedAt: true,
                },
              })
              .then((r) => bounded('stock gudang', r)),
        filter.projectId
          ? Promise.resolve([])
          : tx.materialOrder
              .findMany({
                take,
                orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
                select: {
                  id: true,
                  itemCode: true,
                  description: true,
                  unit: true,
                  quantity: true,
                  receivedQty: true,
                  status: true,
                  supplier: true,
                  referenceNo: true,
                  expectedArrival: true,
                  notes: true,
                },
              })
              .then((r) => bounded('order gudang', r)),
        tx.warehouseMovement
          .findMany({
            where: filter.projectId
              ? { projectId: filter.projectId, project }
              : {},
            take,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              projectId: true,
              type: true,
              quantity: true,
              balanceAfter: true,
              referenceNo: true,
              recipient: true,
              notes: true,
              createdAt: true,
              warehouseItem: { select: { code: true, unit: true } },
              actor: { select: { displayName: true } },
            },
          })
          .then((r) => bounded('mutasi gudang', r)),
        tx.invoice
          .findMany({
            where: invoice,
            take,
            orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              projectId: true,
              number: true,
              description: true,
              issueDate: true,
              dueDate: true,
              sentDate: true,
              amount: true,
              voidedAt: true,
              project: {
                select: {
                  code: true,
                  name: true,
                  clientName: true,
                  customerPoNumber: true,
                  deletedAt: true,
                },
              },
            },
          })
          .then((r) => bounded('invoice', r)),
        tx.invoicePayment
          .findMany({
            where: { invoice },
            take,
            orderBy: [{ paidDate: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              invoiceId: true,
              amount: true,
              paidDate: true,
              reference: true,
              voidedAt: true,
              actor: { select: { displayName: true } },
            },
          })
          .then((r) => bounded('pembayaran invoice', r)),
        tx.costEntry
          .findMany({
            where: { project, spentAt: { gte: start, lt: end } },
            take,
            orderBy: [{ spentAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              projectId: true,
              category: true,
              description: true,
              referenceNo: true,
              amount: true,
              spentAt: true,
              voidedAt: true,
              voidReason: true,
            },
          })
          .then((r) => bounded('ledger biaya tahunan', r)),
        filter.projectId
          ? Promise.resolve([])
          : tx.quotation
              .findMany({
                take,
                orderBy: { number: 'asc' },
                select: {
                  id: true,
                  number: true,
                  title: true,
                  clientName: true,
                  value: true,
                  status: true,
                  issuedDate: true,
                  sentDate: true,
                  validUntil: true,
                  followUpDate: true,
                  pic: true,
                  projects: {
                    take,
                    orderBy: { code: 'asc' },
                    select: {
                      id: true,
                      code: true,
                      name: true,
                      customerPoNumber: true,
                      customerPoStatus: true,
                      poValue: true,
                      deletedAt: true,
                    },
                  },
                },
              })
              .then((r) => bounded('quotation', r)),
        tx.document
          .findMany({
            where: { project, deletedAt: null },
            take,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              projectId: true,
              originalName: true,
              category: true,
              status: true,
              mimeType: true,
              sizeBytes: true,
              createdAt: true,
              uploadedBy: { select: { displayName: true } },
            },
          })
          .then((r) => bounded('metadata dokumen', r)),
      ]);
      // Link rows have their own bound: a single large SPH must not silently truncate its POs.
      bounded(
        'relasi SPH ke PO',
        quotations.flatMap((q) => q.projects),
      );
      const source: BoardSource = {
        projects: projects.map(
          (p): BoardProject => ({
            id: p.id,
            code: p.code,
            name: p.name,
            clientName: p.clientName,
            status: p.status,
            health: p.health,
            phase: p.phase,
            progressPct: p.progressPct.toString(),
            poValue: p.poValue.toFixed(2),
            budgetValue: p.budgetValue.toFixed(2),
            actualCost: p.actualCost.toFixed(2),
            forecastCost: p.forecastCost.toFixed(2),
            customerPoNumber: p.customerPoNumber,
            customerPoStatus: p.customerPoStatus,
            customerPoDate: date(p.customerPoDate),
            customerPoCompletedDate: date(p.customerPoCompletedDate),
            customerPoDelivery: date(p.customerPoDelivery),
            customerPoTax: p.customerPoTax.toFixed(2),
            plannedStart: date(p.plannedStart),
            plannedFinish: date(p.plannedFinish),
            actualFinish: date(p.actualFinish),
            timePlanActive: p.timePlanActive,
            createdAt: p.createdAt.toISOString(),
            deletedAt: date(p.deletedAt),
            manager: p.projectManager?.displayName || '',
          }),
        ),
        boqs: boqs.map(normalize),
        boqItems: boqItems.map(({ boq, ...item }) =>
          normalize({
            ...item,
            projectId: boq.projectId,
            boqVersion: boq.version,
            boqStatus: boq.status,
          }),
        ),
        materials: materials.map(normalize),
        sites: sites.map(normalize),
        packages: packages.map(({ site, ...item }) =>
          normalize({ ...item, siteName: site?.name || '' }),
        ),
        milestones: milestones.map(({ package: packageItem, ...item }) =>
          normalize({ ...item, packageName: packageItem?.name || '' }),
        ),
        tasks: tasks.map(normalize),
        actions: actions.map(({ assignee, ...item }) =>
          normalize({ ...item, assignee: assignee?.displayName || '' }),
        ),
        dailyTargets: dailyTargets.map(normalize),
        warehouse: warehouse.map(normalize),
        orders: orders.map(normalize),
        movements: movements.map(({ warehouseItem, actor, ...item }) =>
          normalize({
            ...item,
            itemCode: warehouseItem.code,
            unit: warehouseItem.unit,
            actor: actor.displayName,
          }),
        ),
        invoices: invoices.map((i) => ({
          id: i.id,
          projectId: i.projectId,
          projectCode: i.project.code,
          projectName: i.project.name,
          clientName: i.project.clientName,
          projectDeletedAt: date(i.project.deletedAt),
          customerPoNumber: i.project.customerPoNumber,
          number: i.number,
          description: i.description,
          issueDate: date(i.issueDate)!,
          dueDate: date(i.dueDate)!,
          sentDate: date(i.sentDate),
          amount: i.amount.toFixed(2),
          voidedAt: date(i.voidedAt),
        })),
        payments: payments.map((p) => ({
          id: p.id,
          invoiceId: p.invoiceId,
          amount: p.amount.toFixed(2),
          paidDate: date(p.paidDate)!,
          reference: p.reference,
          actor: p.actor.displayName,
          voidedAt: date(p.voidedAt),
        })),
        costs: costs.map(normalize),
        quotations: quotations.map((q) => ({
          ...q,
          value: q.value.toFixed(2),
          issuedDate: date(q.issuedDate)!,
          sentDate: date(q.sentDate),
          validUntil: date(q.validUntil),
          followUpDate: date(q.followUpDate),
          projects: q.projects.map((p) => ({
            ...p,
            poValue: p.poValue.toFixed(2),
            deletedAt: date(p.deletedAt),
          })),
        })),
        documents: documents.map(({ uploadedBy, ...item }) =>
          normalize({ ...item, uploadedBy: uploadedBy.displayName }),
        ),
      };
      return { source, projectOptions };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: 5000,
      timeout: 30000,
    },
  );
  return {
    ...buildBoardReport(snapshot.source, context),
    projectOptions: snapshot.projectOptions,
  };
}
