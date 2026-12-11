import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import ExcelJS from 'exceljs';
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
import type { BoardReportData } from '../lib/reports/board/types.ts';

export const boardRenderFixture: BoardReportData = {
  companyName: 'PT. Arsko Sukses Bersama',
  generatedAt: '2026-11-30T02:00:00.000Z',
  today: '2026-11-30',
  year: 2026,
  projectId: '',
  scopeLabel: 'Seluruh portofolio',
  demoMode: true,
  projectOptions: [],
  warnings: ['Forecast sebagian project belum lengkap.'],
  summary: {
    projects: 15,
    activeProjects: 9,
    confirmedPoCount: 12,
    confirmedPoValue: '4286880000.00',
    budget: '200000000.00',
    actual: '100000000.00',
    forecast: '150000000.00',
    forecastMarginPct: null,
    forecastCoverageCount: 0,
    forecastCoveragePoValue: '0.00',
    invoiceBilled: '100000.00',
    invoicePaid: '50000.00',
    invoiceBalance: '50000.00',
    invoiceOverdue: '50000.00',
    openActions: 3,
    overdueTasks: 2,
    lowStockItems: 4,
  },
  slides: [
    {
      id: 'cover',
      section: 'Board of Directors',
      kicker: 'Laporan perusahaan',
      title: 'Laporan Kinerja & Kendali Proyek',
      takeaway: 'Tinjauan menyeluruh portofolio dan pengendalian perusahaan.',
      variant: 'cover',
      metrics: [
        { label: 'Project', value: '15', note: 'Kondisi pada tanggal laporan' },
      ],
      notes: [],
    },
    {
      id: 'finance',
      section: 'Finance',
      kicker: 'Komersial',
      title: 'Budget, biaya dan kualitas forecast',
      takeaway:
        'Forecast yang belum diisi ditandai agar tidak menghasilkan margin semu.',
      variant: 'metrics',
      metrics: [
        {
          label: 'Nilai PO terkonfirmasi',
          value: 'Rp 4.286.880.000',
          note: 'Nilai sebelum PPN',
        },
        {
          label: 'Actual',
          value: 'Rp 100.000.000',
          note: 'Biaya kumulatif project',
        },
        {
          label: 'Forecast margin',
          value: 'Belum lengkap',
          note: 'Forecast nol dipisahkan',
          tone: 'warning',
        },
      ],
      table: {
        columns: ['Dasar perhitungan', 'Nilai'],
        rows: [
          ['PO yang mempunyai forecast', 'Rp 0'],
          ['Actual kumulatif', 'Rp 100.000.000'],
        ],
      },
      notes: ['Status dan nilai biaya adalah snapshot saat laporan dibuat.'],
    },
    {
      id: 'po',
      section: 'Customer PO',
      kicker: 'Aktivitas komersial',
      title: 'PO masuk dan selesai per bulan',
      takeaway: 'Pemisahan berdasarkan tanggal PO customer yang tercatat.',
      variant: 'chart',
      metrics: [
        { label: 'PO masuk', value: '12', note: 'Tahun aktivitas 2026' },
        { label: 'PO selesai', value: '7', note: 'Berstatus COMPLETED' },
        {
          label: 'Tanpa tanggal',
          value: '1',
          note: 'Belum masuk bulan',
          tone: 'warning',
        },
        { label: 'Jumlah project', value: '15', note: 'Seluruh portofolio' },
      ],
      chart: {
        kind: 'bar',
        title: 'Volume PO customer',
        unit: 'PO',
        labels: [
          'Jan',
          'Feb',
          'Mar',
          'Apr',
          'Mei',
          'Jun',
          'Jul',
          'Agu',
          'Sep',
          'Okt',
          'Nov',
          'Des',
        ],
        series: [
          {
            name: 'PO masuk',
            values: [1, 1, 0, 1, 2, 1, 0, 2, 1, 1, 2, 0],
            color: '#008C83',
          },
          {
            name: 'PO selesai',
            values: [0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 2, 0],
            color: '#DAA638',
          },
        ],
      },
      notes: ['Angka bulanan mengikuti tanggal yang tersimpan.'],
    },
    {
      id: 'appendix',
      section: 'Portfolio',
      kicker: 'Lampiran lengkap',
      title: 'Register project',
      takeaway: 'Seluruh project berada pada lampiran dan workbook.',
      variant: 'table',
      metrics: [],
      table: {
        columns: [
          'Kode / Nama project',
          'PM',
          'Tahap',
          'Progress',
          'Status',
          'Nilai PO',
        ],
        rows: Array.from({ length: 15 }, (_, i) => [
          `SOA${String(i + 1).padStart(3, '0')}-1126\nPembelian dan pemasangan rectifier, sistem monitoring EMS dan instalasi pada site dengan nama project yang rinci ${i + 1}`,
          'Rikky Febriana',
          'Fabrication',
          '65.5%',
          'Attention / Active',
          'Rp 123.456.789',
        ]),
      },
      notes: ['Nama non-Latin 漢字 tersedia utuh pada PowerPoint dan Excel.'],
    },
  ],
  sheets: [
    {
      title: 'Portfolio',
      columns: [
        { label: 'Deskripsi', width: 45 },
        { label: 'Nominal', kind: 'money', width: 26 },
        { label: 'Tanggal', kind: 'date', width: 18 },
      ],
      rows: [
        ['=HYPERLINK("unsafe")', '1200.25', '2026-11-30'],
        ['Nilai besar', '9999999999999999.99', null],
        ...Array.from({ length: 15 }, (_, i) => [
          `Project ${i}`,
          '123456789.00',
          '2026-11-30',
        ]),
      ],
    },
    {
      title: 'Dokumen: Data/Log',
      columns: [{ label: 'Nama', width: 40 }],
      rows: [['漢字 = 3 + 2']],
    },
  ],
};

