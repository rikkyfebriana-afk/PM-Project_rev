'use client';

import { useActionState, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { savePackageOperation } from '@/app/actions/project-hub';
import {
  idleState,
  type MutationState,
  type OperationPhase,
} from '@/lib/operations/validation';
import type {
  HubOperation,
  HubOperationDetails,
  ProjectHubData,
} from '@/lib/project-hub/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  buttonClass,
  Field,
  inputClass,
  MutationFeedback,
} from '@/components/modules/workspace-ui';
import {
  emptyDetails,
  earnedProgress,
  phaseLabels,
  qty,
  secondaryButton,
} from './presentation';

const actualLabels: Record<OperationPhase, string> = {
  PRODUCTION: 'Jumlah fabrication selesai',
  FAT: 'Jumlah lulus FAT',
  DELIVERY: 'Jumlah sudah dikirim',
  INSTALLATION: 'Jumlah terpasang / commissioning selesai',
  BAST: 'Jumlah diserahterimakan',
};
const detailFields: Record<
  OperationPhase,
  {
    key: keyof Omit<HubOperationDetails, 'checklist'>;
    label: string;
    max: number;
  }[]
> = {
  PRODUCTION: [
    { key: 'drawingRef', label: 'Nomor / revisi gambar kerja', max: 200 },
  ],
  FAT: [
    { key: 'inspector', label: 'Pemeriksa / perwakilan customer', max: 160 },
  ],
  DELIVERY: [
    { key: 'carrier', label: 'Ekspedisi / pengantar', max: 160 },
    { key: 'vehicleNo', label: 'Nomor kendaraan', max: 80 },
    { key: 'destination', label: 'Tujuan pengiriman', max: 500 },
    { key: 'recipient', label: 'Nama penerima barang', max: 160 },
    {
      key: 'condition',
      label: 'Kondisi barang / selisih penerimaan',
      max: 500,
    },
  ],
  INSTALLATION: [
    {
      key: 'siteReadiness',
      label: 'Kesiapan lokasi / catatan commissioning',
      max: 1000,
    },
  ],
  BAST: [
    { key: 'recipient', label: 'Penerima / perwakilan customer', max: 160 },
    {
      key: 'condition',
      label: 'Kondisi serah terima / pekerjaan tersisa',
      max: 500,
    },
  ],
};

