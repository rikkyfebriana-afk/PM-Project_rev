'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ProjectHubData } from '@/lib/project-hub/types';
import { exactPoMoney } from '@/lib/finance/po-summary';
import {
  Field,
  inputClass,
  panelClass,
} from '@/components/modules/workspace-ui';
import {
  date,
  phaseLabels,
  qty,
  secondaryButton,
  statusLabels,
} from './presentation';

export function HubPlanning({ data }: { data: ProjectHubData }) {
  const initial =
    data.boqs.find((row) => row.status === 'APPROVED') ?? data.boqs[0];
  const [revisionId, setRevisionId] = useState(initial?.id ?? '');
  const revision = data.boqs.find((row) => row.id === revisionId);
  const projectId = encodeURIComponent(data.project.id);
  return (
    <div className="space-y-5">
      {data.permissions.finance && data.finance && (
        <section className={`${panelClass} rounded-xl`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="section-kicker">Rencana dan realisasi biaya</p>
              <h3 className="mt-1 text-xl font-semibold">
                Posisi budget proyek
              </h3>
            </div>
            <Link className={secondaryButton} href="/finance">
              Buka Finance
            </Link>
          </div>
          <dl className="mt-5 grid gap-3 md:grid-cols-3">
            {[
              ['Budget tersimpan', data.finance.budgetValue],
              ['Biaya aktual', data.finance.actualCost],
              ['Perkiraan biaya akhir', data.finance.forecastCost],
            ].map(([label, value]) => (
              <div
                key={label}
                className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4"
              >
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="mt-2 break-words font-mono text-lg font-semibold">
                  {exactPoMoney(value)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Biaya aktual mengikuti pencatatan Finance. Realisasi jumlah batch
            dan pergerakan gudang tidak membuat biaya aktual secara otomatis.
          </p>
        </section>
      )}
      {data.permissions.timePlan && (
        <section className={`${panelClass} rounded-xl`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="section-kicker">Jadwal berbobot</p>
              <h3 className="mt-1 text-xl font-semibold">Time Plan proyek</h3>
              <p className="mt-2 text-sm text-slate-500">
                {data.project.timePlanActive
                  ? 'Time Plan aktif sebagai acuan progress keseluruhan proyek.'
                  : 'Time Plan belum aktif sebagai acuan progress proyek.'}
              </p>
            </div>
            <Link
              className={secondaryButton}
              href={`/time-plan?projectId=${projectId}`}
            >
              Buka Time Plan
            </Link>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <caption className="sr-only">
                Rencana dan aktual pekerjaan Time Plan
              </caption>
              <thead className="border-y bg-slate-50 text-xs text-slate-600">
                <tr>
                  {[
                    'Pekerjaan / PIC',
                    'Fase',
                    'Bobot',
                    'Progress',
                    'Rencana',
                    'Aktual',
                  ].map((label) => (
                    <th key={label} scope="col" className="p-3">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.tasks.map((task) => (
                  <tr key={task.id} className="border-b align-top">
                    <td className="max-w-sm break-words p-3">
                      <strong>{task.title}</strong>
                      <p className="mt-1 text-xs text-slate-500">
                        PIC {task.responsible || 'Belum ditentukan'}
                      </p>
                      {task.operationId && (
                        <p className="mt-1 text-xs text-teal-800">
                          Realisasi terhubung ke batch proyek
                        </p>
                      )}
                    </td>
                    <td className="p-3">
                      {phaseLabels[task.phase] ?? task.phase}
                    </td>
                    <td className="p-3 font-mono">{task.weight}%</td>
                    <td className="p-3 font-mono">{task.progressPct}%</td>
                    <td className="whitespace-nowrap p-3 text-xs">
                      {date(task.plannedStart)}
                      <br />
                      s.d. {date(task.plannedFinish)}
                    </td>
                    <td className="whitespace-nowrap p-3 text-xs">
                      {date(task.actualStart)}
                      <br />
                      s.d. {date(task.actualFinish)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.tasks.length && (
              <p className="py-6 text-center text-sm text-slate-500">
                Belum ada pekerjaan Time Plan pada proyek ini.
              </p>
            )}
          </div>
        </section>
      )}
      {data.permissions.boq && (
        <section className={`${panelClass} rounded-xl`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="section-kicker">Kebutuhan dan HPP</p>
              <h3 className="mt-1 text-xl font-semibold">
                BoQ & rencana biaya
              </h3>
            </div>
            <Link
              className={secondaryButton}
              href={`/boq?projectId=${projectId}`}
            >
              Kelola revisi BoQ
            </Link>
          </div>
          {data.boqs.length ? (
            <>
              <div className="mt-5 grid items-end gap-4 sm:grid-cols-2">
                <Field label="Revisi BoQ proyek">
                  <select
                    className={inputClass}
                    value={revisionId}
                    onChange={(event) => setRevisionId(event.target.value)}
                  >
                    {data.boqs.map((row) => (
                      <option key={row.id} value={row.id}>
                        Versi {row.version} ·{' '}
                        {statusLabels[row.status] ?? row.status}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="rounded-lg bg-teal-50 p-4 text-teal-950">
                  <p className="text-xs">Total HPP revisi terpilih</p>
                  <p className="mt-2 break-words font-mono text-xl font-semibold">
                    {exactPoMoney(revision?.totalValue ?? '0')}
                  </p>
                </div>
              </div>
              <div className="mt-5 max-h-[520px] overflow-auto">
                <table className="w-full min-w-[800px] text-left text-sm">
                  <caption className="sr-only">
                    Rincian kebutuhan dan harga HPP BoQ proyek
                  </caption>
                  <thead className="sticky top-0 border-y bg-slate-50 text-xs text-slate-600">
                    <tr>
                      {[
                        'Material / pekerjaan',
                        'Jenis',
                        'Kebutuhan',
                        'HPP per satuan',
                        'Total HPP',
                      ].map((label) => (
                        <th key={label} scope="col" className="p-3">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {revision?.items.map((item) => (
                      <tr key={item.id} className="border-b align-top">
                        <td className="max-w-sm break-words p-3">
                          <strong>{item.description}</strong>
                          <p className="mt-1 font-mono text-xs text-slate-500">
                            {item.itemNo} ·{' '}
                            {item.itemCode || 'Tanpa kode material'}
                          </p>
                        </td>
                        <td className="p-3">
                          {{
                            MATERIAL: 'Material',
                            SERVICE: 'Jasa',
                            OTHER: 'Lainnya',
                          }[item.itemType] ?? item.itemType}
                        </td>
                        <td className="whitespace-nowrap p-3 font-mono">
                          {qty(item.quantity)} {item.unit}
                        </td>
                        <td className="whitespace-nowrap p-3 font-mono">
                          {exactPoMoney(item.unitPrice)}
                        </td>
                        <td className="whitespace-nowrap p-3 font-mono font-semibold">
                          {exactPoMoney(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-500">
                Baseline approved menjadi acuan kebutuhan. Perubahan dan
                penyesuaian budget dilakukan melalui pengelolaan revisi BoQ.
              </p>
            </>
          ) : (
            <p className="mt-5 py-4 text-sm text-slate-500">
              Belum ada BoQ draft atau approved pada proyek ini.
            </p>
          )}
        </section>
      )}
      {data.permissions.materials && (
        <section className={`${panelClass} rounded-xl`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="section-kicker">Kesiapan pelaksanaan</p>
              <h3 className="mt-1 text-xl font-semibold">Material proyek</h3>
            </div>
            <Link
              className={secondaryButton}
              href={`/boq/materials?projectId=${projectId}`}
            >
              Buka Material Proyek
            </Link>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <caption className="sr-only">
                Kebutuhan dan realisasi material proyek
              </caption>
              <thead className="border-y bg-slate-50 text-xs text-slate-600">
                <tr>
                  {[
                    'Material',
                    'Kebutuhan',
                    'Diterima proyek',
                    'Dari gudang',
                    'Terpasang',
                  ].map((label) => (
                    <th key={label} scope="col" className="p-3">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.materials.map((item) => (
                  <tr key={item.id} className="border-b align-top">
                    <td className="max-w-sm break-words p-3">
                      <strong>{item.description}</strong>
                      <p className="mt-1 font-mono text-xs text-slate-500">
                        {item.code || 'Tanpa kode'}
                      </p>
                    </td>
                    <td className="p-3 font-mono">
                      {qty(item.requiredQty)} {item.unit}
                    </td>
                    <td className="p-3 font-mono">{qty(item.receivedQty)}</td>
                    <td className="p-3 font-mono">
                      {qty(item.warehouseIssuedQty)}
                    </td>
                    <td className="p-3 font-mono">{qty(item.installedQty)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.materials.length && (
              <p className="py-6 text-center text-sm text-slate-500">
                Belum ada material aktif pada proyek ini.
              </p>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Jumlah dari gudang merupakan bagian dari material diterima proyek.
          </p>
        </section>
      )}
      {data.permissions.teamTargets && (
        <section className={`${panelClass} rounded-xl`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="section-kicker">Aktivitas harian</p>
              <h3 className="mt-1 text-xl font-semibold">
                Target tim pada proyek
              </h3>
            </div>
            <Link className={secondaryButton} href="/team-targets">
              Buka Target Tim
            </Link>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {data.dailyTargets.map((target) => (
              <article
                key={target.id}
                className="rounded-lg border border-slate-200 p-4"
              >
                <p className="text-xs font-semibold text-teal-800">
                  {date(target.scheduledDate)} ·{' '}
                  {statusLabels[target.status] ?? target.status}
                </p>
                <h4 className="mt-2 break-words text-sm font-semibold">
                  {target.title}
                </h4>
                <p className="mt-2 text-xs text-slate-500">
                  PIC {target.pic} · {qty(target.actualQty)} /{' '}
                  {qty(target.targetQty)} {target.unit}
                </p>
              </article>
            ))}
          </div>
          {!data.dailyTargets.length && (
            <p className="mt-5 text-sm text-slate-500">
              Belum ada target harian pada proyek ini. Gunakan “Jadikan target
              harian” pada kartu batch.
            </p>
          )}
          <p className="mt-4 text-xs leading-5 text-slate-500">
            Menampilkan maksimal 100 aktivitas terbaru. Pencapaian harian dan
            realisasi batch dicatat sesuai hasil pemeriksaan masing-masing.
          </p>
        </section>
      )}
    </div>
  );
}
