import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  PDFDocument,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';
import {
  renderBoardExcel,
  renderBoardPdf,
  renderBoardPowerPoint,
} from '../lib/reports/board/render.ts';
import type { ReportPresentationData } from '../lib/reports/board/types.ts';

const customer = 'PT Customer Pilihan';
const projectRows = Array.from({ length: 12 }, (_, index) => {
  const no = String(index + 1).padStart(2, '0');
  return [
    `PO-CUSTOMER-${no}\nPRJ-CUSTOMER-${no}`,
    `Pemasangan panel EMS ${'pada lokasi customer dengan lingkup pekerjaan terperinci '.repeat(5)}AKHIR-PROJECT-${no}`,
    index < 8 ? 'Open / Aktif' : 'Closed / Done',
    index < 8 ? '65,50%' : '100%',
    'Fabrication\nTarget 20 Des 2026',
  ];
});

/** Customer-safe presentation deliberately has no BOD summary or internal data. */
const report: ReportPresentationData = {
  audience: 'customer',
  companyName: 'PT. Arsko Sukses Bersama',
  generatedAt: '2026-12-16T02:00:00.000Z',
  today: '2026-12-16',
  year: 2026,
  projectId: '',
  scopeLabel: customer,
  demoMode: false,
  projectOptions: [],
  warnings: [],
  slides: [
    {
      id: 'customer-cover',
      section: 'Customer progress',
      kicker: 'Progress report',
      title: 'Laporan Progress Customer',
      takeaway: customer,
      variant: 'cover',
      metrics: [
        { label: 'PO outstanding', value: '8', note: 'Open dan In Progress' },
        { label: 'Project Done', value: '4', note: 'Status proyek selesai' },
      ],
      notes: ['Kondisi data per 16 Desember 2026.'],
    },
    {
      id: 'customer-composition',
      section: 'Ringkasan status',
      kicker: 'Delivery overview',
      title: 'Komposisi PO Customer',
      takeaway: 'Open, In Progress dan Closed ditampilkan secara terpisah.',
      variant: 'chart',
      metrics: [],
      chart: {
        kind: 'bar',
        title: 'Status PO saat laporan dibuat',
        unit: 'PO',
        labels: ['Open', 'In Progress', 'Closed'],
        series: [{ name: 'PO Customer', values: [3, 5, 4], color: '#008C83' }],
      },
      notes: ['PO Closed mengikuti status PO, terpisah dari status proyek.'],
    },
    {
      id: 'customer-projects',
      section: 'Rincian proyek',
      kicker: 'Project register',
      title: 'Daftar progres per PO dan proyek',
      takeaway: `Seluruh daftar hanya mencakup ${customer}.`,
      variant: 'table',
      metrics: [],
      table: {
        columns: [
          'Nomor PO / Kode proyek',
          'Nama proyek',
          'Status PO / Proyek',
          'Progress',
          'Tahap / Target',
        ],
        columnWeights: [2, 4, 2, 1.2, 2],
        rows: projectRows,
      },
      notes: [
        'Nama panjang dan seluruh proyek tersedia pada halaman lanjutan.',
      ],
    },
  ],
  sheets: [
    {
      title: 'Progress Customer',
      columns: [
        { label: 'PO Customer', width: 24 },
        { label: 'Nama project', width: 75 },
        { label: 'Progress %', kind: 'number', width: 18 },
        { label: 'Target selesai', kind: 'date', width: 20 },
      ],
      rows: projectRows.map((row, index) => [
        row[0],
        index === 0 ? '=HYPERLINK("literal project name")' : row[1],
        index < 8 ? 65.5 : 100,
        '2026-12-20',
      ]),
    },
  ],
};

const internalCopy =
  /Laporan BOD|Ringkasan BOD|Internal perusahaan|Laporan Direksi|buku biaya|Actual cost|Forecast margin|Tahun aktivitas|Aktivitas tahun|Angka aktivitas/i;

function assertCustomerCopy(text: string) {
  assert.ok(text.includes(customer), 'Selected customer remains identified');
  assert.doesNotMatch(
    text,
    internalCopy,
    'No internal BOD branding or activity-year copy',
  );
  assert.ok(
    !text.includes('PT Customer Lain'),
    'No other customer is introduced',
  );
}

function pdfText(doc: PDFDocument) {
  return doc
    .getPages()
    .map((page) => {
      const contents = page.node.Contents();
      const streams =
        contents instanceof PDFArray
          ? contents.asArray()
          : contents
            ? [contents]
            : [];
      return streams
        .flatMap((ref) => {
          const raw = doc.context.lookup(ref);
          assert.ok(raw instanceof PDFRawStream);
          const decoded = Buffer.from(
            decodePDFRawStream(raw).decode(),
          ).toString();
          return [...decoded.matchAll(/<([A-Fa-f0-9]+)>\s*Tj/g)].map((match) =>
            Buffer.from(match[1], 'hex').toString('latin1'),
          );
        })
        .join('\n');
    })
    .join('\n');
}

