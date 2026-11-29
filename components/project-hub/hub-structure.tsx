'use client';

import { useActionState, useState } from 'react';
import { Boxes, MapPin, Pencil, Plus } from 'lucide-react';
import { saveProjectPackage, saveProjectSite } from '@/app/actions/project-hub';
import type {
  HubPackage,
  HubSite,
  ProjectHubData,
} from '@/lib/project-hub/types';
import {
  idleState,
  type MutationState,
  type OperationPhase,
} from '@/lib/operations/validation';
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
  panelClass,
} from '@/components/modules/workspace-ui';
import {
  allPhases,
  date,
  phaseLabels,
  qty,
  secondaryButton,
  templateLabels,
  templatePhases,
} from './presentation';

type Selection =
  | { kind: 'site'; record?: HubSite }
  | { kind: 'package'; record?: HubPackage };
type DialogProps = {
  data: ProjectHubData;
  onClose: () => void;
  onSaved: (state: MutationState) => void;
};

function SiteForm({
  data,
  record,
  onClose,
  onSaved,
}: DialogProps & { record?: HubSite }) {
  const [values, setValues] = useState({
    code: record?.code ?? '',
    name: record?.name ?? '',
    address: record?.address ?? '',
    responsible: record?.responsible ?? '',
    notes: record?.notes ?? '',
  });
  const [state, action, pending] = useActionState(
    async (previous: MutationState, form: FormData) => {
      const result = await saveProjectSite(previous, form);
      if (result.status === 'success') onSaved(result);
      return result;
    },
    idleState,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-xl"
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>
            {record ? 'Edit site proyek' : 'Tambah site proyek'}
          </DialogTitle>
          <DialogDescription>
            Lokasi kerja dan PIC untuk mengelompokkan paket dalam proyek ini.
          </DialogDescription>
        </DialogHeader>
        <form action={action} aria-busy={pending} className="space-y-4">
          <input type="hidden" name="projectId" value={data.project.id} />
          <input type="hidden" name="id" value={record?.id ?? ''} />
          <input
            type="hidden"
            name="updatedAt"
            value={record?.updatedAt ?? ''}
          />
          <fieldset
            disabled={!data.canEdit || pending}
            className="grid gap-4 sm:grid-cols-2"
          >
            <Field label="Kode site">
              <input
                name="code"
                required
                maxLength={80}
                className={inputClass}
                value={values.code}
                onChange={(e) => setValues({ ...values, code: e.target.value })}
              />
            </Field>
            <Field label="Nama site">
              <input
                name="name"
                required
                maxLength={200}
                className={inputClass}
                value={values.name}
                onChange={(e) => setValues({ ...values, name: e.target.value })}
              />
            </Field>
            <Field label="PIC site">
              <input
                name="responsible"
                maxLength={120}
                className={inputClass}
                value={values.responsible}
                onChange={(e) =>
                  setValues({ ...values, responsible: e.target.value })
                }
              />
            </Field>
            <Field label="Alamat / lokasi">
              <input
                name="address"
                maxLength={500}
                className={inputClass}
                value={values.address}
                onChange={(e) =>
                  setValues({ ...values, address: e.target.value })
                }
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Catatan site">
                <textarea
                  name="notes"
                  rows={3}
                  maxLength={4000}
                  className={inputClass}
                  value={values.notes}
                  onChange={(e) =>
                    setValues({ ...values, notes: e.target.value })
                  }
                />
              </Field>
            </div>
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
            <button className={buttonClass} disabled={!data.canEdit || pending}>
              {pending ? 'Menyimpan…' : 'Simpan site'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PackageForm({
  data,
  record,
  onClose,
  onSaved,
}: DialogProps & { record?: HubPackage }) {
  const [values, setValues] = useState({
    code: record?.code ?? '',
    name: record?.name ?? '',
    siteId: record?.siteId ?? '',
    unit: record?.unit ?? 'UNIT',
    quantity: record?.quantity ?? '1',
    serialNumbers: record?.serialNumbers ?? '',
    responsible: record?.responsible ?? '',
    template: record?.template ?? 'INSTALLATION',
    plannedStart: record?.plannedStart ?? '',
    plannedFinish: record?.plannedFinish ?? '',
    notes: record?.notes ?? '',
  });
  const [phases, setPhases] = useState<OperationPhase[]>(
    record?.requiredPhases ?? templatePhases.INSTALLATION,
  );
  const locked = Boolean(
    record &&
    data.operations.some((operation) => operation.packageId === record.id),
  );
  const [state, action, pending] = useActionState(
    async (previous: MutationState, form: FormData) => {
      const result = await saveProjectPackage(previous, form);
      if (result.status === 'success') onSaved(result);
      return result;
    },
    idleState,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-2xl"
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>
            {record ? 'Edit paket pekerjaan' : 'Tambah paket pekerjaan'}
          </DialogTitle>
          <DialogDescription>
            Gunakan satu paket untuk produk atau lingkup dengan satuan yang
            sama. Tahapan dan jumlah dipantau per paket.
          </DialogDescription>
        </DialogHeader>
        <form action={action} aria-busy={pending} className="space-y-4">
          <input type="hidden" name="projectId" value={data.project.id} />
          <input type="hidden" name="id" value={record?.id ?? ''} />
          <input
            type="hidden"
            name="updatedAt"
            value={record?.updatedAt ?? ''}
          />
          <input
            type="hidden"
            name="requiredPhases"
            value={JSON.stringify(phases)}
          />
          <input type="hidden" name="template" value={values.template} />
          <fieldset disabled={!data.canEdit || pending} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Kode paket">
                <input
                  name="code"
                  required
                  maxLength={80}
                  className={inputClass}
                  value={values.code}
                  onChange={(e) =>
                    setValues({ ...values, code: e.target.value })
                  }
                />
              </Field>
              <Field label="Nama / lingkup paket">
                <input
                  name="name"
                  required
                  maxLength={200}
                  className={inputClass}
                  value={values.name}
                  onChange={(e) =>
                    setValues({ ...values, name: e.target.value })
                  }
                />
              </Field>
              <Field label="Site / lokasi kerja">
                <select
                  name="siteId"
                  className={inputClass}
                  value={values.siteId}
                  onChange={(e) =>
                    setValues({ ...values, siteId: e.target.value })
                  }
                >
                  <option value="">Lokasi utama proyek</option>
                  {data.sites.map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.code} — {site.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="PIC paket">
                <input
                  name="responsible"
                  maxLength={120}
                  className={inputClass}
                  value={values.responsible}
                  onChange={(e) =>
                    setValues({ ...values, responsible: e.target.value })
                  }
                />
              </Field>
              <Field label="Jumlah target paket">
                <input
                  name="quantity"
                  type="number"
                  min="0.0001"
                  step="0.0001"
                  required
                  className={inputClass}
                  value={values.quantity}
                  onChange={(e) =>
                    setValues({ ...values, quantity: e.target.value })
                  }
                />
              </Field>
              <Field label="Satuan paket">
                <input
                  name="unit"
                  maxLength={32}
                  required
                  readOnly={locked}
                  className={inputClass}
                  value={values.unit}
                  onChange={(e) =>
                    setValues({ ...values, unit: e.target.value })
                  }
                />
              </Field>
              <Field label="Rencana mulai paket">
                <input
                  name="plannedStart"
                  type="date"
                  className={inputClass}
                  value={values.plannedStart}
                  onChange={(e) =>
                    setValues({ ...values, plannedStart: e.target.value })
                  }
                />
              </Field>
              <Field label="Target selesai paket">
                <input
                  name="plannedFinish"
                  type="date"
                  className={inputClass}
                  value={values.plannedFinish}
                  onChange={(e) =>
                    setValues({ ...values, plannedFinish: e.target.value })
                  }
                />
              </Field>
              <Field label="Template alur pekerjaan">
                <select
                  disabled={locked}
                  className={inputClass}
                  value={values.template}
                  onChange={(e) => {
                    const template = e.target.value;
                    setValues({ ...values, template });
                    setPhases(templatePhases[template] ?? []);
                  }}
                >
                  {Object.entries(templateLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Nomor seri / identitas unit">
                <input
                  name="serialNumbers"
                  maxLength={2000}
                  className={inputClass}
                  value={values.serialNumbers}
                  onChange={(e) =>
                    setValues({ ...values, serialNumbers: e.target.value })
                  }
                  placeholder="Misalnya Panel A01–A10"
                />
              </Field>
            </div>
            <fieldset
              disabled={locked}
              className="rounded-lg border border-slate-200 bg-slate-50 p-4"
            >
              <legend className="px-1 text-xs font-semibold text-slate-600">
                Tahap yang berlaku pada paket
              </legend>
              <div className="flex flex-wrap gap-x-5 gap-y-3">
                {allPhases.map((phase) => (
                  <label
                    key={phase}
                    className="flex items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={phases.includes(phase)}
                      onChange={(e) =>
                        setPhases(
                          e.target.checked
                            ? [...phases, phase]
                            : phases.filter((item) => item !== phase),
                        )
                      }
                    />
                    {phaseLabels[phase]}
                  </label>
                ))}
              </div>
            </fieldset>
            {locked && (
              <p className="text-xs leading-5 text-slate-500">
                Template, tahapan, dan satuan dikunci setelah pencatatan
                operasional dimulai. Jumlah baru akan diperiksa terhadap
                realisasi dan alokasi batch.
              </p>
            )}
            <Field label="Catatan paket">
              <textarea
                name="notes"
                rows={3}
                maxLength={4000}
                className={inputClass}
                value={values.notes}
                onChange={(e) =>
                  setValues({ ...values, notes: e.target.value })
                }
              />
            </Field>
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
              disabled={!data.canEdit || pending || !phases.length}
            >
              {pending ? 'Menyimpan…' : 'Simpan paket'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function HubStructure({ data }: { data: ProjectHubData }) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [feedback, setFeedback] = useState<MutationState>(idleState);
  const open = (next: Selection) => {
    setFeedback(idleState);
    setSelection(next);
  };
  const saved = (state: MutationState) => {
    setFeedback(state);
    setSelection(null);
  };
  return (
    <section
      className={`${panelClass} rounded-xl`}
      aria-labelledby="project-packages-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="section-kicker">Lingkup pelaksanaan</p>
          <h3
            id="project-packages-heading"
            className="mt-1 flex items-center gap-2 text-xl font-semibold"
          >
            <Boxes className="size-5 text-teal-700" />
            Site & paket pekerjaan
          </h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
            Kelompokkan lokasi dan unit agar fabrikasi, pengujian, pengiriman,
            dan pemasangan bertahap dapat ditelusuri.
          </p>
        </div>
        {data.canEdit && (
          <div className="flex flex-wrap gap-2">
            <button
              className={secondaryButton}
              type="button"
              onClick={() => open({ kind: 'site' })}
            >
              <MapPin className="size-4" />
              Tambah site
            </button>
            <button
              className={buttonClass}
              type="button"
              onClick={() => open({ kind: 'package' })}
            >
              <Plus className="mr-1.5 size-4" />
              Tambah paket
            </button>
          </div>
        )}
      </div>
      <MutationFeedback state={feedback} />
      {data.sites.length > 0 && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.sites.map((site) => (
            <article
              key={site.id}
              className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-semibold text-teal-800">
                    {site.code}
                  </p>
                  <h4 className="mt-1 break-words font-semibold">
                    {site.name}
                  </h4>
                </div>
                {data.canEdit && (
                  <button
                    className={secondaryButton}
                    type="button"
                    aria-label={`Edit site ${site.code}`}
                    onClick={() => open({ kind: 'site', record: site })}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-600">
                {site.address || 'Alamat belum diisi'}
                <br />
                PIC: {site.responsible || 'Belum ditentukan'}
              </p>
              {site.notes && (
                <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-500">
                  {site.notes}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
      <div className="mt-5 space-y-4">
        {data.packages.map((item) => (
          <article
            key={item.id}
            className="rounded-lg border border-slate-200 p-4 md:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-[#d85832]">
                  {item.code} ·{' '}
                  {data.sites.find((site) => site.id === item.siteId)?.name ??
                    'Lokasi utama proyek'}
                </p>
                <h4 className="mt-1 break-words text-base font-semibold">
                  {item.name}
                </h4>
                <p className="mt-2 text-xs leading-5 text-slate-500">
                  Target {qty(item.quantity)} {item.unit} · PIC{' '}
                  {item.responsible || 'Belum ditentukan'} ·{' '}
                  {templateLabels[item.template] ?? item.template}
                </p>
                {item.serialNumbers && (
                  <p className="mt-1 break-words text-xs text-slate-500">
                    Identitas unit: {item.serialNumbers}
                  </p>
                )}
              </div>
              {data.canEdit && (
                <button
                  className={secondaryButton}
                  type="button"
                  aria-label={`Edit paket ${item.code}`}
                  onClick={() => open({ kind: 'package', record: item })}
                >
                  <Pencil className="size-3.5" />
                  Edit paket
                </button>
              )}
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
              {item.stages
                .filter((stage) => stage.required)
                .map((stage) => (
                  <div
                    key={stage.phase}
                    className={`rounded-lg border p-3 ${stage.complete ? 'border-teal-200 bg-teal-50' : 'border-slate-200 bg-slate-50'}`}
                  >
                    <p className="text-xs font-semibold text-slate-600">
                      {phaseLabels[stage.phase]}
                    </p>
                    <p className="mt-2 break-words font-mono text-sm font-semibold">
                      {qty(
                        stage.phase === 'DELIVERY'
                          ? stage.acceptedQty
                          : stage.actualQty,
                      )}{' '}
                      / {qty(item.quantity)} {item.unit}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {stage.complete
                        ? 'Target tercapai'
                        : `Sisa ${qty(stage.remainingQty)} ${item.unit}`}
                    </p>
                    {stage.phase === 'DELIVERY' && (
                      <p className="mt-1 text-xs text-slate-500">
                        Terkirim {qty(stage.actualQty)} · Diterima{' '}
                        {qty(stage.acceptedQty)}
                      </p>
                    )}
                  </div>
                ))}
            </div>
            <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
              <span>
                Rencana {date(item.plannedStart)} — {date(item.plannedFinish)}
              </span>
              <span>Diperbarui {date(item.updatedAt)}</span>
            </div>
            {item.notes && (
              <p className="mt-3 whitespace-pre-wrap border-t pt-3 text-sm leading-6 text-slate-600">
                {item.notes}
              </p>
            )}
          </article>
        ))}
      </div>
      {!data.packages.length && (
        <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
          <p className="font-medium text-[#17364a]">
            Belum ada paket pekerjaan
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Mulai dengan site dan paket sesuai lingkup proyek. Catatan
            operasional lama tetap tersedia pada tab tahap masing-masing.
          </p>
        </div>
      )}
      {selection?.kind === 'site' && (
        <SiteForm
          key={selection.record?.id ?? 'new-site'}
          data={data}
          record={selection.record}
          onClose={() => setSelection(null)}
          onSaved={saved}
        />
      )}{' '}
      {selection?.kind === 'package' && (
        <PackageForm
          key={selection.record?.id ?? 'new-package'}
          data={data}
          record={selection.record}
          onClose={() => setSelection(null)}
          onSaved={saved}
        />
      )}
    </section>
  );
}
