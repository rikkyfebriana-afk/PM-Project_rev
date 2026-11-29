'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  MapPin,
  UserRound,
} from 'lucide-react';
import type { HubTab, ProjectHubData } from '@/lib/project-hub/types';
import { exactPoMoney } from '@/lib/finance/po-summary';
import { ActionForm } from '@/components/modules/operations-workspace';
import { panelClass } from '@/components/modules/workspace-ui';
import { HubStructure } from './hub-structure';
import { HubStages, scopedOperations } from './hub-stages';
import { HubPlanning } from './hub-planning';
import { HubDocuments } from './hub-documents';
import {
  allPhases,
  date,
  phaseLabels,
  phaseTabs,
  secondaryButton,
  statusLabels,
  tabLabels,
} from './presentation';

const auditLabels: Record<string, string> = {
  PROJECT_SITE_CREATED: 'Site ditambahkan',
  PROJECT_SITE_UPDATED: 'Site diperbarui',
  PROJECT_PACKAGE_CREATED: 'Paket ditambahkan',
  PROJECT_PACKAGE_UPDATED: 'Paket diperbarui',
  PACKAGE_OPERATION_CREATED: 'Batch ditambahkan',
  PACKAGE_OPERATION_UPDATED: 'Batch diperbarui',
  PROJECT_OPERATION_CREATED: 'Batch ditambahkan',
  PROJECT_OPERATION_UPDATED: 'Batch diperbarui',
  OPERATION_CREATED: 'Catatan operasional ditambahkan',
  OPERATION_UPDATED: 'Catatan operasional diperbarui',
  ACTION_CREATED: 'Temuan ditambahkan',
  ACTION_UPDATED: 'Temuan diperbarui',
  DOCUMENT_UPLOAD_COMPLETED: 'Dokumen tersimpan',
  BOQ_APPROVED: 'Baseline BoQ disetujui',
  BOQ_BUDGET_SYNCED: 'Budget BoQ disinkronkan',
  PROJECT_UPDATED: 'Informasi proyek diperbarui',
  PLAN_TASK_UPDATED: 'Time Plan diperbarui',
  PLAN_TASK_CREATED: 'Pekerjaan Time Plan ditambahkan',
  DAILY_TARGET_CREATED: 'Target harian dibuat',
  DAILY_TARGET_UPDATED: 'Target harian diperbarui',
};

function visibleTabs(data: ProjectHubData): HubTab[] {
  const tabs: HubTab[] = ['overview'];
  if (
    data.permissions.timePlan ||
    data.permissions.boq ||
    data.permissions.materials ||
    data.permissions.teamTargets ||
    data.permissions.finance
  )
    tabs.push('planning');
  if (data.permissions.operations)
    tabs.push('fabrication', 'fat', 'delivery', 'site-work');
  if (data.permissions.documents) tabs.push('documents');
  if (data.history.length) tabs.push('history');
  return tabs;
}

