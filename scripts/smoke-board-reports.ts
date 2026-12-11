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
    await db.query(
      `INSERT INTO "Quotation" (id,number,"clientName",title,value,"issuedDate","sentDate","validUntil","followUpDate",pic,status,"updatedAt") VALUES
      ('bod-quote','BOD-SPH-MULTI','QA BOD Client','QA BOD SPH with two customer POs',1000.25,$1,$1,$2,$2,'QA BOD PIC','SENT',now()),
      ('bod-quote-open','BOD-SPH-OPEN','QA BOD Client','QA BOD SPH without PO',250.50,$1,$1,$2,$2,'QA BOD PIC','SENT',now())`,
      [`${year}-01-02`, `${year}-12-20`],
    );
    await db.query(
      `UPDATE "Project" SET "quotationId"='bod-quote' WHERE id IN ('bod-alpha','bod-beta')`,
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
      assert.ok(
        html.includes('BOD-PO-ALPHA') &&
          html.includes('BOD-INV-ALPHA') &&
          html.includes('customer-po-register-1') &&
          html.includes('invoice-register-1'),
        'Web report includes document lists alongside the summary',
      );
      assert.ok(
        !html.includes('BOD-SPH-MULTI'),
        'Company SPH does not leak into a scoped project report',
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
    const companyPage = await request(`/reports?year=${year}`);
    assert.equal(companyPage.status, 200);
    const companyHtml = await companyPage.text();
    assert.ok(
      companyHtml.includes('BOD-SPH-MULTI') &&
        companyHtml.includes('BOD-SPH-OPEN'),
    );
    assert.ok(
      companyHtml.includes('quotation-po-links-1'),
      'Company web report exposes SPH-to-PO detail',
    );
    const companyExport = await request(
      `/api/reports/board?format=xlsx&year=${year}`,
    );
    assert.equal(companyExport.status, 200);
    const companyWorkbook = new ExcelJS.Workbook();
    await companyWorkbook.xlsx.load(
      Buffer.from(await companyExport.arrayBuffer()) as never,
    );
    const links = companyWorkbook.getWorksheet('SPH ke PO')!;
    assert.ok(links, 'Workbook retains a detailed SPH-to-PO register');
    const linkRows: string[][] = [];
    links.eachRow((row, index) => {
      if (index >= 5)
        linkRows.push(
          (row.values as (string | number | null)[])
            .slice(1)
            .map((value) => String(value ?? '')),
        );
    });
    const multiLinks = linkRows.filter((row) => row.includes('BOD-SPH-MULTI'));
    assert.equal(
      multiLinks.length,
      2,
      'A single SPH contains both linked customer POs exactly once',
    );
    assert.ok(
      multiLinks.some(
        (row) =>
          row.includes('BOD-PO-ALPHA') &&
          row.includes('QA BOD Alpha completed project'),
      ),
    );
    assert.ok(
      multiLinks.some(
        (row) =>
          row.includes('BOD-PO-BETA') &&
          row.includes('QA BOD Beta incoming project'),
      ),
    );
    const invoiceSheet = companyWorkbook.getWorksheet('Invoice')!;
    const invoiceStrings: string[] = [];
    invoiceSheet.eachRow((row) =>
      row.eachCell((cell) => invoiceStrings.push(String(cell.value ?? ''))),
    );
    assert.ok(
      invoiceStrings.includes('BOD-INV-ALPHA') &&
        invoiceStrings.includes('QA BOD Alpha completed project') &&
        invoiceStrings.includes('QA BOD Client'),
    );
    assert.ok(
      invoiceStrings.includes('25.1') && invoiceStrings.includes('75.15'),
      'Invoice paid and outstanding amounts reconcile exactly',
    );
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
      'PASS BOD reports: Admin/PM detailed PO/SPH/Invoice web + PDF/PPTX/XLSX, Viewer denial, two PO links per SPH, scoped project names, exact large money, private downloads and read-only generation',
    );
  } finally {
    await db.end();
  }
}
