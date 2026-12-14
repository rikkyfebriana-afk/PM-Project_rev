'use client';

import { useActionState, useId, useRef, useState, type RefObject } from 'react';
import { deleteDailyTarget } from '@/app/actions/team-targets';
import type { DailyTargetRow } from '@/lib/team-targets/model';
import { idleState, type MutationState } from '@/lib/operations/validation';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export function DeleteTargetDialog({
  task,
  returnFocus,
  onClose,
  onDeleted,
}: {
  task: DailyTargetRow;
  returnFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDeleted: (id: string, message: string) => void;
}) {
  const fieldId = useId();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [initialRequestId] = useState(() => crypto.randomUUID());
  const request = useRef<{ key: string; id: string } | null>(null);
  const [state, action, pending] = useActionState(
    async (previous: MutationState, form: FormData): Promise<MutationState> => {
      // Keep a network retry attached to the same deletion. Changing the
      // payload uses a new request rather than reusing another confirmation.
      const key = JSON.stringify({
        id: task.id,
        version: task.version,
        reason: String(form.get('reason') ?? '').trim(),
        confirm: form.get('confirm'),
      });
      if (request.current?.key !== key) {
        request.current = {
          key,
          id: request.current ? crypto.randomUUID() : initialRequestId,
        };
      }
      form.set('requestId', request.current.id);
      try {
        const result = await deleteDailyTarget(previous, form);
        if (result.status === 'success') onDeleted(task.id, result.message);
        return result;
      } catch {
        return {
          status: 'error',
          message:
            'Hasil penghapusan belum dapat dipastikan. Coba lagi dengan alasan yang sama untuk memeriksa permintaan ini.',
        };
      }
    },
    idleState,
  );
  const trimmedReason = reason.trim();
  const validReason = trimmedReason.length >= 5 && trimmedReason.length <= 1000;
  const date = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${task.scheduledDate}T00:00:00Z`));

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <AlertDialogContent
        finalFocus={returnFocus}
        className="max-h-[90dvh] overflow-y-auto data-[size=default]:max-w-lg data-[size=default]:sm:max-w-lg"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus target tim?</AlertDialogTitle>
          <AlertDialogDescription>
            Target ini akan dihilangkan dari papan, daftar belum selesai,
            ringkasan, dan laporan. Riwayat tetap tersimpan untuk audit.
            Progress proyek tidak diubah.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="grid min-w-0 gap-3 rounded bg-slate-50 p-3 text-sm">
          <div>
            <dt className="text-slate-500">Aktivitas</dt>
            <dd className="mt-1 break-words font-semibold">{task.title}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Site / proyek</dt>
            <dd className="mt-1 break-words">{task.projectLabel}</dd>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">PIC</dt>
              <dd className="mt-1 break-words">{task.pic}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Tanggal target</dt>
              <dd className="mt-1">{date}</dd>
            </div>
          </div>
        </dl>
        <form action={action} aria-busy={pending} className="grid gap-4">
          <input type="hidden" name="id" value={task.id} />
          <input type="hidden" name="version" value={task.version} />
          <input type="hidden" name="requestId" value={initialRequestId} />
          <fieldset disabled={pending} className="grid min-w-0 gap-4">
            <div className="grid gap-2">
              <label
                htmlFor={`${fieldId}-reason`}
                className="text-sm font-medium"
              >
                Alasan penghapusan
              </label>
              <Textarea
                id={`${fieldId}-reason`}
                name="reason"
                required
                minLength={5}
                maxLength={1000}
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                aria-describedby={`${fieldId}-hint`}
              />
              <p id={`${fieldId}-hint`} className="text-xs text-slate-500">
                Isi 5–1.000 karakter. Alasan dicatat bersama riwayat aktivitas.
              </p>
            </div>
            <label className="flex items-start gap-2 text-sm leading-6">
              <input
                type="checkbox"
                name="confirm"
                value="yes"
                required
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-1.5 shrink-0 accent-[#17364a]"
              />
              <span>
                Saya sudah memeriksa aktivitas ini dan ingin menghapusnya.
              </span>
            </label>
          </fieldset>
          {state.status === 'error' && (
            <p role="alert" className="text-sm leading-6 text-red-700">
              {state.message}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={pending}>
              Batal
            </AlertDialogCancel>
            <Button
              type="submit"
              variant="destructive"
              disabled={pending || !validReason || !confirmed}
            >
              {pending ? 'Menghapus…' : 'Hapus target'}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
