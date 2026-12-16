import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import pptxgen from 'pptxgenjs';
import type {
  BoardColumn,
  BoardMetric,
  ReportPresentationData,
  BoardSlide,
} from './types.ts';

const WIDTH = 960;
const HEIGHT = 540;
const MARGIN = 42;
const TABLE_TOP = 207;
const TABLE_BOTTOM = 454;
const COLORS = {
  navy: '153747',
  teal: '008C83',
  gold: 'DAA638',
  red: 'CB514B',
  ink: '173747',
  muted: '5B7280',
  line: 'DBE5E9',
  paper: 'FAFCFD',
  white: 'FFFFFF',
};
const SERIES_COLORS = [COLORS.teal, COLORS.gold, '587AA3', COLORS.red];
const toneColor = (m: BoardMetric) =>
  m.tone === 'critical'
    ? COLORS.red
    : m.tone === 'warning'
      ? 'AD7715'
      : m.tone === 'positive'
        ? COLORS.teal
        : COLORS.ink;
const hex = (s: string) =>
  rgb(
    parseInt(s.slice(0, 2), 16) / 255,
    parseInt(s.slice(2, 4), 16) / 255,
    parseInt(s.slice(4, 6), 16) / 255,
  );
const stamp = (data: ReportPresentationData) =>
  new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(data.generatedAt)) + ' WIB';
const logoPath = () =>
  path.join(process.cwd(), 'public', 'brand', 'arsko-asb-transparent.png');
const reportTitle = (data: ReportPresentationData) =>
  data.audience === 'customer' ? 'Laporan Progress Customer' : 'Laporan BOD';
const audienceLabel = (data: ReportPresentationData) =>
  data.audience === 'customer' ? 'Untuk customer' : 'Internal perusahaan';
const periodLabel = (data: ReportPresentationData) =>
  data.audience === 'customer'
    ? 'Progress pada tanggal laporan'
    : `Aktivitas tahun ${data.year}`;
const scopeFooter = (data: ReportPresentationData) =>
  data.projectId
    ? data.projectOptions.find((p) => p.id === data.projectId)?.code ||
      'Project terpilih'
    : data.scopeLabel;
