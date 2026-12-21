import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import type { OverviewSource } from './overview';

export type DashboardProjectSource = {
  id: string;
  code: string;
  name: string;
  clientName: string | null;
  status: string;
  health: string;
  phase: string;
  progressPct: string;
  poValue: string;
  budgetValue: string;
  actualCost: string;
  forecastCost: string;
  customerPoNumber: string | null;
  customerPoStatus: string;
  customerPoDate: string | null;
  customerPoCompletedDate: string | null;
  plannedFinish: string | null;
  address: string | null;
  latitude: string | null;
  longitude: string | null;
  materials: { status: string; requiredQty: string; receivedQty: string }[];
  actionItems: {
    id: string;
    title: string;
    milestone: { phase: string | null } | null;
  }[];
};

export type DashboardSnapshot = {
  projects: DashboardProjectSource[];
  milestones: {
    title: string;
    plannedDate: string;
    status: string;
    project: { name: string; clientName: string | null };
  }[];
  overview: OverviewSource | null;
};

type Fields = Record<string, Prisma.Sql>;
// Identifiers come only from fixed definitions in this file; dates are bound values.
function col(alias: string, name: string) {
  if (![alias, name].every((value) => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(value)))
    throw new Error('Invalid dashboard field definition.');
  return Prisma.raw(`"${alias}"."${name}"`);
}
function fields(
  alias: string,
  names: string,
  kind: 'plain' | 'decimal' | 'day' = 'plain',
): Fields {
  return Object.fromEntries(
    names
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => {
        const value = col(alias, name);
        return [
          name,
          kind === 'decimal'
            ? Prisma.sql`${value}::text`
            : kind === 'day'
              ? Prisma.sql`to_char(${value}, 'YYYY-MM-DD')`
              : value,
        ];
      }),
  );
}
function object(values: Fields): Prisma.Sql {
  return Prisma.sql`jsonb_build_object(${Prisma.join(Object.entries(values).map(([key, value]) => Prisma.sql`${key}::text, ${value}`))})`;
}
function rows(
  from: Prisma.Sql,
  values: Fields,
  where: Prisma.Sql,
  order: Prisma.Sql,
  limit?: number,
): Prisma.Sql {
  return Prisma.sql`(SELECT coalesce(jsonb_agg(value ORDER BY position), '[]'::jsonb) FROM (
    SELECT ${object(values)} AS value, row_number() OVER (ORDER BY ${order}) AS position
    FROM ${from} WHERE ${where} ORDER BY ${order}
    ${limit === undefined ? Prisma.empty : Prisma.sql`LIMIT ${limit}`}
  ) dashboard_rows)`;
}
function groups(
  from: Prisma.Sql,
  alias: string,
  field: string,
  where: Prisma.Sql,
) {
  const column = col(alias, field);
  return Prisma.sql`(SELECT coalesce(jsonb_agg(jsonb_build_object(${field}::text, category, '_count', jsonb_build_object('_all', count))), '[]'::jsonb)
    FROM (SELECT ${column} AS category, count(*)::int AS count FROM ${from} WHERE ${where} GROUP BY ${column}) dashboard_groups)`;
}

