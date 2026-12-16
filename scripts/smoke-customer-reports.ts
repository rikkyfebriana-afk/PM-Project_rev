import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import pg from 'pg';
import {
  PDFDocument,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string) => Promise<string>;
};

const customer = 'QA Customer Progress Selected';
const otherCustomer = 'QA Customer Progress Other';
const selected = ['customer-report-open', 'customer-report-done'];
const prohibited = [
  'CUSTOMER-OTHER-PROJECT',
  'QA Other Customer Project Confidential',
  'CUSTOMER-OTHER-PO',
  'QA_PRIVATE_PO_NOTES',
  'QA_PRIVATE_TASK_NOTES',
  'QA_PRIVATE_MILESTONE_NOTES',
  'QA_PRIVATE_SUPPLIER',
  'QA_PRIVATE_BOQ_ITEM',
  'QA_ARCHIVED_TASK_MUST_NOT_APPEAR',
  '135791357.91',
  '135.791.357,91',
  '246802468.02',
  '246.802.468,02',
  '975319753.19',
  '975.319.753,19',
  '8877665.43',
  '8.877.665,43',
];
function assertSafeContent(text: string, includeCustomerLabels = false) {
  const compact = text.replace(/\s/g, '');
  for (const value of prohibited)
    assert.ok(
      !compact.includes(value.replace(/\s/g, '')),
      `Customer report must not expose ${value}`,
    );
  if (!includeCustomerLabels)
    assert.ok(
      !compact.includes(otherCustomer.replace(/\s/g, '')),
      'Export contains only the selected customer',
    );
}
const contains = (text: string, value: string) =>
  text.replace(/\s/g, '').includes(value.replace(/\s/g, ''));

function pdfContents(pdf: PDFDocument) {
  return pdf
    .getPages()
    .flatMap((page) => {
      const contents = page.node.Contents();
      const streams =
        contents instanceof PDFArray
          ? contents.asArray()
          : contents
            ? [contents]
            : [];
      return streams.flatMap((ref) => {
        const raw = pdf.context.lookup(ref);
        assert.ok(raw instanceof PDFRawStream);
        const decoded = Buffer.from(
          decodePDFRawStream(raw).decode(),
        ).toString();
        return [...decoded.matchAll(/<([A-Fa-f0-9]+)>\s*Tj/g)].map((match) =>
          Buffer.from(match[1], 'hex').toString('latin1'),
        );
      });
    })
    .join('\n');
}

async function exportText(bytes: Buffer, format: 'pdf' | 'pptx' | 'xlsx') {
  if (format === 'pdf') {
    const pdf = await PDFDocument.load(bytes);
    assert.match(pdf.getTitle() ?? '', /Laporan Progress Customer/);
    return `${pdf.getTitle()}\n${pdf.getSubject()}\n${pdfContents(pdf)}`;
  }
  if (format === 'pptx') {
    const zip = await JSZip.loadAsync(bytes);
    const xml = (
      await Promise.all(
        Object.values(zip.files)
          .filter((entry) => /\.xml$/.test(entry.name))
          .map((entry) => entry.async('string')),
      )
    ).join('\n');
    assert.match(xml, /Laporan Progress Customer/);
    assert.match(xml, /<a:tbl>/, 'Customer project lists stay editable');
    assert.match(xml, /<c:barChart>/, 'Customer status chart stays editable');
    return xml.replace(/<[^>]*>/g, '\n');
  }
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as never);
  assert.ok(book.getWorksheet('Ringkasan Customer'));
  assert.ok(book.getWorksheet('PO Open dan Diproses'));
  assert.ok(book.getWorksheet('Proyek Done'));
  const strings = [
    book.title,
    book.subject,
    ...book.worksheets.map((sheet) => sheet.name),
  ];
  book.eachSheet((sheet) =>
    sheet.eachRow((row) => row.eachCell((cell) => strings.push(cell.text))),
  );
  return strings.join('\n');
}