const seriesColor = (color: string | undefined, index: number) =>
  /^#?[A-Fa-f0-9]{6}$/.test(color ?? '')
    ? color!.replace(/^#/, '')
    : SERIES_COLORS[index % SERIES_COLORS.length];

// Native PDF/PPT objects use identical geometry. Long evidence flows to a
// continuation page instead of shrinking an entire board pack to unreadable text.
type Page = BoardSlide & { continuation?: number; speakerNotes?: string[] };
type Measure = (text: string, size: number) => number;
const tableWidths = (table: NonNullable<BoardSlide['table']>) => {
  const weights =
    table.columnWeights?.length === table.columns.length &&
    table.columnWeights.every((weight) => Number.isFinite(weight) && weight > 0)
      ? table.columnWeights
      : table.columns.map((c) =>
          /nama|deskripsi|project|pekerjaan|tindak|risiko|catatan|keterangan/i.test(
            c,
          )
            ? 2.4
            : /nilai|budget|actual|forecast|hpp|piutang|tagihan|bayar|sisa|ppn/i.test(
                  c,
                )
              ? 1.6
              : 1,
        );
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((n) => ((WIDTH - MARGIN * 2) * n) / sum);
};
const tableHeaderHeight = (
  table: NonNullable<BoardSlide['table']>,
  widths: number[],
  measure?: Measure,
) =>
  Math.max(
    31,
    ...table.columns.map(
      (label, index) =>
        lines(label, widths[index] - 16, 10, measure).length * 12.5 + 14,
    ),
  );
function lines(
  text: string,
  width: number,
  fontSize: number,
  measure?: Measure,
): string[] {
  const length = (value: string) =>
    measure ? measure(value, fontSize) : value.length * fontSize * 0.52;
  const result: string[] = [];
  for (const paragraph of String(text).split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      if (length((line + ' ' + word).trim()) > width && line) {
        result.push(line);
        line = '';
      }
      if (length(word) > width) {
        if (line) {
          result.push(line);
          line = '';
        }
        for (const character of word) {
          if (length(line + character) > width && line) {
            result.push(line);
            line = '';
          }
          line += character;
        }
      } else line = (line + ' ' + word).trim();
    }
    if (line || !paragraph) result.push(line);
  }
  return result.length ? result : [''];
}
function pages(
  data: ReportPresentationData,
  measure?: Measure,
  headerMeasure: Measure | undefined = measure,
): Page[] {
  const result: Page[] = [];
  const methodology: string[][] = [];
  const seenNotes = new Set<string>();
  for (const source of data.slides) {
    const widths = source.table ? tableWidths(source.table) : [];
    const bodyHeight = source.table
      ? TABLE_BOTTOM -
        TABLE_TOP -
        tableHeaderHeight(source.table, widths, headerMeasure)
      : 0;
    const chunks: string[][][] = [];
    if (source.table) {
      let batch: string[][] = [],
        used = 0;
      for (const row of source.table.rows) {
        const cellLines = source.table.columns.map((_, i) =>
          lines(row[i] ?? '', widths[i] - 16, 12, measure),
        );
        const count = Math.max(...cellLines.map((v) => v.length), 1);
        // Split exceptionally long descriptions while keeping every character.
        for (let at = 0; at < count; at += 5) {
          const pieceLines = cellLines.map((v) => v.slice(at, at + 5));
          // A long description can span several pages. Keep its short document
          // reference on every fragment so the continuation remains traceable.
          // Long identity values still flow through their original slices.
          if (at > 0 && cellLines[0]?.length <= 5) pieceLines[0] = cellLines[0];
          const piece = pieceLines.map((v) => v.join('\n'));
          const height =
            Math.max(1, ...pieceLines.map((v) => v.length)) * 15 + 14;
          if (
            batch.length &&
            (used + height > bodyHeight || batch.length >= 6)
          ) {
            chunks.push(batch);
            batch = [];
            used = 0;
          }
          batch.push(piece);
          used += height;
        }
      }
      if (batch.length || !chunks.length) chunks.push(batch);
    }
    const noteLines = source.notes.flatMap((v) =>
      lines(v, WIDTH - MARGIN * 2, 10, measure),
    );
    const visibleNotes = noteLines.slice(0, 2);
    if (noteLines.length > 2)
      visibleNotes.push(
        'Keterangan lengkap dan batas interpretasi tersedia pada lampiran metodologi.',
      );
    for (const note of source.notes) {
      if (!seenNotes.has(note)) {
        methodology.push([source.section, note]);
        seenNotes.add(note);
      }
    }
    const separateMetrics = !!source.table && source.metrics.length > 0;
    if (separateMetrics)
      result.push({
        ...source,
        id: `${source.id}-metrics`,
        variant: 'metrics',
        table: undefined,
        chart: undefined,
        notes: visibleNotes,
        speakerNotes: source.notes,
      });
    const base: Page = {
      ...source,
      metrics: separateMetrics ? [] : source.metrics,
      notes: visibleNotes,
      speakerNotes: source.notes,
    };
    const metricChunks = Math.max(1, Math.ceil(source.metrics.length / 6));
    const count = Math.max(chunks.length, metricChunks, 1);
    for (let i = 0; i < count; i++) {
      result.push({
        ...base,
        metrics: separateMetrics ? [] : source.metrics.slice(i * 6, i * 6 + 6),
        chart: i === 0 ? source.chart : undefined,
        table:
          source.table && chunks[i]
            ? { ...source.table, rows: chunks[i] }
            : undefined,
        continuation: i || separateMetrics ? i + 1 : undefined,
      });
    }
    if (source.variant === 'cover' && source.metrics.length)
      result.push({
        ...source,
        id: `${source.id}-metrics`,
        variant: 'metrics',
        title: 'Ruang lingkup laporan',
        metrics: source.metrics,
        table: undefined,
        chart: undefined,
        notes: visibleNotes,
        speakerNotes: source.notes,
      });
  }
  if (methodology.length) {
    // Consolidate repeated snapshot notes into an appendix, rather than
    // inserting a separate notes slide after every executive section.
    const notesData: ReportPresentationData = {
      ...data,
      slides: [
        {
          id: 'methodology',
          section: 'Lampiran metodologi',
          kicker: 'Dasar perhitungan',
          title: 'Metodologi dan batas interpretasi',
          takeaway:
            'Catatan sumber dan ruang lingkup untuk membaca seluruh angka pada laporan.',
          variant: 'table',
          metrics: [],
          notes: [],
          table: { columns: ['Bagian', 'Keterangan'], rows: methodology },
        },
      ],
    };
    result.push(...pages(notesData, measure, headerMeasure));
  }
  return result;
}