function unzip(bytes: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let cursor = bytes.length - 22;
  while (cursor >= 0 && bytes.readUInt32LE(cursor) !== 0x06054b50) cursor--;
  assert.ok(cursor >= 0, 'ZIP end-of-directory exists');
  const entries = bytes.readUInt16LE(cursor + 10);
  let offset = bytes.readUInt32LE(cursor + 16);
  for (let i = 0; i < entries; i++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const method = bytes.readUInt16LE(offset + 10),
      length = bytes.readUInt32LE(offset + 20);
    const nameLen = bytes.readUInt16LE(offset + 28),
      extraLen = bytes.readUInt16LE(offset + 30),
      commentLen = bytes.readUInt16LE(offset + 32);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLen).toString();
    const local = bytes.readUInt32LE(offset + 42);
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    const payload = bytes.subarray(start, start + length);
    files.set(name, method === 8 ? inflateRawSync(payload) : payload);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

test('board PDF uses landscape 16:9 and paginates all long portfolio rows without font encoding failures', async () => {
  const bytes = await renderBoardPdf(boardRenderFixture);
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getTitle(), 'Laporan BOD 2026 - PT. Arsko Sukses Bersama');
  assert.ok(
    doc.getPageCount() > boardRenderFixture.slides.length,
    'long evidence and KPI/table sections receive continuation pages',
  );
  for (const page of doc.getPages()) {
    assert.equal(page.getWidth(), 960);
    assert.equal(page.getHeight(), 540);
  }
  const textByPage = doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray()
        : contents
          ? [contents]
          : [];
    return streams
      .map((ref) => {
        const raw = doc.context.lookup(ref);
        assert.ok(raw instanceof PDFRawStream);
        const decoded = Buffer.from(
          decodePDFRawStream(raw).decode(),
        ).toString();
        return [...decoded.matchAll(/<([A-Fa-f0-9]+)>\s*Tj/g)]
          .map((match) => Buffer.from(match[1], 'hex').toString('latin1'))
          .join('\n');
      })
      .join('\n');
  });
  assert.match(textByPage[0], /Seluruh portofolio\nAktivitas tahun 2026/);
  assert.match(textByPage.join('\n'), /SOA001-1126\nPembelian/);
  assert.match(textByPage.join('\n'), /SOA015-1126/);
});

