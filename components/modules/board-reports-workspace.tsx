'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  FileChartColumn,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Maximize2,
  MonitorPlay,
  Presentation,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CompanyLogo } from '@/components/brand/company-logo';
import type {
  BoardChart,
  BoardMetric,
  BoardReportData,
  ReportPresentationData,
  BoardSlide,
} from '@/lib/reports/board/types';
import { exactPoMoney } from '@/lib/finance/po-summary';

const chartColors = ['#148d7b', '#193c50', '#d49c38', '#d55b4c'];
const controlClass =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:border-teal-600 hover:text-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-wait disabled:opacity-50';
const inputClass =
  'min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700';
const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Jakarta',
      }).format(date) + ' WIB';
};
const formatNumber = (value: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(value);

function Metric({ metric, dark }: { metric: BoardMetric; dark: boolean }) {
  const tone =
    metric.tone === 'critical'
      ? dark
        ? 'text-red-300'
        : 'text-red-700'
      : metric.tone === 'warning'
        ? dark
          ? 'text-amber-200'
          : 'text-amber-700'
        : metric.tone === 'positive'
          ? dark
            ? 'text-teal-200'
            : 'text-teal-700'
          : dark
            ? 'text-white'
            : 'text-[#17364a]';
  return (
    <div
      className={`min-w-0 border-t-2 pt-3 ${dark ? 'border-white/20' : 'border-slate-200'}`}
    >
      <p
        className={`text-[clamp(0.7rem,1.2cqw,0.9rem)] font-medium ${dark ? 'text-slate-300' : 'text-slate-500'}`}
      >
        {metric.label}
      </p>
      <p
        className={`mt-2 font-mono text-[clamp(1.05rem,2.3cqw,1.9rem)] font-semibold leading-tight tabular-nums [overflow-wrap:anywhere] ${tone}`}
      >
        {metric.value}
      </p>
      <p
        className={`mt-2 text-[clamp(0.65rem,1.1cqw,0.85rem)] leading-relaxed ${dark ? 'text-slate-300' : 'text-slate-500'}`}
      >
        {metric.note}
      </p>
    </div>
  );
}

function CustomerProgressCell({ value }: { value: string }) {
  const match = value.match(/^(\d+(?:,\d{1,2})?)%(?:\n|$)/);
  const progress = match ? Number(match[1].replace(',', '.')) : null;
  return (
    <>
      {value}
      {progress !== null && progress >= 0 && progress <= 100 ? (
        <span
          aria-hidden="true"
          className="mt-2 block h-1.5 w-full max-w-28 overflow-hidden rounded-full bg-slate-100"
        >
          <span
            className="block h-full rounded-full bg-teal-600"
            style={{ width: `${progress}%` }}
          />
        </span>
      ) : null}
    </>
  );
}

function ReportChart({
  chart,
  compact = false,
}: {
  chart: BoardChart;
  compact?: boolean;
}) {
  const rows = chart.labels.map((label, index) => ({
    label,
    ...Object.fromEntries(
      chart.series.map((series, seriesIndex) => [
        `series${seriesIndex}`,
        series.values[index] ?? 0,
      ]),
    ),
  }));
  const common = {
    data: rows,
    margin: { top: 14, right: 12, left: 12, bottom: 6 },
    accessibilityLayer: true,
  };
  const grid = <CartesianGrid vertical={false} stroke="#e4eaec" />;
  const xAxis = (
    <XAxis
      dataKey="label"
      tick={{ fill: '#526572', fontSize: 12 }}
      axisLine={false}
      tickLine={false}
      interval="preserveStartEnd"
      minTickGap={8}
      height={38}
    />
  );
  const yAxis = (
    <YAxis
      tick={{ fill: '#526572', fontSize: 12 }}
      tickFormatter={formatNumber}
      axisLine={false}
      tickLine={false}
      width={76}
      allowDecimals={!['PO', 'proyek'].includes(chart.unit)}
    />
  );
  const tooltip = (
    <Tooltip
      formatter={(value, name) => [
        `${formatNumber(Number(value))} ${chart.unit}`,
        String(name),
      ]}
      contentStyle={{
        border: '1px solid #dbe4e8',
        borderRadius: 8,
        fontSize: 13,
        color: '#17364a',
      }}
    />
  );
  const legend = (
    <Legend
      iconType="circle"
      iconSize={9}
      wrapperStyle={{ fontSize: 13, paddingTop: 8 }}
    />
  );
  return (
    <section aria-label={chart.title} className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[clamp(0.85rem,1.5cqw,1.1rem)] font-semibold text-[#17364a]">
          {chart.title}
        </h3>
        <span className="text-xs text-slate-500">Satuan: {chart.unit}</span>
      </div>
      <div
        className={`${compact ? 'h-[clamp(180px,22cqw,260px)]' : 'h-[clamp(230px,30cqw,380px)]'} min-w-0`}
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={1}
          initialDimension={{ width: 900, height: 300 }}
        >
          {chart.kind === 'line' ? (
            <LineChart {...common}>
              {grid}
              {xAxis}
              {yAxis}
              {tooltip}
              {legend}
              {chart.series.map((series, index) => (
                <Line
                  key={`${index}-${series.name}`}
                  name={series.name}
                  dataKey={`series${index}`}
                  stroke={
                    series.color ?? chartColors[index % chartColors.length]
                  }
                  strokeWidth={3}
                  dot={{ r: 3 }}
                  type="linear"
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          ) : (
            <BarChart {...common} barGap={4}>
              {grid}
              {xAxis}
              {yAxis}
              {tooltip}
              {legend}
              {chart.series.map((series, index) => (
                <Bar
                  key={`${index}-${series.name}`}
                  name={series.name}
                  dataKey={`series${index}`}
                  fill={series.color ?? chartColors[index % chartColors.length]}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={44}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-xs text-slate-600 print:hidden">
        <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-teal-700">
          Lihat angka grafik
        </summary>
        <div className="mt-2 max-h-52 overflow-auto rounded border border-slate-200">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">
              {chart.title}, dalam {chart.unit}
            </caption>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Periode / kategori
                </th>
                {chart.series.map((series, index) => (
                  <th key={index} scope="col" className="px-3 py-2 text-right">
                    {series.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chart.labels.map((label, index) => (
                <tr key={index} className="border-t border-slate-100">
                  <th scope="row" className="px-3 py-2 font-medium">
                    {label}
                  </th>
                  {chart.series.map((series, seriesIndex) => (
                    <td
                      key={seriesIndex}
                      className="px-3 py-2 text-right tabular-nums"
                    >
                      {formatNumber(series.values[index] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

export function ReportSlide({
  slide,
  data,
  index,
  presenting = false,
}: {
  slide: BoardSlide;
  data: ReportPresentationData;
  index: number;
  presenting?: boolean;
}) {
  const dark = slide.variant === 'cover';
  const tableWeight =
    slide.table?.columnWeights?.reduce((sum, weight) => sum + weight, 0) ?? 0;
  return (
    <article
      aria-label={`Slide ${index + 1}: ${slide.title}`}
      className={`@container flex min-w-0 flex-col ${presenting ? 'min-h-[calc(100dvh-112px)] p-4 sm:p-6' : 'min-h-[520px] p-5 sm:p-8 xl:min-h-[590px] xl:p-10'} ${dark ? 'bg-[#123245] text-white' : 'bg-white text-slate-800'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <CompanyLogo
            className={presenting ? 'size-9' : 'size-10 sm:size-12'}
          />
          <div className="min-w-0">
            <p
              className={`text-xs font-semibold ${dark ? 'text-slate-100' : 'text-[#17364a]'}`}
            >
              {data.companyName}
            </p>
            <p
              className={`mt-1 text-[10px] uppercase tracking-[0.2em] ${dark ? 'text-slate-300' : 'text-slate-500'}`}
            >
              {data.audience === 'customer'
                ? 'Progress Customer'
                : 'Laporan Direksi'}{' '}
              {data.demoMode ? ' / DEMO' : ''}
            </p>
          </div>
        </div>
        <span
          className={`text-xs ${dark ? 'text-slate-300' : 'text-slate-500'}`}
        >
          {slide.section}
        </span>
      </div>

      <div
        className={`${dark ? (presenting ? 'my-auto py-6' : 'my-auto py-10 sm:py-14') : presenting ? 'pb-4 pt-4' : 'pb-6 pt-7'} min-w-0`}
      >
        <p
          className={`text-[10px] font-semibold uppercase tracking-[0.2em] ${dark ? 'text-teal-200' : 'text-teal-700'}`}
        >
          {slide.kicker}
        </p>
        <h2
          className={`mt-3 max-w-5xl font-semibold leading-tight tracking-tight [overflow-wrap:anywhere] ${dark ? 'text-[clamp(1.8rem,4.5cqw,3.6rem)]' : 'text-[clamp(1.2rem,2.9cqw,2.1rem)] text-[#17364a]'}`}
        >
          {slide.title}
        </h2>
        <p
          className={`${presenting ? 'mt-2 text-[clamp(0.8rem,1.3cqw,1rem)]' : 'mt-4 text-[clamp(0.85rem,1.55cqw,1.15rem)]'} max-w-5xl leading-relaxed ${dark ? 'text-slate-200' : 'text-slate-600'}`}
        >
          {slide.takeaway}
        </p>
        {dark && (
          <p className="mt-6 text-sm leading-relaxed text-teal-100">
            {data.scopeLabel}
            <br />
            {data.audience === 'customer'
              ? 'Kondisi terkini'
              : `Aktivitas tahun ${data.year} · Kondisi terkini`}{' '}
            {formatDate(data.generatedAt)}
          </p>
        )}
      </div>

      {slide.metrics.length > 0 && (
        <div
          className={`grid min-w-0 gap-x-6 gap-y-5 ${slide.metrics.length < 3 ? 'sm:grid-cols-2' : slide.metrics.length === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-3'} ${slide.chart || slide.table ? 'mb-6' : 'mb-auto'}`}
        >
          {slide.metrics.map((metric, metricIndex) => (
            <Metric
              key={`${metricIndex}-${metric.label}`}
              metric={metric}
              dark={dark}
            />
          ))}
        </div>
      )}
      {slide.chart && <ReportChart chart={slide.chart} compact={presenting} />}
      {slide.table && (
        <div
          role="region"
          aria-label={`Tabel ${slide.title}`}
          tabIndex={0}
          className="min-w-0 overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-teal-700"
        >
          <table
            className={`w-full min-w-[580px] border-collapse text-left text-[clamp(0.75rem,1.25cqw,1rem)] leading-relaxed ${slide.table.columnWeights ? 'table-fixed' : ''}`}
          >
            <caption className="sr-only">{slide.title}</caption>
            {slide.table.columnWeights && (
              <colgroup>
                {slide.table.columnWeights.map((weight, columnIndex) => (
                  <col
                    key={columnIndex}
                    style={{
                      width: `${(weight / tableWeight) * 100}%`,
                    }}
                  />
                ))}
              </colgroup>
            )}
            <thead>
              <tr className="border-b-2 border-teal-700">
                {slide.table.columns.map((column, columnIndex) => (
                  <th
                    scope="col"
                    key={columnIndex}
                    className="px-3 py-3 align-top font-semibold text-[#17364a] first:pl-0 last:pr-0"
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slide.table.rows.length ? (
                slide.table.rows.map((row, rowIndex) => (
                  <tr
                    key={rowIndex}
                    className="border-b border-slate-200 even:bg-slate-50/70"
                  >
                    {row.map((cell, columnIndex) => (
                      <td
                        key={columnIndex}
                        className="max-w-[420px] whitespace-pre-line px-3 py-3 align-top [overflow-wrap:anywhere] first:pl-0 first:font-medium last:pr-0"
                      >
                        {data.audience === 'customer' ? (
                          <CustomerProgressCell value={cell} />
                        ) : (
                          cell
                        )}
                      </td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={slide.table.columns.length}
                    className="py-5 text-slate-500"
                  >
                    Belum ada data untuk ditampilkan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <footer
        className={`${presenting ? 'mt-4 pt-2' : 'mt-6 pt-4'} border-t ${dark ? 'border-white/20 text-slate-300' : 'border-slate-200 text-slate-500'}`}
      >
        {slide.notes.length > 0 &&
          (presenting ? (
            <details key={slide.id} className="mb-2 text-xs leading-relaxed">
              <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-teal-700">
                Catatan slide ({slide.notes.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {slide.notes.map((note, noteIndex) => (
                  <li key={noteIndex}>{note}</li>
                ))}
              </ul>
            </details>
          ) : (
            <ul className="mb-3 space-y-1 text-[clamp(0.65rem,1.05cqw,0.8rem)] leading-relaxed">
              {slide.notes.map((note, noteIndex) => (
                <li key={noteIndex}>{note}</li>
              ))}
            </ul>
          ))}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <p>
            {data.audience === 'customer'
              ? 'Untuk customer'
              : 'Internal perusahaan'}{' '}
            · {data.scopeLabel}
          </p>
          <p className="tabular-nums">
            {index + 1} / {data.slides.length}
          </p>
        </div>
      </footer>
    </article>
  );
}

export function BoardReportsWorkspace({ data }: { data: BoardReportData }) {
  const [index, setIndex] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const [pending, setPending] = useState<'pdf' | 'pptx' | 'xlsx' | null>(null);
  const [message, setMessage] = useState('');
  const [downloadError, setDownloadError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const activeIndex = Math.min(index, Math.max(0, data.slides.length - 1));
  const slide = data.slides[activeIndex];
  const selectedProjectId = data.projectId;
  const detailSections = [
    { label: 'Daftar PO Customer', prefix: 'customer-po-register-' },
    { label: 'Daftar SPH', prefix: 'quotation-register-' },
    { label: 'Daftar Invoice', prefix: 'invoice-register-' },
  ].map((section) => ({
    ...section,
    slideIndex: data.slides.findIndex((item) =>
      item.id.startsWith(section.prefix),
    ),
  }));

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (!presenting) return;
    const element = dialog.current;
    const openButton = opener.current;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element?.showModal();
    return () => {
      element?.close();
      document.body.style.overflow = oldOverflow;
      openButton?.focus();
    };
  }, [presenting]);

  function navigate(offset: number) {
    setIndex((current) =>
      Math.max(0, Math.min(data.slides.length - 1, current + offset)),
    );
  }

  async function download(format: 'pdf' | 'pptx' | 'xlsx') {
    setPending(format);
    setMessage('');
    setDownloadError(false);
    const controller = new AbortController();
    request.current = controller;
    try {
      const params = new URLSearchParams({
        year: String(data.year),
        projectId: selectedProjectId,
        format,
      });
      const response = await fetch(`/api/reports/board?${params}`, {
        signal: controller.signal,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(
          result?.error ?? 'Laporan belum dapat diunduh. Silakan coba lagi.',
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `Laporan-BOD-${data.year}-${data.today}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        `Laporan ${format === 'pptx' ? 'PowerPoint' : format.toUpperCase()} berhasil diunduh.`,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      setDownloadError(true);
      setMessage(error instanceof Error ? error.message : 'Unduhan gagal.');
    } finally {
      if (!controller.signal.aborted) setPending(null);
    }
  }

  return (
    <section
      aria-label="Laporan BOD"
      className="mx-auto max-w-[1660px] space-y-6 px-4 pb-4 pt-5 md:px-7 md:pt-7"
    >
      <header className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-6 p-5 md:p-7">
          <div className="max-w-3xl">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-teal-700">
              Management reporting
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#17364a] sm:text-3xl">
              Laporan Direksi
            </h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Ringkasan menyeluruh untuk presentasi BOD, dari PO Customer dan
              keuangan hingga pelaksanaan proyek, material, serta tindak lanjut
              tim.
            </p>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Diperbarui {formatDate(data.generatedAt)}
              {data.demoMode ? ' · DATA DEMO' : ''}
            </p>
          </div>
          <button
            ref={opener}
            type="button"
            onClick={() => setPresenting(true)}
            disabled={!slide}
            className={`${controlClass} border-[#17364a]! bg-[#17364a]! px-5 text-white! hover:bg-[#244c60]! hover:text-white!`}
          >
            <MonitorPlay className="size-4" aria-hidden="true" />
            Mode presentasi web
          </button>
        </div>
        <form
          action="/reports"
          method="get"
          className="grid gap-4 border-t border-slate-100 bg-slate-50/70 p-5 md:grid-cols-[150px_minmax(0,1fr)_auto] md:items-end md:px-7"
        >
          <label className="grid min-w-0 gap-2 text-xs font-semibold text-slate-600">
            Tahun aktivitas
            <input
              name="year"
              type="number"
              required
              min={2000}
              max={2100}
              defaultValue={data.year}
              className={inputClass}
            />
          </label>
          <label className="grid min-w-0 gap-2 text-xs font-semibold text-slate-600">
            Cakupan project
            <select
              name="projectId"
              defaultValue={selectedProjectId}
              className={inputClass}
            >
              <option value="">Semua project</option>
              {data.projectOptions.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} — {project.name}
                </option>
              ))}
            </select>
          </label>
          <button className={`${controlClass} min-h-11 px-5`} type="submit">
            Tampilkan laporan
          </button>
          <p className="text-xs leading-5 text-slate-500 md:col-span-3">
            Tahun berlaku untuk grafik PO dan transaksi biaya. Status proyek,
            saldo keuangan, stok, serta invoice menampilkan kondisi terkini saat
            laporan dibuat.
          </p>
        </form>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'Cakupan portfolio',
            value: `${data.summary.projects} project`,
            note: `${data.summary.activeProjects} project aktif`,
          },
          {
            label: 'PO Customer terkonfirmasi',
            value: exactPoMoney(data.summary.confirmedPoValue),
            note: `${data.summary.confirmedPoCount} PO · sebelum PPN`,
          },
          {
            label: 'Sisa tagihan invoice',
            value: exactPoMoney(data.summary.invoiceBalance),
            note: 'Invoice terkirim yang belum lunas',
          },
          {
            label: 'Tindak lanjut terbuka',
            value: `${data.summary.openActions} tindakan`,
            note: `${data.summary.overdueTasks} pekerjaan time plan lewat target`,
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className="min-w-0 rounded-xl border border-slate-200 bg-white px-5 py-4"
          >
            <p className="text-xs text-slate-500">{metric.label}</p>
            <p className="mt-2 font-mono text-xl font-semibold leading-snug text-[#17364a] tabular-nums [overflow-wrap:anywhere]">
              {metric.value}
            </p>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              {metric.note}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="max-w-xl">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#17364a]">
            <ArrowDownToLine
              className="size-4 text-teal-700"
              aria-hidden="true"
            />
            Unduh paket laporan
          </h2>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            PDF siap dibagikan, PowerPoint dapat diedit, dan Excel berisi data
            rinci. Setiap unduhan memakai kondisi data terbaru pada saat dibuat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { format: 'pdf', label: 'PDF', Icon: FileText },
              { format: 'pptx', label: 'PowerPoint', Icon: Presentation },
              { format: 'xlsx', label: 'Excel rinci', Icon: FileSpreadsheet },
            ] as const
          ).map(({ format, label, Icon }) => (
            <button
              key={format}
              type="button"
              onClick={() => void download(format)}
              disabled={pending !== null}
              className={controlClass}
            >
              {pending === format ? (
                <LoaderCircle
                  className="size-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Icon className="size-4" aria-hidden="true" />
              )}
              {pending === format ? 'Membuat laporan…' : label}
            </button>
          ))}
        </div>
        {message && (
          <p
            role={downloadError ? 'alert' : 'status'}
            className={`flex w-full items-start gap-2 text-sm ${downloadError ? 'text-red-700' : 'text-teal-800'}`}
          >
            {downloadError ? (
              <CircleAlert
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            {message}
          </p>
        )}
      </div>

      {data.warnings.length > 0 && (
        <details className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm text-amber-900">
          <summary className="cursor-pointer font-semibold focus-visible:outline-2 focus-visible:outline-amber-700">
            Catatan kelengkapan data ({data.warnings.length})
          </summary>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-5">
            {data.warnings.map((warning, warningIndex) => (
              <li key={warningIndex}>{warning}</li>
            ))}
          </ul>
        </details>
      )}

      <nav
        aria-label="Langsung ke daftar dokumen"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4"
      >
        <p className="mr-2 text-xs font-semibold text-slate-600">
          Rincian dokumen
        </p>
        {detailSections
          .filter((section) => section.slideIndex >= 0)
          .map((section) => (
            <button
              key={section.prefix}
              type="button"
              className={controlClass}
              onClick={() => {
                setIndex(section.slideIndex);
                preview.current?.focus({ preventScroll: true });
                preview.current?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'start',
                });
              }}
            >
              <FileText className="size-4" aria-hidden="true" />
              {section.label}
            </button>
          ))}
      </nav>

      {slide ? (
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[245px_minmax(0,1fr)]">
          <nav
            aria-label="Daftar slide laporan"
            className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white xl:sticky xl:top-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#17364a]">
                <FileChartColumn
                  className="size-4 text-teal-700"
                  aria-hidden="true"
                />
                Isi presentasi
              </h2>
              <span className="text-xs text-slate-500">
                {data.slides.length} slide
              </span>
            </div>
            <ol className="flex max-h-[340px] gap-1 overflow-auto p-2 xl:max-h-[680px] xl:flex-col">
              {data.slides.map((item, slideIndex) => (
                <li key={item.id} className="min-w-[210px] xl:min-w-0">
                  <button
                    type="button"
                    aria-current={
                      activeIndex === slideIndex ? 'step' : undefined
                    }
                    onClick={() => setIndex(slideIndex)}
                    className={`flex h-full w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-teal-700 ${activeIndex === slideIndex ? 'bg-teal-50 text-teal-900' : 'text-slate-600 hover:bg-slate-50'}`}
                  >
                    <span
                      className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded text-[11px] font-semibold tabular-nums ${activeIndex === slideIndex ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-500'}`}
                    >
                      {String(slideIndex + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[10px] uppercase tracking-wider opacity-70">
                        {item.section}
                      </span>
                      <span className="mt-1 block text-xs font-medium leading-5">
                        {item.title}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <div
            ref={preview}
            tabIndex={-1}
            className="min-w-0 scroll-mt-24 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm focus-visible:outline-2 focus-visible:outline-teal-700"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <p
                role="status"
                aria-live="polite"
                className="text-xs font-medium text-slate-600"
              >
                Slide {activeIndex + 1} dari {data.slides.length} ·{' '}
                {slide.section}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-label="Slide sebelumnya"
                  disabled={activeIndex === 0}
                  onClick={() => navigate(-1)}
                  className={controlClass}
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Slide berikutnya"
                  disabled={activeIndex === data.slides.length - 1}
                  onClick={() => navigate(1)}
                  className={controlClass}
                >
                  <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <ReportSlide slide={slide} data={data} index={activeIndex} />
          </div>
        </div>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Belum ada slide untuk cakupan laporan ini.
        </p>
      )}

      <dialog
        ref={dialog}
        aria-label="Mode presentasi laporan Direksi"
        onCancel={() => setPresenting(false)}
        onClose={() => setPresenting(false)}
        onKeyDown={(event) => {
          const target = event.target as HTMLElement;
          if (
            target.matches('input,select,textarea') ||
            target.isContentEditable
          )
            return;
          if (
            [
              'ArrowRight',
              'PageDown',
              'ArrowLeft',
              'PageUp',
              'Home',
              'End',
            ].includes(event.key)
          )
            event.preventDefault();
          if (event.key === 'ArrowRight' || event.key === 'PageDown')
            navigate(1);
          if (event.key === 'ArrowLeft' || event.key === 'PageUp') navigate(-1);
          if (event.key === 'Home') setIndex(0);
          if (event.key === 'End') setIndex(data.slides.length - 1);
        }}
        className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-[#0c2230] p-0 text-white backdrop:bg-[#0c2230]"
      >
        {presenting && slide && (
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <p
                role="status"
                aria-live="polite"
                className="text-sm tabular-nums"
              >
                {activeIndex + 1} / {data.slides.length}
                <span className="ml-3 hidden text-xs text-slate-300 sm:inline">
                  ← → Pindah slide · Esc Keluar
                </span>
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-label="Slide sebelumnya"
                  disabled={activeIndex === 0}
                  onClick={() => navigate(-1)}
                  className={`${controlClass} min-h-9`}
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Slide berikutnya"
                  disabled={activeIndex === data.slides.length - 1}
                  onClick={() => navigate(1)}
                  className={`${controlClass} min-h-9`}
                >
                  <ArrowRight className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Layar penuh"
                  onClick={() => {
                    void dialog.current
                      ?.requestFullscreen?.()
                      .catch(() => undefined);
                  }}
                  className={`${controlClass} min-h-9`}
                >
                  <Maximize2 className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (document.fullscreenElement === dialog.current)
                      void document.exitFullscreen().catch(() => undefined);
                    setPresenting(false);
                  }}
                  className={`${controlClass} min-h-9`}
                >
                  <X className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Keluar</span>
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2 sm:p-5">
              <div className="mx-auto min-w-0 max-w-[1480px] overflow-hidden shadow-2xl">
                <ReportSlide
                  slide={slide}
                  data={data}
                  index={activeIndex}
                  presenting
                />
              </div>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
