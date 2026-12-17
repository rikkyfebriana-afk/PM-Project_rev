import 'server-only';

import { Prisma } from '@/generated/prisma/client';
import type { CurrentUser } from '@/lib/auth/session';
import { isLocalDemoMode } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { prisma } from '@/lib/prisma';
import { accessibleProjectWhere } from '@/lib/projects/access';
import { demoProjects } from '@/lib/projects/demo-data';
import type { ProjectRecord, ProjectRegisterData } from '@/lib/projects/types';
import type { ViewerScope } from '@/lib/viewer-permissions/model';
import { referencedOrderIds } from '@/lib/project-orders/transactions';
import { projectOrderProgress } from '@/lib/project-orders/model';

function toDateInput(date: Date | null) {
  return date?.toISOString().slice(0, 10) ?? null;
}

function metrics(projects: ProjectRecord[]) {
  const activeProjects = projects.filter(
    (project) => project.status === 'ACTIVE',
  );
  return {
    active: activeProjects.length,
    needsAttention: activeProjects.filter(
      (project) => project.health !== 'ON_TRACK',
    ).length,
    poValue: activeProjects
      .reduce(
        (sum, project) => sum.plus(project.poValue),
        new Prisma.Decimal(0),
      )
      .toString(),
  };
}

export async function getProjectRegisterData(
  user: CurrentUser,
  scope: ViewerScope = 'FINANCE',
): Promise<ProjectRegisterData> {
  const permissions = {
    canCreate: hasFullAccess(user.role),
    canAssignManager: hasFullAccess(user.role),
    canArchive: hasFullAccess(user.role),
    canEdit: user.role !== 'VIEWER',
  };

  if (isLocalDemoMode()) {
    return {
      projects: demoProjects,
      managers: [
        { id: 'demo-user', displayName: 'Andi Pratama', username: 'demo' },
      ],
      metrics: metrics(demoProjects),
      demoMode: true,
      permissions,
    };
  }

  const [rows, managers] = await Promise.all([
    prisma.project.findMany({
      where: accessibleProjectWhere(user, scope),
      orderBy: [{ updatedAt: 'desc' }, { code: 'asc' }],
      include: {
        sites: {
          select: { id: true, code: true, name: true, projectId: true },
        },
        packages: {
          orderBy: { code: 'asc' },
          select: {
            id: true,
            code: true,
            name: true,
            unit: true,
            quantity: true,
            siteId: true,
            requiredPhases: true,
            updatedAt: true,
            operations: {
              select: {
                phase: true,
                targetQty: true,
                actualQty: true,
                acceptedQty: true,
              },
            },
          },
        },
        projectManager: {
          select: { id: true, displayName: true },
        },
        _count: {
          select: {
            members: true,
            materials: true,
            documents: { where: { deletedAt: null } },
            actionItems: { where: { status: { not: 'RESOLVED' } } },
          },
        },
      },
    }),
    hasFullAccess(user.role)
      ? prisma.user.findMany({
          where: {
            isActive: true,
            role: { in: ['ADMIN', 'PROJECT_MANAGER'] },
          },
          orderBy: { displayName: 'asc' },
          select: { id: true, displayName: true, username: true },
        })
      : Promise.resolve([]),
  ]);

  const references = await referencedOrderIds(
    prisma,
    rows.map((project) => project.id),
  );
  const projects: ProjectRecord[] = rows.map((project) => ({
    id: project.id,
    code: project.code,
    name: project.name,
    clientName: project.clientName,
    status: project.status,
    health: project.health,
    phase: project.phase,
    progressPct: project.progressPct.toNumber(),
    timePlanActive: project.timePlanActive,
    poValue: project.poValue.toString(),
    hasCustomerPo: Boolean(project.customerPoNumber),
    customerPoNumber: project.customerPoNumber,
    customerPoStatus: project.customerPoStatus,
    budgetValue: project.budgetValue.toString(),
    actualCost: project.actualCost.toString(),
    forecastCost: project.forecastCost.toString(),
    address: project.address,
    latitude: project.latitude?.toNumber() ?? null,
    longitude: project.longitude?.toNumber() ?? null,
    plannedStart: toDateInput(project.plannedStart),
    plannedFinish: toDateInput(project.plannedFinish),
    actualFinish: toDateInput(project.actualFinish),
    projectManagerId: project.projectManagerId,
    projectManagerName: project.projectManager?.displayName ?? null,
    membersCount: project._count.members,
    materialsCount: project._count.materials,
    documentsCount: project._count.documents,
    actionsCount: project._count.actionItems,
    updatedAt: project.updatedAt.toISOString(),
    canEdit: hasFullAccess(user.role),
    orders: project.packages.map((order) => ({
      id: order.id,
      code: order.code,
      name: order.name,
      unit: order.unit,
      quantity: order.quantity.toFixed(4),
      siteId: order.siteId,
      siteName:
        project.sites.find((site) => site.id === order.siteId)?.name ?? null,
      updatedAt: order.updatedAt.toISOString(),
      unitLocked: order.operations.length > 0 || references.has(order.id),
      hasBoqBasis: references.has(order.id),
      ...projectOrderProgress(
        order.quantity.toFixed(4),
        order.requiredPhases,
        order.operations.map((row) => ({
          phase: row.phase,
          targetQty: row.targetQty?.toFixed(4) ?? null,
          actualQty: row.actualQty?.toFixed(4) ?? null,
          acceptedQty: row.acceptedQty?.toFixed(4) ?? null,
        })),
      ),
    })),
  }));

  return {
    projects,
    managers,
    metrics: metrics(projects),
    demoMode: false,
    permissions,
    orderSites: rows.flatMap((project) => project.sites),
  };
}
