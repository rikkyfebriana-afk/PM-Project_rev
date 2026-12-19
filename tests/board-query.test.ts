import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import * as runtime from '@prisma/client/runtime/client';
import { loadServerModule } from './server-module-harness.ts';
import * as model from '../lib/reports/board/model.ts';
import type { BoardSnapshot } from '../lib/reports/board/snapshot.ts';
import { hasFullAccess } from '../lib/auth/roles.ts';
import { dateOnlyInTimeZone } from '../lib/business-date.ts';
import * as validation from '../lib/reports/board/validation.ts';
import type { CurrentUser } from '../lib/auth/session.ts';

const snapshotModule = loadServerModule<
  typeof import('../lib/reports/board/snapshot.ts')
>(new URL('../lib/reports/board/snapshot.ts', import.meta.url), {
  'server-only': {},
  '@/generated/prisma/client': { Prisma: { ...runtime, sql: runtime.sqltag } },
  './model': model,
});
test('one board snapshot statement preserves exact source data, archived receivables and scoped options', async () => {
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
    const { boardSnapshotQuery } = snapshotModule;
    const read = async (projectId = '') => {
      const query = boardSnapshotQuery({ year: 2026, projectId });
      return (
        await db.query<{ snapshot: BoardSnapshot }>(query.text, query.values)
      ).rows[0].snapshot;
    };
    const empty = await read();
    assert.ok(Object.values(empty.source).every((rows) => rows.length === 0));
    await db.exec(`
      INSERT INTO "User" (id,username,"normalizedUsername","displayName","passwordHash","updatedAt") VALUES ('report-admin','report-admin','report-admin','Report Admin','synthetic',now());
      INSERT INTO "Quotation" (id,number,title,"clientName",value,status,"issuedDate","sentDate",pic,"updatedAt") VALUES ('report-q','SPH-001','Offer','Customer',90071992547409.93,'SENT','2026-01-01','2026-01-01','Report Admin',now());
      INSERT INTO "Project" (id,code,name,"clientName","projectManagerId","quotationId","poValue","budgetValue","customerPoNumber","customerPoStatus","customerPoDate","updatedAt") VALUES
        ('report-p','REPORT-P','Main project','Customer','report-admin','report-q',90071992547409.93,100.10,'PO-001','RECEIVED','2026-01-02',now()),
        ('report-other','REPORT-OTHER','Other project','Other customer',null,null,1,0,null,'DRAFT',null,now()),
        ('report-archived','REPORT-ARCHIVED','Archived identity','Customer',null,'report-q',2,0,'PO-OLD','RECEIVED','2026-01-01',now());
      UPDATE "Project" SET "deletedAt"=now() WHERE id='report-archived';
      INSERT INTO "Invoice" (id,"projectId",number,description,"issueDate","dueDate","sentDate",amount,"updatedAt") VALUES
        ('report-invoice','report-archived','INV-OLD','Historical receivable','2026-02-01','2026-02-10','2026-02-01',90071992547409.93,now());
      INSERT INTO "InvoicePayment" (id,"invoiceId","requestId",amount,"paidDate",reference,"actorId") VALUES
        ('report-payment','report-invoice','report-payment-key',0.01,'2026-02-02','PAY','report-admin');
      INSERT INTO "Boq" (id,"projectId",version,"updatedAt") VALUES ('report-boq','report-p',1,now());
      INSERT INTO "BoqItem" (id,"boqId","itemNo","itemCode",description,unit,quantity,"unitPrice","lineTotal") VALUES
        ('report-item','report-boq','1','REPORT-SKU','Exact quantity','PCS',0.125,8,1);
      INSERT INTO "WarehouseItem" (id,code,"normalizedCode",description,unit,quantity,"minQty","updatedAt") VALUES
        ('report-stock','REPORT-SKU','REPORT-SKU','Large exact stock','PCS',99999999999999.9999,0.125,now());
      INSERT INTO "CostEntry" (id,"projectId","requestId",category,description,amount,"spentAt") VALUES
        ('report-cost','report-p','report-cost-key','OTHER','In year',1.10,'2026-03-01'),
        ('report-cost-old','report-p','report-cost-old-key','OTHER','Other year',2.20,'2025-12-31');
    `);
    const all = await read();
    assert.equal(all.source.projects.length, 2);
    const project = all.source.projects.find((p) => p.id === 'report-p')!;
    assert.equal(project.poValue, '90071992547409.93');
    assert.equal(project.manager, 'Report Admin');
    assert.equal(project.customerPoDate, '2026-01-02');
    assert.match(
      project.createdAt,
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    assert.equal(all.source.boqItems[0].quantity, '0.125');
    assert.equal(all.source.boqItems[0].unitPrice, '8');
    assert.equal(all.source.warehouse[0].quantity, '99999999999999.9999');
    assert.equal(all.source.costs.length, 1);
    assert.equal(all.source.costs[0].amount, '1.1');
    assert.equal(all.source.invoices[0].amount, '90071992547409.93');
    assert.equal(all.source.invoices[0].projectName, 'Archived identity');
    assert.ok(all.source.invoices[0].projectDeletedAt);
    assert.equal(all.source.payments[0].amount, '0.01');
    assert.equal(all.source.quotations[0].projects.length, 2);
    const scoped = await read('report-p');
    assert.deepEqual(scoped.source.projects, [project]);
    assert.equal(scoped.projectOptions?.length, 2);
    assert.equal(scoped.source.quotations.length, 0);
    assert.equal(scoped.source.warehouse.length, 0);
    assert.equal(scoped.source.invoices.length, 0);
    assert.equal(scoped.source.payments.length, 0);
    assert.equal(scoped.source.costs.length, 1);
    const unknown = await read(`report-p' OR 1=1 --`);
    assert.equal(unknown.source.projects.length, 0);
    let reads = 0,
      transactions = 0,
      demo = false;
    const { getBoardReport } = loadServerModule<
      typeof import('../lib/reports/board/queries.ts')
    >(new URL('../lib/reports/board/queries.ts', import.meta.url), {
      'server-only': {},
      '@/generated/prisma/client': {
        Prisma: {
          TransactionIsolationLevel: { RepeatableRead: 'RepeatableRead' },
        },
      },
      '@/lib/auth/roles': { hasFullAccess },
      '@/lib/auth/session': { isLocalDemoMode: () => demo },
      '@/lib/business-date': { dateOnlyInTimeZone },
      './model': model,
      './validation': validation,
      './snapshot': snapshotModule,
      '@/lib/prisma': {
        prisma: {
          $transaction: async (
            operation: (tx: unknown) => Promise<unknown>,
            options: { isolationLevel: string },
          ) => {
            transactions++;
            assert.equal(options.isolationLevel, 'RepeatableRead');
            return operation({
              $queryRaw: async (query: { text: string; values: unknown[] }) => {
                reads++;
                return (await db.query(query.text, query.values)).rows;
              },
            });
          },
        },
      },
    });
    const admin: CurrentUser = {
      id: 'report-admin',
      role: 'ADMIN',
      username: 'report-admin',
      displayName: 'Report Admin',
    };
    const filter = { year: 2026, projectId: '' };
    await assert.rejects(
      getBoardReport({ ...admin, role: 'VIEWER' }, filter),
      /Admin dan Project Manager/,
    );
    await assert.rejects(getBoardReport(admin, { year: 1999, projectId: '' }));
    assert.equal(reads, 0);
    assert.equal(transactions, 0);
    const report = await getBoardReport(admin, filter);
    assert.equal(reads, 1);
    assert.equal(transactions, 1);
    assert.equal(report.summary.projects, 2);
    assert.equal(report.summary.invoiceBalance, '90071992547409.92');
    assert.ok(
      report.sheets.some(
        (sheet) => sheet.title === 'SPH ke PO' && sheet.rows.length === 2,
      ),
    );
    await assert.rejects(
      getBoardReport(admin, { ...filter, projectId: 'report-archived' }),
      /diarsipkan/,
    );
    await assert.rejects(
      getBoardReport(admin, { ...filter, projectId: `report-p' OR 1=1 --` }),
      /tidak ditemukan/,
    );
    await db.exec(
      `UPDATE "Project" SET "poValue"=90071992547410.01 WHERE id='report-p'`,
    );
    const refreshed = await getBoardReport(
      { ...admin, role: 'PROJECT_MANAGER' },
      filter,
    );
    assert.equal(
      refreshed.summary.confirmedPoValue,
      '90071992547410.01',
      'A new call reads current data without a shared snapshot cache',
    );
    demo = true;
    const beforeDemo = reads;
    assert.equal((await getBoardReport(admin, filter)).demoMode, true);
    assert.equal(reads, beforeDemo);
    demo = false;
    await db.exec(
      `INSERT INTO "Project" (id,code,name,"updatedAt") SELECT 'bound-'||n,'BOUND-'||lpad(n::text,5,'0'),'Bound project',now() FROM generate_series(1,5001) n`,
    );
    assert.equal(
      (await read()).source.projects.length,
      5001,
      'The extra project is a rejection sentinel',
    );
    await assert.rejects(getBoardReport(admin, filter), /melebihi/);
    const one = await getBoardReport(admin, {
      ...filter,
      projectId: 'report-p',
    });
    assert.equal(one.summary.projects, 1);
    assert.equal(
      one.projectOptions.length,
      5003,
      'Selector options do not truncate a valid single-project report',
    );
    await db.exec(
      `UPDATE "Project" SET "deletedAt"=now(),"quotationId"='report-q' WHERE id LIKE 'bound-%'`,
    );
    const tooManyLinks = await read();
    assert.equal(tooManyLinks.source.projects.length, 2);
    assert.equal(tooManyLinks.source.quotations[0].projects.length, 5001);
    await assert.rejects(
      getBoardReport(admin, filter),
      /relasi SPH ke PO.*melebihi/,
    );
  } finally {
    await db.close();
  }
});
