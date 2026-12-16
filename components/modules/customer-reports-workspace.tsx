'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  MonitorPlay,
  Presentation,
  UsersRound,
  X,
} from 'lucide-react';
import type {
  CustomerReportData,
  CustomerReportFilter,
} from '@/lib/reports/customer/types';
import { ReportSlide } from './board-reports-workspace';

const buttonClass =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:border-teal-600 hover:text-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-50';
const inputClass =
  'min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700';
const dateTime = (value: string) =>
  new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(value)) + ' WIB';

type Options = {
  customerOptions: string[];
  projectOptions: {
    id: string;
    code: string;
    name: string;
    customer: string;
  }[];
};

export function CustomerReportsWorkspace({
  data,
  options,
  filter,
  error,
}: {
  data: CustomerReportData | null;
  options: Options;
  filter: CustomerReportFilter;
  error?: string;
}) {
  const [customer, setCustomer] = useState(filter.customer);
  const [projectId, setProjectId] = useState(filter.projectId);
  const filtersChanged =
    customer !== filter.customer || projectId !== filter.projectId;
  const projects = options.projectOptions.filter(
    (project) => project.customer === customer,
  );
  return (
    <section
      aria-label="Laporan Progress Customer"
      className="mx-auto max-w-[1660px] space-y-6 px-4 pb-8 pt-5 md:px-7"
    >
      <header className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="relative overflow-hidden bg-[#123245] p-6 text-white md:p-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-20 size-64 rounded-full border-[40px] border-teal-300/5"
          />
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-teal-200">
            Customer delivery update
          </p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
            Laporan Progress Customer
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-200">
            Satu pandangan untuk PO Open, progres pelaksanaan, proyek Done, dan
            target delivery berikutnya. Pilih customer untuk menyiapkan laporan
            yang siap dipresentasikan.
          </p>
        </div>
        <form
          action="/reports/customer"
          method="get"
          className="grid gap-4 bg-slate-50/70 p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end md:px-7"
        >
          <label className="grid min-w-0 gap-2 text-xs font-semibold text-slate-600">
            Customer
            <select
              name="customer"
              required
              value={customer}
              onChange={(event) => {
                setCustomer(event.target.value);
                setProjectId('');
              }}
              className={inputClass}
            >
              <option value="">Pilih satu customer</option>
              {options.customerOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-2 text-xs font-semibold text-slate-600">
            Cakupan proyek
            <select
              name="projectId"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className={inputClass}
              disabled={!customer}
            >
              <option value="">Semua proyek customer ini</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} — {project.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={!customer}
            className={`${buttonClass} min-h-11 border-[#17364a]! bg-[#17364a]! px-5 text-white! hover:bg-[#244c60]!`}
          >
            Tampilkan laporan
          </button>
          <p className="text-xs leading-5 text-slate-500 md:col-span-3">
            Laporan menampilkan kondisi terkini pada tanggal dibuat. Setiap
            laporan hanya mencakup satu customer. Setelah mengganti customer,
            klik Tampilkan laporan untuk memuat daftar proyeknya.
          </p>
        </form>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"
        >
          {error}
        </p>
      )}
      {filtersChanged ? (
        <p
          role="status"
          className="rounded-xl border border-teal-200 bg-teal-50 p-5 text-sm text-teal-900"
        >
          Pilihan laporan berubah. Klik Tampilkan laporan untuk memperbarui
          preview dan unduhan.
        </p>
      ) : data ? (
        <CustomerReportPreview data={data} />
      ) : !error ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <UsersRound
            className="mx-auto size-9 text-teal-700"
            aria-hidden="true"
          />
          <h2 className="mt-4 text-lg font-semibold text-[#17364a]">
            Mulai dari customer yang akan menerima laporan
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-500">
            Laporan berisi ringkasan status, daftar PO terbuka, proyek selesai,
            progres tahapan, dan agenda berikutnya. Tersedia PDF, PowerPoint,
            Excel rinci, serta presentasi web.
          </p>
          {!options.customerOptions.length && (
            <p className="mt-4 text-sm text-amber-800">
              Belum ada customer pada proyek. Lengkapi nama customer di Project
              Register.
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}

function CustomerReportPreview({ data }: { data: CustomerReportData }) {
  const [index, setIndex] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const [pending, setPending] = useState<'pdf' | 'pptx' | 'xlsx' | null>(null);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const activeIndex = Math.min(index, Math.max(0, data.slides.length - 1));
  const slide = data.slides[activeIndex];
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!presenting) return;
    const element = dialog.current,
      button = opener.current,
      overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element?.showModal();
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      button?.focus();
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
    setFailed(false);
    const controller = new AbortController();
    request.current = controller;
    try {
      const params = new URLSearchParams({
        customer: data.customer,
        projectId: data.projectId,
        format,
      });
      const response = await fetch(`/api/reports/customer?${params}`, {
        signal: controller.signal,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(
          result?.error ?? 'Laporan belum dapat diunduh. Coba kembali.',
        );
      }
      const blob = await response.blob(),
        url = URL.createObjectURL(blob),
        anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `ASB-Progress-Customer-${data.today}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        `Laporan ${format === 'pptx' ? 'PowerPoint' : format.toUpperCase()} berhasil diunduh.`,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        setFailed(true);
        setMessage(error instanceof Error ? error.message : 'Unduhan gagal.');
      }
    } finally {
      if (!controller.signal.aborted) setPending(null);
    }
  }
  const jumpSections = [
    { label: 'PO Open / Diproses', prefix: 'customer-open-po-' },
    { label: 'Proyek Done', prefix: 'customer-done-projects-' },
    { label: 'Progress proyek', prefix: 'customer-progress-register-' },
    { label: 'Target berikutnya', prefix: 'customer-milestones-' },
  ].map((section) => ({
    ...section,
    index: data.slides.findIndex((item) => item.id.startsWith(section.prefix)),
  }));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#17364a]">
            {data.customer}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Diperbarui {dateTime(data.generatedAt)}
            {data.demoMode ? ' · DATA DEMO' : ''}
          </p>
        </div>
        <button
          ref={opener}
          type="button"
          onClick={() => setPresenting(true)}
          disabled={!slide}
          className={buttonClass}
        >
          <MonitorPlay className="size-4" aria-hidden="true" />
          Mode presentasi web
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'PO masih terbuka',
            value: data.summary.openPo + data.summary.inProgressPo,
            note: `${data.summary.openPo} Open · ${data.summary.inProgressPo} Diproses`,
            tone: 'border-l-amber-500',
          },
          {
            label: 'Proyek Done',
            value: data.summary.doneProjects,
            note: `Dari ${data.summary.projects} proyek dalam laporan`,
            tone: 'border-l-teal-600',
          },
          {
            label: 'Proyek berjalan',
            value: data.summary.ongoingProjects,
            note: 'Pelaksanaan belum ditutup',
            tone: 'border-l-[#17364a]',
          },
          {
            label: 'Melewati target',
            value: data.summary.overdueProjects,
            note: 'Proyek berjalan dengan target terlewat',
            tone: 'border-l-red-500',
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className={`rounded-xl border border-slate-200 border-l-4 bg-white p-5 ${metric.tone}`}
          >
            <p className="text-xs text-slate-500">{metric.label}</p>
            <p className="mt-2 font-mono text-3xl font-semibold text-[#17364a]">
              {metric.value}
            </p>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              {metric.note}
            </p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-5 rounded-xl border border-slate-200 bg-white p-5">
        <div className="max-w-xl">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#17364a]">
            <ArrowDownToLine
              className="size-4 text-teal-700"
              aria-hidden="true"
            />
            Unduh laporan customer
          </h3>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            PDF untuk dibagikan, PowerPoint untuk presentasi, dan Excel untuk
            daftar rinci. Periksa preview sebelum membagikan kepada customer.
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
              className={buttonClass}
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
            role={failed ? 'alert' : 'status'}
            className={`flex w-full items-start gap-2 text-sm ${failed ? 'text-red-700' : 'text-teal-800'}`}
          >
            {failed ? (
              <CircleAlert className="size-4" aria-hidden="true" />
            ) : (
              <Check className="size-4" aria-hidden="true" />
            )}
            {message}
          </p>
        )}
      </div>
      {data.warnings.length > 0 && (
        <details className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
          <summary className="cursor-pointer font-semibold">
            Catatan data ({data.warnings.length})
          </summary>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-5">
            {data.warnings.map((warning, i) => (
              <li key={i}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
      <nav
        aria-label="Bagian laporan customer"
        className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-4"
      >
        {jumpSections
          .filter((section) => section.index >= 0)
          .map((section) => (
            <button
              key={section.prefix}
              type="button"
              className={buttonClass}
              onClick={() => {
                setIndex(section.index);
                preview.current?.focus();
              }}
            >
              {section.label}
            </button>
          ))}
      </nav>
      <div className="grid items-start gap-5 xl:grid-cols-[240px_minmax(0,1fr)]">
        <aside
          aria-label="Isi laporan customer"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white"
        >
          <div className="border-b border-slate-100 px-4 py-4 text-sm font-semibold text-[#17364a]">
            Isi laporan · {data.slides.length} slide
          </div>
          <div className="flex gap-2 overflow-auto p-2 xl:max-h-[680px] xl:flex-col">
            {data.slides.map((item, i) => (
              <button
                key={item.id}
                type="button"
                aria-current={i === activeIndex ? 'step' : undefined}
                onClick={() => setIndex(i)}
                className={`flex min-w-[190px] items-start gap-3 rounded-lg p-3 text-left text-xs focus-visible:outline-2 focus-visible:outline-teal-700 xl:min-w-0 ${i === activeIndex ? 'bg-teal-50 text-teal-900' : 'text-slate-600 hover:bg-slate-50'}`}
              >
                <span
                  className={`rounded px-1.5 py-1 font-mono text-[10px] ${i === activeIndex ? 'bg-teal-700 text-white' : 'bg-slate-100'}`}
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="leading-5">{item.title}</span>
              </button>
            ))}
          </div>
        </aside>
        <div
          ref={preview}
          tabIndex={-1}
          className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm focus-visible:outline-2 focus-visible:outline-teal-700"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 p-3 sm:p-4">
            <p aria-live="polite" className="text-xs text-slate-600">
              Slide {activeIndex + 1} dari {data.slides.length} ·{' '}
              {slide?.section}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Slide sebelumnya"
                disabled={activeIndex === 0}
                onClick={() => navigate(-1)}
                className={buttonClass}
              >
                <ArrowLeft className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Slide berikutnya"
                disabled={activeIndex === data.slides.length - 1}
                onClick={() => navigate(1)}
                className={buttonClass}
              >
                <ArrowRight className="size-4" />
              </button>
            </div>
          </div>
          {slide && (
            <ReportSlide slide={slide} data={data} index={activeIndex} />
          )}
        </div>
      </div>
      <dialog
        ref={dialog}
        aria-label="Presentasi progress customer"
        onCancel={() => setPresenting(false)}
        onKeyDown={(event) => {
          if (
            event.target !== event.currentTarget &&
            ['INPUT', 'SELECT', 'TEXTAREA'].includes(
              (event.target as HTMLElement).tagName,
            )
          )
            return;
          if (event.key === 'ArrowRight') {
            event.preventDefault();
            navigate(1);
          }
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            navigate(-1);
          }
          if (event.key === 'Home') {
            event.preventDefault();
            setIndex(0);
          }
          if (event.key === 'End') {
            event.preventDefault();
            setIndex(data.slides.length - 1);
          }
        }}
        className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-auto border-0 bg-slate-100 p-0 backdrop:bg-slate-900/80"
      >
        {presenting && (
          <>
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white p-3">
              <p aria-live="polite" className="text-xs text-slate-600">
                Progress Customer · {activeIndex + 1} / {data.slides.length}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-label="Slide sebelumnya"
                  disabled={activeIndex === 0}
                  onClick={() => navigate(-1)}
                  className={buttonClass}
                >
                  <ArrowLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Slide berikutnya"
                  disabled={activeIndex === data.slides.length - 1}
                  onClick={() => navigate(1)}
                  className={buttonClass}
                >
                  <ArrowRight className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPresenting(false)}
                  className={buttonClass}
                >
                  <X className="size-4" aria-hidden="true" />
                  Tutup presentasi
                </button>
              </div>
            </div>
            {slide && (
              <ReportSlide
                slide={slide}
                data={data}
                index={activeIndex}
                presenting
              />
            )}
          </>
        )}
      </dialog>
    </>
  );
}