test('board PowerPoint keeps editable native text, tables and chart data with all appendix projects and KPI evidence', async () => {
  const bytes = await renderBoardPowerPoint(boardRenderFixture);
  assert.ok(
    bytes.length < 4_000_000,
    'portfolio export stays below the serverless response budget',
  );
  const zip = unzip(bytes);
  const slideEntries = Array.from(zip).filter(([name]) =>
    /^ppt\/slides\/slide\d+\.xml$/.test(name),
  );
  assert.ok(
    slideEntries.length > boardRenderFixture.slides.length,
    'all continuation slides remain in the package',
  );
  assert.equal(
    Array.from(zip.keys()).filter((name) =>
      /^ppt\/media\/[^/]+\.png$/.test(name),
    ).length,
    1,
    'identical logo bytes use a single native media part',
  );
  for (const [name, xml] of zip) {
    if (!name.endsWith('.rels')) continue;
    const source = name.replace(/(^|\/)_rels\//, '$1').replace(/\.rels$/, '');
    const base = path.posix.dirname(source);
    for (const match of xml
      .toString()
      .matchAll(/<Relationship\b([^>]+)\/?\s*>/g)) {
      const attributes = match[1];
      if (/TargetMode="External"/.test(attributes)) continue;
      const target = /\bTarget="([^"]+)"/.exec(attributes)?.[1];
      assert.ok(target, `relationship target exists in ${name}`);
      const resolved = target.startsWith('/')
        ? target.slice(1)
        : path.posix.normalize(path.posix.join(base, target));
      assert.ok(
        zip.has(resolved),
        `${name} retains valid internal target ${target}`,
      );
    }
  }
  const slideXml = Array.from(zip)
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map(([, xml]) => xml.toString())
    .join('\n');
  assert.match(
    zip.get('ppt/presentation.xml')!.toString(),
    /cx="12192000" cy="6858000"/,
  );
  assert.match(slideXml, /<a:tbl>/);
  assert.match(slideXml, /Rp 4\.286\.880\.000/);
  assert.match(slideXml, /Belum lengkap/);
  assert.match(slideXml, /Jumlah project/);
  assert.match(slideXml, /SOA001-1126/);
  assert.match(slideXml, /SOA015-1126/);
  assert.match(slideXml, /漢字/);
  const chartXml = Array.from(zip)
    .filter(([name]) => /^ppt\/charts\/chart\d+\.xml$/.test(name))
    .map(([, xml]) => xml.toString())
    .join('\n');
  assert.match(chartXml, /<c:barChart>/);
  assert.match(chartXml, /PO masuk/);
  assert.match(chartXml, /PO selesai/);
  assert.ok(
    Array.from(zip.keys()).some((name) =>
      /^ppt\/embeddings\/.*\.xlsx$/.test(name),
    ),
    'native chart workbook remains editable',
  );
  assert.ok(
    Array.from(zip.keys()).some((name) =>
      /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name),
    ),
    'interpretation notes remain attached',
  );
});

test('board workbook preserves exact money, literal descriptions, all datasets and dates', async () => {
  const bytes = await renderBoardExcel(boardRenderFixture);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as never);
  assert.ok(book.getWorksheet('Panduan'));
  assert.ok(book.getWorksheet('Ringkasan BOD'));
  const sheet = book.getWorksheet('Portfolio')!;
  assert.equal(sheet.rowCount, boardRenderFixture.sheets[0].rows.length + 4);
  assert.equal(sheet.getCell('A5').value, '=HYPERLINK("unsafe")');
  assert.equal(sheet.getCell('B5').value, 1200.25);
  assert.ok(sheet.getCell('C5').value instanceof Date);
  assert.equal(sheet.getCell('B6').value, '9999999999999999.99');
  assert.equal(sheet.views[0].state, 'frozen');
  assert.equal(
    book.getWorksheet('Dokumen  Data Log')!.getCell('A5').value,
    '漢字 = 3 + 2',
  );
});

test('board workbook renders unformatted numeric counts and progress alongside formatted money', async () => {
  const bytes = await renderBoardExcel({
    ...boardRenderFixture,
    sheets: [
      {
        title: 'Jumlah dan progress',
        columns: [
          { label: 'PO masuk', kind: 'number', width: 18 },
          { label: 'PO selesai', kind: 'number', width: 18 },
          { label: 'Progress %', kind: 'number', width: 18 },
          { label: 'Nilai', kind: 'money', width: 24 },
        ],
        rows: [[0, 1, 35.5, '1200.25']],
      },
    ],
  });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as never);
  const sheet = book.getWorksheet('Jumlah dan progress')!;
  assert.equal(sheet.getCell('A5').value, 0);
  assert.equal(sheet.getCell('B5').value, 1);
  assert.equal(sheet.getCell('C5').value, 35.5);
  assert.equal(sheet.getCell('D5').value, 1200.25);
  assert.equal(sheet.getCell('D5').numFmt, '"Rp" #,##0.00');
  assert.ok((sheet.getRow(5).height ?? 0) >= 30);
});

