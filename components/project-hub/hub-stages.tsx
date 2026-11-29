'use client';

import { useState } from 'react';
import { ClipboardCheck, FileText, Pencil, Plus, Target } from 'lucide-react';
import type { HubOperation, ProjectHubData } from '@/lib/project-hub/types';
import type { OperationsData } from '@/lib/operations/queries';
import {
  idleState,
  type MutationState,
  type OperationPhase,
} from '@/lib/operations/validation';
import {
  ActionForm,
  OperationForm,
} from '@/components/modules/operations-workspace';
import { DocumentUpload } from '@/components/modules/document-upload';
import {
  buttonClass,
  Field,
  inputClass,
  MutationFeedback,
  panelClass,
} from '@/components/modules/workspace-ui';
import { HubOperationForm } from './hub-operation-form';
import { HubDailyTarget } from './hub-daily-target';
import {
  date,
  phaseLabels,
  qty,
  secondaryButton,
  statusLabels,
} from './presentation';

export function scopedOperations(data: ProjectHubData): OperationsData {
  return {
    demoMode: data.demoMode,
    projects: [
      {
        id: data.project.id,
        code: data.project.code,
        name: data.project.name,
        canEdit: data.canEdit,
      },
    ],
    operations: data.operations,
    actions: data.actions,
  };
}
function proofCategory(phase: OperationPhase) {
  return phase === 'FAT'
    ? 'FAT'
    : phase === 'DELIVERY'
      ? 'DELIVERY_ORDER'
      : phase === 'BAST'
        ? 'BAST'
        : 'PROGRESS_PHOTO';
}
const detailLabels: Record<string, string> = {
  drawingRef: 'Gambar / revisi',
  inspector: 'Pemeriksa',
  testResult: 'Hasil FAT',
  carrier: 'Ekspedisi',
  vehicleNo: 'Kendaraan',
  destination: 'Tujuan',
  recipient: 'Penerima',
  condition: 'Kondisi barang',
  siteReadiness: 'Kesiapan lokasi',
  serialNumbers: 'Identitas unit',
  blocker: 'Kendala',
  nextAction: 'Tindakan berikutnya',
  nextActionDue: 'Tenggat tindak lanjut',
};
const results: Record<string, string> = {
  NOT_TESTED: 'Belum diuji',
  PASSED: 'Lulus',
  PARTIAL: 'Sebagian lulus',
  REWORK: 'Perbaikan / uji ulang',
};

