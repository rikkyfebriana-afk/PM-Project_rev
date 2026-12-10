'use client';

import Link from 'next/link';
import { useId, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { removeBoqItemAction } from '@/app/actions/boq-removal';
import type { BoqRemovalPayload, BoqStatusValue } from '@/lib/boq/types';
import { Button, buttonVariants } from '@/components/ui/button';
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

type RemovalDetails = {
  projectCode: string;
  projectName: string;
  description: string;
  itemCode: string | null;
  revisionVersion: number | null;
  revisionStatus: BoqStatusValue;
};

export type BoqRemovalTarget = RemovalDetails &
  (
    | {
        source: 'boq';
        boqId: string;
        itemId: string;
        expectedLatestVersion: number;
      }
    | {
        source: 'material';
        materialId: string;
        expectedMaterialUpdatedAt: string;
      }
  );

type RemovalResult = Awaited<ReturnType<typeof removeBoqItemAction>>;

export function BoqRemovalDialog({
  target,
  onClose,
}: {
  target: BoqRemovalTarget;
  onClose: () => void;
}) {
  const router = useRouter();
  const fieldId = useId();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<RemovalResult | null>(null);
  const [pending, startTransition] = useTransition();
  const request = useRef<{ key: string; id: string } | null>(null);
  const trimmedReason = reason.trim();
  const validReason = trimmedReason.length >= 5 && trimmedReason.length <= 1000;
  const success =
    result?.status === 'success' || result?.status === 'duplicate'
      ? result
      : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || success || !validReason || !confirmed) return;

    const source =
      target.source === 'boq'
        ? {
            boqId: target.boqId,
            itemId: target.itemId,
            expectedLatestVersion: target.expectedLatestVersion,
          }
        : {
            materialId: target.materialId,
            expectedMaterialUpdatedAt: target.expectedMaterialUpdatedAt,
          };
    const input = { ...source, reason: trimmedReason, confirm: 'yes' as const };
    const key = JSON.stringify(input);
    if (request.current?.key !== key) {
      request.current = { key, id: crypto.randomUUID() };
    }
    const payload: BoqRemovalPayload = {
      ...input,
      requestId: request.current.id,
    };

    setResult(null);
    startTransition(async () => {
      try {
        const response = await removeBoqItemAction(payload);
        setResult(response);
        if (response.status === 'success' || response.status === 'duplicate') {
          router.refresh();
        }
      } catch {
        setResult({
          status: 'error',
          message:
            'Hasil penyimpanan belum dapat dipastikan. Coba lagi dengan alasan yang sama untuk memeriksa koreksi ini.',
        });
      }
    });
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <AlertDialogContent className="max-h-[90dvh] overflow-y-auto data-[size=default]:max-w-lg data-[size=default]:sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Buat koreksi hapus item?</AlertDialogTitle>
          <AlertDialogDescription>
            Sistem membuat revisi Draft baru tanpa item ini. Material aktif dan
            budget proyek baru berubah setelah revisi diperiksa dan disetujui
            Admin atau Project Manager.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <dl className="grid min-w-0 gap-3 rounded bg-slate-50 p-3 text-sm">
          <div>
            <dt className="text-slate-500">Proyek</dt>
            <dd className="mt-1 break-words font-semibold">
              {target.projectCode} — {target.projectName}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Material / pekerjaan</dt>
            <dd className="mt-1 break-words font-semibold">
              {target.itemCode ? `${target.itemCode} · ` : ''}
              {target.description}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Revisi sumber</dt>
            <dd className="mt-1 font-semibold">
              {target.revisionVersion === null
                ? 'Baseline approved'
                : `Versi ${target.revisionVersion} · ${target.revisionStatus}`}
            </dd>
          </div>
        </dl>

        {target.revisionStatus === 'DRAFT' && (
          <p className="text-xs leading-5 text-slate-600">
            Draft sumber menjadi Superseded. Isi revisi lama tetap disimpan
            sebagai riwayat.
          </p>
        )}

        {success ? (
          <div
            role="status"
            className="grid gap-3 rounded border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
          >
            <p>{success.message}</p>
            <p>
              {success.status === 'duplicate'
                ? `Periksa status koreksi versi ${success.boq.version} sebelum melanjutkan.`
                : `Koreksi versi ${success.boq.version} masih Draft. Material aktif dan budget belum berubah.`}
            </p>
            <Link
              href={success.reviewUrl}
              onClick={onClose}
              className={buttonVariants({
                className: 'h-auto whitespace-normal px-4 py-3 text-center',
              })}
            >
              Periksa &amp; setujui revisi
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-4" aria-busy={pending}>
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
                  aria-describedby={`${fieldId}-reason-hint`}
                />
                <p
                  id={`${fieldId}-reason-hint`}
                  className="text-xs text-slate-500"
                >
                  Isi 5–1.000 karakter setelah spasi awal dan akhir diabaikan.
                </p>
              </div>
              <label className="flex items-start gap-2 text-sm leading-6">
                <input
                  type="checkbox"
                  required
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                  className="mt-1.5 shrink-0 accent-[#17364a]"
                />
                <span>
                  Saya memahami tindakan ini membuat koreksi Draft yang masih
                  perlu diperiksa dan disetujui.
                </span>
              </label>
            </fieldset>
            {result && (
              <p role="alert" className="text-sm leading-6 text-red-700">
                {result.message}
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
                className="h-auto whitespace-normal py-2"
              >
                {pending ? 'Membuat koreksi…' : 'Buat koreksi hapus'}
              </Button>
            </AlertDialogFooter>
          </form>
        )}

        {success && (
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Tutup</AlertDialogCancel>
          </AlertDialogFooter>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