export async function renderBoardPdf(
  data: ReportPresentationData,
): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${reportTitle(data)} ${data.year} - ${data.companyName}`);
  pdf.setAuthor(data.companyName);
  pdf.setSubject(`${data.scopeLabel}; snapshot ${data.generatedAt}`);
  pdf.setCreationDate(new Date(data.generatedAt));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(await readFile(logoPath()));
  let replaced = false;
  const safe = (value: string) =>
    Array.from(
      String(value)
        .replace(/[–—−]/g, '-')
        .replace(/→/g, '>')
        .replace(/≤/g, '<=')
        .replace(/≥/g, '>=')
        .replace(/\u00a0/g, ' '),
    )
      .map((c) => {
        if (c === '\n' || c === '\r') return c;
        try {
          font.encodeText(c);
          return c;
        } catch {
          replaced = true;
          return '?';
        }
      })
      .join('');
  const measure: Measure = (value, size) =>
    font.widthOfTextAtSize(safe(value), size);
  const headerMeasure: Measure = (value, size) =>
    bold.widthOfTextAtSize(safe(value), size);
  const text = (
    page: PDFPage,
    value: string,
    x: number,
    top: number,
    width: number,
    size: number,
    color = COLORS.ink,
    weight: PDFFont = font,
  ) => {
    const wrapped = lines(safe(value), width, size, (v, n) =>
      weight.widthOfTextAtSize(v, n),
    );
    wrapped.forEach((line, i) =>
      page.drawText(line, {
        x,
        y: HEIGHT - top - size - i * size * 1.25,
        size,
        color: hex(color),
        font: weight,
      }),
    );
    return wrapped.length * size * 1.25;
  };
  const boardPages = pages(data, measure, headerMeasure);
  boardPages.forEach((slide, index) => {
    const page = pdf.addPage([WIDTH, HEIGHT]);
    const cover = slide.variant === 'cover';
    page.drawRectangle({
      x: 0,
      y: 0,
      width: WIDTH,
      height: HEIGHT,
      color: hex(cover ? COLORS.navy : COLORS.paper),
    });
    const ink = cover ? COLORS.white : COLORS.ink;
    page.drawImage(logo, {
      x: WIDTH - MARGIN - 42,
      y: HEIGHT - 79,
      width: 42,
      height: 42,
    });
    text(
      page,
      data.companyName,
      MARGIN,
      25,
      720,
      11,
      cover ? 'C6DFE4' : COLORS.muted,
      bold,
    );
    if (cover) {
      text(
        page,
        slide.kicker.toUpperCase(),
        MARGIN,
        119,
        800,
        12,
        '7BCECA',
        bold,
      );
      text(page, slide.title, MARGIN, 158, 790, 40, ink, bold);
      text(page, slide.takeaway, MARGIN, 282, 810, 19, 'D9E7EA');
      text(
        page,
        `${scopeFooter(data)}\n${periodLabel(data)}\nKondisi data ${stamp(data)}`,
        MARGIN,
        371,
        810,
        13,
        'D9E7EA',
      );
      if (data.demoMode)
        text(
          page,
          'DEMO - DATA ILUSTRASI',
          MARGIN,
          459,
          800,
          12,
          'F3C76F',
          bold,
        );
    } else {
      text(
        page,
        `${slide.section.toUpperCase()}${slide.continuation ? ' / LANJUTAN' : ''}`,
        MARGIN,
        62,
        820,
        10,
        COLORS.teal,
        bold,
      );
      text(
        page,
        slide.title,
        MARGIN,
        83,
        875,
        slide.title.length > 90 ? 24 : 29,
        ink,
        bold,
      );
      text(page, slide.takeaway, MARGIN, 151, 875, 14, COLORS.muted);
      if (slide.chart) drawPdfChart(page, slide, text);
      if (slide.table) {
        const widths = tableWidths(slide.table);
        const headerHeight = tableHeaderHeight(
          slide.table,
          widths,
          headerMeasure,
        );
        let x = MARGIN,
          top = TABLE_TOP;
        slide.table.columns.forEach((label, i) => {
          page.drawRectangle({
            x,
            y: HEIGHT - top - headerHeight,
            width: widths[i],
            height: headerHeight,
            color: hex(COLORS.navy),
          });
          text(
            page,
            label,
            x + 8,
            top + 7,
            widths[i] - 16,
            10,
            COLORS.white,
            bold,
          );
          x += widths[i];
        });
        top += headerHeight;
        for (const row of slide.table.rows) {
          const rowHeight =
            Math.max(
              1,
              ...row.map(
                (v, i) => lines(v, widths[i] - 16, 12, measure).length,
              ),
            ) *
              15 +
            14;
          x = MARGIN;
          row.forEach((value, i) => {
            text(page, value, x + 8, top + 6, widths[i] - 16, 12);
            x += widths[i];
          });
          top += rowHeight;
          page.drawLine({
            start: { x: MARGIN, y: HEIGHT - top },
            end: { x: WIDTH - MARGIN, y: HEIGHT - top },
            thickness: 0.6,
            color: hex(COLORS.line),
          });
        }
        if (!slide.table.rows.length)
          text(
            page,
            'Belum ada data untuk ruang lingkup ini.',
            MARGIN + 8,
            top + 14,
            860,
            15,
            COLORS.muted,
          );
      } else if (!slide.chart && slide.metrics.length) {
        const columns = slide.metrics.length <= 2 ? 2 : 3;
        const width = (WIDTH - MARGIN * 2) / columns;
        slide.metrics.forEach((metric, i) => {
          const x = MARGIN + (i % columns) * width,
            top = 214 + Math.floor(i / columns) * 107;
          text(page, metric.label, x, top, width - 25, 12, COLORS.muted, bold);
          const size = Math.min(
            31,
            Math.max(17, (width - 25) / (metric.value.length * 0.57)),
          );
          text(
            page,
            metric.value,
            x,
            top + 24,
            width - 25,
            size,
            toneColor(metric),
            bold,
          );
          text(page, metric.note, x, top + 67, width - 25, 10, COLORS.muted);
        });
      }
      slide.notes.forEach((note, i) =>
        text(page, note, MARGIN, 466 + i * 12, 875, 9, COLORS.muted),
      );
    }
    const footerColor = cover ? 'B4CDD5' : COLORS.muted;
    text(
      page,
      `${data.demoMode ? 'DEMO / ' : ''}${audienceLabel(data)} - ${scopeFooter(data)}`,
      MARGIN,
      514,
      720,
      8,
      footerColor,
    );
    text(
      page,
      `${index + 1} / ${boardPages.length}`,
      WIDTH - 100,
      514,
      65,
      9,
      footerColor,
    );
  });
  if (replaced) {
    for (const p of pdf.getPages())
      text(
        p,
        'Karakter non-Latin tersedia utuh di PowerPoint dan Excel.',
        MARGIN,
        500,
        800,
        8,
        COLORS.muted,
      );
  }
  return Buffer.from(await pdf.save());
}

type PdfText = (
  page: PDFPage,
  value: string,
  x: number,
  top: number,
  width: number,
  size: number,
  color?: string,
  weight?: PDFFont,
) => number;
function drawPdfChart(page: PDFPage, slide: BoardSlide, text: PdfText) {
  const chart = slide.chart!;
  const x = MARGIN + 36,
    top = 232,
    w = slide.metrics.length ? 600 : 810,
    h = 177;
  text(
    page,
    `${chart.title} (${chart.unit})`,
    MARGIN,
    202,
    850,
    12,
    COLORS.muted,
  );
  const max = Math.max(
    1,
    ...chart.series.flatMap((s) => s.values).filter(Number.isFinite),
  );
  for (let tick = 0; tick <= 4; tick++) {
    const y = HEIGHT - top - h + (tick * h) / 4;
    page.drawLine({
      start: { x, y },
      end: { x: x + w, y },
      thickness: 0.5,
      color: hex(COLORS.line),
    });
    text(
      page,
      new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(
        (max * tick) / 4,
      ),
      x - 40,
      HEIGHT - y - 6,
      35,
      8,
      COLORS.muted,
    );
  }
  const count = Math.max(1, chart.labels.length),
    cell = w / count;
  chart.labels.forEach((label, i) =>
    text(page, label, x + i * cell, top + h + 8, cell - 2, 9, COLORS.muted),
  );
  chart.series.forEach((series, s) => {
    const color = seriesColor(series.color, s);
    let previous: { x: number; y: number } | undefined;
    series.values.forEach((raw, i) => {
      const value = Number.isFinite(raw) ? Math.max(0, raw) : 0;
      const pos = {
        x: x + (i + 0.5) * cell,
        y: HEIGHT - top - h + (value / max) * h,
      };
      if (chart.kind === 'line') {
        if (previous)
          page.drawLine({
            start: previous,
            end: pos,
            thickness: 2.5,
            color: hex(color),
          });
        page.drawCircle({ x: pos.x, y: pos.y, size: 2.6, color: hex(color) });
        previous = pos;
      } else {
        const barWidth = Math.min(34, (cell * 0.76) / chart.series.length);
        page.drawRectangle({
          x: x + i * cell + cell * 0.12 + s * barWidth,
          y: HEIGHT - top - h,
          width: Math.max(1, barWidth - 2),
          height: (value / max) * h,
          color: hex(color),
        });
      }
    });
    text(page, series.name, MARGIN + s * 225, 443, 215, 10, color);
  });
  const step = slide.metrics.length > 3 ? 57 : 73;
  slide.metrics.forEach((m, i) => {
    text(page, m.label, 728, 225 + i * step, 185, 10, COLORS.muted);
    text(
      page,
      m.value,
      728,
      242 + i * step,
      185,
      Math.max(12, Math.min(21, 182 / (m.value.length * 0.57))),
      toneColor(m),
    );
    text(page, m.note, 728, 267 + i * step, 185, 8, COLORS.muted);
  });
}

export async function renderBoardPowerPoint(
  data: ReportPresentationData,
): Promise<Buffer> {
  const deck = new pptxgen();
  deck.layout = 'LAYOUT_WIDE';
  deck.author = data.companyName;
  deck.subject = `${reportTitle(data)} ${data.year}. ${data.scopeLabel}. Snapshot ${data.generatedAt}`;
  deck.title = `${reportTitle(data)} ${data.year} - ${data.companyName}`;
  deck.company = data.companyName;
  deck.theme = { headFontFace: 'Aptos Display', bodyFontFace: 'Aptos' };
  const factor = 1 / 72;
  const boardPages = pages(data);
  for (const [index, page] of boardPages.entries()) {
    const slide = deck.addSlide();
    const cover = page.variant === 'cover';
    slide.background = { color: cover ? COLORS.navy : COLORS.paper };
    const text = (
      value: string,
      x: number,
      y: number,
      w: number,
      h: number,
      size: number,
      color = COLORS.ink,
      bold = false,
    ) =>
      slide.addText(value, {
        x: x * factor,
        y: y * factor,
        w: w * factor,
        h: h * factor,
        fontFace: 'Aptos',
        fontSize: size,
        color,
        bold,
        margin: 0,
        breakLine: false,
        valign: 'top',
        fit: 'shrink',
        paraSpaceAfter: 0,
        lang: 'id-ID',
      });
    slide.addImage({
      path: logoPath(),
      x: (WIDTH - MARGIN - 42) * factor,
      y: 37 * factor,
      w: 42 * factor,
      h: 42 * factor,
    });
    text(
      data.companyName,
      MARGIN,
      25,
      760,
      22,
      11,
      cover ? 'C6DFE4' : COLORS.muted,
      true,
    );
    if (cover) {
      text(page.kicker.toUpperCase(), MARGIN, 119, 800, 23, 12, '7BCECA', true);
      text(page.title, MARGIN, 158, 790, 110, 40, COLORS.white, true);
      text(page.takeaway, MARGIN, 282, 810, 75, 19, 'D9E7EA');
      text(
        `${scopeFooter(data)}\n${periodLabel(data)}\nKondisi data ${stamp(data)}`,
        MARGIN,
        371,
        810,
        72,
        13,
        'D9E7EA',
      );
      if (data.demoMode)
        text('DEMO - DATA ILUSTRASI', MARGIN, 459, 800, 24, 12, 'F3C76F', true);
    } else {
      text(
        `${page.section.toUpperCase()}${page.continuation ? ' / LANJUTAN' : ''}`,
        MARGIN,
        62,
        820,
        18,
        10,
        COLORS.teal,
        true,
      );
      text(
        page.title,
        MARGIN,
        83,
        875,
        65,
        page.title.length > 90 ? 24 : 29,
        COLORS.ink,
        true,
      );
      text(page.takeaway, MARGIN, 151, 875, 46, 14, COLORS.muted);
      if (page.chart) {
        const chart = page.chart;
        text(
          `${chart.title} (${chart.unit})`,
          MARGIN,
          202,
          850,
          23,
          12,
          COLORS.muted,
        );
        const colors = chart.series.map((s, i) => seriesColor(s.color, i));
        slide.addChart(
          chart.kind === 'line' ? deck.ChartType.line : deck.ChartType.bar,
          chart.series.map((s) => ({
            name: s.name,
            labels: chart.labels,
            values: s.values.map((n) => (Number.isFinite(n) ? n : 0)),
          })),
          {
            x: MARGIN * factor,
            y: 229 * factor,
            w: (page.metrics.length ? 647 : 866) * factor,
            h: 222 * factor,
            chartColors: colors,
            showLegend: true,
            legendPos: 'b',
            legendFontSize: 10,
            showTitle: false,
            showValue: false,
            catAxisLabelFontSize: 10,
            valAxisLabelFontSize: 9,
            valAxisMinVal: 0,
            valAxisLabelFormatCode: '#,##0.##',
            valGridLine: { color: COLORS.line, size: 0.6 },
            lineDataSymbol: chart.kind === 'line' ? 'circle' : 'none',
            lineDataSymbolSize: 5,
            lineSize: 2.5,
            showSerName: false,
            showPercent: false,
            catAxisLabelColor: COLORS.muted,
            valAxisLabelColor: COLORS.muted,
          },
        );
        const step = page.metrics.length > 3 ? 57 : 73;
        page.metrics.forEach((m, i) => {
          text(m.label, 728, 225 + i * step, 185, 19, 10, COLORS.muted);
          text(
            m.value,
            728,
            243 + i * step,
            185,
            28,
            Math.max(12, Math.min(21, 182 / (m.value.length * 0.57))),
            toneColor(m),
            true,
          );
          text(m.note, 728, 270 + i * step, 185, 26, 8, COLORS.muted);
        });
      }
      if (page.table) {
        const widths = tableWidths(page.table);
        const headerHeight = tableHeaderHeight(page.table, widths);
        slide.addTable(
          [
            page.table.columns.map((label) => ({
              text: label,
              options: {
                bold: true,
                fontSize: 10,
                color: COLORS.white,
                fill: { color: COLORS.navy },
              },
            })),
            ...page.table.rows.map((r) =>
              r.map((value) => ({
                text: value,
                options: { color: COLORS.ink },
              })),
            ),
          ],
          {
            x: MARGIN * factor,
            y: TABLE_TOP * factor,
            w: (WIDTH - MARGIN * 2) * factor,
            colW: widths.map((w) => w * factor),
            fontFace: 'Aptos',
            fontSize: 12,
            margin: [6 * factor, 8 * factor, 6 * factor, 8 * factor],
            color: COLORS.ink,
            fill: { color: COLORS.paper },
            border: { type: 'solid', color: COLORS.line, pt: 0.5 },
            autoPage: false,
            valign: 'top',
            breakLine: false,
            rowH: [
              headerHeight,
              ...page.table.rows.map(
                (row) =>
                  Math.max(
                    1,
                    ...row.map(
                      (value, i) => lines(value, widths[i] - 16, 12).length,
                    ),
                  ) *
                    15 +
                  14,
              ),
            ].map((height) => height * factor),
          },
        );
        if (!page.table.rows.length)
          text(
            'Belum ada data untuk ruang lingkup ini.',
            MARGIN + 8,
            256,
            850,
            28,
            15,
            COLORS.muted,
          );
      } else if (!page.chart) {
        const columns = page.metrics.length <= 2 ? 2 : 3,
          width = (WIDTH - MARGIN * 2) / columns;
        page.metrics.forEach((m, i) => {
          const x = MARGIN + (i % columns) * width,
            y = 214 + Math.floor(i / columns) * 107;
          text(m.label, x, y, width - 25, 22, 12, COLORS.muted, true);
          text(
            m.value,
            x,
            y + 24,
            width - 25,
            39,
            Math.min(31, Math.max(17, (width - 25) / (m.value.length * 0.57))),
            toneColor(m),
            true,
          );
          text(m.note, x, y + 67, width - 25, 35, 10, COLORS.muted);
        });
      }
      page.notes.forEach((note, i) =>
        text(note, MARGIN, 466 + i * 12, 875, 12, 9, COLORS.muted),
      );
    }
    text(
      `${data.demoMode ? 'DEMO / ' : ''}${audienceLabel(data)} - ${scopeFooter(data)}`,
      MARGIN,
      514,
      730,
      14,
      8,
      cover ? 'B4CDD5' : COLORS.muted,
    );
    text(
      `${index + 1} / ${boardPages.length}`,
      WIDTH - 100,
      514,
      65,
      14,
      9,
      cover ? 'B4CDD5' : COLORS.muted,
    );
    slide.addNotes(
      [
        page.takeaway,
        ...(page.speakerNotes ?? page.notes),
        `Ruang lingkup: ${data.scopeLabel}. Snapshot: ${data.generatedAt}. ${periodLabel(data)}.`,
      ].join('\n'),
    );
  }
  const buffer = Buffer.from(
    (await deck.write({
      outputType: 'nodebuffer',
      compression: true,
    })) as Buffer,
  );
  return deduplicatePowerPointMedia(buffer);
}

/** PptxGenJS repeats an image for each slide. Reuse identical media bytes at
 * the OPC package level so large portfolios stay small without reducing logo
 * quality or turning editable charts/tables into screenshots. */
async function deduplicatePowerPointMedia(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  const canonical = new Map<string, string>();
  const aliases = new Map<string, string>();
  const media = Object.values(zip.files).filter(
    (entry) => !entry.dir && entry.name.startsWith('ppt/media/'),
  );
  for (const entry of media) {
    const bytes = await entry.async('nodebuffer');
    const key = `${path.posix.extname(entry.name)}:${createHash('sha256').update(bytes).digest('hex')}`;
    const existing = canonical.get(key);
    if (existing) aliases.set(entry.name, existing);
    else canonical.set(key, entry.name);
  }
  if (!aliases.size) return buffer;
  for (const entry of Object.values(zip.files).filter(
    (file) => !file.dir && file.name.endsWith('.rels'),
  )) {
    const sourcePart = entry.name
      .replace(/(^|\/)_rels\//, '$1')
      .replace(/\.rels$/, '');
    const base = path.posix.dirname(sourcePart);
    const xml = await entry.async('string');
    const revised = xml.replace(
      /\bTarget="([^"]+)"/g,
      (attribute, target: string) => {
        const resolved = target.startsWith('/')
          ? target.slice(1)
          : path.posix.normalize(path.posix.join(base, target));
        const replacement = aliases.get(resolved);
        if (!replacement) return attribute;
        const updated = target.startsWith('/')
          ? `/${replacement}`
          : path.posix.relative(base, replacement);
        return `Target="${updated}"`;
      },
    );
    if (revised !== xml) zip.file(entry.name, revised);
  }
  // Media normally uses a Default content type, but preserve OPC validity if a
  // future generator emits a per-file Override for a duplicated media part.
  const contentTypes = zip.file('[Content_Types].xml');
  if (contentTypes) {
    const xml = await contentTypes.async('string');
    zip.file(
      '[Content_Types].xml',
      xml.replace(
        /<Override\b[^>]*\bPartName="\/([^"]+)"[^>]*\/>/g,
        (element, name: string) => (aliases.has(name) ? '' : element),
      ),
    );
  }
  for (const name of aliases.keys()) zip.remove(name);
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

function excelValue(
  value: string | number | null,
  column: BoardColumn,
): ExcelJS.CellValue {
  if (value === null) return '';
  const str = String(value);
  if (column.kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const date = new Date(`${str}T00:00:00Z`);
    if (Number.isFinite(date.getTime())) return date;
  }
  // Excel stores at most 15 significant digits. Keep larger decimals as exact
  // literal text; formula-looking user descriptions are always literal strings.
  if (
    ['money', 'number'].includes(column.kind ?? '') &&
    /^-?\d+(?:\.\d+)?$/.test(str) &&
    str.replace(/[^\d]/g, '').replace(/^0+/, '').length <= 15
  ) {
    const number = Number(str);
    if (Number.isFinite(number)) return number;
  }
  return str;
}

export async function renderBoardExcel(
  data: ReportPresentationData,
): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = data.companyName;
  book.created = new Date(data.generatedAt);
  book.title = `${reportTitle(data)} ${data.year}`;
  book.subject = `${data.scopeLabel}; snapshot ${data.generatedAt}`;
  const intro = book.addWorksheet('Panduan');
  intro.columns = [{ width: 30 }, { width: 110 }];
  intro.addRows([
    [reportTitle(data), data.companyName],
    ['Ruang lingkup', data.scopeLabel],
    [
      data.audience === 'customer' ? 'Tanggal laporan' : 'Tahun aktivitas',
      data.audience === 'customer' ? data.today : data.year,
    ],
    ['Kondisi data', stamp(data)],
    [
      'Dasar data',
      data.demoMode
        ? 'DEMO - DATA ILUSTRASI'
        : 'Data aplikasi saat laporan diunduh',
    ],
    [
      'Periode',
      data.audience === 'customer'
        ? 'Status PO, progres dan target proyek merupakan kondisi terkini pada tanggal laporan, bukan riwayat akhir periode.'
        : 'PO bulanan dan buku biaya mengikuti tahun pilihan. Status proyek, biaya ringkasan, invoice, dan stok adalah kondisi saat laporan dibuat.',
    ],
    [
      'Presisi',
      'Nominal lebih dari 15 digit disimpan sebagai teks agar tidak berubah karena batas presisi Excel. Deskripsi selalu berupa teks literal.',
    ],
    ...data.warnings.map((warning) => ['Keterangan', warning]),
  ]);
  intro.getRow(1).font = {
    size: 18,
    bold: true,
    color: { argb: `FF${COLORS.navy}` },
  };
  intro.eachRow((row) => {
    row.alignment = { vertical: 'top', wrapText: true };
    row.height = 36;
  });
  const summaryName =
    data.audience === 'customer' ? 'Ringkasan Customer' : 'Ringkasan BOD';
  const summary = book.addWorksheet(summaryName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  summary.columns = [{ width: 32 }, { width: 48 }, { width: 100 }];
  summary.addRow(['Bagian', 'Indikator', 'Nilai dan keterangan']);
  for (const slide of data.slides) {
    summary.addRow([slide.section, slide.title, slide.takeaway]);
    for (const m of slide.metrics)
      summary.addRow([slide.section, m.label, `${m.value}\n${m.note}`]);
    if (slide.chart) {
      for (const series of slide.chart.series)
        for (const [i, label] of slide.chart.labels.entries())
          summary.addRow([
            slide.section,
            `${series.name} - ${label}`,
            `${series.values[i] ?? 0} ${slide.chart.unit}`,
          ]);
    }
    for (const note of slide.notes)
      summary.addRow([slide.section, 'Keterangan', note]);
  }
  const usedNames = new Set(['panduan', summaryName.toLowerCase()]);
  for (const detail of data.sheets) {
    if (!detail.columns.length) continue;
    const base =
      detail.title
        .replace(/[\\/?*\[\]:]/g, ' ')
        .trim()
        .slice(0, 28) || 'Data';
    let name = base,
      counter = 1;
    while (usedNames.has(name.toLowerCase()))
      name = `${base.slice(0, 26)} ${++counter}`;
    usedNames.add(name.toLowerCase());
    const sheet = book.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 4 }],
      pageSetup: {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    sheet.columns = detail.columns.map((c) => ({ width: c.width }));
    if (detail.columns.length > 1) {
      sheet.mergeCells(1, 1, 1, detail.columns.length);
      sheet.mergeCells(2, 1, 2, detail.columns.length);
    }
    sheet.getCell(1, 1).value = detail.title;
    sheet.getCell(1, 1).font = {
      bold: true,
      size: 18,
      color: { argb: `FF${COLORS.navy}` },
    };
    sheet.getCell(2, 1).value =
      `${data.scopeLabel}. Kondisi data ${stamp(data)}. ${periodLabel(data)}.${data.demoMode ? ' DEMO.' : ''}`;
    sheet.getRow(2).alignment = { wrapText: true, vertical: 'middle' };
    sheet.getRow(2).height = 36;
    sheet.getRow(4).values = detail.columns.map((c) => c.label);
    for (const values of detail.rows) {
      const row = sheet.addRow(
        detail.columns.map((column, i) =>
          excelValue(values[i] ?? null, column),
        ),
      );
      row.alignment = { wrapText: true, vertical: 'top' };
      row.height = 32;
      row.eachCell((cell, i) => {
        if (
          detail.columns[i - 1].kind === 'money' &&
          typeof cell.value === 'number'
        )
          cell.numFmt = '"Rp" #,##0.00';
        if (detail.columns[i - 1].kind === 'date' && cell.value instanceof Date)
          cell.numFmt = 'dd mmm yyyy';
      });
    }
    sheet.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: Math.max(4, sheet.rowCount), column: detail.columns.length },
    };
    sheet.pageSetup.printTitlesRow = '1:4';
  }
  for (const sheet of book.worksheets.filter((s) => s.name !== 'Panduan')) {
    const header = sheet.name === summaryName ? 1 : 4;
    sheet.getRow(header).height = 32;
    sheet.getRow(header).eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${COLORS.navy}` },
      };
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { wrapText: true, vertical: 'middle' };
    });
    sheet.eachRow((row, i) => {
      if (i > header) {
        row.alignment = { wrapText: true, vertical: 'top' };
        let height = 30;
        row.eachCell((cell, columnIndex) => {
          const width = Math.max(
            8,
            (sheet.getColumn(columnIndex).width ?? 28) - 2,
          );
          const value =
            cell.value instanceof Date
              ? cell.value.toISOString().slice(0, 10)
              : typeof cell.value === 'number' &&
                  cell.numFmt?.startsWith('"Rp"')
                ? `Rp ${cell.value.toLocaleString('id-ID', { minimumFractionDigits: 2 })}`
                : cell.text;
          const lineCount = value
            .split('\n')
            .reduce(
              (count, line) =>
                count + Math.max(1, Math.ceil(line.length / width)),
              0,
            );
          height = Math.max(height, lineCount * 15 + 8);
        });
        // Excel's native row-height ceiling is 409.5 pt. Preserve the complete
        // literal cell even when an exceptionally long note exceeds it.
        row.height = Math.min(409.5, height);
      }
    });
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
