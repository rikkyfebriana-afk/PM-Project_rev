'use client';

import { useState } from 'react';
import type { ProjectHubData } from '@/lib/project-hub/types';
import { DocumentUpload } from '@/components/modules/document-upload';
import {
  Field,
  inputClass,
  panelClass,
} from '@/components/modules/workspace-ui';
import { date, phaseLabels } from './presentation';

const categories: Record<string, string> = {
  BOQ: 'BoQ',
  PURCHASE_ORDER: 'PO Customer',
  PROGRESS_PHOTO: 'Foto progress',
  FAT: 'Laporan FAT',
  DELIVERY_ORDER: 'Delivery Order',
  BAST: 'BAST',
  CONTRACT: 'Kontrak',
  OTHER: 'Lainnya',
};
export function HubDocuments({ data }: { data: ProjectHubData }) {
  const [category, setCategory] = useState('PROGRESS_PHOTO');
  const [filter, setFilter] = useState('ALL');
  const rows = data.documents.filter(
    (row) => filter === 'ALL' || row.category === filter,
  );
  return (
    <section className={`${panelClass} rounded-xl`}>
      <div>
        <p className="section-kicker">Bukti dan referensi</p>
        <h3 className="mt-1 text-xl font-semibold">Dokumen proyek</h3>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Dokumen umum dan lampiran batch dikumpulkan dalam proyek yang sama.
          Hanya dokumen siap yang ditampilkan.
        </p>
      </div>
      <div className="mt-5 max-w-sm">
        <Field label="Filter kategori dokumen">
          <select
            className={inputClass}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="ALL">Semua kategori</option>
            {Object.entries(categories).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <ul className="mt-5 divide-y divide-slate-200">
        {rows.map((document) => {
          const operation = data.operations.find(
            (row) => row.id === document.milestoneId,
          );
          return (
            <li
              key={document.id}
              className="flex flex-wrap items-center justify-between gap-3 py-4"
            >
              <div className="min-w-0">
                <a
                  className="break-words text-sm font-semibold text-teal-800 underline"
                  href={`/api/documents/${encodeURIComponent(document.id)}/download`}
                >
                  {document.originalName}
                </a>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {categories[document.category] ?? document.category} ·{' '}
                  {date(document.createdAt)} ·{' '}
                  {(document.sizeBytes / 1024).toFixed(1)} KB
                  {operation
                    ? ` · ${phaseLabels[operation.phase]}: ${operation.title}`
                    : document.milestoneId
                      ? ' · Lampiran pekerjaan proyek'
                      : ' · Dokumen umum proyek'}
                </p>
              </div>
              <a
                className="shrink-0 rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-[#17364a]"
                href={`/api/documents/${encodeURIComponent(document.id)}/download`}
              >
                Buka dokumen
              </a>
            </li>
          );
        })}
      </ul>
      {!rows.length && (
        <p className="py-8 text-center text-sm text-slate-500">
          Belum ada dokumen sesuai kategori.
        </p>
      )}
      {data.canEdit && (
        <details className="mt-5 rounded-lg border border-slate-200 p-4">
          <summary className="cursor-pointer text-sm font-semibold">
            + Unggah dokumen umum proyek
          </summary>
          <div className="mt-4">
            <Field label="Kategori dokumen umum">
              <select
                className={inputClass}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                {Object.entries(categories).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <DocumentUpload
            key={category}
            projectId={data.project.id}
            category={category}
          />
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Bukti untuk menyelesaikan FAT, Delivery, atau BAST harus diunggah
            melalui kartu batch terkait agar terhubung ke pemeriksaannya.
          </p>
        </details>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Maksimal 200 dokumen terbaru ditampilkan.
      </p>
    </section>
  );
}
