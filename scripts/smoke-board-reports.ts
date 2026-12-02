import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import pg from 'pg';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string) => Promise<string>;
};

// Synthetic fixtures only. This suite never reads the application .env.
export async function smokeBoardReports({ request, login }: Harness) {
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  const year = new Date().getUTCFullYear();
  try {
    await db.query(
      `INSERT INTO "Project" (id,code,name,"clientName",status,phase,"poValue","customerPoNumber","customerPoStatus","customerPoDate","customerPoCompletedDate","budgetValue","actualCost","forecastCost","progressPct","actualFinish","updatedAt") VALUES
      ('bod-alpha','BOD-ALPHA','QA BOD Alpha completed project','QA BOD Client','CLOSED','CLOSED',9999999999999999.99,'BOD-PO-ALPHA','COMPLETED',$1,$2,100,40,80,100,$2,now()),
      ('bod-beta','BOD-BETA','QA BOD Beta incoming project','QA BOD Client','ACTIVE','PRODUCTION',0.01,'BOD-PO-BETA','RECEIVED',$1,NULL,0,0,0,0,NULL,now())`,
      [`${year}-01-02`, `${year}-02-03`],
    );
    await db.query(
      `INSERT INTO "Invoice" (id,"projectId",number,description,"issueDate","dueDate","sentDate",amount,"updatedAt") VALUES ('bod-invoice','bod-alpha','BOD-INV-ALPHA','QA BOD partial invoice',$1,$1,$1,100.25,now())`,
      [`${year}-01-02`],
    );
    await db.query(
      `INSERT INTO "InvoicePayment" (id,"invoiceId","requestId",amount,"paidDate",reference,"actorId") VALUES ('bod-payment','bod-invoice','bod-payment',25.10,$1,'BOD-PAY-ALPHA','smoke-admin')`,
      [`${year}-01-03`],
    );
    const invariants = async () =>
      (
        await db.query(
          `SELECT (SELECT count(*) FROM "AuditLog")::text AS audits,(SELECT count(*) FROM "InvoicePayment")::text AS payments,(SELECT count(*) FROM "WarehouseMovement")::text AS movements,(SELECT "actualCost"::text FROM "Project" WHERE id='bod-alpha') AS actual`,
        )
      ).rows[0];
    const before = await invariants();
    await login('smoke-viewer');
    const deniedPage = await (await request('/reports')).text();
    assert.ok(
      !deniedPage.includes('BOD-ALPHA') && !deniedPage.includes('QA BOD Alpha'),
    );
    for (const format of ['pdf', 'pptx', 'xlsx']) {
      assert.equal(
        (
          await request(
            `/api/reports/board?format=${format}&year=${year}&projectId=bod-alpha`,
          )
        ).status,
        403,
      );
    }
    for (const role of ['smoke-pm', 'smoke-admin']) {
      await login(role);
      const page = await request(`/reports?year=${year}&projectId=bod-alpha`);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.ok(
        html.includes('BOD-ALPHA') && html.includes('Mode presentasi web'),
      );
      for (const format of ['pdf', 'pptx', 'xlsx']) {
        const response = await request(
          `/api/reports/board?format=${format}&year=${year}&projectId=bod-alpha`,
        );
        assert.equal(
          response.status,
          200,
          `${role} ${format} export should work: ${response.status}`,
        );
        assert.match(
          response.headers.get('cache-control') ?? '',
          /private.*no-store/,
        );
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        assert.match(
          response.headers.get('content-disposition') ?? '',
          new RegExp(`attachment;.*ASB-BOD-${year}.*\\.${format}`),
        );
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.ok(bytes.length > 1000);
        assert.equal(
          bytes.subarray(0, format === 'pdf' ? 4 : 2).toString(),
          format === 'pdf' ? '%PDF' : 'PK',
        );
        if (format === 'xlsx') {
          const workbook = new ExcelJS.Workbook();
          await workbook.xlsx.load(bytes as never);
          assert.ok(
            workbook.worksheets.length >= 15,
            'Comprehensive report includes detail sheets',
          );
          const strings: string[] = [];
          workbook.eachSheet((sheet) =>
            sheet.eachRow((row) =>
              row.eachCell((cell) => strings.push(String(cell.value ?? ''))),
            ),
          );
          assert.ok(
            strings.some((v) => v.includes('QA BOD Alpha completed project')),
            'Project names accompany codes',
          );
          assert.ok(
            strings.includes('9999999999999999.99'),
            'Currency beyond safe Excel precision stays exact text',
          );
          assert.ok(
            !strings.some((v) => v.includes('QA BOD Beta incoming project')),
            'Selected project export must not include another project',
          );
        }
      }
    }
    for (const query of [
      'format=csv',
      'format=pdf&year=1999',
      'format=pptx&year=no',
      'format=xlsx&projectId=missing-bod-project',
    ]) {
      const response = await request(`/api/reports/board?${query}`);
      assert.equal(response.status, 400);
      const result = (await response.json()) as { error: string };
      assert.ok(
        result.error &&
          !result.error.includes('prisma') &&
          !result.error.includes('SELECT'),
      );
    }
    assert.equal((await request('/reports?year=bad')).status, 200);
    assert.deepEqual(
      await invariants(),
      before,
      'Report generation must not change business records or stock',
    );
    await db.query(
      `INSERT INTO "Project" (id,code,name,"updatedAt") SELECT 'bod-limit-'||n,'BOD-LIMIT-'||n,'QA large portfolio fixture '||n,now() FROM generate_series(1,5001) n`,
    );
    assert.equal(
      (await request(`/api/reports/board?format=xlsx&year=${year}`)).status,
      400,
      'Company export must explain its row limit',
    );
    assert.equal(
      (
        await request(
          `/api/reports/board?format=xlsx&year=${year}&projectId=bod-alpha`,
        )
      ).status,
      200,
      'Selecting one project must recover from a large company portfolio',
    );
    await db.query(`DELETE FROM "Project" WHERE id LIKE 'bod-limit-%'`);
    console.log(
      'PASS BOD reports: Admin/PM web + PDF/PPTX/XLSX, Viewer denial, scoped project names, exact large money, comprehensive detail, private downloads and read-only generation',
    );
  } finally {
    await db.end();
  }
}
