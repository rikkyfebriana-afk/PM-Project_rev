import test from 'node:test';
import assert from 'node:assert/strict';
import { Decimal } from '@prisma/client/runtime/client';
import { hasFullAccess } from '../lib/auth/roles.ts';
import * as viewerModel from '../lib/viewer-permissions/model.ts';
import type { CurrentUser } from '../lib/auth/session.ts';
import { loadServerModule } from './server-module-harness.ts';

type ProjectFilter = {
  id?: string;
  AND?: ProjectFilter[];
  OR?: ProjectFilter[];
  viewerPermissions?: {
    some?: { userId: string; scopes: { hasEvery: string[] } };
    none?: { userId: string };
  };
};

function boqHarness(user: CurrentUser, scopes: string[]) {
  const access = loadServerModule<typeof import('../lib/projects/access.ts')>(
    new URL('../lib/projects/access.ts', import.meta.url),
    {
      'server-only': {},
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/viewer-permissions/model': viewerModel,
    },
  );
  function allowed(where: ProjectFilter): boolean {
    if (where.id && where.id !== 'test-project') return false;
    if (where.AND && !where.AND.every(allowed)) return false;
    if (where.OR && !where.OR.some(allowed)) return false;
    const permission = where.viewerPermissions;
    if (permission?.some)
      return (
        permission.some.userId === user.id &&
        permission.some.scopes.hasEvery.every((scope) => scopes.includes(scope))
      );
    if (permission?.none) return false;
    return true;
  }
  const item = {
    id: 'test-item',
    itemNo: '1',
    itemCode: 'A',
    itemType: 'MATERIAL',
    description: 'Synthetic BoQ material',
    unit: 'UNIT',
    quantity: new Decimal(3),
    unitPrice: new Decimal(100),
    lineTotal: new Decimal(300),
    quantityBasis: 'TOTAL',
    orderAllocations: [],
    material: null,
  };
  const project = {
    id: 'test-project',
    code: 'TEST-001',
    name: 'Synthetic project',
    clientName: 'Synthetic customer',
    packages: [],
    budgetValue: new Decimal('771234.56'),
    updatedAt: new Date('2026-12-18'),
    boqs: [{ version: 1 }],
  };
  const boq = {
    id: 'test-boq',
    projectId: project.id,
    version: 1,
    status: 'APPROVED',
    sourceFileName: null,
    sourceSheetName: null,
    approvedAt: null,
    createdAt: new Date('2026-12-18'),
    approvedBy: null,
    project: { code: project.code, name: project.name },
    items: [item],
  };
  const prisma = {
    project: {
      findMany: async (query: { where: ProjectFilter }) =>
        allowed(query.where) ? [project] : [],
      findFirst: async (query: { where: ProjectFilter }) =>
        allowed(query.where) ? project : null,
    },
    boq: {
      findMany: async (query: { where: { status: unknown } }) =>
        query.where.status === 'SUPERSEDED' ? [] : [boq],
      count: async () => 1,
      findFirst: async () => boq,
    },
    boqItem: {
      groupBy: async () => [
        {
          boqId: boq.id,
          _count: { _all: 1 },
          _sum: { lineTotal: new Decimal(300) },
        },
      ],
    },
  };
  const query = loadServerModule<typeof import('../lib/boq/queries.ts')>(
    new URL('../lib/boq/queries.ts', import.meta.url),
    {
      'server-only': {},
      '@/generated/prisma/client': { Prisma: { Decimal } },
      '@/lib/auth/session': { isLocalDemoMode: () => false },
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/prisma': { prisma },
      '@/lib/projects/access': access,
      '@/lib/projects/demo-data': { demoProjects: [] },
      './order-basis': {
        orderBasisIsStale: () => false,
        readOrderAllocations: () => [],
      },
    },
  );
  return () => query.getBoqWorkspaceData(user, { projectId: project.id });
}

const viewer: CurrentUser = {
  id: 'test-viewer',
  username: 'viewer',
  displayName: 'Test Viewer',
  role: 'VIEWER',
};

for (const portfolioAccess of [false, true]) {
  test(`BoQ access with portfolio=${portfolioAccess} withholds the separate Finance budget`, async () => {
    const data = await boqHarness(
      { ...viewer, viewerPortfolioAccess: portfolioAccess },
      ['PROJECT', 'BOQ'],
    )();
    assert.equal(data.costing?.projectBudgetValue, null);
    assert.equal(data.costing?.differenceValue, null);
    assert.equal(data.costing?.approvedTotalValue, '300.00');
    assert.equal(data.costing?.revision?.items[0].unitPrice, '100.00');
    assert.ok(!JSON.stringify(data).includes('771234.56'));
    assert.ok(!JSON.stringify(data).includes('770934.56'));
  });
}

test('Viewer Finance access retains the stored budget and comparison in the BoQ payload', async () => {
  const data = await boqHarness(viewer, ['PROJECT', 'BOQ', 'PO', 'FINANCE'])();
  assert.equal(data.costing?.projectBudgetValue, '771234.56');
  assert.equal(data.costing?.differenceValue, '-770934.56');
});

test('Admin and Project Manager retain BoQ Finance comparisons', async () => {
  for (const role of ['ADMIN', 'PROJECT_MANAGER'] as const) {
    const data = await boqHarness({ ...viewer, role }, [])();
    assert.equal(data.costing?.projectBudgetValue, '771234.56');
    assert.equal(data.costing?.differenceValue, '-770934.56');
  }
});
