import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Decimal } from '@prisma/client/runtime/client';
import { z } from 'zod';
import { hasFullAccess } from '../lib/auth/roles.ts';
import * as orderBasis from '../lib/boq/order-basis.ts';
import * as boqTypes from '../lib/boq/types.ts';
import { parseBoqBytes } from '../lib/boq/parser.ts';
import { loadServerModule } from './server-module-harness.ts';

const prismaTypes = { Prisma: { Decimal, DbNull: null } };
const validation = loadServerModule<typeof import('../lib/boq/validation.ts')>(
  new URL('../lib/boq/validation.ts', import.meta.url),
  {
    'node:crypto': { createHash },
    '../../generated/prisma/client.ts': prismaTypes,
    zod: { z },
    './order-basis.ts': orderBasis,
    './types.ts': boqTypes,
  },
);
const basisServer = loadServerModule<
  typeof import('../lib/boq/order-basis-server.ts')
>(new URL('../lib/boq/order-basis-server.ts', import.meta.url), {
  'server-only': {},
  '@/generated/prisma/client': prismaTypes,
  './order-basis': orderBasis,
});

type Revision = {
  id: string;
  projectId: string;
  version: number;
  sourceHash: string;
  status: string;
};
type Query = {
  where: Partial<Revision>;
  select?: Partial<Record<keyof Revision, boolean>>;
};
type ActionKind = 'manual' | 'import' | 'refresh';

function duplicateHarness(kind: ActionKind, duplicateStatus: string) {
  const activeDuplicate = ['DRAFT', 'APPROVED'].includes(duplicateStatus);
  const project = {
    id: 'boq-state-project',
    status: 'ACTIVE',
    budgetValue: new Decimal(400),
  };
  const packages = [
    {
      id: 'boq-state-order',
      code: 'O1',
      name: 'Synthetic order',
      unit: 'UNIT',
      quantity: new Decimal(2),
    },
  ];
  const row = {
    itemNo: '1',
    itemCode: 'SKU',
    itemType: 'MATERIAL' as const,
    description: 'Synthetic item',
    unit: 'PCS',
    quantity: '2',
    unitPrice: '100',
    ...(kind === 'refresh'
      ? {
          quantityBasis: 'PER_ORDER_UNIT' as const,
          orderAllocations: [
            { packageId: packages[0].id, quantityPerUnit: '2' },
          ],
        }
      : {}),
  };
  const parsed = validation.validateBoqImportPayload(
    {
      projectId: project.id,
      fileName: 'Synthetic.csv',
      sheetName: 'Sheet1',
      rows: [row],
    },
    packages.map((pack) => ({ ...pack, quantity: pack.quantity.toFixed(4) })),
  );
  assert.ok(parsed.success);
  const source = {
    id: 'boq-source',
    projectId: project.id,
    version: 1,
    // A retry may reference a source that its successful first call superseded.
    status: activeDuplicate ? 'SUPERSEDED' : 'APPROVED',
    sourceHash: 'synthetic-source',
    items: [
      {
        ...row,
        quantityBasis: 'PER_ORDER_UNIT',
        quantity: new Decimal(2),
        unitPrice: new Decimal(100),
        lineTotal: new Decimal(200),
        orderAllocations: [
          {
            packageId: packages[0].id,
            packageCode: packages[0].code,
            packageName: packages[0].name,
            packageUnit: packages[0].unit,
            orderQuantity: '1.0000',
            quantityPerUnit: '2.0000',
          },
        ],
      },
    ],
  };
  const duplicate: Revision = {
    id: 'boq-duplicate',
    projectId: project.id,
    version: 2,
    status: duplicateStatus,
    sourceHash:
      kind === 'refresh'
        ? createHash('sha256')
            .update(
              `boq-order-revision:v1\n${source.id}\n${parsed.data.sourceHash}`,
            )
            .digest('hex')
        : parsed.data.sourceHash,
  };
  const current = activeDuplicate
    ? duplicate
    : {
        id: 'boq-current',
        projectId: project.id,
        version: 3,
        status: kind === 'refresh' ? 'DRAFT' : 'APPROVED',
        sourceHash: 'synthetic-current',
      };
  const businessState = {
    duplicate,
    current,
    requiredQty: '6.0000',
    budgetValue: project.budgetValue.toFixed(2),
  };
  const before = JSON.stringify(businessState);
  const calls: string[] = [];
  const unexpectedWrite = async () => {
    calls.push('unexpected-business-write');
    throw new Error(
      'A duplicate must not create, supersede or approve a revision.',
    );
  };
  const bytes = new TextEncoder().encode(
    'Item No,Item Code,Item Type,Description,Unit,Quantity,Unit Price\n1,SKU,MATERIAL,Synthetic item,PCS,2,100\n',
  );
  const document = {
    id: 'boq-document',
    originalName: 'Synthetic.csv',
    bucket: 'synthetic',
    objectKey: 'source',
    sizeBytes: BigInt(bytes.length),
  };
  const tx = {
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ id: project.id }],
    project: { findFirst: async () => project, update: unexpectedWrite },
    projectPackage: { findMany: async () => packages },
    document: {
      findFirst: async () => document,
      update: async () => {
        calls.push('source-checksum');
        return document;
      },
    },
    boq: {
      findFirst: async ({ where, select }: Query) => {
        if (where.id === source.id) return source;
        if (where.sourceHash === duplicate.sourceHash) {
          // Honor Prisma's select so missing status fields cannot pass the test.
          return Object.fromEntries(
            Object.entries(duplicate).filter(
              ([key]) => !select || select[key as keyof Revision],
            ),
          );
        }
        calls.push('version-or-current-draft-check');
        return current;
      },
      aggregate: async () => {
        calls.push('version-check');
        return { _max: { version: current.version } };
      },
      create: unexpectedWrite,
      update: unexpectedWrite,
      updateMany: unexpectedWrite,
    },
    boqItem: { createMany: unexpectedWrite },
    auditLog: { create: unexpectedWrite },
  };
  const prisma = {
    ...tx,
    async $transaction<T>(run: (db: typeof tx) => Promise<T>) {
      return run(tx);
    },
  };
  const dependencies = {
    'node:crypto': { createHash },
    'next/cache': { revalidatePath: () => {} },
    zod: { z },
    '@/generated/prisma/client': prismaTypes,
    '@/lib/auth/session': {
      getCurrentUser: async () => ({ id: 'boq-state-actor', role: 'ADMIN' }),
      isLocalDemoMode: () => false,
    },
    '@/lib/auth/roles': { hasFullAccess },
    '@/lib/prisma': { prisma },
    '@/lib/operations/transaction': {
      lockEditableProject: async () => project,
    },
    '@/lib/projects/access': {
      editableProjectWhere: () => ({ deletedAt: null }),
    },
    '@/lib/boq/validation': validation,
    '@/lib/boq/order-basis-server': basisServer,
    '@/lib/boq/order-basis': orderBasis,
    '@/lib/boq/types': boqTypes,
    '@/lib/boq/parser': { parseBoqBytes },
    '@/lib/materials/validation': {},
    '@/lib/storage/supabase-admin': {
      getSupabaseAdmin: () => ({
        storage: {
          from: () => ({
            download: async () => ({
              data: {
                size: bytes.length,
                arrayBuffer: async () => bytes.slice().buffer,
              },
              error: null,
            }),
          }),
        },
      }),
    },
  };
  async function run() {
    const form = new FormData();
    form.set('projectId', project.id);
    // The original expectedVersion is stale after a successful first call.
    form.set('expectedVersion', '1');
    form.set('confirm', 'yes');
    if (kind === 'manual') {
      form.set('manualRows', JSON.stringify([row]));
      return loadServerModule<typeof import('../app/actions/boq-manual.ts')>(
        new URL('../app/actions/boq-manual.ts', import.meta.url),
        dependencies,
      ).saveManualBoq({ status: 'idle', message: '' }, form);
    }
    if (kind === 'refresh') {
      form.set('boqId', source.id);
      return loadServerModule<
        typeof import('../app/actions/boq-order-revision.ts')
      >(
        new URL('../app/actions/boq-order-revision.ts', import.meta.url),
        dependencies,
      ).refreshOrderBoqRevision({ status: 'idle', message: '' }, form);
    }
    return loadServerModule<typeof import('../app/actions/boq.ts')>(
      new URL('../app/actions/boq.ts', import.meta.url),
      dependencies,
    ).commitBoqImportAction({
      projectId: project.id,
      documentId: document.id,
      sheetName: 'Sheet1',
    });
  }
  return {
    run,
    calls,
    before,
    snapshot: () => JSON.stringify(businessState),
    duplicate,
  };
}