// Uses only the disposable local PGlite fixture, never the application .env.
export async function smokeCustomerReports({ request, login }: Harness) {
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO "Project" (id,code,name,"clientName",status,phase,"customerPoNumber","customerPoStatus","customerPoDate","customerPoCompletedDate","customerPoDelivery","plannedFinish","actualFinish","progressPct","timePlanActive","poValue","budgetValue","actualCost","forecastCost","customerPoNotes","updatedAt") VALUES
      ('customer-report-open','CUSTOMER-OPEN-PROJECT','QA Customer Open EMS Project',$1,'ACTIVE','PRODUCTION','CUSTOMER-OPEN-PO','RECEIVED','2026-01-05',NULL,'2026-12-28','2026-12-30',NULL,65.50,true,123456.78,135791357.91,246802468.02,975319753.19,'QA_PRIVATE_PO_NOTES',now()),
      ('customer-report-done','CUSTOMER-DONE-PROJECT','QA Customer Done Rectifier Project',$1,'CLOSED','CLOSED','CUSTOMER-DONE-PO','COMPLETED','2026-01-06','2026-02-01','2026-02-01','2026-02-01','2026-02-01',100,false,234567.89,135791357.91,246802468.02,975319753.19,'QA_PRIVATE_PO_NOTES',now()),
      ('customer-report-other','CUSTOMER-OTHER-PROJECT','QA Other Customer Project Confidential',$2,'ACTIVE','FAT','CUSTOMER-OTHER-PO','IN_PROGRESS','2026-01-07',NULL,'2026-12-29','2026-12-31',NULL,40,false,345678.90,135791357.91,246802468.02,975319753.19,'QA_PRIVATE_PO_NOTES',now())`,
      [customer, otherCustomer],
    );
    await db.query(`INSERT INTO "PlanTask" (id,"projectId",phase,title,responsible,weight,"progressPct","plannedStart","plannedFinish","actualStart","actualFinish",notes,"updatedAt") VALUES
      ('customer-report-task','customer-report-open','PRODUCTION','QA Customer Safe Assembly Task','QA PIC',100,65.50,'2026-01-01','2026-12-24','2026-01-02',NULL,'QA_PRIVATE_TASK_NOTES',now()),
      ('customer-report-archived','customer-report-open','FAT','QA_ARCHIVED_TASK_MUST_NOT_APPEAR','QA PIC',100,0,'2026-01-01','2026-12-25',NULL,NULL,'QA_PRIVATE_TASK_NOTES',now())`);
    await db.query(
      `UPDATE "PlanTask" SET "archivedAt"=now() WHERE id='customer-report-archived'`,
    );
    await db.query(`INSERT INTO "Milestone" (id,"projectId",title,phase,"plannedDate",status,"progressPct",notes,"updatedAt") VALUES
      ('customer-report-milestone','customer-report-open','QA Customer Safe FAT Milestone','FAT','2026-12-26','UPCOMING',0,'QA_PRIVATE_MILESTONE_NOTES',now())`);
    await db.query(
      `INSERT INTO "Boq" (id,"projectId",version,status,"updatedAt") VALUES ('customer-report-boq','customer-report-open',1,'DRAFT',now())`,
    );
    await db.query(
      `INSERT INTO "BoqItem" (id,"boqId","itemNo",description,unit,quantity,"unitPrice","lineTotal") VALUES ('customer-report-boq-item','customer-report-boq','1','QA_PRIVATE_BOQ_ITEM','PCS',1,8877665.43,8877665.43)`,
    );
    await db.query(
      `INSERT INTO "Material" (id,"projectId","boqItemId",description,unit,"requiredQty",supplier,"updatedAt") VALUES ('customer-report-material','customer-report-open','customer-report-boq-item','QA_PRIVATE_BOQ_ITEM','PCS',1,'QA_PRIVATE_SUPPLIER',now())`,
    );

    const invariants = async () => ({
      counts: (
        await db.query(`SELECT
        (SELECT count(*) FROM "AuditLog")::text AS audits,
        (SELECT count(*) FROM "InvoicePayment")::text AS payments,
        (SELECT count(*) FROM "WarehouseMovement")::text AS movements,
        (SELECT sum(quantity)::text FROM "WarehouseItem") AS stock`)
      ).rows[0],
      projects: (
        await db.query(
          `SELECT id,status,"customerPoStatus","progressPct"::text,"poValue"::text,"budgetValue"::text,"actualCost"::text,"forecastCost"::text,"customerPoNotes","updatedAt" FROM "Project" WHERE id=ANY($1::text[]) ORDER BY id`,
          [[...selected, 'customer-report-other']],
        )
      ).rows,
      material: (
        await db.query(
          `SELECT "requiredQty"::text,"orderedQty"::text,"receivedQty"::text,"installedQty"::text FROM "Material" WHERE id='customer-report-material'`,
        )
      ).rows,
    });
    const before = await invariants();
    const params = new URLSearchParams({ customer });
    await login('smoke-viewer');
    const deniedHtml = await (
      await request(`/reports/customer?${params}`)
    ).text();
    assert.ok(
      !deniedHtml.includes('CUSTOMER-OPEN-PO') &&
        !deniedHtml.includes('QA Customer Open EMS Project'),
    );
    for (const format of ['pdf', 'pptx', 'xlsx'])
      assert.equal(
        (await request(`/api/reports/customer?${params}&format=${format}`))
          .status,
        403,
      );

    for (const role of ['smoke-pm', 'smoke-admin']) {
      await login(role);
      const page = await request(`/reports/customer?${params}`);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.ok(
        html.includes('CUSTOMER-OPEN-PO') && html.includes('CUSTOMER-DONE-PO'),
      );
      assert.ok(
        html.includes('QA Customer Open EMS Project') &&
          html.includes('QA Customer Done Rectifier Project'),
      );
      assert.ok(
        html.includes('customer-open-po-1') &&
          html.includes('customer-done-projects-1'),
      );
      assert.ok(
        html.includes('QA Customer Safe Assembly Task') &&
          html.includes('QA Customer Safe FAT Milestone'),
      );
      assertSafeContent(html, true);
      for (const format of ['pdf', 'pptx', 'xlsx'] as const) {
        const response = await request(
          `/api/reports/customer?${params}&format=${format}`,
        );
        assert.equal(
          response.status,
          200,
          `${role} can download customer ${format}`,
        );
        assert.match(
          response.headers.get('cache-control') ?? '',
          /private.*no-store/,
        );
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        assert.match(
          response.headers.get('content-disposition') ?? '',
          new RegExp(`attachment;.*\\.${format}`),
        );
        const bytes = Buffer.from(await response.arrayBuffer());
        const text = await exportText(bytes, format);
        assertSafeContent(text);
        for (const identity of [
          customer,
          'CUSTOMER-OPEN-PO',
          'CUSTOMER-DONE-PO',
          'QA Customer Open EMS Project',
          'QA Customer Done Rectifier Project',
        ])
          assert.ok(
            contains(text, identity),
            `${role} ${format} retains customer/project identity ${identity}`,
          );
        assert.ok(
          text.includes('Open') &&
            text.includes('Done') &&
            text.includes('Closed'),
          `${role} ${format} distinguishes Open PO, Closed PO and Done project`,
        );
        assert.doesNotMatch(
          text,
          /Laporan BOD|Internal perusahaan|Laporan Direksi|Buku biaya|Actual cost/i,
        );
      }
    }

    const scopedParams = new URLSearchParams({
      customer,
      projectId: 'customer-report-open',
    });
    for (const format of ['pdf', 'pptx', 'xlsx'] as const) {
      const response = await request(
        `/api/reports/customer?${scopedParams}&format=${format}`,
      );
      assert.equal(response.status, 200);
      const text = await exportText(
        Buffer.from(await response.arrayBuffer()),
        format,
      );
      assertSafeContent(text);
      for (const identity of [
        customer,
        'CUSTOMER-OPEN-PO',
        'QA Customer Open EMS Project',
      ])
        assert.ok(
          contains(text, identity),
          `Scoped ${format} retains customer/project identity ${identity}`,
        );
      assert.ok(
        !contains(text, 'CUSTOMER-DONE-PO') &&
          !contains(text, 'QA Customer Done Rectifier Project'),
        `One-project ${format} excludes other projects of the same customer`,
      );
    }

    for (const query of [
      'format=pdf',
      'customer=&format=xlsx',
      'customer=QA-CUSTOMER-NOT-FOUND&format=pptx',
      `${params}&projectId=customer-report-other&format=pdf`,
      `${params}&projectId=missing-customer-project&format=xlsx`,
      `${params}&format=csv`,
    ]) {
      const response = await request(`/api/reports/customer?${query}`);
      assert.equal(
        response.status,
        400,
        `Invalid customer export query rejected: ${query}`,
      );
      const result = (await response.json()) as { error: string };
      assert.ok(result.error && !/prisma|SELECT|QA_PRIVATE/.test(result.error));
    }
    assert.equal(
      (await request('/reports/customer')).status,
      200,
      'Landing page invites a customer selection',
    );
    const mismatchedPage = await request(
      `/reports/customer?${params}&projectId=customer-report-other`,
    );
    assert.equal(mismatchedPage.status, 200);
    assertSafeContent(await mismatchedPage.text(), true);
    assert.deepEqual(
      await invariants(),
      before,
      'Report generation cannot change project, finance, stock, receipt or audit records',
    );

    // Only this synthetic fixture is changed: PO lifecycle and project lifecycle
    // remain separate, and report reads cannot change either stored status.
    await db.query(
      `UPDATE "Project" SET "customerPoStatus"='IN_PROGRESS' WHERE id='customer-report-open'`,
    );
    const progressed = await invariants();
    const response = await request(
      `/api/reports/customer?${params}&format=xlsx`,
    );
    assert.equal(response.status, 200);
    const text = await exportText(
      Buffer.from(await response.arrayBuffer()),
      'xlsx',
    );
    assert.ok(text.includes('Diproses') && text.includes('Done'));
    assertSafeContent(text);
    assert.deepEqual(
      await invariants(),
      progressed,
      'In Progress report does not change data',
    );
    console.log(
      'PASS customer progress reports: Admin/PM web + PDF/PPTX/XLSX, Viewer denial, one-customer/project isolation, Open/In Progress versus Done, safe fields, archived task exclusion, private downloads, invalid filters and read-only generation',
    );
  } finally {
    await db.end();
  }
}