export function HubStages({
  data,
  phases,
}: {
  data: ProjectHubData;
  phases: OperationPhase[];
}) {
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<{
    phase: OperationPhase;
    record?: HubOperation;
    requestId: string;
  } | null>(null);
  const [target, setTarget] = useState<{
    operation: HubOperation;
    requestId: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<MutationState>(idleState);
  const operations = scopedOperations(data);
  const phaseRows = data.operations.filter((row) => phases.includes(row.phase));
  const rows = phaseRows.filter(
    (row) =>
      (filter === 'ALL' ||
        row.packageId === filter ||
        (filter === 'LEGACY' && !row.packageId)) &&
      `${row.title} ${row.referenceNo} ${row.responsible} ${row.details.serialNumbers}`
        .toLocaleLowerCase('id-ID')
        .includes(search.toLocaleLowerCase('id-ID')),
  );
  const packages = data.packages.filter((item) =>
    phases.some((phase) => item.requiredPhases.includes(phase)),
  );
  const saved = (state: MutationState) => {
    setFeedback(state);
    setDialog(null);
    setTarget(null);
  };
  return (
    <section
      className="space-y-5"
      aria-label={`Tahap ${phases.map((phase) => phaseLabels[phase]).join(' dan ')}`}
    >
      <div className={`${panelClass} rounded-xl`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="section-kicker">Pelaksanaan per paket</p>
            <h3 className="mt-1 text-xl font-semibold">
              {phases.map((phase) => phaseLabels[phase]).join(' & ')}
            </h3>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
              Pantau jumlah, rencana dan aktual, pemeriksaan, bukti, serta
              tindak lanjut setiap batch. Batch lama tetap tersedia di bagian
              catatan historis.
            </p>
          </div>
          {data.canEdit && (
            <div className="flex flex-wrap gap-2">
              {phases.map((phase) => (
                <button
                  key={phase}
                  type="button"
                  className={buttonClass}
                  disabled={
                    !packages.some((item) =>
                      item.requiredPhases.includes(phase),
                    )
                  }
                  onClick={() => {
                    setFeedback(idleState);
                    setDialog({ phase, requestId: crypto.randomUUID() });
                  }}
                >
                  <Plus className="mr-1.5 size-4" />
                  Tambah batch {phaseLabels[phase]}
                </button>
              ))}
            </div>
          )}
        </div>
        {!packages.length && (
          <p className="mt-4 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Belum ada paket dengan tahap ini. Tambahkan paket dan pilih tahapan
            yang berlaku melalui Ringkasan.
          </p>
        )}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Field label="Filter paket pekerjaan">
            <select
              className={inputClass}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="ALL">Seluruh paket dan catatan lama</option>
              <option value="LEGACY">Catatan lama tanpa paket</option>
              {packages.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} — {item.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Cari batch / referensi / PIC">
            <input
              className={inputClass}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Nama pekerjaan, nomor dokumen, PIC, nomor seri"
            />
          </Field>
        </div>
        <dl className="mt-5 grid grid-cols-3 gap-3 border-t pt-4 text-center text-sm">
          <div>
            <dt className="text-xs text-slate-500">Batch / catatan</dt>
            <dd className="mt-1 text-xl font-semibold">{rows.length}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Selesai</dt>
            <dd className="mt-1 text-xl font-semibold text-teal-800">
              {rows.filter((row) => row.status === 'COMPLETED').length}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Perlu perhatian</dt>
            <dd className="mt-1 text-xl font-semibold text-amber-700">
              {
                rows.filter(
                  (row) =>
                    row.status !== 'COMPLETED' &&
                    (row.plannedDate < data.today || row.status !== 'UPCOMING'),
                ).length
              }
            </dd>
          </div>
        </dl>
      </div>
      <MutationFeedback state={feedback} />
      <div className="grid items-start gap-4 2xl:grid-cols-2">
        {rows.map((row) => {
          const item = data.packages.find((pack) => pack.id === row.packageId);
          const openActions = data.actions.filter(
            (action) => action.milestoneId === row.id,
          );
          const late =
            row.status !== 'COMPLETED' && row.plannedDate < data.today;
          return (
            <article
              key={row.id}
              id={`operation-${row.id}`}
              className={`${panelClass} min-w-0 scroll-mt-28 rounded-xl`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-[#d85832]">
                    {item?.code ?? 'CATATAN LAMA'} · {phaseLabels[row.phase]}
                  </p>
                  <h4 className="mt-2 break-words text-lg font-semibold">
                    {row.title}
                  </h4>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {item?.name ?? 'Belum dikelompokkan ke paket'} · PIC{' '}
                    {row.responsible || 'Belum ditentukan'}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${row.status === 'COMPLETED' ? 'bg-teal-50 text-teal-800' : late ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}
                >
                  {late
                    ? 'Terlambat'
                    : (statusLabels[row.status] ?? row.status)}
                </span>
              </div>
              {row.packageId ? (
                <>
                  <dl className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-slate-500">Target batch</dt>
                      <dd className="mt-1 break-words font-mono font-semibold">
                        {qty(row.targetQty)} {item?.unit}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">
                        {row.phase === 'DELIVERY'
                          ? 'Sudah dikirim'
                          : row.phase === 'FAT'
                            ? 'Lulus pemeriksaan'
                            : 'Realisasi selesai'}
                      </dt>
                      <dd className="mt-1 break-words font-mono font-semibold">
                        {qty(row.actualQty)} {item?.unit}
                      </dd>
                    </div>
                    {row.phase === 'DELIVERY' ? (
                      <div>
                        <dt className="text-xs text-slate-500">
                          Sudah diterima
                        </dt>
                        <dd className="mt-1 break-words font-mono font-semibold text-teal-800">
                          {qty(row.acceptedQty)} {item?.unit}
                        </dd>
                      </div>
                    ) : (
                      <div>
                        <dt className="text-xs text-slate-500">
                          Progress batch
                        </dt>
                        <dd className="mt-1 font-mono font-semibold">
                          {row.progressPct}%
                        </dd>
                      </div>
                    )}
                  </dl>
                  <progress
                    className="mt-3 h-2 w-full accent-teal-600"
                    value={Number(row.progressPct)}
                    max={100}
                    aria-label={`Progress batch ${row.title}`}
                  />
                </>
              ) : (
                <p className="mt-4 rounded bg-slate-50 p-3 text-sm">
                  Progress catatan lama: <strong>{row.progressPct}%</strong>
                </p>
              )}
              <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-slate-500">Rencana mulai</dt>
                  <dd className="mt-1">{date(row.plannedStart)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Target selesai</dt>
                  <dd
                    className={`mt-1 ${late ? 'font-semibold text-red-700' : ''}`}
                  >
                    {date(row.plannedDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Mulai aktual</dt>
                  <dd className="mt-1">{date(row.actualStart)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Selesai aktual</dt>
                  <dd className="mt-1">
                    {date(row.actualFinish || row.completedAt)}
                  </dd>
                </div>
              </dl>
              {row.referenceNo && (
                <p className="mt-4 break-words text-sm">
                  <strong>Referensi:</strong> {row.referenceNo}
                </p>
              )}
              {Object.entries(row.details).some(
                ([key, value]) =>
                  key !== 'checklist' &&
                  typeof value === 'string' &&
                  value &&
                  value !== 'NOT_TESTED',
              ) && (
                <details className="mt-4 rounded-lg border border-slate-200 p-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    Detail {phaseLabels[row.phase]} & tindak lanjut
                  </summary>
                  <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                    {Object.entries(row.details).map(([key, value]) =>
                      key !== 'checklist' &&
                      typeof value === 'string' &&
                      value &&
                      value !== 'NOT_TESTED' ? (
                        <div key={key}>
                          <dt className="text-xs text-slate-500">
                            {detailLabels[key] ?? key}
                          </dt>
                          <dd className="mt-1 whitespace-pre-wrap break-words text-sm">
                            {key === 'testResult'
                              ? (results[value] ?? value)
                              : key === 'nextActionDue'
                                ? date(value)
                                : value}
                          </dd>
                        </div>
                      ) : null,
                    )}
                  </dl>
                </details>
              )}
              {!!row.details.checklist.length && (
                <div className="mt-4">
                  <h5 className="flex items-center gap-2 text-sm font-semibold">
                    <ClipboardCheck className="size-4 text-teal-700" />
                    Checklist pemeriksaan
                  </h5>
                  <ul className="mt-2 space-y-2">
                    {row.details.checklist.map((check, index) => (
                      <li
                        key={index}
                        className="flex items-start gap-2 text-sm"
                      >
                        <span
                          aria-label={check.done ? 'Selesai' : 'Belum selesai'}
                          className={
                            check.done ? 'text-teal-700' : 'text-amber-600'
                          }
                        >
                          {check.done ? '✓' : '○'}
                        </span>
                        <span className="break-words">{check.title}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {row.notes && (
                <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                  {row.notes}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {data.canEdit && row.packageId && (
                  <button
                    type="button"
                    className={secondaryButton}
                    aria-label={`Edit batch ${row.title}`}
                    onClick={() => {
                      setFeedback(idleState);
                      setDialog({
                        phase: row.phase,
                        record: row,
                        requestId: '',
                      });
                    }}
                  >
                    <Pencil className="size-3.5" />
                    Perbarui batch
                  </button>
                )}
                {data.canEdit && data.permissions.teamTargets && (
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => {
                      setFeedback(idleState);
                      setTarget({
                        operation: row,
                        requestId: crypto.randomUUID(),
                      });
                    }}
                  >
                    <Target className="size-3.5" />
                    Jadikan target harian
                  </button>
                )}
              </div>
              {!row.packageId && data.canEdit && (
                <details className="mt-4 border-t pt-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    Perbarui catatan lama
                  </summary>
                  <OperationForm
                    key={row.updatedAt}
                    data={operations}
                    phases={[row.phase]}
                    record={row}
                  />
                </details>
              )}
              {data.permissions.documents && (
                <details className="mt-4 border-t pt-3">
                  <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                    <FileText className="size-4" />
                    Dokumen pendukung ({row.documents.length})
                  </summary>
                  <ul className="mt-3 space-y-2">
                    {row.documents.map((document) => (
                      <li key={document.id}>
                        <a
                          href={`/api/documents/${encodeURIComponent(document.id)}/download`}
                          className="break-words text-sm text-teal-800 underline"
                        >
                          {document.originalName}
                        </a>
                      </li>
                    ))}
                  </ul>
                  {!row.documents.length && (
                    <p className="mt-3 text-xs text-slate-500">
                      Belum ada bukti tersimpan untuk batch ini.
                    </p>
                  )}
                  {data.canEdit && (
                    <DocumentUpload
                      projectId={data.project.id}
                      milestoneId={row.id}
                      category={proofCategory(row.phase)}
                    />
                  )}
                </details>
              )}
              <details className="mt-4 border-t pt-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  Temuan / punch list (
                  {
                    openActions.filter((action) => action.status !== 'RESOLVED')
                      .length
                  }{' '}
                  terbuka)
                </summary>
                <div className="mt-3 space-y-3">
                  {openActions.map((action) => (
                    <details
                      key={action.id}
                      className="rounded border border-slate-200 p-3"
                    >
                      <summary className="cursor-pointer break-words text-sm">
                        {action.status === 'RESOLVED' ? '✓' : '!'}{' '}
                        {action.title} ·{' '}
                        {statusLabels[action.status] ?? action.status}
                      </summary>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-500">
                        {action.description || 'Belum ada keterangan'}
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
                  {data.canEdit && row.status !== 'COMPLETED' && (
                    <details className="rounded border border-dashed border-slate-300 p-3">
                      <summary className="cursor-pointer text-sm font-semibold">
                        + Tambah temuan / punch list
                      </summary>
                      <ActionForm data={operations} milestone={row} />
                    </details>
                  )}
                  {!openActions.length && (
                    <p className="text-xs text-slate-500">
                      Belum ada temuan untuk batch ini.
                    </p>
                  )}
                </div>
              </details>
              <p className="mt-4 border-t pt-3 text-xs text-slate-400">
                Pembaruan terakhir {date(row.updatedAt)}
              </p>
            </article>
          );
        })}
      </div>
      {!rows.length && (
        <p
          className={`${panelClass} rounded-xl py-10 text-center text-sm text-slate-500`}
        >
          Belum ada batch sesuai pilihan. Mulai pencatatan setelah paket
          pekerjaan disiapkan.
        </p>
      )}
      {dialog && (
        <HubOperationForm
          key={`${dialog.record?.id ?? dialog.requestId}-${dialog.phase}`}
          data={data}
          phase={dialog.phase}
          record={dialog.record}
          requestId={dialog.requestId}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      )}
      {target && (
        <HubDailyTarget
          data={data}
          operation={target.operation}
          requestId={target.requestId}
          onClose={() => setTarget(null)}
          onSaved={saved}
        />
      )}
    </section>
  );
}
