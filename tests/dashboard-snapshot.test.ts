import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { Prisma } from '../generated/prisma/client.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import * as daily from '../lib/team-targets/model.ts';
import * as quotations from '../lib/quotations/model.ts';
import * as invoiceSummary from '../lib/invoices/summary.ts';
import * as poSummary from '../lib/finance/po-summary.ts';
import * as forecast from '../lib/finance/forecast.ts';
import { buildMonthlyPo } from '../lib/dashboard/po-monthly.ts';
import type { DashboardSnapshot } from '../lib/dashboard/snapshot.ts';
import { loadServerModule } from './server-module-harness.ts';

const snapshot = loadServerModule<
  typeof import('../lib/dashboard/snapshot.ts')
>(new URL('../lib/dashboard/snapshot.ts', import.meta.url), {
  'server-only': {},
  '@/generated/prisma/client': { Prisma },
});
const overview = loadServerModule<
  typeof import('../lib/dashboard/overview.ts')
>(new URL('../lib/dashboard/overview.ts', import.meta.url), {
  'server-only': {},
  '@/lib/team-targets/model': daily,
  '@/lib/quotations/model': quotations,
  '@/lib/invoices/summary': invoiceSummary,
});

test('dashboard snapshot retains exact values, module scopes, archived receivables and independent SPH conversions', async () => {
  const db = new PGlite();
  try {
    const root = new URL('../prisma/migrations/', import.meta.url);
    for (const dir of (await readdir(root, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort())
      await db.exec(
        await readFile(new URL(`${dir}/migration.sql`, root), 'utf8'),
      );
    let reads = 0;
    const read = async (withSummary = true) => {
      reads++;
      const q = snapshot.dashboardSnapshotQuery('2026-12-19', withSummary);
      return (await db.query<{ snapshot: DashboardSnapshot }>(q.text, q.values))
        .rows[0].snapshot;
    };
    const empty = await read();
    assert.equal(empty.projects.length, 0);
    assert.equal(empty.overview?.lowStock, 0);
    assert.equal(
      overview.buildOverview('2026-12-19', empty.overview!).invoices.totals
        .balance,
      '0.00',
    );
    const sitesQuery = snapshot.dashboardSnapshotQuery('2026-12-19', false);
    assert.doesNotMatch(
      sitesQuery.text,
      /Invoice|DailyTarget|WarehouseItem|MaterialOrder|Quotation/,
    );
    await db.exec(`
      INSERT INTO "User" (id,username,"normalizedUsername","displayName","passwordHash","updatedAt") VALUES ('dash-user','dash','dash','Dashboard Fixture','synthetic',now());
      INSERT INTO "Quotation" (id,number,title,"clientName",value,status,"issuedDate","sentDate",pic,"updatedAt") VALUES
        ('dash-q','SPH-A','Two PO offer','Customer',90071992547409.93,'SENT','2026-01-01','2026-01-01','Fixture',now()),
        ('dash-old-q','SPH-OLD','Archived conversion','Customer',100,'WON','2026-01-01','2026-01-01','Fixture',now());
      INSERT INTO "Project" (id,code,name,"clientName",status,phase,"quotationId","customerPoNumber","customerPoStatus","customerPoDate","customerPoCompletedDate","poValue","plannedFinish","updatedAt") VALUES
        ('dash-a','A','Active A','Customer','ACTIVE','PRODUCTION','dash-q','PO-A','IN_PROGRESS','2026-01-01',null,90071992547409.93,'2026-12-18','2026-12-19 01:00:00'),
        ('dash-b','B','Active B','Customer','ACTIVE','FAT','dash-q','PO-B','RECEIVED','2026-02-01',null,100,'2026-12-19','2026-12-19 02:00:00'),
        ('dash-c','C','Closed','Customer','ACTIVE','PLANNING',null,'PO-C','COMPLETED','2026-03-01',null,50,'2026-12-01','2026-12-19 03:00:00'),
        ('dash-h','H','On Hold','Customer','ON_HOLD','FAT',null,'PO-H','DRAFT',null,null,10,null,'2026-12-19 04:00:00'),
        ('dash-x','X','Cancelled','Customer','CANCELLED','PLANNING',null,'PO-X','CANCELLED','2026-01-01',null,10,null,'2026-12-19 05:00:00'),
        ('dash-old','OLD','Archived','Customer','ACTIVE','FAT','dash-old-q','PO-OLD','COMPLETED','2026-01-01','2026-12-01',500,'2026-12-01','2026-12-19 06:00:00');
      UPDATE "Project" SET "deletedAt"=now() WHERE id='dash-old';
      UPDATE "Project" SET status='CLOSED',phase='CLOSED',"progressPct"=100,"actualFinish"='2026-12-01' WHERE id='dash-c';
      UPDATE "Project" SET "health"='ATTENTION',"progressPct"=20,"forecastCost"=90071992547400,"budgetValue"=90071992547409.93 WHERE id='dash-a';
      INSERT INTO "Material" (id,"projectId",code,description,unit,"requiredQty","receivedQty",status,"isActive","updatedAt") VALUES
        ('dash-m1','dash-a','M1','Exact half','PCS',0.125,0.0625,'SHORTAGE',true,now()),
        ('dash-m2','dash-a','M2','None','PCS',1,0,'SHORTAGE',true,now()),
        ('dash-inactive','dash-a','M3','Ignore inactive','PCS',1,1,'RECEIVED',false,now()),
        ('dash-closed-m','dash-c','MC','Historical shortage','PCS',1,0,'SHORTAGE',true,now());
      INSERT INTO "Milestone" (id,"projectId",title,phase,"plannedDate",status,"updatedAt") VALUES
        ('dash-fat-done','dash-a','Past FAT','FAT','2026-12-18','COMPLETED',now()),
        ('dash-today','dash-a','Today','FAT','2026-12-19','UPCOMING',now()),
        ('dash-last','dash-b','Day 30','DELIVERY','2027-01-18','AT_RISK',now()),
        ('dash-too-late','dash-b','Day 31','FAT','2027-01-19','UPCOMING',now()),
        ('dash-closed-ms','dash-c','Closed milestone','FAT','2026-12-20','UPCOMING',now());
      INSERT INTO "ActionItem" (id,"projectId",title,"milestoneId",status,"updatedAt") VALUES
        ('dash-punch','dash-a','Punch item','dash-fat-done','OPEN',now()),
        ('dash-resolved','dash-a','Resolved',null,'RESOLVED',now()),
        ('dash-closed-action','dash-c','Closed action',null,'OPEN',now());
      INSERT INTO "Boq" (id,"projectId",version,status,"updatedAt") VALUES
        ('dash-boq','dash-a',1,'APPROVED',now()),('dash-draft','dash-c',1,'DRAFT',now()),('dash-archived-boq','dash-old',1,'APPROVED',now());
      INSERT INTO "PlanTask" (id,"projectId",phase,title,responsible,weight,"plannedStart","plannedFinish","progressPct","archivedAt","updatedAt") VALUES
        ('dash-plan','dash-a','PRODUCTION','Late','Fixture',100,'2026-12-01','2026-12-18',0,null,now()),
        ('dash-plan-closed','dash-c','PRODUCTION','Historical','Fixture',100,'2026-12-01','2026-12-18',0,null,now()),
        ('dash-plan-archived','dash-a','PRODUCTION','Removed','Fixture',100,'2026-12-01','2026-12-18',0,now(),now());
      INSERT INTO "DailyTarget" (id,"requestId","projectId","createdById",title,pic,"scheduledDate","originalDate","targetQty","actualQty",unit,status,"updatedAt") VALUES
        ('dash-t1','dash-r1',null,'dash-user','General today','Fixture','2026-12-19','2026-12-19',0.125,0.0625,'PCS','IN_PROGRESS',now()),
        ('dash-t2','dash-r2','dash-c','dash-user','Closed today','Fixture','2026-12-19','2026-12-19',1,1,'PCS','IN_PROGRESS',now()),
        ('dash-t3','dash-r3','dash-old','dash-user','Archived target','Fixture','2026-12-19','2026-12-19',1,0,'PCS','NOT_STARTED',now()),
        ('dash-t4','dash-r4','dash-a','dash-user','Cancelled target','Fixture','2026-12-19','2026-12-19',1,0,'PCS','CANCELLED',now());
      INSERT INTO "DailyTarget" (id,"requestId","createdById",title,pic,"scheduledDate","originalDate","targetQty",unit,"createdAt","updatedAt")
        SELECT 'dash-backlog-'||n,'dash-backlog-r-'||n,'dash-user','Backlog '||n,'Fixture','2026-12-18','2026-12-18',1,'PCS','2026-12-18'::timestamp+n*interval '1 second',now() FROM generate_series(1,6) n;
      INSERT INTO "Document" (id,"projectId","uploadedById",category,status,"originalName",bucket,"objectKey","mimeType","sizeBytes") VALUES
        ('dash-doc','dash-c','dash-user','OTHER','READY','Ready','synthetic','ready','text/plain',1),
        ('dash-doc-old','dash-old','dash-user','OTHER','READY','Archive','synthetic','archive','text/plain',1),
        ('dash-doc-pending','dash-a','dash-user','OTHER','PENDING','Pending','synthetic','pending','text/plain',1);
      INSERT INTO "Invoice" (id,"projectId",number,description,"issueDate","dueDate","sentDate",amount,"updatedAt") VALUES
        ('dash-invoice','dash-old','INV-OLD','Archived receivable','2026-01-01','2026-02-01','2026-01-01',90071992547409.93,now());
      INSERT INTO "InvoicePayment" (id,"invoiceId","requestId",amount,"paidDate",reference,"actorId","voidedAt","voidReason") VALUES
        ('dash-paid','dash-invoice','dash-paid-r',0.01,'2026-01-02','Transfer','dash-user',null,''),
        ('dash-void-payment','dash-invoice','dash-void-r',500,'2026-01-03','Voided','dash-user',now(),'Synthetic cancellation');
      INSERT INTO "WarehouseItem" (id,code,"normalizedCode",description,unit,quantity,"minQty","updatedAt") VALUES
        ('dash-stock','DASH','DASH','Boundary stock','PCS',99999999999999.9997,99999999999999.9998,now());
      INSERT INTO "MaterialOrder" (id,"requestId","payloadHash","warehouseItemId","itemCode",description,unit,quantity,status,"createdById","updatedAt") VALUES
        ('dash-order','dash-order-r','synthetic','dash-stock','DASH','Order','PCS',1,'DRAFT','dash-user',now());
    `);
    const raw = await read();
    assert.equal(raw.projects.length, 5);
    assert.equal(raw.projects[4].poValue, '90071992547409.93');
    assert.equal(raw.projects[4].materials.length, 2);
    assert.equal(raw.projects[4].materials[0].receivedQty, '0.0625');
    assert.equal(raw.milestones.map((m) => m.title).join(','), 'Today,Day 30');
    const data = overview.buildOverview('2026-12-19', raw.overview!);
    assert.equal(data.achievement.percent, 75);
    assert.equal(data.overdue, 6);
    assert.equal(data.queue.length, 5);
    assert.equal(data.queue[0].title, 'Backlog 1');
    assert.equal(data.invoices.totals.balance, '90071992547409.92');
    assert.equal(data.invoices.counts.OVERDUE, 1);
    const moduleValue = (label: string) =>
      data.modules.find((m) => m.label === label)?.value;
    for (const label of [
      'BoQ',
      'Time Plan',
      'Produksi',
      'Delivery',
      'Action Center',
      'Dokumen',
      'Restock Gudang',
      'Order Material',
    ])
      assert.equal(moduleValue(label), 1, label);
    assert.equal(moduleValue('FAT'), 2);
    assert.equal(
      data.quotations?.find((q) => q.label === 'Sebagian menjadi PO')?.count,
      1,
    );
    assert.equal(
      data.quotations?.find((q) => q.label === 'Sebagian menjadi PO')?.value,
      'Rp 90.071.992.547.409,93',
    );
    assert.equal(
      data.quotations?.find((q) => q.label === 'Terkirim')?.count,
      1,
    );
    const sites = await read(false);
    assert.equal(sites.overview, null);
    assert.equal(sites.milestones.length, 0);
    assert.deepEqual(sites.projects, raw.projects);
    const api = loadServerModule<typeof import('../lib/dashboard/queries.ts')>(
      new URL('../lib/dashboard/queries.ts', import.meta.url),
      {
        'server-only': {},
        '@/generated/prisma/client': { Prisma },
        '@/lib/dashboard/demo-data': { demoDashboardData: {} },
        '@/lib/auth/session': { isLocalDemoMode: () => false },
        '@/lib/business-date': {
          dateOnlyInTimeZone: () => new Date('2026-12-19T00:00:00Z'),
        },
        '@/lib/auth/roles': { hasFullAccess },
        '@/lib/finance/po-summary': poSummary,
        '@/lib/finance/forecast': forecast,
        './overview': overview,
        './snapshot': snapshot,
        './po-monthly': { buildMonthlyPo },
        '@/lib/prisma': {
          prisma: {
            $queryRaw: async (q: { text: string; values: unknown[] }) => {
              reads++;
              return (await db.query(q.text, q.values)).rows;
            },
          },
        },
      },
    );
    const before = reads;
    const full = await api.getDashboardData({
      id: 'dash-user',
      username: 'dash',
      displayName: 'Fixture',
      role: 'PROJECT_MANAGER',
    });
    assert.equal(reads, before + 1);
    assert.equal(full.projects.find((p) => p.id === 'A')?.material, 25);
    assert.equal(
      full.alerts.find((a) => a.title === 'Material shortage')?.count,
      2,
    );
    assert.equal(full.categoryProjects?.['material-shortage'].join(','), 'A');
    assert.equal(
      full.alerts.find((a) => a.title === 'FAT punch list')?.count,
      1,
    );
    assert.equal(full.monthlyPo?.missingCompleted, 1);
    await db.exec(
      `UPDATE "WarehouseItem" SET quantity="minQty"+0.0001 WHERE id='dash-stock'`,
    );
    assert.equal(
      (await read()).overview?.lowStock,
      0,
      'Reads are fresh and preserve four-place quantity comparisons',
    );
  } finally {
    await db.close();
  }
});
