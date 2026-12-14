import 'server-only';

import { Prisma } from '@/generated/prisma/client';
import { hasFullAccess } from '@/lib/auth/roles';
import { isLocalDemoMode, type CurrentUser } from '@/lib/auth/session';
import { dateOnlyInTimeZone } from '@/lib/business-date';
import {
  operationPhases,
  type OperationPhase,
} from '@/lib/operations/validation';
import { prisma } from '@/lib/prisma';
import { accessibleProjectWhere } from '@/lib/projects/access';
import { demoProjects } from '@/lib/projects/demo-data';
import type { ViewerScope } from '@/lib/viewer-permissions/model';
import type {
  HubOperationDetails,
  HubPermissions,
  ProjectHubData,
} from './types';
import { getProjectCloseReadiness } from './transactions';

const Exact = Prisma.Decimal.clone({ precision: 40 });
const day = (value: Date | null | undefined) =>
  value?.toISOString().slice(0, 10) ?? '';
const decimal = (
  value: { toFixed: (scale: number) => string } | null | undefined,
  scale = 4,
) => value?.toFixed(scale) ?? null;
const permissionScopes = {
  po: 'PO',
  operations: 'OPERATIONS',
  boq: 'BOQ',
  materials: 'MATERIALS',
  documents: 'DOCUMENTS',
  timePlan: 'TIME_PLAN',
  teamTargets: 'TEAM_TARGETS',
  finance: 'FINANCE',
} as const satisfies Record<keyof HubPermissions, ViewerScope>;

function auditSummary(value: Prisma.JsonValue | null) {
  const object =
    value && !Array.isArray(value) && typeof value === 'object' ? value : {};
  const parts = [
    'reason',
    'reopenReason',
    'changeReason',
    'phase',
    'status',
  ].flatMap((key) =>
    typeof object[key] === 'string' ? [String(object[key]).slice(0, 500)] : [],
  );
  const record = (key: string) => {
    const item = object[key];
    return item && !Array.isArray(item) && typeof item === 'object'
      ? item
      : null;
  };
  const before = record('before');
  const after = record('after');
  if (before && after) {
    const labels: Record<string, string> = {
      code: 'Kode',
      name: 'Nama',
      title: 'Pekerjaan',
      quantity: 'Jumlah paket',
      unit: 'Satuan',
      targetQty: 'Target batch',
      actualQty: 'Realisasi',
      acceptedQty: 'Diterima',
      status: 'Status',
      plannedStart: 'Rencana mulai',
      plannedFinish: 'Rencana selesai',
      plannedDate: 'Target selesai',
      actualStart: 'Mulai aktual',
      actualFinish: 'Selesai aktual',
      budgetValue: 'Budget',
      progressPct: 'Progress',
      responsible: 'PIC',
    };
    for (const [key, label] of Object.entries(labels)) {
      const old = before[key],
        current = after[key];
      if (old === current || old === undefined || current === undefined)
        continue;
      if (
        (old === null ||
          ['string', 'number', 'boolean'].includes(typeof old)) &&
        (current === null ||
          ['string', 'number', 'boolean'].includes(typeof current))
      ) {
        parts.push(
          `${label}: ${String(old ?? '—').slice(0, 160)} → ${String(current ?? '—').slice(0, 160)}`,
        );
      }
    }
  }
  return parts.slice(0, 8).join(' · ');
}

function operationDetails(value: Prisma.JsonValue | null): HubOperationDetails {
  const object =
    value && !Array.isArray(value) && typeof value === 'object' ? value : {};
  const text = (key: string) =>
    typeof object[key] === 'string' ? (object[key] as string) : '';
  return {
    drawingRef: text('drawingRef'),
    inspector: text('inspector'),
    testResult: text('testResult'),
    carrier: text('carrier'),
    vehicleNo: text('vehicleNo'),
    destination: text('destination'),
    recipient: text('recipient'),
    condition: text('condition'),
    siteReadiness: text('siteReadiness'),
    serialNumbers: text('serialNumbers'),
    blocker: text('blocker'),
    nextAction: text('nextAction'),
    nextActionDue: text('nextActionDue'),
    checklist: Array.isArray(object.checklist)
      ? object.checklist.flatMap((item) =>
          item &&
          !Array.isArray(item) &&
          typeof item === 'object' &&
          typeof item.title === 'string' &&
          typeof item.done === 'boolean'
            ? [{ title: item.title, done: item.done }]
            : [],
        )
      : [],
  };
}

