'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText, Trash2 } from 'lucide-react';
import { deleteCustomerPoDocument } from '@/app/actions/customer-po';
import { idleState } from '@/lib/operations/validation';
import { DocumentUpload } from './document-upload';
import { MutationFeedback } from './workspace-ui';

type PoDocument = { id: string; name: string; date: string };

function DeleteConfirmation({
  projectId,
  document,
  onCancel,
  onDeleted,
}: {
  projectId: string;
  document: PoDocument;
  onCancel: () => void;
  onDeleted: (id: string, message: string) => void;
}) {
  const [state, action, pending] = useActionState(
    async (_state: typeof idleState, form: FormData) => {
      const result = await deleteCustomerPoDocument(_state, form);
      if (result.status === 'success')
        onDeleted(
          document.id,
          result.message ?? 'Dokumen PO berhasil dihapus.',
        );
      return result;
    },
    idleState,
  );
  return (
    <form
      action={action}
      aria-label={`Konfirmasi hapus ${document.name}`}
      className="mt-3 rounded border border-red-200 bg-red-50 p-3"
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="documentId" value={document.id} />
      <input type="hidden" name="confirm" value="yes" />
      <p className="break-words text-sm font-medium text-red-900">
        Hapus dokumen “{document.name}” dari PO ini?
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
        >
          {pending ? 'Menghapus…' : 'Ya, hapus dokumen'}
        </button>
      </div>
      <MutationFeedback state={state} />
    </form>
  );
}

export function PoDocuments({
  projectId,
  documents,
  canManage,
}: {
  projectId: string;
  documents: PoDocument[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState('');
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (notice) feedback.current?.focus();
  }, [notice]);
  const visible = documents.filter((document) => !removedIds.has(document.id));
  function documentDeleted(id: string, message: string) {
    setRemovedIds((previous) => new Set([...previous, id]));
    setNotice(message);
    setConfirmingId(null);
    router.refresh();
  }
  return (
    <details className="mt-4 border-t border-slate-200 pt-4">
      <summary className="cursor-pointer text-sm font-semibold">
        Dokumen PO ({visible.length})
      </summary>
      {notice && (
        <p
          ref={feedback}
          tabIndex={-1}
          role="status"
          className="mt-3 rounded bg-teal-50 p-3 text-sm text-teal-900 focus-visible:outline-2 focus-visible:outline-teal-700"
        >
          {notice}
        </p>
      )}
      <ul className="mt-3 divide-y divide-slate-100">
        {visible.map((document) => (
          <li
            key={document.id}
            data-po-document-id={document.id}
            className="py-3 first:pt-0"
          >
            <div className="flex items-start justify-between gap-3">
              <a
                href={`/api/documents/${encodeURIComponent(document.id)}/download`}
                className="flex min-w-0 items-start gap-2 text-sm text-teal-800 underline"
              >
                <FileText
                  size={16}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                  {document.name}
                  <span className="mt-1 block text-xs text-slate-500 no-underline">
                    {document.date}
                  </span>
                </span>
              </a>
              {canManage && (
                <button
                  type="button"
                  aria-label={`Hapus dokumen ${document.name}`}
                  onClick={(event) => {
                    deleteTrigger.current = event.currentTarget;
                    setNotice('');
                    setConfirmingId(document.id);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Hapus
                </button>
              )}
            </div>
            {canManage && confirmingId === document.id && (
              <DeleteConfirmation
                projectId={projectId}
                document={document}
                onDeleted={documentDeleted}
                onCancel={() => {
                  setConfirmingId(null);
                  deleteTrigger.current?.focus();
                }}
              />
            )}
          </li>
        ))}
      </ul>
      {!visible.length && (
        <p className="mt-3 text-sm text-slate-500">Belum ada dokumen PO.</p>
      )}
      {canManage && (
        <DocumentUpload projectId={projectId} category="PURCHASE_ORDER" />
      )}
    </details>
  );
}