for (const kind of ['manual', 'import', 'refresh'] as const) {
  test(`${kind}: historical duplicate cannot claim an active revision or change the newer requirements`, async () => {
    for (const status of ['SUPERSEDED', 'REJECTED']) {
      const fixture = duplicateHarness(kind, status);
      const result = await fixture.run();
      assert.equal(result.status, 'error', `${status}: ${result.message}`);
      assert.match(
        result.message ?? '',
        /historis.*tidak aktif.*revisi terbaru/,
      );
      assert.ok(!('boq' in result));
      assert.ok(!('reviewUrl' in result));
      assert.equal(fixture.snapshot(), fixture.before);
      assert.deepEqual(
        fixture.calls,
        kind === 'import' ? ['source-checksum'] : [],
      );
    }
  });

  test(`${kind}: current Draft and Approved duplicates still recognize retries before stale version checks`, async () => {
    for (const status of ['DRAFT', 'APPROVED']) {
      const fixture = duplicateHarness(kind, status);
      const result = await fixture.run();
      assert.equal(
        result.status,
        kind === 'import' ? 'duplicate' : 'success',
        result.message,
      );
      if (kind === 'refresh') {
        assert.ok('reviewUrl' in result);
        assert.equal(
          result.reviewUrl,
          '/boq?projectId=boq-state-project&revisionId=boq-duplicate',
        );
      }
      assert.equal(fixture.snapshot(), fixture.before);
      assert.deepEqual(
        fixture.calls,
        kind === 'import' ? ['source-checksum'] : [],
      );
    }
  });
}