function demoHub(projectId: string, today: string): ProjectHubData | null {
  const project = demoProjects.find((row) => row.id === projectId);
  if (!project) return null;
  return {
    demoMode: true,
    today,
    canEdit: false,
    permissions: {
      po: true,
      operations: true,
      boq: true,
      materials: true,
      documents: true,
      timePlan: true,
      teamTargets: true,
      finance: true,
    },
    project: {
      id: project.id,
      code: project.code,
      name: project.name,
      clientName: project.clientName ?? '',
      status: project.status,
      health: project.health,
      phase: project.phase,
      progressPct: String(project.progressPct),
      timePlanActive: project.timePlanActive ?? false,
      address: project.address ?? '',
      plannedStart: project.plannedStart ?? '',
      plannedFinish: project.plannedFinish ?? '',
      actualFinish: project.actualFinish ?? '',
      projectManagerName: project.projectManagerName ?? '',
      updatedAt: project.updatedAt,
    },
    po: {
      number: '',
      status: 'DRAFT',
      value: project.poValue,
      tax: '0.00',
      date: '',
      delivery: '',
    },
    finance: {
      budgetValue: project.budgetValue,
      actualCost: project.actualCost,
      forecastCost: project.forecastCost,
    },
    sites: [],
    packages: [],
    operations: [],
    actions: [],
    documents: [],
    tasks: [],
    dailyTargets: [],
    boqs: [],
    materials: [],
    history: [],
    metrics: {
      sites: 0,
      packages: 0,
      openActions: 0,
      overdueOperations: 0,
      completedOperations: 0,
      totalOperations: 0,
    },
    nextActions: [],
    closeReadiness: {
      ready: false,
      checked: false,
      reasons: ['Mode demo hanya baca.'],
    },
  };
}

