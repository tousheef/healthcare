import React, { useRef, useState } from 'react';
import { Download, Eye, FileText, Trash2, Upload } from 'lucide-react';
import { createClaimDocumentRecord, deleteClaimDocumentRecord } from '../lib/claimsService';
import { deleteLocalFileBlob, getLocalFileBlob, saveLocalFileBlob } from '../lib/localFileStore';
import {
  DOCUMENT_UPLOAD_CATEGORIES,
  WORKFLOW_STAGES,
  type ClaimDocumentRecord,
} from '../types/claim';

interface ClaimDocumentsPanelProps {
  claimId: string;
  currentUserId: string;
  activeStage: number;
  documents: ClaimDocumentRecord[];
  isLocked: boolean;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ClaimDocumentsPanel({
  claimId,
  currentUserId,
  activeStage,
  documents,
  isLocked,
}: ClaimDocumentsPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [docCategory, setDocCategory] = useState(DOCUMENT_UPLOAD_CATEGORIES[0]);
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'STAGE' | 'ALL'>('ALL');

  const visibleDocs =
    filterMode === 'STAGE'
      ? documents.filter((d) => d.stage === activeStage)
      : documents;

  async function handleFilesSelected(files: FileList | null) {
    if (!files || files.length === 0 || isLocked) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const docId = await createClaimDocumentRecord(claimId, currentUserId, {
          stage: activeStage,
          docCategory,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size,
          notes,
        });
        await saveLocalFileBlob(docId, file);
      }
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setUploading(false);
    }
  }

  async function handleOpenOrDownload(docItem: ClaimDocumentRecord, downloadOnly: boolean) {
    setError(null);
    try {
      const blob = await getLocalFileBlob(docItem.id);
      if (!blob) {
        setError(
          `File "${docItem.fileName}" metadata is saved in Firestore, but its local file binary was uploaded on another browser/session.`,
        );
        return;
      }
      const url = URL.createObjectURL(blob);
      if (downloadOnly) {
        const a = document.createElement('a');
        a.href = url;
        a.download = docItem.fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 15000);
      }
    } catch {
      setError('Unable to open uploaded document.');
    }
  }

  async function handleDelete(docItem: ClaimDocumentRecord) {
    if (isLocked) return;
    setError(null);
    try {
      await deleteClaimDocumentRecord(claimId, docItem.id);
      await deleteLocalFileBlob(docItem.id).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete document.');
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Claim Document Uploads ({documents.length})
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload PDFs, scans, bills, CT/MRI/USG/ECHO reports, and query replies for this claim.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
              filterMode === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            All ({documents.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('STAGE')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
              filterMode === 'STAGE' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            This Stage ({documents.filter((d) => d.stage === activeStage).length})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 border border-red-200 bg-red-50 rounded-lg text-xs text-red-700">
          {error}
        </div>
      )}

      {!isLocked && (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Document Category
            </label>
            <select
              value={docCategory}
              onChange={(e) => setDocCategory(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {DOCUMENT_UPLOAD_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Remark / Reference Note
            </label>
            <input
              type="text"
              maxLength={300}
              placeholder="e.g. Signed discharge summary"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            />
          </div>
          <div className="sm:col-span-4">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
              onChange={(e) => void handleFilesSelected(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Uploading...' : 'Select & Upload File(s)'}
            </button>
          </div>
        </div>
      )}

      {visibleDocs.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No documents uploaded {filterMode === 'STAGE' ? 'for this stage ' : ''}yet.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {visibleDocs.map((docItem) => {
            const stageTitle =
              WORKFLOW_STAGES.find((s) => s.stage === docItem.stage)?.shortTitle ||
              `Stage ${docItem.stage}`;
            return (
              <div
                key={docItem.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <FileText className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {docItem.fileName}
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="font-medium text-slate-700">{docItem.docCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span>{stageTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatFileSize(docItem.fileSize)}
                      </span>
                      {docItem.notes && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{docItem.notes}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleOpenOrDownload(docItem, false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenOrDownload(docItem, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Download
                  </button>
                  {!isLocked && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(docItem)}
                      className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                      aria-label={`Remove ${docItem.fileName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