/** All dashboard sections read one PostgreSQL snapshot, without caching or truncating the portfolio. */
export function dashboardSnapshotQuery(today: string, withSummary: boolean) {
  const scoped = (alias: string) =>
    Prisma.sql`${col(alias, 'projectId')} IN (SELECT id FROM dashboard_projects)`;
  const active = (alias: string) =>
    Prisma.sql`${col(alias, 'projectId')} IN (SELECT id FROM active_projects)`;
  const dailyScope = Prisma.sql`d."deletedAt" IS NULL AND (d."projectId" IS NULL OR ${scoped('d')})`;
  const overview: Fields = {};
  if (withSummary) {
    overview.daily = rows(
      Prisma.raw('"DailyTarget" d'),
      {
        ...fields('d', 'status'),
        ...fields('d', 'targetQty actualQty', 'decimal'),
      },
      Prisma.sql`${dailyScope} AND d."scheduledDate"=${today}::date AND d.status!='CANCELLED'`,
      Prisma.raw('d.id'),
    );
    overview.overdue = Prisma.sql`(SELECT count(*)::int FROM "DailyTarget" d WHERE ${dailyScope} AND d."scheduledDate"<${today}::date AND d.status NOT IN ('DONE','CANCELLED'))`;
    overview.queue = rows(
      Prisma.raw('"DailyTarget" d LEFT JOIN "Project" p ON p.id=d."projectId"'),
      {
        ...fields('d', 'id title pic'),
        ...fields('d', 'scheduledDate', 'day'),
        project: Prisma.sql`CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object('code',p.code) END`,
      },
      Prisma.sql`${dailyScope} AND d."scheduledDate"<=${today}::date AND d.status NOT IN ('DONE','CANCELLED')`,
      Prisma.raw('d."scheduledDate",d."createdAt"'),
      5,
    );
    overview.boq = groups(Prisma.raw('"Boq" b'), 'b', 'status', scoped('b'));
    overview.plans = Prisma.sql`(SELECT count(*)::int FROM "PlanTask" t WHERE ${active('t')} AND t."archivedAt" IS NULL AND t."plannedFinish"<${today}::date AND t."progressPct"<100)`;
    overview.milestones = groups(
      Prisma.raw('"Milestone" m'),
      'm',
      'phase',
      Prisma.sql`${active('m')} AND m.status!='COMPLETED'`,
    );
    overview.documents = Prisma.sql`(SELECT count(*)::int FROM "Document" d WHERE ${scoped('d')} AND d."deletedAt" IS NULL AND d.status='READY')`;
    overview.actions = Prisma.sql`(SELECT count(*)::int FROM "ActionItem" a WHERE ${active('a')} AND a.status!='RESOLVED')`;
    overview.phases = groups(
      Prisma.raw('active_projects p'),
      'p',
      'phase',
      Prisma.sql`TRUE`,
    );
    overview.quotes = rows(
      Prisma.raw('"Quotation" q'),
      {
        ...fields('q', 'status'),
        ...fields('q', 'value', 'decimal'),
        projects: rows(
          Prisma.raw('"Project" p'),
          {
            ...fields('p', 'id code customerPoNumber customerPoStatus'),
            ...fields('p', 'poValue', 'decimal'),
            ...fields('p', 'deletedAt', 'day'),
          },
          Prisma.sql`p."quotationId"=q.id`,
          Prisma.raw('p.code'),
        ),
      },
      Prisma.sql`TRUE`,
      Prisma.raw('q.id'),
    );
    // Historical receivables remain visible even after their project is archived.
    overview.invoices = Prisma.sql`(SELECT coalesce(jsonb_agg(jsonb_build_object('amount',amount,'paid',paid,'dueDate',"dueDate",'sent',sent,'voided',voided)), '[]'::jsonb) FROM (
      SELECT i.amount::text AS amount, coalesce(sum(p.amount),0)::text AS paid,
        to_char(i."dueDate",'YYYY-MM-DD') AS "dueDate", i."sentDate" IS NOT NULL AS sent, i."voidedAt" IS NOT NULL AS voided
      FROM "Invoice" i LEFT JOIN "InvoicePayment" p ON p."invoiceId"=i.id AND p."voidedAt" IS NULL GROUP BY i.id
    ) dashboard_invoices)`;
    overview.lowStock = Prisma.sql`(SELECT count(*)::int FROM "WarehouseItem" WHERE quantity<="minQty")`;
    overview.openOrders = Prisma.sql`(SELECT count(*)::int FROM "MaterialOrder" WHERE status IN ('DRAFT','ORDERED','PARTIAL'))`;
  }
  return Prisma.sql`WITH dashboard_projects AS (
    SELECT id,code,name,"clientName",status,health,phase,"customerPoNumber","customerPoStatus",address,
      "progressPct","poValue","budgetValue","actualCost","forecastCost",latitude,longitude,
      "customerPoDate","customerPoCompletedDate","plannedFinish","updatedAt"
    FROM "Project" WHERE "deletedAt" IS NULL),
    active_projects AS (SELECT * FROM dashboard_projects WHERE status='ACTIVE')
    SELECT ${object({
      projects: rows(
        Prisma.raw('dashboard_projects p'),
        {
          ...fields(
            'p',
            'id code name clientName status health phase customerPoNumber customerPoStatus address',
          ),
          ...fields(
            'p',
            'progressPct poValue budgetValue actualCost forecastCost latitude longitude',
            'decimal',
          ),
          ...fields(
            'p',
            'customerPoDate customerPoCompletedDate plannedFinish',
            'day',
          ),
          materials: rows(
            Prisma.raw('"Material" m'),
            {
              ...fields('m', 'status'),
              ...fields('m', 'requiredQty receivedQty', 'decimal'),
            },
            Prisma.sql`m."projectId"=p.id AND m."isActive"`,
            Prisma.raw('m.id'),
          ),
          actionItems: rows(
            Prisma.raw(
              '"ActionItem" a LEFT JOIN "Milestone" m ON m.id=a."milestoneId"',
            ),
            {
              ...fields('a', 'id title'),
              milestone: Prisma.sql`CASE WHEN m.id IS NULL THEN NULL ELSE jsonb_build_object('phase',m.phase) END`,
            },
            Prisma.sql`a."projectId"=p.id AND a.status!='RESOLVED'`,
            Prisma.raw('a.id'),
          ),
        },
        Prisma.sql`TRUE`,
        Prisma.raw('p."updatedAt" DESC,p.code ASC'),
      ),
      milestones: withSummary
        ? rows(
            Prisma.raw(
              '"Milestone" m JOIN active_projects p ON p.id=m."projectId"',
            ),
            {
              ...fields('m', 'title status'),
              ...fields('m', 'plannedDate', 'day'),
              project: object(fields('p', 'name clientName')),
            },
            Prisma.sql`m.status!='COMPLETED' AND m."plannedDate">=${today}::date AND m."plannedDate"<=${today}::date+30`,
            Prisma.raw('m."plannedDate"'),
            4,
          )
        : Prisma.sql`'[]'::jsonb`,
      overview: withSummary ? object(overview) : Prisma.sql`NULL`,
    })} AS snapshot`;
}
