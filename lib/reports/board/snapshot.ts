import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { BOARD_DATASET_LIMIT } from './model';
import type { BoardFilter, BoardSource } from './types';

export type BoardSnapshot = {
  source: BoardSource;
  projectOptions: { id: string; code: string; name: string }[] | null;
};
type Fields = Record<string, Prisma.Sql>;

// Only fixed definitions below supply identifiers. User filters are bound values.
function col(alias: string, field: string) {
  if (![alias, field].every((value) => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(value)))
    throw new Error('Invalid report field definition.');
  return Prisma.raw(`"${alias}"."${field}"`);
}
function fields(alias: string, names: string): Fields {
  return Object.fromEntries(
    names
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => [name, col(alias, name)]),
  );
}
function decimals(alias: string, names: string): Fields {
  return Object.fromEntries(
    names
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => [name, Prisma.sql`trim_scale(${col(alias, name)})::text`]),
  );
}
function money(alias: string, names: string): Fields {
  return Object.fromEntries(
    names
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => [name, Prisma.sql`${col(alias, name)}::text`]),
  );
}
function days(alias: string, names: string): Fields {
  return Object.fromEntries(
    names
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => [
        name,
        Prisma.sql`to_char(${col(alias, name)}, 'YYYY-MM-DD')`,
      ]),
  );
}
function object(values: Fields) {
  return Prisma.sql`jsonb_build_object(${Prisma.join(Object.entries(values).map(([name, value]) => Prisma.sql`${name}::text, ${value}`))})`;
}
function rows(spec: {
  from: Prisma.Sql;
  fields: Fields;
  order: Prisma.Sql;
  where?: Prisma.Sql;
  unlimited?: boolean;
}) {
  // Explicit ordering, with one extra row to detect overflow instead of truncating.
  return Prisma.sql`(
    SELECT coalesce(jsonb_agg(report_value ORDER BY report_position), '[]'::jsonb)
    FROM (
      SELECT ${object(spec.fields)} AS report_value,
             row_number() OVER (ORDER BY ${spec.order}) AS report_position
      FROM ${spec.from} WHERE ${spec.where ?? Prisma.sql`TRUE`}
      ORDER BY ${spec.order}
      ${spec.unlimited ? Prisma.empty : Prisma.sql`LIMIT ${BOARD_DATASET_LIMIT + 1}`}
    ) bounded_report_rows
  )`;
}