test('detailed commercial tables keep every document, full long names and large Rupiah values in native PDF and PowerPoint continuations', async () => {
  const report: BoardReportData = {
    ...boardRenderFixture,
    slides: (['PO', 'SPH', 'INV'] as const).map((category) => ({
      id: `${category}-details`,
      section: `${category} rinci`,
      kicker: 'Daftar lengkap',
      title: `Rincian ${category} per dokumen`,
      takeaway:
        'Seluruh nama project dan nominal disimpan utuh pada halaman lanjutan.',
      variant: 'table',
      metrics: [],
      table: {
        columns: [
          'Dokumen / Nomor PO',
          'Nama project / Customer',
          'Tanggal terbit / Jatuh tempo',
          'Nilai sebelum PPN',
          'Total termasuk PPN',
        ],
        columnWeights: [1.8, 3.6, 2, 2.5, 2.5],
        rows: Array.from({ length: 13 }, (_, i) => [
          `${category}${String(i + 1).padStart(2, '0')}\nPO${String(i + 1).padStart(2, '0')}`,
          `Project ${category} ${i + 1} pemasangan panel ${'pada pelanggan dengan lokasi rinci '.repeat(10)}TUNTAS${category}${i + 1}\nPT Customer Detail`,
          '2026-11-01\n2026-12-20',
          'Rp 9.999.999.999.999.999,99',
          'Rp 10.000.000.000.000.000',
        ]),
      },
      notes: [
        'Kondisi terkini per dokumen; nilai SPH tidak dijumlahkan sebagai revenue PO.',
      ],
    })),
  };
  const pdf = await PDFDocument.load(await renderBoardPdf(report));
  assert.ok(pdf.getPageCount() > report.slides.length);
  const pdfPages = pdf.getPages().map((page) => {
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray()
        : contents
          ? [contents]
          : [];
    return streams
      .flatMap((ref) => {
        const raw = pdf.context.lookup(ref);
        assert.ok(raw instanceof PDFRawStream);
        const decoded = Buffer.from(
          decodePDFRawStream(raw).decode(),
        ).toString();
        return [...decoded.matchAll(/<([A-Fa-f0-9]+)>\s*Tj/g)].map((match) =>
          Buffer.from(match[1], 'hex').toString('latin1'),
        );
      })
      .join('\n');
  });
  const pdfText = pdfPages.join('\n');
  const pptx = unzip(await renderBoardPowerPoint(report));
  const pptxXml = Array.from(pptx)
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map(([, xml]) => xml.toString())
    .join('\n');
  const pptxText = [...pptxXml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
    .map((match) => match[1])
    .join('\n');
  assert.match(pptxXml, /<a:tbl>/, 'Detail is an editable native table');
  for (const category of ['PO', 'SPH', 'INV']) {
    for (let i = 1; i <= 13; i++) {
      const doc = `${category}${String(i).padStart(2, '0')}`;
      assert.ok(pdfText.includes(doc), `PDF retains ${doc}`);
      assert.ok(pptxText.includes(doc), `PowerPoint retains ${doc}`);
      assert.ok(
        pdfText.replace(/\s/g, '').includes(`TUNTAS${category}${i}`),
        `PDF keeps final text of long name ${doc}`,
      );
      assert.ok(
        pptxText.replace(/\s/g, '').includes(`TUNTAS${category}${i}`),
        `PowerPoint keeps final text of long name ${doc}`,
      );
    }
  }
  for (const text of [pdfText, pptxText]) {
    assert.ok(text.replace(/\s/g, '').includes('Rp9.999.999.999.999.999,99'));
    assert.ok(text.replace(/\s/g, '').includes('Rp10.000.000.000.000.000'));
  }
  for (const category of ['PO', 'SPH', 'INV']) {
    const identity = `${category}13`;
    const tail = `TUNTAS${category}13`;
    const tailPages = pdfPages.filter((text) =>
      text.replace(/\s/g, '').includes(tail),
    );
    assert.ok(tailPages.length > 0);
    assert.ok(
      tailPages.every((text) => text.split('\n').includes(identity)),
      `PDF continuation ending ${tail} repeats its document identity`,
    );
    assert.ok(
      pdfText.split('\n').filter((text) => text === identity).length > 1,
      `PDF long row ${identity} remains traceable on multiple fragments`,
    );
    const tailRows = [
      ...pptxXml.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g),
    ].filter((row) => row[1].includes(tail));
    assert.ok(tailRows.length > 0);
    assert.ok(
      tailRows.every((row) =>
        [...row[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].some(
          (cell) => cell[1] === identity,
        ),
      ),
      `PowerPoint continuation ending ${tail} repeats its document identity`,
    );
  }
});
