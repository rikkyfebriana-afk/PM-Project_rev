'use client';

import { useActionState, useState } from 'react';
import { saveDailyTarget } from '@/app/actions/team-targets';
import type { HubOperation, ProjectHubData } from '@/lib/project-hub/types';
import { idleState, type MutationState } from '@/lib/operations/validation';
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
import { secondaryButton } from './presentation';

export function HubDailyTarget({
  data,
  operation,
  requestId,
  onClose,
  onSaved,
}: {
  data: ProjectHubData;
  operation: HubOperation;
  requestId: string;
  onClose: () => void;
  onSaved: (state: MutationState) => void;
}) {
  const item = data.packages.find((row) => row.id === operation.packageId);
  const [values, setValues] = useState({
    title: operation.title,
    pic: operation.responsible || item?.responsible || '',
    scheduledDate: data.today,
    targetQty: '1',
    unit: item?.unit ?? 'aktivitas',
    notes: `Rujukan: ${data.project.code} · ${operation.title}`,
  });
  const [state, action, pending] = useActionState(
    async (previous: MutationState, form: FormData) => {
      const result = await saveDailyTarget(previous, form);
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
          <DialogTitle>Jadikan target harian tim</DialogTitle>
          <DialogDescription>
            Pilih hasil yang ingin dicapai pada tanggal target. PIC dapat diisi
            dengan nama anggota tim yang belum memiliki akun.
          </DialogDescription>
        </DialogHeader>
        <form action={action} aria-busy={pending} className="space-y-4">
          <input type="hidden" name="id" value="" />
          <input type="hidden" name="version" value="0" />
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="projectId" value={data.project.id} />
          <input type="hidden" name="actualQty" value="0" />
          <input type="hidden" name="priority" value="MEDIUM" />
          <input type="hidden" name="status" value="NOT_STARTED" />
          <input type="hidden" name="rescheduleReason" value="" />
          <fieldset
            disabled={!data.canEdit || pending}
            className="grid gap-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <Field label="Nama aktivitas target">
                <textarea
                  name="title"
                  rows={2}
                  required
                  minLength={3}
                  maxLength={500}
                  className={inputClass}
                  value={values.title}
                  onChange={(event) =>
                    setValues({ ...values, title: event.target.value })
                  }
                />
              </Field>
            </div>
            <Field label="Nama PIC target harian">
              <input
                name="pic"
                required
                maxLength={160}
                className={inputClass}
                value={values.pic}
                onChange={(event) =>
                  setValues({ ...values, pic: event.target.value })
                }
              />
            </Field>
            <Field label="Tanggal target harian">
              <input
                type="date"
                name="scheduledDate"
                required
                min="2000-01-01"
                max="2100-12-31"
                className={inputClass}
                value={values.scheduledDate}
                onChange={(event) =>
                  setValues({ ...values, scheduledDate: event.target.value })
                }
              />
            </Field>
            <Field label="Jumlah target harian">
              <input
                name="targetQty"
                type="number"
                min="0.0001"
                step="0.0001"
                required
                className={inputClass}
                value={values.targetQty}
                onChange={(event) =>
                  setValues({ ...values, targetQty: event.target.value })
                }
              />
            </Field>
            <Field label="Satuan target harian">
              <input
                name="unit"
                required
                maxLength={40}
                className={inputClass}
                value={values.unit}
                onChange={(event) =>
                  setValues({ ...values, unit: event.target.value })
                }
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Catatan target harian">
                <textarea
                  name="notes"
                  rows={3}
                  maxLength={4000}
                  className={inputClass}
                  value={values.notes}
                  onChange={(event) =>
                    setValues({ ...values, notes: event.target.value })
                  }
                />
              </Field>
            </div>
          </fieldset>
          <p className="text-xs leading-5 text-slate-500">
            Pencapaian harian dikelola di Target Tim. Realisasi batch tetap
            diperbarui pada tahap proyek setelah hasil pekerjaan diperiksa.
          </p>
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
              {pending ? 'Menyimpan…' : 'Simpan target harian'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
