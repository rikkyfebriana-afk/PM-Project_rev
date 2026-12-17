'use client';

import Link from 'next/link';
import type { BoqImportRowInput, BoqWorkspaceProject } from '@/lib/boq/types';
import { normalizeOrderBasis } from '@/lib/boq/order-basis';
import { Field, inputClass } from '@/components/modules/workspace-ui';

type Order = BoqWorkspaceProject['orders'][number];
type Allocation = NonNullable<BoqImportRowInput['orderAllocations']>[number];
const quantityScale = 10000n;
const quantityMaximum = 999999999999999999n;

function units(value: string, positive = true) {
  if (!/^\d{1,14}(?:\.\d{1,4})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const result =
    BigInt(whole) * quantityScale + BigInt(fraction.padEnd(4, '0'));
  return result > quantityMaximum || (positive && result === 0n)
    ? null
    : result;
}
const decimal = (value: bigint) =>
  `${value / quantityScale}.${String(value % quantityScale).padStart(4, '0')}`;
export function displayOrderQuantity(value: string) {
  if (!/^\d+(?:\.\d{1,4})?$/.test(value)) return value;
  const [whole, fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return `${BigInt(whole).toLocaleString('id-ID')}${trimmed ? `,${trimmed}` : ''}`;
}

export function previewOrderQuantity(row: BoqImportRowInput, orders: Order[]) {
  if (row.quantityBasis !== 'PER_ORDER_UNIT') {
    const total = units(row.quantity);
    return {
      quantity: total === null ? null : decimal(total),
      issue:
        total === null
          ? 'Isi kebutuhan total dengan angka positif, maksimal 4 desimal.'
          : null,
    };
  }
  try {
    return {
      quantity: normalizeOrderBasis(
        'PER_ORDER_UNIT',
        row.orderAllocations ?? [],
        orders,
      ).quantity,
      issue: null,
    };
  } catch (error) {
    return {
      quantity: null,
      issue:
        error instanceof Error ? error.message : 'Periksa alokasi pesanan.',
    };
  }
}

export function OrderBasisEditor({
  row,
  orders,
  rowNumber,
  onChange,
}: {
  row: BoqImportRowInput;
  orders: Order[];
  rowNumber: number;
  onChange: (changes: Partial<BoqImportRowInput>) => void;
}) {
  const basis = row.quantityBasis ?? 'TOTAL';
  const allocations = row.orderAllocations ?? [];
  const preview = previewOrderQuantity(row, orders);
  const update = (index: number, changes: Partial<Allocation>) =>
    onChange({
      orderAllocations: allocations.map((item, at) =>
        at === index ? { ...item, ...changes } : item,
      ),
    });
  return (
    <div className="mt-4 min-w-0 rounded-lg border border-slate-200 bg-slate-50/80 p-3 sm:p-4">
      <Field label="Dasar kebutuhan">
        <select
          aria-label={`Dasar kebutuhan baris ${rowNumber}`}
          className={inputClass}
          value={basis}
          onChange={(event) => {
            if (event.target.value === 'PER_ORDER_UNIT')
              onChange({
                quantityBasis: 'PER_ORDER_UNIT',
                orderAllocations: [
                  { packageId: orders[0]?.id ?? '', quantityPerUnit: '1' },
                ],
              });
            else
              onChange({
                quantityBasis: 'TOTAL',
                quantity: preview.quantity ?? row.quantity,
                orderAllocations: [],
              });
          }}
        >
          <option value="TOTAL">Total kebutuhan proyek</option>
          <option value="PER_ORDER_UNIT" disabled={!orders.length}>
            Per unit pesanan
          </option>
        </select>
      </Field>
      {basis === 'TOTAL' ? (
        <p className="mt-2 text-xs leading-5 text-slate-600">
          Quantity adalah kebutuhan total proyek. Nilai ini tidak dikalikan
          dengan jumlah pesanan.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="text-xs leading-5 text-slate-600">
            Pilih pesanan dan isi kebutuhan untuk satu unit pesanan. Material
            yang sama untuk beberapa pesanan tetap dicatat pada satu baris ini.
          </p>
          {allocations.map((allocation, index) => {
            const order = orders.find(
              (item) => item.id === allocation.packageId,
            );
            return (
              <div
                key={index}
                className="min-w-0 rounded border border-slate-200 bg-white p-3"
              >
                <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                  <Field label={`Pesanan ${index + 1}`}>
                    <select
                      required
                      aria-label={`Pesanan alokasi ${index + 1} baris ${rowNumber}`}
                      className={inputClass}
                      value={allocation.packageId}
                      onChange={(event) =>
                        update(index, { packageId: event.target.value })
                      }
                    >
                      <option value="">Pilih pesanan</option>
                      {orders.map((item) => (
                        <option
                          key={item.id}
                          value={item.id}
                          disabled={
                            item.id !== allocation.packageId &&
                            allocations.some(
                              (other) => other.packageId === item.id,
                            )
                          }
                        >
                          {item.code} — {item.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label={`Kebutuhan per 1 ${order?.unit || 'unit pesanan'}`}
                  >
                    <input
                      required
                      type="number"
                      min="0.0001"
                      step="0.0001"
                      aria-label={`Kebutuhan per unit alokasi ${index + 1} baris ${rowNumber}`}
                      className={inputClass}
                      value={allocation.quantityPerUnit}
                      onChange={(event) =>
                        update(index, { quantityPerUnit: event.target.value })
                      }
                    />
                  </Field>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs leading-5">
                  <p className="min-w-0 break-words text-slate-600">
                    {order ? (
                      <>
                        <strong>
                          {displayOrderQuantity(order.quantity)} {order.unit}
                        </strong>{' '}
                        dipesan{order.siteName ? ` · ${order.siteName}` : ''} ·
                        kebutuhan {allocation.quantityPerUnit || '—'}{' '}
                        {row.unit || 'satuan material'} per {order.unit}
                      </>
                    ) : (
                      'Pesanan belum dipilih'
                    )}
                  </p>
                  <button
                    type="button"
                    disabled={allocations.length <= 1}
                    aria-label={`Hapus alokasi ${index + 1} baris ${rowNumber}`}
                    onClick={() =>
                      onChange({
                        orderAllocations: allocations.filter(
                          (_, at) => at !== index,
                        ),
                      })
                    }
                    className="font-semibold text-red-700 disabled:opacity-40"
                  >
                    Hapus alokasi
                  </button>
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className="rounded border border-slate-300 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-40"
            disabled={
              allocations.length >= orders.length || allocations.length >= 100
            }
            onClick={() =>
              onChange({
                orderAllocations: [
                  ...allocations,
                  {
                    packageId:
                      orders.find(
                        (item) =>
                          !allocations.some(
                            (allocation) => allocation.packageId === item.id,
                          ),
                      )?.id ?? '',
                    quantityPerUnit: '1',
                  },
                ],
              })
            }
          >
            + Alokasi pesanan lain
          </button>
          <p className="text-sm font-semibold text-teal-900">
            Total kebutuhan:{' '}
            {preview.quantity
              ? `${displayOrderQuantity(preview.quantity)} ${row.unit}`
              : 'Periksa alokasi'}
          </p>
          {preview.issue && (
            <p className="text-xs leading-5 text-red-700">{preview.issue}</p>
          )}
        </div>
      )}
      {!orders.length && (
        <p className="mt-3 text-xs leading-5 text-slate-600">
          Untuk BoQ per unit, tambahkan jumlah dan satuan di{' '}
          <Link
            href="/projects"
            className="font-semibold text-teal-800 underline underline-offset-2"
          >
            Rincian pesanan pada Project
          </Link>{' '}
          terlebih dahulu.
        </p>
      )}
    </div>
  );
}