export function HubOperationForm({
  data,
  phase,
  record,
  requestId,
  onClose,
  onSaved,
}: {
  data: ProjectHubData;
  phase: OperationPhase;
  record?: HubOperation;
  requestId: string;
  onClose: () => void;
  onSaved: (state: MutationState) => void;
}) {
  const available = data.packages.filter((item) =>
    item.requiredPhases.includes(phase),
  );
  const first = available[0];
  const [values, setValues] = useState({
    packageId: record?.packageId ?? first?.id ?? '',
    planTaskId: record?.planTaskId ?? '',
    title: record?.title ?? '',
    targetQty: record?.targetQty ?? '',
    actualQty: record?.actualQty ?? '0',
    acceptedQty: record?.acceptedQty ?? '0',
    plannedStart: record?.plannedStart ?? '',
    plannedDate: record?.plannedDate ?? first?.plannedFinish ?? '',
    actualStart: record?.actualStart ?? '',
    actualFinish: record?.actualFinish ?? '',
    status: record?.status ?? 'UPCOMING',
    responsible: record?.responsible ?? first?.responsible ?? '',
    referenceNo: record?.referenceNo ?? '',
    notes: record?.notes ?? '',
    reopenReason: '',
  });
  const [details, setDetails] = useState<HubOperationDetails>(
    record?.details ?? { ...emptyDetails, checklist: [] },
  );
  const [state, action, pending] = useActionState(
    async (previous: MutationState, form: FormData) => {
      const result = await savePackageOperation(previous, form);
      if (result.status === 'success') onSaved(result);
      return result;
    },
    idleState,
  );
  const item = data.packages.find((row) => row.id === values.packageId);
  const progress = earnedProgress(
    phase === 'DELIVERY' ? values.acceptedQty : values.actualQty,
    values.targetQty,
  );
  const linkedTasks = data.tasks.filter(
    (task) =>
      task.phase === phase &&
      (!task.operationId || task.operationId === record?.id),
  );
  const field = (key: keyof typeof values, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));
  const changeDetail = (
    key: keyof Omit<HubOperationDetails, 'checklist'>,
    value: string,
  ) => setDetails((current) => ({ ...current, [key]: value }));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-3xl"
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>
            {record ? 'Perbarui' : 'Tambah'} batch {phaseLabels[phase]}
          </DialogTitle>
          <DialogDescription>
            Catat satu batch pekerjaan atau pengiriman. Jumlah seluruh batch
            pada tahap ini dibatasi target paket. Detail dan bukti tersimpan
            pada proyek yang sama.
          </DialogDescription>
        </DialogHeader>
        <form action={action} aria-busy={pending} className="space-y-5">
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="projectId" value={data.project.id} />
          <input type="hidden" name="id" value={record?.id ?? ''} />
          <input
            type="hidden"
            name="updatedAt"
            value={record?.updatedAt ?? ''}
          />
          <input type="hidden" name="phase" value={phase} />
          <input type="hidden" name="progressPct" value={progress} />
          <input type="hidden" name="details" value={JSON.stringify(details)} />
          <fieldset disabled={!data.canEdit || pending} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Paket pekerjaan">
                <select
                  className={inputClass}
                  name="packageId"
                  required
                  value={values.packageId}
                  onChange={(event) => {
                    const selected = data.packages.find(
                      (row) => row.id === event.target.value,
                    );
                    setValues((current) => ({
                      ...current,
                      packageId: event.target.value,
                      responsible: selected?.responsible ?? '',
                      planTaskId: '',
                    }));
                  }}
                  disabled={Boolean(record)}
                >
                  {!available.length && (
                    <option value="">Belum ada paket untuk tahap ini</option>
                  )}
                  {available.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.code} — {row.name}
                    </option>
                  ))}
                </select>
                {record && (
                  <input
                    type="hidden"
                    name="packageId"
                    value={values.packageId}
                  />
                )}
              </Field>
              <Field label="Nama batch / pemeriksaan / pengiriman">
                <input
                  className={inputClass}
                  name="title"
                  required
                  minLength={3}
                  maxLength={180}
                  value={values.title}
                  onChange={(event) => field('title', event.target.value)}
                />
              </Field>
            </div>
            {item && (
              <p className="rounded-lg border border-teal-100 bg-teal-50 p-3 text-sm text-teal-900">
                {item.code} · Target paket {qty(item.quantity)} {item.unit} ·
                Progress batch {progress}%
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={`Target jumlah batch (${item?.unit ?? 'unit'})`}>
                <input
                  className={inputClass}
                  name="targetQty"
                  required
                  type="number"
                  min="0.0001"
                  step="0.0001"
                  value={values.targetQty}
                  onChange={(event) => field('targetQty', event.target.value)}
                />
              </Field>
              <Field label={`${actualLabels[phase]} (${item?.unit ?? 'unit'})`}>
                <input
                  className={inputClass}
                  name="actualQty"
                  required
                  type="number"
                  min="0"
                  step="0.0001"
                  value={values.actualQty}
                  onChange={(event) => field('actualQty', event.target.value)}
                />
              </Field>
              {phase === 'DELIVERY' ? (
                <Field
                  label={`Jumlah sudah diterima (${item?.unit ?? 'unit'})`}
                >
                  <input
                    className={inputClass}
                    name="acceptedQty"
                    required
                    type="number"
                    min="0"
                    step="0.0001"
                    value={values.acceptedQty}
                    onChange={(event) =>
                      field('acceptedQty', event.target.value)
                    }
                  />
                </Field>
              ) : (
                <input type="hidden" name="acceptedQty" value="0" />
              )}
            </div>
            <p className="text-xs leading-5 text-slate-500">
              {phase === 'DELIVERY'
                ? 'Progress Delivery mengikuti jumlah diterima. Jumlah dikirim dan diterima dicatat terpisah.'
                : 'Realisasi mencatat jumlah yang sudah memenuhi pemeriksaan tahap ini.'}{' '}
              Isi status Selesai hanya ketika target batch tercapai dan seluruh
              pemeriksaan selesai.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Status batch">
                <select
                  className={inputClass}
                  name="status"
                  value={values.status}
                  onChange={(event) => field('status', event.target.value)}
                >
                  <option value="UPCOMING">Berjalan / sesuai rencana</option>
                  <option value="AT_RISK">Perlu perhatian</option>
                  <option value="OVERDUE">Terlambat</option>
                  <option value="COMPLETED">Selesai</option>
                </select>
              </Field>
              <Field label="PIC / tim pelaksana">
                <input
                  className={inputClass}
                  name="responsible"
                  maxLength={120}
                  value={values.responsible}
                  onChange={(event) => field('responsible', event.target.value)}
                />
              </Field>
              <Field label="Rencana mulai batch">
                <input
                  className={inputClass}
                  name="plannedStart"
                  type="date"
                  value={values.plannedStart}
                  onChange={(event) =>
                    field('plannedStart', event.target.value)
                  }
                />
              </Field>
              <Field label="Target selesai batch">
                <input
                  className={inputClass}
                  name="plannedDate"
                  required
                  type="date"
                  value={values.plannedDate}
                  onChange={(event) => field('plannedDate', event.target.value)}
                />
              </Field>
              <Field label="Mulai aktual">
                <input
                  className={inputClass}
                  name="actualStart"
                  type="date"
                  max={data.today}
                  value={values.actualStart}
                  onChange={(event) => field('actualStart', event.target.value)}
                />
              </Field>
              <Field label="Selesai aktual">
                <input
                  className={inputClass}
                  name="actualFinish"
                  type="date"
                  max={data.today}
                  value={values.actualFinish}
                  onChange={(event) =>
                    field('actualFinish', event.target.value)
                  }
                />
              </Field>
              <Field label="Nomor laporan / DO / BAST">
                <input
                  className={inputClass}
                  name="referenceNo"
                  maxLength={100}
                  value={values.referenceNo}
                  onChange={(event) => field('referenceNo', event.target.value)}
                />
              </Field>
              <Field label="Pekerjaan Time Plan terkait">
                <select
                  className={inputClass}
                  name="planTaskId"
                  value={values.planTaskId}
                  onChange={(event) => field('planTaskId', event.target.value)}
                >
                  <option value="">Tanpa tautan Time Plan</option>
                  {linkedTasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title} · bobot {task.weight}%
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="text-xs leading-5 text-slate-500">
              Tautan Time Plan memperbarui realisasi pekerjaan terkait dari
              batch ini. Progress proyek mengikuti bobot Time Plan ketika acuan
              tersebut aktif.
            </p>
            <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              {detailFields[phase].map((spec) => (
                <Field key={spec.key} label={spec.label}>
                  <input
                    className={inputClass}
                    maxLength={spec.max}
                    value={details[spec.key]}
                    onChange={(event) =>
                      changeDetail(spec.key, event.target.value)
                    }
                  />
                </Field>
              ))}
              {phase === 'FAT' && (
                <Field label="Hasil pengujian FAT">
                  <select
                    className={inputClass}
                    value={details.testResult}
                    onChange={(event) =>
                      changeDetail('testResult', event.target.value)
                    }
                  >
                    <option value="NOT_TESTED">Belum diuji</option>
                    <option value="PARTIAL">Sebagian lulus</option>
                    <option value="PASSED">Lulus</option>
                    <option value="REWORK">Perlu perbaikan / uji ulang</option>
                  </select>
                </Field>
              )}
              <Field label="Nomor seri / unit pada batch">
                <input
                  className={inputClass}
                  maxLength={2000}
                  value={details.serialNumbers}
                  onChange={(event) =>
                    changeDetail('serialNumbers', event.target.value)
                  }
                />
              </Field>
            </div>
            <div className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-semibold">Checklist pemeriksaan</h4>
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={details.checklist.length >= 50}
                  onClick={() =>
                    setDetails((current) => ({
                      ...current,
                      checklist: [
                        ...current.checklist,
                        { title: '', done: false },
                      ],
                    }))
                  }
                >
                  <Plus className="size-3.5" />
                  Tambah pemeriksaan
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {details.checklist.map((check, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      aria-label={`Pemeriksaan ${index + 1} selesai`}
                      checked={check.done}
                      onChange={(event) =>
                        setDetails((current) => ({
                          ...current,
                          checklist: current.checklist.map((row, i) =>
                            i === index
                              ? { ...row, done: event.target.checked }
                              : row,
                          ),
                        }))
                      }
                    />
                    <input
                      aria-label={`Nama pemeriksaan ${index + 1}`}
                      className={inputClass}
                      maxLength={200}
                      required
                      value={check.title}
                      onChange={(event) =>
                        setDetails((current) => ({
                          ...current,
                          checklist: current.checklist.map((row, i) =>
                            i === index
                              ? { ...row, title: event.target.value }
                              : row,
                          ),
                        }))
                      }
                    />
                    <button
                      type="button"
                      aria-label={`Hapus pemeriksaan ${index + 1}`}
                      className={secondaryButton}
                      onClick={() =>
                        setDetails((current) => ({
                          ...current,
                          checklist: current.checklist.filter(
                            (_, i) => i !== index,
                          ),
                        }))
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              {!details.checklist.length && (
                <p className="mt-3 text-xs text-slate-500">
                  Tambahkan kriteria pemeriksaan sesuai pekerjaan. Temuan yang
                  memerlukan tindak lanjut dicatat melalui Punch list.
                </p>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Kendala utama">
                <textarea
                  rows={2}
                  className={inputClass}
                  maxLength={2000}
                  value={details.blocker}
                  onChange={(event) =>
                    changeDetail('blocker', event.target.value)
                  }
                />
              </Field>
              <Field label="Tindakan berikutnya">
                <textarea
                  rows={2}
                  className={inputClass}
                  maxLength={1000}
                  value={details.nextAction}
                  onChange={(event) =>
                    changeDetail('nextAction', event.target.value)
                  }
                />
              </Field>
              <Field label="Tenggat tindak lanjut">
                <input
                  className={inputClass}
                  type="date"
                  value={details.nextActionDue}
                  onChange={(event) =>
                    changeDetail('nextActionDue', event.target.value)
                  }
                />
              </Field>
              <Field label="Alasan buka kembali / pengurangan realisasi">
                <textarea
                  name="reopenReason"
                  rows={2}
                  className={inputClass}
                  maxLength={1000}
                  value={values.reopenReason}
                  onChange={(event) =>
                    field('reopenReason', event.target.value)
                  }
                />
              </Field>
            </div>
            <Field label="Catatan pekerjaan dan hasil pemeriksaan">
              <textarea
                name="notes"
                rows={3}
                className={inputClass}
                maxLength={4000}
                value={values.notes}
                onChange={(event) => field('notes', event.target.value)}
              />
            </Field>
            {['FAT', 'DELIVERY', 'BAST'].includes(phase) && (
              <p className="rounded border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                Simpan batch dengan realisasi nol terlebih dahulu, unggah
                dokumen pendukung pada kartu batch, lalu lengkapi nomor
                referensi sebelum mencatat realisasi. Punch list terkait harus
                diselesaikan sebelum menutup batch.
              </p>
            )}
          </fieldset>
          <MutationFeedback state={state} />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={secondaryButton}
              disabled={pending}
              onClick={onClose}
            >
              Tutup
            </button>
            <button
              className={buttonClass}
              disabled={!data.canEdit || pending || !values.packageId}
            >
              {pending ? 'Menyimpan…' : 'Simpan batch'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
