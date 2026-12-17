'use client';

import Link from 'next/link';
import { useActionState, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Boxes, Pencil, Plus, Save } from 'lucide-react';
import { saveProjectOrder } from '@/app/actions/project-orders';
import type { ProjectRecord } from '@/lib/projects/types';
import type { ProjectOrderRecord } from '@/lib/project-orders/types';
import { formatOrderQuantity } from '@/lib/project-orders/model';
import { idleState } from '@/lib/operations/validation';
import {
  Field,
  inputClass,
  buttonClass,
  MutationFeedback,
} from '@/components/modules/workspace-ui';

type OrderSite = { id: string; projectId: string; code: string; name: string };
const secondaryButton =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#17364a] hover:border-teal-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-50';

export function ProjectOrderSummary({
  orders,
  compact = false,
}: {
  orders: ProjectOrderRecord[];
  compact?: boolean;
}) {
  if (!orders.length)
    return (
      <span className="text-xs text-slate-400">Pesanan belum dicatat</span>
    );
  return (
    <div className={`min-w-0 ${compact ? 'space-y-1' : 'space-y-2'}`}>
      {orders.slice(0, compact ? 2 : 4).map((order) => (
        <div key={order.id} className="min-w-0 text-xs leading-5">
          <span className="font-mono font-semibold text-teal-800">
            {formatOrderQuantity(order.quantity)} {order.unit}
          </span>{' '}
          <span className="text-slate-600">{order.name}</span>
          {!compact && (
            <span className="block text-[11px] text-slate-500">
              {order.completedQty === null
                ? 'Realisasi unit belum dicatat'
                : `${formatOrderQuantity(order.completedQty)} selesai · ${formatOrderQuantity(order.remainingQty ?? '0')} tersisa`}
            </span>
          )}
        </div>
      ))}
      {orders.length > (compact ? 2 : 4) && (
        <p className="text-[11px] text-slate-500">
          +{orders.length - (compact ? 2 : 4)} item pesanan lainnya
        </p>
      )}
    </div>
  );
}