test('customer PDF uses customer branding and snapshot copy while retaining every long project row', async () => {
  const doc = await PDFDocument.load(await renderBoardPdf(report));
  assert.match(doc.getTitle() ?? '', /Laporan Progress Customer/);
  assert.equal(doc.getAuthor(), report.companyName);
  assert.ok((doc.getSubject() ?? '').includes(customer));
  assert.ok(
    doc.getPageCount() > report.slides.length,
    'Long rows receive continuation pages',
  );
  for (const page of doc.getPages()) {
    assert.equal(page.getWidth(), 960);
    assert.equal(page.getHeight(), 540);
  }
  const text = pdfText(doc);
  assertCustomerCopy(`${doc.getTitle()}\n${doc.getSubject()}\n${text}`);
  assert.match(text, /Untuk customer/);
  for (let index = 1; index <= projectRows.length; index++) {
    const no = String(index).padStart(2, '0');
    assert.ok(text.includes(`PO-CUSTOMER-${no}`), `PDF retains PO ${no}`);
    assert.ok(
      text.replace(/\s/g, '').includes(`AKHIR-PROJECT-${no}`),
      `PDF retains long name ${no}`,
    );
  }
});

test('customer PowerPoint includes editable charts and tables with safe customer metadata and speaker notes', async () => {
  const zip = await JSZip.loadAsync(await renderBoardPowerPoint(report));
  const xmlEntries = Object.values(zip.files).filter((entry) =>
    /\.xml$/.test(entry.name),
  );
  const xml = (
    await Promise.all(xmlEntries.map((entry) => entry.async('string')))
  ).join('\n');
  const slideEntries = xmlEntries.filter((entry) =>
    /^ppt\/slides\/slide\d+\.xml$/.test(entry.name),
  );
  assert.ok(
    slideEntries.length > report.slides.length,
    'Long project tables receive continuation slides',
  );
  assertCustomerCopy(xml);
  assert.match(
    await zip.file('docProps/core.xml')!.async('string'),
    /Laporan Progress Customer/,
  );
  assert.match(xml, /Untuk customer/);
  assert.match(xml, /<a:tbl>/, 'Project table stays editable');
  assert.match(xml, /<c:barChart>/, 'Status chart stays editable');
  assert.ok(
    Object.keys(zip.files).some((name) =>
      /^ppt\/embeddings\/.*\.xlsx$/.test(name),
    ),
    'Chart data workbook remains embedded',
  );
  assert.ok(
    Object.keys(zip.files).some((name) =>
      /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name),
    ),
    'Customer-safe speaker notes remain attached',
  );
  const slideXml = (
    await Promise.all(slideEntries.map((entry) => entry.async('string')))
  ).join('\n');
  const text = [...slideXml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
    .map((match) => match[1])
    .join('\n');
  for (let index = 1; index <= projectRows.length; index++) {
    const no = String(index).padStart(2, '0');
    assert.ok(
      text.includes(`PO-CUSTOMER-${no}`),
      `PowerPoint retains PO ${no}`,
    );
    assert.ok(
      text.replace(/\s/g, '').includes(`AKHIR-PROJECT-${no}`),
      `PowerPoint retains long name ${no}`,
    );
  }
});

test('customer workbook retains safe guide, customer summary, complete rows and typed progress dates', async () => {
  const bytes = await renderBoardExcel(report);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as never);
  assert.match(book.title, /Laporan Progress Customer/);
  assert.ok(book.getWorksheet('Panduan'));
  const summary = book.getWorksheet('Ringkasan Customer');
  assert.ok(summary);
  assert.equal(summary.views[0].state, 'frozen');
  const sheet = book.getWorksheet('Progress Customer')!;
  assert.equal(sheet.rowCount, projectRows.length + 4);
  assert.equal(sheet.getCell('B5').value, '=HYPERLINK("literal project name")');
  assert.equal(sheet.getCell('C5').value, 65.5);
  assert.equal(sheet.getCell('C16').value, 100);
  assert.ok(sheet.getCell('D5').value instanceof Date);
  assert.ok(sheet.getCell('A16').text.includes('PO-CUSTOMER-12'));
  assert.ok(sheet.getCell('B16').text.includes('AKHIR-PROJECT-12'));
  const strings: string[] = [
    book.title,
    book.subject,
    ...book.worksheets.map((item) => item.name),
  ];
  book.eachSheet((item) =>
    item.eachRow((row) => row.eachCell((cell) => strings.push(cell.text))),
  );
  assertCustomerCopy(strings.join('\n'));
  const zip = await JSZip.loadAsync(bytes);
  const packageXml = (
    await Promise.all(
      Object.values(zip.files)
        .filter((entry) => /\.xml$/.test(entry.name))
        .map((entry) => entry.async('string')),
    )
  ).join('\n');
  assert.doesNotMatch(
    packageXml,
    internalCopy,
    'Workbook metadata and serialized strings contain no internal BOD copy',
  );
});