/** One statement snapshot, with Decimal/bigint text conversion before JSON decoding. */
export function boardSnapshotQuery(filter: BoardFilter) {
  const projectId = filter.projectId || null;
  const scoped = (alias: string) =>
    Prisma.sql`${col(alias, 'projectId')} IN (SELECT id FROM report_projects)`;
  const invoiceScope = Prisma.sql`(${projectId}::text IS NULL OR i."projectId" = ${projectId})`;
  const globals = Prisma.sql`${projectId === null}::boolean`;
  const source: Fields = {
    projects: rows({
      from: Prisma.raw('report_projects p'),
      order: Prisma.raw('p.code'),
      fields: {
        ...fields(
          'p',
          'id code name clientName status health phase customerPoNumber customerPoStatus timePlanActive',
        ),
        ...decimals('p', 'progressPct'),
        ...money(
          'p',
          'poValue budgetValue actualCost forecastCost customerPoTax',
        ),
        ...days(
          'p',
          'customerPoDate customerPoCompletedDate customerPoDelivery plannedStart plannedFinish actualFinish deletedAt',
        ),
        createdAt: Prisma.sql`to_char(p."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
        manager: Prisma.sql`coalesce(p.report_manager, '')`,
      },
    }),
    boqs: rows({
      from: Prisma.raw('"Boq" b'),
      where: scoped('b'),
      order: Prisma.raw('b."projectId", b.version DESC'),
      fields: {
        ...fields('b', 'id projectId version status sourceFileName'),
        ...days('b', 'approvedAt createdAt'),
      },
    }),
    boqItems: rows({
      from: Prisma.raw('"BoqItem" i JOIN "Boq" b ON b.id=i."boqId"'),
      where: scoped('b'),
      order: Prisma.raw('i."boqId", i."sortOrder", i."itemNo"'),
      fields: {
        ...fields('i', 'id itemNo itemCode itemType description unit'),
        ...decimals('i', 'quantity unitPrice lineTotal'),
        projectId: col('b', 'projectId'),
        boqVersion: col('b', 'version'),
        boqStatus: col('b', 'status'),
      },
    }),
    materials: rows({
      from: Prisma.raw('"Material" m'),
      where: scoped('m'),
      order: Prisma.raw('m."projectId", m.description, m.id'),
      fields: {
        ...fields(
          'm',
          'id projectId code description unit supplier purchaseOrderNo status isActive',
        ),
        ...decimals(
          'm',
          'requiredQty orderedQty receivedQty installedQty warehouseIssuedQty',
        ),
        ...days('m', 'needByDate estimatedArrival'),
      },
    }),
    sites: rows({
      from: Prisma.raw('"ProjectSite" s'),
      where: scoped('s'),
      order: Prisma.raw('s."projectId", s.code'),
      fields: fields('s', 'id projectId code name address responsible notes'),
    }),
    packages: rows({
      from: Prisma.raw(
        '"ProjectPackage" p LEFT JOIN "ProjectSite" s ON s.id=p."siteId"',
      ),
      where: scoped('p'),
      order: Prisma.raw('p."projectId", p.code'),
      fields: {
        ...fields(
          'p',
          'id projectId code name unit serialNumbers responsible notes',
        ),
        ...decimals('p', 'quantity'),
        ...days('p', 'plannedStart plannedFinish'),
        requiredPhases: Prisma.sql`array_to_string(p."requiredPhases", ', ')`,
        siteName: Prisma.sql`coalesce(s.name,'')`,
      },
    }),
    milestones: rows({
      from: Prisma.raw(
        '"Milestone" m LEFT JOIN "ProjectPackage" p ON p.id=m."packageId"',
      ),
      where: scoped('m'),
      order: Prisma.raw('m."plannedDate", m.id'),
      fields: {
        ...fields(
          'm',
          'id projectId title phase responsible status referenceNo notes',
        ),
        ...decimals('m', 'progressPct targetQty actualQty acceptedQty'),
        ...days('m', 'plannedDate completedAt'),
        packageName: Prisma.sql`coalesce(p.name,'')`,
      },
    }),
    tasks: rows({
      from: Prisma.raw('"PlanTask" t'),
      where: Prisma.sql`${scoped('t')} AND t."archivedAt" IS NULL`,
      order: Prisma.raw('t."projectId", t."sortOrder", t.id'),
      fields: {
        ...fields('t', 'id projectId phase title responsible notes'),
        ...decimals('t', 'weight progressPct'),
        ...days(
          't',
          'plannedStart plannedFinish actualStart actualFinish archivedAt',
        ),
      },
    }),
    actions: rows({
      from: Prisma.raw(
        '"ActionItem" a LEFT JOIN "User" u ON u.id=a."assigneeId"',
      ),
      where: scoped('a'),
      order: Prisma.raw('a."dueAt", a.id'),
      fields: {
        ...fields(
          'a',
          'id projectId title description priority status milestoneId',
        ),
        ...days('a', 'dueAt resolvedAt'),
        assignee: Prisma.sql`coalesce(u."displayName",'')`,
      },
    }),
    dailyTargets: rows({
      from: Prisma.raw('"DailyTarget" t'),
      where: Prisma.sql`t."deletedAt" IS NULL AND (${scoped('t')} OR (${globals} AND t."projectId" IS NULL))`,
      order: Prisma.raw('t."scheduledDate", t.id'),
      fields: {
        ...fields('t', 'id projectId title pic unit priority status notes'),
        ...decimals('t', 'targetQty actualQty'),
        ...days('t', 'scheduledDate originalDate completedAt deletedAt'),
      },
    }),
    warehouse: rows({
      from: Prisma.raw('"WarehouseItem" w'),
      where: globals,
      order: Prisma.raw('w.code'),
      fields: {
        ...fields('w', 'id code description unit location'),
        ...decimals('w', 'quantity minQty'),
        ...days('w', 'updatedAt'),
      },
    }),
    orders: rows({
      from: Prisma.raw('"MaterialOrder" o'),
      where: globals,
      order: Prisma.raw('o."createdAt" DESC, o.id'),
      fields: {
        ...fields(
          'o',
          'id itemCode description unit status supplier referenceNo notes',
        ),
        ...decimals('o', 'quantity receivedQty'),
        ...days('o', 'expectedArrival'),
      },
    }),
    movements: rows({
      from: Prisma.raw(
        '"WarehouseMovement" m JOIN "WarehouseItem" w ON w.id=m."warehouseItemId" JOIN "User" u ON u.id=m."actorId"',
      ),
      where: filter.projectId ? scoped('m') : Prisma.sql`TRUE`,
      order: Prisma.raw('m."createdAt", m.id'),
      fields: {
        ...fields('m', 'id projectId type referenceNo recipient notes'),
        ...decimals('m', 'quantity balanceAfter'),
        ...days('m', 'createdAt'),
        itemCode: col('w', 'code'),
        unit: col('w', 'unit'),
        actor: col('u', 'displayName'),
      },
    }),
    invoices: rows({
      from: Prisma.raw('"Invoice" i JOIN "Project" p ON p.id=i."projectId"'),
      where: invoiceScope,
      order: Prisma.raw('i."dueDate", i.id'),
      fields: {
        ...fields('i', 'id projectId number description'),
        ...days('i', 'issueDate dueDate sentDate voidedAt'),
        ...money('i', 'amount'),
        projectCode: col('p', 'code'),
        projectName: col('p', 'name'),
        clientName: col('p', 'clientName'),
        projectDeletedAt: Prisma.sql`to_char(p."deletedAt",'YYYY-MM-DD')`,
        customerPoNumber: col('p', 'customerPoNumber'),
      },
    }),
    payments: rows({
      from: Prisma.raw(
        '"InvoicePayment" p JOIN "Invoice" i ON i.id=p."invoiceId" JOIN "User" u ON u.id=p."actorId"',
      ),
      where: invoiceScope,
      order: Prisma.raw('p."paidDate", p.id'),
      fields: {
        ...fields('p', 'id invoiceId reference'),
        ...days('p', 'paidDate voidedAt'),
        ...money('p', 'amount'),
        actor: col('u', 'displayName'),
      },
    }),
    costs: rows({
      from: Prisma.raw('"CostEntry" c'),
      where: Prisma.sql`${scoped('c')} AND c."spentAt">=${`${filter.year}-01-01`}::date AND c."spentAt"<${`${filter.year + 1}-01-01`}::date`,
      order: Prisma.raw('c."spentAt", c.id'),
      fields: {
        ...fields(
          'c',
          'id projectId category description referenceNo voidReason',
        ),
        ...decimals('c', 'amount'),
        ...days('c', 'spentAt voidedAt'),
      },
    }),
    quotations: rows({
      from: Prisma.raw('report_quotations q'),
      order: Prisma.raw('q.number'),
      fields: {
        ...fields('q', 'id number title clientName status pic'),
        ...money('q', 'value'),
        ...days('q', 'issuedDate sentDate validUntil followUpDate'),
        projects: rows({
          from: Prisma.raw('report_quotation_links p'),
          where: Prisma.sql`p."quotationId"=q.id`,
          order: Prisma.raw('p.code'),
          fields: {
            ...fields('p', 'id code name customerPoNumber customerPoStatus'),
            ...money('p', 'poValue'),
            ...days('p', 'deletedAt'),
          },
        }),
      },
    }),
    documents: rows({
      from: Prisma.raw('"Document" d JOIN "User" u ON u.id=d."uploadedById"'),
      where: Prisma.sql`${scoped('d')} AND d."deletedAt" IS NULL`,
      order: Prisma.raw('d."createdAt", d.id'),
      fields: {
        ...fields('d', 'id projectId originalName category status mimeType'),
        ...days('d', 'createdAt'),
        sizeBytes: Prisma.sql`d."sizeBytes"::text`,
        uploadedBy: col('u', 'displayName'),
      },
    }),
  };
  const projectOptions = filter.projectId
    ? rows({
        from: Prisma.raw('"Project" p'),
        where: Prisma.sql`p."deletedAt" IS NULL`,
        order: Prisma.raw('p.code'),
        unlimited: true,
        fields: fields('p', 'id code name'),
      })
    : Prisma.sql`NULL`;
  return Prisma.sql`
    WITH report_projects AS (
      SELECT p.*, u."displayName" AS report_manager FROM "Project" p LEFT JOIN "User" u ON u.id=p."projectManagerId"
      WHERE p."deletedAt" IS NULL AND (${projectId}::text IS NULL OR p.id=${projectId})
      ORDER BY p.code LIMIT ${BOARD_DATASET_LIMIT + 1}
    ), report_quotations AS (
      SELECT q.* FROM "Quotation" q WHERE ${globals} ORDER BY q.number LIMIT ${BOARD_DATASET_LIMIT + 1}
    ), report_quotation_links AS (
      SELECT p.* FROM "Project" p WHERE p."quotationId" IN (SELECT id FROM report_quotations)
      ORDER BY p."quotationId",p.code LIMIT ${BOARD_DATASET_LIMIT + 1}
    ) SELECT ${object({ source: object(source), projectOptions })} AS snapshot
  `;
}