function OrderForm({
  project,
  record,
  sites,
  onClose,
  onSaved,
}: {
  project: ProjectRecord;
  record: ProjectOrderRecord | null;
  sites: OrderSite[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [state, action, pending] = useActionState(saveProjectOrder, idleState);
  const used = new Set((project.orders ?? []).map((order) => order.code));
  let number = 1;
  while (used.has(`ORD-${String(number).padStart(3, '0')}`)) number++;
  useEffect(() => {
    if (state.status === 'success') onSaved(state.message);
  }, [onSaved, state]);
  return (
    <form
      action={action}
      aria-label={
        record ? `Edit pesanan ${record.code}` : 'Tambah rincian pesanan'
      }
      className="mt-5 space-y-4 rounded-lg border border-teal-200 bg-teal-50/30 p-4 sm:p-5"
    >
      <input type="hidden" name="projectId" value={project.id} />
      <input type="hidden" name="projectUpdatedAt" value={project.updatedAt} />
      <input type="hidden" name="id" value={record?.id ?? ''} />
      <input type="hidden" name="updatedAt" value={record?.updatedAt ?? ''} />
      <h4 className="font-semibold text-[#17364a]">
        {record ? 'Edit rincian pesanan' : 'Tambah item pesanan'}
      </h4>
      <fieldset
        disabled={pending}
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field label="Kode pesanan">
          <input
            name="code"
            required
            maxLength={40}
            className={inputClass}
            defaultValue={
              record?.code ?? `ORD-${String(number).padStart(3, '0')}`
            }
          />
        </Field>
        <div className="sm:col-span-2 lg:col-span-3">
          <Field label="Nama barang / jasa">
            <input
              name="name"
              required
              minLength={3}
              maxLength={200}
              className={inputClass}
              defaultValue={record?.name ?? ''}
              placeholder="Misalnya EMS Monitoring atau Panel Rectifier"
            />
          </Field>
        </div>
        <Field label="Jumlah pesanan">
          <input
            name="quantity"
            required
            type="number"
            min="0.0001"
            step="0.0001"
            className={inputClass}
            defaultValue={record?.quantity ?? '1'}
          />
        </Field>
        <Field label="Satuan pesanan">
          <input
            name="unit"
            required
            maxLength={32}
            list="project-order-units"
            className={`${inputClass} read-only:bg-slate-100`}
            defaultValue={record?.unit ?? 'UNIT'}
            readOnly={record?.unitLocked}
          />
          <datalist id="project-order-units">
            {[
              'UNIT',
              'SET',
              'PCS',
              'PAKET',
              'LOT',
              'LS',
              'M',
              'M2',
              'M3',
              'KG',
            ].map((unit) => (
              <option key={unit} value={unit} />
            ))}
          </datalist>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Site / lokasi">
            <select
              name="siteId"
              className={inputClass}
              defaultValue={record?.siteId ?? ''}
            >
              <option value="">Lokasi utama proyek</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.code} — {site.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </fieldset>
      {record?.unitLocked && (
        <p className="text-xs leading-5 text-slate-500">
          Satuan mengikuti riwayat BoQ atau realisasi yang sudah tercatat.
          Jumlah pesanan tetap dapat diperbarui selama mencukupi alokasi
          pekerjaan.
        </p>
      )}
      {record?.hasBoqBasis && (
        <p className="rounded border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          Jika jumlah pesanan berubah, buat revisi kebutuhan di BoQ dan periksa
          hasilnya sebelum disetujui.
        </p>
      )}
      <MutationFeedback state={state} />
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className={secondaryButton}
          disabled={pending}
          onClick={onClose}
        >
          Batal
        </button>
        <button type="submit" className={buttonClass} disabled={pending}>
          <Save className="size-4" aria-hidden="true" />
          {pending ? 'Menyimpan…' : 'Simpan rincian pesanan'}
        </button>
      </div>
    </form>
  );
}

export function ProjectOrdersPanel({
  project,
  sites,
  canEdit,
  demoMode,
}: {
  project: ProjectRecord;
  sites: OrderSite[];
  canEdit: boolean;
  demoMode: boolean;
}) {
  const router = useRouter();
  const [selection, setSelection] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const orders = project.orders ?? [];
  const selected = orders.find((order) => order.id === selection) ?? null;
  const editable = canEdit && !demoMode && project.status !== 'CANCELLED';
  const saved = useCallback(
    (result: string) => {
      setMessage(result);
      setSelection(null);
      router.refresh();
    },
    [router],
  );
  return (
    <section
      id="project-order-details"
      aria-label="Rincian pesanan proyek"
      className="scroll-mt-24 border-t border-slate-200 px-5 py-6 md:px-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h3 className="flex items-center gap-2 text-base font-semibold text-[#17364a]">
            <Boxes className="size-5 text-teal-700" aria-hidden="true" />
            Rincian pesanan proyek
          </h3>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            Catat jumlah barang atau jasa sesuai pesanan customer. Item yang
            sama digunakan sebagai paket pelaksanaan dan dasar perhitungan BoQ
            per unit.
          </p>
        </div>
        {editable && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() => {
              setMessage('');
              setSelection('NEW');
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            Tambah item pesanan
          </button>
        )}
      </div>
      {message && (
        <p
          role="status"
          className="mt-4 rounded border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900"
        >
          {message}
        </p>
      )}
      {orders.length ? (
        <div
          role="region"
          aria-label="Daftar pesanan proyek"
          tabIndex={0}
          className="mt-5 overflow-x-auto rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-teal-700"
        >
          <table className="w-full min-w-[750px] text-left text-sm">
            <caption className="sr-only">
              Jumlah pesanan, satuan dan realisasi setiap item proyek{' '}
              {project.code}
            </caption>
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                {[
                  'Item pesanan',
                  'Site / lokasi',
                  'Dipesan',
                  'Selesai tercatat',
                  'Sisa',
                  'Aksi',
                ].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="px-4 py-3 font-semibold"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr
                  key={order.id}
                  className="border-t border-slate-100 align-top"
                >
                  <td className="max-w-96 px-4 py-4">
                    <p className="font-mono text-xs text-[#d85832]">
                      {order.code}
                    </p>
                    <p className="mt-1 break-words font-semibold text-[#17364a]">
                      {order.name}
                    </p>
                    {order.hasBoqBasis && (
                      <p className="mt-1 text-[11px] text-teal-700">
                        Terhubung dengan BoQ per unit
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-4 text-xs leading-5 text-slate-500">
                    {order.siteName || 'Lokasi utama proyek'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 font-mono font-semibold">
                    {formatOrderQuantity(order.quantity)} {order.unit}
                  </td>
                  <td className="px-4 py-4 text-xs leading-5">
                    {order.completedQty === null ? (
                      <span className="text-slate-400">Belum dicatat</span>
                    ) : (
                      <span className="font-mono text-teal-800">
                        {formatOrderQuantity(order.completedQty)} {order.unit}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-4 font-mono text-xs">
                    {order.remainingQty === null
                      ? '—'
                      : `${formatOrderQuantity(order.remainingQty)} ${order.unit}`}
                  </td>
                  <td className="px-4 py-4">
                    {editable ? (
                      <button
                        type="button"
                        aria-label={`Edit pesanan ${order.code}`}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-teal-700"
                        onClick={() => {
                          setMessage('');
                          setSelection(order.id);
                        }}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        Edit
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Hanya baca</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-5 py-7 text-center text-sm text-slate-500">
          Belum ada rincian pesanan. Tambahkan nama barang/jasa, jumlah, satuan,
          dan lokasi.
        </p>
      )}
      {selection && editable && (
        <OrderForm
          key={
            selection === 'NEW' ? 'NEW' : `${selection}:${selected?.updatedAt}`
          }
          project={project}
          record={selected}
          sites={sites.filter((site) => site.projectId === project.id)}
          onClose={() => setSelection(null)}
          onSaved={saved}
        />
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs leading-5 text-slate-500">
        <p>
          Realisasi mengikuti tahapan pekerjaan yang tercatat; jumlah dengan
          satuan berbeda ditampilkan terpisah.
        </p>
        <Link
          href={`/boq?projectId=${encodeURIComponent(project.id)}`}
          className="font-semibold text-teal-800 underline underline-offset-4"
        >
          Buka kebutuhan BoQ proyek
        </Link>
      </div>
    </section>
  );
}