function Overview({ data }: { data: ProjectHubData }) {
  const commonActions = data.actions.filter((action) => !action.milestoneId);
  const operations = scopedOperations(data);
  return (
    <div className="space-y-5">
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section
          className={`${panelClass} min-w-0 rounded-xl`}
          aria-labelledby="project-next-actions"
        >
          <div className="flex items-center gap-2">
            <ClipboardList className="size-5 text-teal-700" />
            <h3 id="project-next-actions" className="text-lg font-semibold">
              Perlu tindakan berikutnya
            </h3>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Tenggat pekerjaan, temuan, dan aktivitas yang belum selesai
            ditampilkan sesuai akses Anda.
          </p>
          <ul className="mt-4 divide-y divide-slate-200">
            {data.nextActions.map((action) => (
              <li key={action.id} className="py-3">
                <Link
                  className="break-words text-sm font-semibold text-[#17364a] underline-offset-4 hover:underline"
                  href={action.href}
                >
                  {action.title}
                </Link>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {action.source} · PIC{' '}
                  {action.responsible || 'Belum ditentukan'} · Target{' '}
                  {date(action.dueDate)}
                </p>
              </li>
            ))}
          </ul>
          {!data.nextActions.length && (
            <p className="mt-4 rounded bg-teal-50 p-4 text-sm text-teal-900">
              Belum ada tindak lanjut terbuka yang dapat ditampilkan.
            </p>
          )}
        </section>
        <section className={`${panelClass} min-w-0 rounded-xl`}>
          <h3 className="text-lg font-semibold">Informasi pelaksanaan</h3>
          <dl className="mt-5 space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 size-4 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-500">Lokasi utama</dt>
                <dd className="mt-1 break-words">
                  {data.project.address || 'Belum diisi'}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <UserRound className="mt-0.5 size-4 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-500">Project Manager</dt>
                <dd className="mt-1">
                  {data.project.projectManagerName || 'Belum ditentukan'}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <CalendarDays className="mt-0.5 size-4 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-500">Jadwal proyek</dt>
                <dd className="mt-1">
                  {date(data.project.plannedStart)} —{' '}
                  {date(data.project.plannedFinish)}
                </dd>
                {data.project.actualFinish && (
                  <p className="mt-1 text-xs text-teal-800">
                    Selesai aktual {date(data.project.actualFinish)}
                  </p>
                )}
              </div>
            </div>
          </dl>
          {data.po && (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                PO Customer · {statusLabels[data.po.status] ?? data.po.status}
              </p>
              <p className="mt-2 break-words font-mono text-sm font-semibold">
                {data.po.number || 'Nomor PO belum dilengkapi'}
              </p>
              <p className="mt-2 break-words font-mono text-base font-semibold">
                {exactPoMoney(data.po.value)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Nilai sebelum PPN · target delivery {date(data.po.delivery)}
              </p>
            </div>
          )}
        </section>
      </div>
      {data.permissions.operations && (
        <>
          <section
            className={`${panelClass} rounded-xl`}
            aria-label="Ringkasan tahapan proyek"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg font-semibold">Posisi setiap tahap</h3>
              <p className="text-xs text-slate-500">
                Jumlah paket dan batch; satuan yang berbeda tetap dihitung
                terpisah.
              </p>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {allPhases.map((phase) => {
                const records = data.operations.filter(
                  (row) => row.phase === phase,
                );
                const required = data.packages.filter((item) =>
                  item.requiredPhases.includes(phase),
                );
                const complete = required.filter(
                  (item) =>
                    item.stages.find((stage) => stage.phase === phase)
                      ?.complete,
                ).length;
                return (
                  <Link
                    href={`/projects/${encodeURIComponent(data.project.id)}?tab=${phaseTabs[phase]}`}
                    key={phase}
                    className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4 transition hover:border-teal-600 hover:bg-teal-50"
                  >
                    <p className="text-xs font-semibold text-slate-500">
                      {phaseLabels[phase]}
                    </p>
                    <p className="mt-3 font-mono text-xl font-semibold text-[#17364a]">
                      {complete} / {required.length}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      paket mencapai target
                    </p>
                    <p className="mt-3 border-t pt-2 text-xs text-slate-500">
                      {
                        records.filter((row) => row.status === 'COMPLETED')
                          .length
                      }{' '}
                      dari {records.length} batch / catatan selesai
                    </p>
                  </Link>
                );
              })}
            </div>
          </section>
          <HubStructure data={data} />
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <section className={`${panelClass} rounded-xl`}>
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-5 text-amber-600" />
                <h3 className="text-lg font-semibold">
                  Kendala & tindakan umum proyek
                </h3>
              </div>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Catatan lintas tahap. Temuan khusus batch dicatat pada kartu
                Fabrication, FAT, Delivery, atau Site Work.
              </p>
              <div className="mt-4 space-y-3">
                {commonActions.map((action) => (
                  <details
                    key={action.id}
                    className="rounded-lg border border-slate-200 p-3"
                  >
                    <summary className="cursor-pointer break-words text-sm font-semibold">
                      {action.title} ·{' '}
                      {statusLabels[action.status] ?? action.status}
                    </summary>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-500">
                      {action.description || 'Belum ada keterangan'}
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      Tenggat {date(action.dueAt)}
                    </p>
                    {data.canEdit && (
                      <ActionForm
                        key={action.updatedAt}
                        data={operations}
                        record={action}
                      />
                    )}
                  </details>
                ))}
              </div>
              {!commonActions.length && (
                <p className="mt-4 text-sm text-slate-500">
                  Belum ada catatan kendala umum.
                </p>
              )}
              {data.canEdit && (
                <details className="mt-4 rounded-lg border border-dashed border-slate-300 p-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    + Tambah kendala / tindak lanjut proyek
                  </summary>
                  <ActionForm data={operations} />
                </details>
              )}
            </section>
            <section className={`${panelClass} rounded-xl`}>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-5 text-teal-700" />
                <h3 className="text-lg font-semibold">
                  Pemeriksaan penutupan proyek
                </h3>
              </div>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Periksa seluruh lingkup, bukti dan punch list sebelum proyek
                ditutup.
              </p>
              {data.closeReadiness.checked ? (
                <>
                  <p
                    className={`mt-4 rounded-lg p-3 text-sm font-semibold ${data.closeReadiness.ready ? 'bg-teal-50 text-teal-900' : 'bg-amber-50 text-amber-900'}`}
                  >
                    {data.closeReadiness.ready
                      ? 'Pemeriksaan paket sudah memenuhi syarat penutupan.'
                      : 'Masih ada hal yang perlu diselesaikan.'}
                  </p>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-600">
                    {data.closeReadiness.reasons.map((reason, index) => (
                      <li key={index}>{reason}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="mt-4 rounded bg-slate-50 p-3 text-sm text-slate-500">
                  Paket belum tersedia untuk pemeriksaan penutupan. Lengkapi
                  lingkup proyek terlebih dahulu.
                </p>
              )}
              <p className="mt-4 text-xs leading-5 text-slate-500">
                Penutupan dilakukan Admin/Project Manager melalui pengaturan
                proyek. Invoice mengikuti syarat proyek Closed dan PO Customer
                selesai.
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

export function ProjectHub({
  data,
  tab,
}: {
  data: ProjectHubData;
  tab: HubTab;
}) {
  const tabs = visibleTabs(data);
  const active = tabs.includes(tab) ? tab : 'overview';
  const scheduled = data.project.plannedFinish;
  const days = scheduled
    ? Math.round(
        (new Date(`${scheduled}T00:00:00Z`).getTime() -
          new Date(`${data.today}T00:00:00Z`).getTime()) /
          86400000,
      )
    : null;
  return (
    <main className="mx-auto max-w-[1800px] space-y-5 p-4 pb-20 md:p-7">
      <Link
        className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-teal-800"
        href="/projects"
      >
        <ArrowLeft className="size-4" />
        Daftar proyek
      </Link>
      <header className="min-w-0 rounded-xl bg-[#17364a] p-5 text-white md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-xs font-semibold tracking-wide text-teal-200">
              {data.project.code} · PROJECT WORKSPACE
            </p>
            <h2 className="mt-3 break-words text-2xl font-semibold leading-tight md:text-3xl">
              {data.project.name}
            </h2>
            <p className="mt-3 text-sm text-white/70">
              {data.project.clientName || 'Customer belum diisi'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold">
              {statusLabels[data.project.status] ?? data.project.status}
            </span>
            <span
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${data.project.health === 'ON_TRACK' ? 'bg-teal-400/15 text-teal-100' : data.project.health === 'CRITICAL' ? 'bg-red-400/15 text-red-100' : 'bg-amber-400/15 text-amber-100'}`}
            >
              {statusLabels[data.project.health] ?? data.project.health}
            </span>
          </div>
        </div>
        <div className="mt-6 grid gap-5 border-t border-white/15 pt-5 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs text-white/60">
                  Progress keseluruhan proyek
                </p>
                <p className="mt-1 text-xs text-white/60">
                  {data.project.timePlanActive
                    ? 'Acuan Time Plan berbobot'
                    : 'Acuan progress proyek tersimpan'}
                </p>
              </div>
              <p className="font-mono text-3xl font-semibold">
                {data.project.progressPct}%
              </p>
            </div>
            <progress
              className="mt-3 h-2 w-full accent-teal-400"
              value={Number(data.project.progressPct)}
              max={100}
              aria-label="Progress keseluruhan proyek"
            />
          </div>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-white/60">Fase tercatat</dt>
              <dd className="mt-2 font-semibold">
                {phaseLabels[data.project.phase] ?? data.project.phase}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-white/60">Target selesai</dt>
              <dd className="mt-2 font-semibold">{date(scheduled)}</dd>
              {days !== null &&
                !['CLOSED', 'CANCELLED'].includes(data.project.status) && (
                  <p
                    className={`mt-1 text-xs ${days < 0 ? 'text-amber-200' : 'text-white/60'}`}
                  >
                    {days < 0
                      ? `${Math.abs(days)} hari melewati target`
                      : days === 0
                        ? 'Target hari ini'
                        : `${days} hari lagi`}
                  </p>
                )}
            </div>
          </dl>
        </div>
        <p className="mt-4 text-xs text-white/45">
          Pembaruan master proyek {date(data.project.updatedAt)}
        </p>
      </header>
      {data.demoMode && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Mode demo hanya baca. Data operasional tersimpan tersedia setelah
          database terhubung.
        </p>
      )}
      {!data.demoMode &&
        ['CLOSED', 'CANCELLED'].includes(data.project.status) && (
          <p className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600">
            Proyek {statusLabels[data.project.status]?.toLowerCase()}{' '}
            ditampilkan untuk penelusuran riwayat. Buka kembali proyek sebelum
            mencatat pekerjaan baru.
          </p>
        )}
      <nav
        aria-label="Bagian detail proyek"
        className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2"
      >
        {tabs.map((value) => (
          <Link
            key={value}
            href={`/projects/${encodeURIComponent(data.project.id)}?tab=${value}`}
            aria-current={active === value ? 'page' : undefined}
            className={`shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${active === value ? 'bg-[#17364a] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {tabLabels[value]}
          </Link>
        ))}
      </nav>
      {active === 'overview' && <Overview data={data} />}
      {active === 'planning' && <HubPlanning data={data} />}
      {active === 'fabrication' && (
        <HubStages data={data} phases={['PRODUCTION']} />
      )}
      {active === 'fat' && <HubStages data={data} phases={['FAT']} />}
      {active === 'delivery' && <HubStages data={data} phases={['DELIVERY']} />}
      {active === 'site-work' && (
        <HubStages data={data} phases={['INSTALLATION', 'BAST']} />
      )}
      {active === 'documents' && <HubDocuments data={data} />}
      {active === 'history' && (
        <section className={`${panelClass} rounded-xl`}>
          <p className="section-kicker">Jejak pembaruan</p>
          <h3 className="mt-1 text-xl font-semibold">Riwayat proyek</h3>
          <p className="mt-2 text-sm text-slate-500">
            50 pembaruan terbaru, termasuk perubahan lingkup, pelaksanaan,
            biaya, dan dokumen yang tercatat.
          </p>
          <ol className="mt-5 divide-y divide-slate-200">
            {data.history.map((entry) => (
              <li key={entry.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">
                    {auditLabels[entry.action] ??
                      entry.action.replaceAll('_', ' ')}
                  </p>
                  <time
                    className="text-xs text-slate-500"
                    dateTime={entry.createdAt}
                  >
                    {new Intl.DateTimeFormat('id-ID', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Asia/Jakarta',
                    }).format(new Date(entry.createdAt))}
                  </time>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {entry.actor} · {entry.entityType}
                </p>
                {entry.summary && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                    {entry.summary}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      <footer className="flex flex-wrap justify-between gap-3 border-t border-slate-200 pt-4 text-xs text-slate-500">
        <span>PT. Arsko Sukses Bersama · {data.project.code}</span>
        <Link href="/projects" className={secondaryButton}>
          Kembali ke daftar proyek
        </Link>
      </footer>
    </main>
  );
}