export async function getProjectHubData(
  user: CurrentUser,
  projectId: string,
): Promise<ProjectHubData | null> {
  const today = dateOnlyInTimeZone(
    new Date(),
    process.env.APP_TIME_ZONE || 'Asia/Jakarta',
  )
    .toISOString()
    .slice(0, 10);
  if (isLocalDemoMode()) return demoHub(projectId, today);
  const project = await prisma.project.findFirst({
    where: {
      AND: [accessibleProjectWhere(user, 'PROJECT'), { id: projectId }],
    },
    select: {
      id: true,
      code: true,
      name: true,
      clientName: true,
      status: true,
      health: true,
      phase: true,
      progressPct: true,
      timePlanActive: true,
      address: true,
      plannedStart: true,
      plannedFinish: true,
      actualFinish: true,
      updatedAt: true,
      projectManager: { select: { displayName: true } },
    },
  });
  if (!project) return null;
  const fullAccess = hasFullAccess(user.role);
  const permissionEntries = await Promise.all(
    Object.entries(permissionScopes).map(
      async ([key, scope]) =>
        [
          key,
          fullAccess ||
            Boolean(
              await prisma.project.findFirst({
                where: {
                  AND: [accessibleProjectWhere(user, scope), { id: projectId }],
                },
                select: { id: true },
              }),
            ),
        ] as const,
    ),
  );
  const permissions = Object.fromEntries(permissionEntries) as HubPermissions;
  const canEdit =
    fullAccess && !['CLOSED', 'CANCELLED'].includes(project.status);
  const scope = (permission: ViewerScope) => ({
    AND: [accessibleProjectWhere(user, permission), { id: projectId }],
  });
  const [
    po,
    finance,
    sites,
    packages,
    operations,
    actions,
    documents,
    tasks,
    dailyTargets,
    boqs,
    materials,
    history,
  ] = await Promise.all([
    permissions.po
      ? prisma.project.findFirst({
          where: scope('PO'),
          select: {
            customerPoNumber: true,
            customerPoStatus: true,
            poValue: true,
            customerPoTax: true,
            customerPoDate: true,
            customerPoDelivery: true,
          },
        })
      : null,
    permissions.finance
      ? prisma.project.findFirst({
          where: scope('FINANCE'),
          select: { budgetValue: true, actualCost: true, forecastCost: true },
        })
      : null,
    permissions.operations
      ? prisma.projectSite.findMany({
          where: { projectId, project: { is: scope('OPERATIONS') } },
          orderBy: { code: 'asc' },
        })
      : [],
    permissions.operations
      ? prisma.projectPackage.findMany({
          where: { projectId, project: { is: scope('OPERATIONS') } },
          orderBy: { code: 'asc' },
        })
      : [],
    permissions.operations
      ? prisma.milestone.findMany({
          where: {
            projectId,
            project: { is: scope('OPERATIONS') },
            phase: { in: [...operationPhases] },
          },
          orderBy: [{ plannedDate: 'asc' }, { createdAt: 'asc' }],
          include: {
            documents: {
              where: {
                status: 'READY',
                deletedAt: null,
                project: { is: scope('DOCUMENTS') },
              },
              select: { id: true, originalName: true, category: true },
            },
          },
        })
      : [],
    permissions.operations
      ? prisma.actionItem.findMany({
          where: { projectId, project: { is: scope('OPERATIONS') } },
          include: { assignee: { select: { displayName: true } } },
          orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'asc' }],
        })
      : [],
    permissions.documents
      ? prisma.document.findMany({
          where: {
            projectId,
            project: { is: scope('DOCUMENTS') },
            status: 'READY',
            deletedAt: null,
          },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            id: true,
            originalName: true,
            category: true,
            milestoneId: true,
            createdAt: true,
            sizeBytes: true,
          },
        })
      : [],
    permissions.timePlan
      ? prisma.planTask.findMany({
          where: {
            projectId,
            project: { is: scope('TIME_PLAN') },
            archivedAt: null,
          },
          orderBy: [{ sortOrder: 'asc' }, { plannedStart: 'asc' }],
          select: {
            id: true,
            title: true,
            phase: true,
            responsible: true,
            weight: true,
            progressPct: true,
            plannedStart: true,
            plannedFinish: true,
            actualStart: true,
            actualFinish: true,
            predecessorId: true,
          },
        })
      : [],
    permissions.teamTargets
      ? prisma.dailyTarget.findMany({
          where: {
            deletedAt: null,
            projectId,
            project: { is: scope('TEAM_TARGETS') },
            status: { not: 'CANCELLED' },
          },
          orderBy: [{ scheduledDate: 'desc' }, { createdAt: 'desc' }],
          take: 100,
          select: {
            id: true,
            title: true,
            pic: true,
            scheduledDate: true,
            status: true,
            targetQty: true,
            actualQty: true,
            unit: true,
          },
        })
      : [],
    permissions.boq
      ? prisma.boq.findMany({
          where: {
            projectId,
            project: { is: scope('BOQ') },
            status: { in: ['APPROVED', 'DRAFT'] },
          },
          orderBy: { version: 'desc' },
          select: {
            id: true,
            version: true,
            status: true,
            items: {
              orderBy: [{ sortOrder: 'asc' }, { itemNo: 'asc' }],
              select: {
                id: true,
                itemNo: true,
                itemCode: true,
                description: true,
                itemType: true,
                unit: true,
                quantity: true,
                unitPrice: true,
                lineTotal: true,
              },
            },
          },
        })
      : [],
    permissions.materials
      ? prisma.material.findMany({
          where: {
            projectId,
            project: { is: scope('MATERIALS') },
            isActive: true,
          },
          orderBy: { description: 'asc' },
          select: {
            id: true,
            code: true,
            description: true,
            unit: true,
            requiredQty: true,
            receivedQty: true,
            installedQty: true,
            warehouseIssuedQty: true,
            status: true,
          },
        })
      : [],
    fullAccess
      ? prisma.auditLog.findMany({
          where: { projectId },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            action: true,
            entityType: true,
            createdAt: true,
            metadata: true,
            user: { select: { displayName: true } },
          },
        })
      : [],
  ]);
  const serializedOperations: ProjectHubData['operations'] = operations.map(
    (row) => ({
      id: row.id,
      projectId,
      projectCode: project.code,
      phase: row.phase as OperationPhase,
      title: row.title,
      plannedDate: day(row.plannedDate),
      progressPct: row.progressPct.toFixed(2),
      status: row.status,
      notes: row.notes ?? '',
      referenceNo: row.referenceNo ?? '',
      responsible: row.responsible ?? '',
      updatedAt: row.updatedAt.toISOString(),
      documents: permissions.documents ? row.documents : [],
      canEdit,
      packageId: row.packageId,
      planTaskId: permissions.timePlan ? row.planTaskId : null,
      targetQty: decimal(row.targetQty),
      actualQty: decimal(row.actualQty),
      acceptedQty: decimal(row.acceptedQty),
      plannedStart: day(row.plannedStart),
      actualStart: day(row.actualStart),
      actualFinish: day(row.actualFinish),
      completedAt: row.completedAt?.toISOString() ?? null,
      details: operationDetails(row.details),
    }),
  );
  const serializedPackages: ProjectHubData['packages'] = packages.map(
    (row) => ({
      id: row.id,
      projectId,
      siteId: row.siteId,
      code: row.code,
      name: row.name,
      unit: row.unit,
      quantity: row.quantity.toFixed(4),
      serialNumbers: row.serialNumbers,
      responsible: row.responsible,
      template: row.template,
      requiredPhases: row.requiredPhases.filter(
        (value): value is OperationPhase =>
          operationPhases.includes(value as OperationPhase),
      ),
      plannedStart: day(row.plannedStart),
      plannedFinish: day(row.plannedFinish),
      notes: row.notes,
      updatedAt: row.updatedAt.toISOString(),
      stages: operationPhases.map((phase) => {
        const rows = serializedOperations.filter(
          (operation) =>
            operation.packageId === row.id && operation.phase === phase,
        );
        const sum = (field: 'targetQty' | 'actualQty' | 'acceptedQty') =>
          rows.reduce(
            (total, operation) => total.plus(operation[field] ?? 0),
            new Exact(0),
          );
        const target = sum('targetQty'),
          actual = sum('actualQty'),
          accepted = sum('acceptedQty');
        const realized = phase === 'DELIVERY' ? accepted : actual;
        const required = row.requiredPhases.includes(phase);
        return {
          phase,
          required,
          targetQty: target.toFixed(4),
          actualQty: actual.toFixed(4),
          acceptedQty: accepted.toFixed(4),
          remainingQty: Exact.max(
            new Exact(row.quantity).minus(realized),
            0,
          ).toFixed(4),
          complete: !required || realized.gte(row.quantity),
          records: rows.length,
        };
      }),
    }),
  );
  const openActions = actions.filter((action) => action.status !== 'RESOLVED');
  const overdueOperations = serializedOperations.filter(
    (operation) =>
      operation.status !== 'COMPLETED' && operation.plannedDate < today,
  );
  const phaseTab = (phase: string) =>
    ({
      PRODUCTION: 'fabrication',
      FAT: 'fat',
      DELIVERY: 'delivery',
      INSTALLATION: 'site-work',
      BAST: 'site-work',
    })[phase] ?? 'overview';
  const detailHref = (tab: string) =>
    `/projects/${encodeURIComponent(projectId)}?tab=${tab}`;
  const nextActions: ProjectHubData['nextActions'] = [
    ...openActions.map((action) => ({
      id: `action-${action.id}`,
      title: action.title,
      responsible: action.assignee?.displayName ?? '',
      dueDate: day(action.dueAt),
      source: 'Kendala / tindak lanjut',
      href: detailHref('overview'),
    })),
    ...serializedOperations
      .filter(
        (operation) =>
          operation.status !== 'COMPLETED' &&
          (operation.details.nextAction ||
            operation.details.blocker ||
            operation.plannedDate < today),
      )
      .map((operation) => ({
        id: `operation-${operation.id}`,
        title:
          operation.details.nextAction ||
          operation.details.blocker ||
          operation.title,
        responsible: operation.responsible,
        dueDate: operation.details.nextActionDue || operation.plannedDate,
        source: `${operation.phase} · ${operation.details.blocker ? 'Terhambat' : 'Pekerjaan berikutnya'}`,
        href: detailHref(phaseTab(operation.phase)),
      })),
    ...tasks
      .filter(
        (task) => task.progressPct.lt(100) && day(task.plannedFinish) < today,
      )
      .map((task) => ({
        id: `task-${task.id}`,
        title: task.title,
        responsible: task.responsible,
        dueDate: day(task.plannedFinish),
        source: 'Time Plan terlambat',
        href: `/time-plan?projectId=${encodeURIComponent(projectId)}`,
      })),
  ]
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'))
    .slice(0, 12);
  const closeReadiness = permissions.operations
    ? await getProjectCloseReadiness(prisma, projectId)
    : {
        checked: false,
        ready: false,
        reasons: [
          'Izin operasional diperlukan untuk memeriksa kesiapan penutupan.',
        ],
      };
  return {
    demoMode: false,
    today,
    canEdit,
    permissions,
    project: {
      id: project.id,
      code: project.code,
      name: project.name,
      clientName: project.clientName ?? '',
      status: project.status,
      health: project.health,
      phase: project.phase,
      progressPct: project.progressPct.toFixed(2),
      timePlanActive: project.timePlanActive,
      address: project.address ?? '',
      plannedStart: day(project.plannedStart),
      plannedFinish: day(project.plannedFinish),
      actualFinish: day(project.actualFinish),
      projectManagerName: project.projectManager?.displayName ?? '',
      updatedAt: project.updatedAt.toISOString(),
    },
    po: po
      ? {
          number: po.customerPoNumber ?? '',
          status: po.customerPoStatus,
          value: po.poValue.toFixed(2),
          tax: po.customerPoTax.toFixed(2),
          date: day(po.customerPoDate),
          delivery: day(po.customerPoDelivery),
        }
      : null,
    finance: finance
      ? {
          budgetValue: finance.budgetValue.toFixed(2),
          actualCost: finance.actualCost.toFixed(2),
          forecastCost: finance.forecastCost.toFixed(2),
        }
      : null,
    sites: sites.map((row) => ({
      id: row.id,
      projectId,
      code: row.code,
      name: row.name,
      address: row.address,
      responsible: row.responsible,
      notes: row.notes,
      updatedAt: row.updatedAt.toISOString(),
    })),
    packages: serializedPackages,
    operations: serializedOperations,
    actions: actions.map((row) => ({
      id: row.id,
      projectId,
      projectCode: project.code,
      milestoneId: row.milestoneId ?? '',
      title: row.title,
      description: row.description ?? '',
      priority: row.priority,
      status: row.status,
      dueAt: day(row.dueAt),
      updatedAt: row.updatedAt.toISOString(),
      canEdit,
      responsible: row.assignee?.displayName ?? '',
    })),
    documents: documents.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      sizeBytes: Number(row.sizeBytes),
    })),
    tasks: tasks.map((row) => ({
      ...row,
      weight: row.weight.toFixed(2),
      progressPct: row.progressPct.toFixed(2),
      plannedStart: day(row.plannedStart),
      plannedFinish: day(row.plannedFinish),
      actualStart: day(row.actualStart),
      actualFinish: day(row.actualFinish),
      operationId: permissions.operations
        ? (serializedOperations.find(
            (operation) => operation.planTaskId === row.id,
          )?.id ?? null)
        : null,
    })),
    dailyTargets: dailyTargets.map((row) => ({
      ...row,
      scheduledDate: day(row.scheduledDate),
      targetQty: row.targetQty.toFixed(4),
      actualQty: row.actualQty.toFixed(4),
    })),
    boqs: boqs.map((row) => ({
      id: row.id,
      version: row.version,
      status: row.status,
      itemCount: row.items.length,
      totalValue: row.items
        .reduce((total, item) => total.plus(item.lineTotal), new Exact(0))
        .toFixed(2),
      items: row.items.map((item) => ({
        ...item,
        quantity: item.quantity.toFixed(4),
        unitPrice: item.unitPrice.toFixed(2),
        lineTotal: item.lineTotal.toFixed(2),
      })),
    })),
    materials: materials.map((row) => ({
      ...row,
      code: row.code ?? '',
      requiredQty: row.requiredQty.toFixed(4),
      receivedQty: row.receivedQty.toFixed(4),
      installedQty: row.installedQty.toFixed(4),
      warehouseIssuedQty: row.warehouseIssuedQty.toFixed(4),
    })),
    history: history.map((row) => {
      const summary = auditSummary(row.metadata);
      return {
        id: row.id,
        action: row.action,
        entityType: row.entityType,
        createdAt: row.createdAt.toISOString(),
        actor: row.user?.displayName ?? 'Sistem',
        summary,
      };
    }),
    metrics: {
      sites: sites.length,
      packages: packages.length,
      openActions: openActions.length,
      overdueOperations: overdueOperations.length,
      completedOperations: serializedOperations.filter(
        (operation) => operation.status === 'COMPLETED',
      ).length,
      totalOperations: serializedOperations.length,
    },
    nextActions,
    closeReadiness,
  };
}
