import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Hash,
  Link2,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { auth } from '../firebase';
import { LpjkDocumentKind, LpjkDocumentRecord } from '../types/sisma';
import {
  ConfirmModal,
  formatIndonesianDate,
  toLocalIsoDate,
} from './SharedUI';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface LpjkDocumentsSectionProps {
  activityOptions: string[];
  canEdit: boolean;
  defaultPicName: string;
  adminSessionToken?: string | null;
  onReviewModeChange?: (reviewSubPageTitle: string | null) => void;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const MAX_LPJK_PDF_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB

async function validateAndReadLpjkPdfFile(
  file: File
): Promise<{ fileName: string; fileSize: number; dataUrl: string }> {
  const cleanName = (file.name || 'LPJK-Dokumen.pdf').trim();
  const isPdfType =
    file.type === 'application/pdf' || cleanName.toLowerCase().endsWith('.pdf');
  if (!isPdfType) {
    throw new Error('Hanya file berformat PDF (.pdf) yang diperbolehkan.');
  }
  if (file.size <= 0) {
    throw new Error('File PDF kosong atau rusak.');
  }
  if (file.size > MAX_LPJK_PDF_SIZE_BYTES) {
    throw new Error(
      'Ukuran file PDF maksimal 3 MB agar penyimpanan Google Sheets tetap cepat dan stabil.'
    );
  }
  const headText = await file.slice(0, 1024).text();
  if (!headText.includes('%PDF-')) {
    throw new Error('File yang dipilih bukan dokumen PDF yang valid.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file PDF.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file PDF dari perangkat.'));
    reader.readAsDataURL(file);
  });
  return {
    fileName: cleanName.slice(0, 140),
    fileSize: file.size,
    dataUrl,
  };
}

function isSafeHttpsUrl(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

interface DetectedGoogleDocLink {
  isGoogle: boolean;
  docKind: LpjkDocumentKind;
  fileId: string | null;
}

function detectGoogleDocumentLink(raw: string): DetectedGoogleDocLink {
  if (!isSafeHttpsUrl(raw)) {
    return { isGoogle: false, docKind: 'link', fileId: null };
  }
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== 'drive.google.com' && host !== 'docs.google.com') {
      return { isGoogle: false, docKind: 'link', fileId: null };
    }

    const sheetsMatch = parsed.pathname.match(
      /\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
    );
    if (sheetsMatch?.[1]) {
      return { isGoogle: true, docKind: 'sheets', fileId: sheetsMatch[1] };
    }

    const docsMatch = parsed.pathname.match(
      /\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
    );
    if (docsMatch?.[1]) {
      return { isGoogle: true, docKind: 'docs', fileId: docsMatch[1] };
    }

    const slidesMatch = parsed.pathname.match(
      /\/presentation\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
    );
    if (slidesMatch?.[1]) {
      return { isGoogle: true, docKind: 'slides', fileId: slidesMatch[1] };
    }

    const driveMatch = parsed.pathname.match(
      /\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/
    );
    if (driveMatch?.[1]) {
      return { isGoogle: true, docKind: 'drive', fileId: driveMatch[1] };
    }

    const openId = parsed.searchParams.get('id')?.trim();
    if (openId && /^[A-Za-z0-9_-]{10,}$/.test(openId)) {
      return { isGoogle: true, docKind: 'drive', fileId: openId };
    }

    return { isGoogle: true, docKind: 'drive', fileId: null };
  } catch {
    return { isGoogle: false, docKind: 'link', fileId: null };
  }
}

function resolveItemDocKind(item: LpjkDocumentRecord): LpjkDocumentKind {
  if (
    item.docKind === 'sheets' ||
    item.docKind === 'docs' ||
    item.docKind === 'slides' ||
    item.docKind === 'drive' ||
    item.docKind === 'link' ||
    item.docKind === 'pdf'
  ) {
    return item.docKind;
  }
  if (item.externalUrl && isSafeHttpsUrl(item.externalUrl)) {
    const detected = detectGoogleDocumentLink(item.externalUrl);
    if (detected.isGoogle && detected.fileId) {
      return detected.docKind;
    }
    return item.driveFileId ? 'drive' : 'link';
  }
  return 'pdf';
}

function getDocKindMeta(kind: LpjkDocumentKind): {
  badge: string;
  serviceLabel: string;
  previewLabel: string;
  openLabel: string;
  badgeClass: string;
  iconBoxClass: string;
} {
  switch (kind) {
    case 'sheets':
      return {
        badge: 'SHEETS',
        serviceLabel: 'Google Sheets',
        previewLabel: 'Pratinjau Google Sheets',
        openLabel: 'Buka Sheets',
        badgeClass: 'bg-emerald-50 text-[#008d4c] border-emerald-200',
        iconBoxClass: 'bg-emerald-50 text-[#008d4c] border-emerald-200/80',
      };
    case 'docs':
      return {
        badge: 'DOCS',
        serviceLabel: 'Google Dokumen',
        previewLabel: 'Pratinjau Google Dokumen',
        openLabel: 'Buka Dokumen',
        badgeClass: 'bg-blue-50 text-[#1277c9] border-blue-200',
        iconBoxClass: 'bg-blue-50 text-[#1277c9] border-blue-200/80',
      };
    case 'slides':
      return {
        badge: 'SLIDES',
        serviceLabel: 'Google Slides',
        previewLabel: 'Pratinjau Google Slides',
        openLabel: 'Buka Slides',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
        iconBoxClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
      };
    case 'drive':
      return {
        badge: 'DRIVE',
        serviceLabel: 'Google Drive',
        previewLabel: 'Pratinjau Google Drive',
        openLabel: 'Buka Drive',
        badgeClass: 'bg-sky-50 text-[#0e62a8] border-sky-200',
        iconBoxClass: 'bg-sky-50 text-[#0e62a8] border-sky-200/80',
      };
    case 'link':
      return {
        badge: 'LINK',
        serviceLabel: 'Tautan HTTPS',
        previewLabel: 'Pratinjau Tautan',
        openLabel: 'Buka',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        iconBoxClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
      };
    default:
      return {
        badge: 'PDF',
        serviceLabel: 'File PDF',
        previewLabel: 'Pratinjau PDF',
        openLabel: 'Buka',
        badgeClass: 'bg-red-50 text-[#dd4b39] border-red-200',
        iconBoxClass: 'bg-red-50 text-[#dd4b39] border-red-200/80',
      };
  }
}

function isLinkDocument(item: LpjkDocumentRecord): boolean {
  return Boolean(item.externalUrl && isSafeHttpsUrl(item.externalUrl));
}

async function resolveBearerToken(adminSessionToken?: string | null): Promise<string | null> {
  if (adminSessionToken && adminSessionToken.trim()) {
    return adminSessionToken.trim();
  }
  try {
    const user = auth.currentUser;
    if (user) {
      return await user.getIdToken();
    }
  } catch {
    // ignore token lookup error
  }
  return null;
}

const LpjkLinkPreview: React.FC<{
  item: LpjkDocumentRecord;
  onBack: () => void;
  canEdit?: boolean;
  onRequestDelete?: (item: LpjkDocumentRecord) => void;
}> = ({ item, onBack, canEdit, onRequestDelete }) => {
  const safeExternalUrl = isSafeHttpsUrl(item.externalUrl) ? item.externalUrl! : '';
  const safeDownloadUrl = isSafeHttpsUrl(item.downloadUrl)
    ? item.downloadUrl!
    : safeExternalUrl;
  const docKind = resolveItemDocKind(item);
  const kindMeta = getDocKindMeta(docKind);
  const isGoogleDoc =
    docKind === 'sheets' ||
    docKind === 'docs' ||
    docKind === 'slides' ||
    docKind === 'drive';
  const safeEmbedUrl = isSafeHttpsUrl(item.embedUrl)
    ? item.embedUrl!
    : safeExternalUrl && !isGoogleDoc
      ? safeExternalUrl
      : '';

  return (
    <section className="space-y-4 animate-sisma-slide-in">
      {/* Page Navigation & Action Bar */}
      <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali</span>
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide border rounded-sm shrink-0 ${kindMeta.badgeClass}`}
              >
                {kindMeta.badge}
              </span>
              <span className="text-xs font-medium text-[#0e62a8] truncate">
                {item.activityTitle}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-[#222d32] break-words mt-0.5">
              {item.title}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {safeExternalUrl && (
            <a
              href={safeExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{kindMeta.openLabel}</span>
            </a>
          )}
          {safeDownloadUrl && (
            <a
              href={safeDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh PDF</span>
            </a>
          )}
          {canEdit && onRequestDelete && (
            <button
              type="button"
              onClick={() => onRequestDelete(item)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
          )}
        </div>
      </div>

      {/* Document Info Strip */}
      <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
          {item.lpjkNumber && (
            <span className="inline-flex items-center gap-1 font-mono">
              <Hash className="w-3.5 h-3.5 text-slate-400" />
              {item.lpjkNumber}
            </span>
          )}
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            {formatIndonesianDate(item.date)}
          </span>
          <span className="inline-flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5 text-slate-400" />
            {item.uploadedBy}
          </span>
        </div>
        {item.notes && (
          <p className="text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-2">
            {item.notes}
          </p>
        )}
        {isGoogleDoc && (
          <p className="text-[11px] text-slate-600 bg-sky-50/80 border border-sky-200/80 rounded-sm px-3 py-2">
            Jika pratinjau meminta izin akses atau terblokir pengaturan cookie browser, pastikan file{' '}
            {kindMeta.serviceLabel} sudah diatur ke{' '}
            <strong>Siapa saja yang memiliki link (Pelihat)</strong> atau klik tombol{' '}
            <strong>{kindMeta.openLabel}</strong> di atas untuk membukanya secara penuh.
          </p>
        )}
      </div>

      {/* Full-Page Embedded Frame */}
      <div className="border border-slate-200 rounded-sm bg-white shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
          <span className="font-semibold truncate">
            {isGoogleDoc ? kindMeta.previewLabel : item.fileName}
          </span>
          <span className="text-[11px] text-slate-500 shrink-0">
            {kindMeta.serviceLabel}
          </span>
        </div>

        {safeEmbedUrl ? (
          isGoogleDoc ? (
            <iframe
              src={safeEmbedUrl}
              title={`Pratinjau ${item.title}`}
              className="w-full h-[72dvh] min-h-[460px] bg-white border-0"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="storage-access; clipboard-read; clipboard-write"
            />
          ) : (
            <iframe
              src={safeEmbedUrl}
              title={`Pratinjau ${item.title}`}
              className="w-full h-[72dvh] min-h-[460px] bg-white border-0"
              sandbox="allow-scripts allow-same-origin allow-popups"
              referrerPolicy="no-referrer"
            />
          )
        ) : (
          <div className="p-10 text-center bg-white space-y-2">
            <Link2 className="w-8 h-8 text-[#1277c9] mx-auto" />
            <p className="text-xs font-medium text-slate-700">
              Dokumen tersimpan sebagai tautan eksternal.
            </p>
            <p className="text-[11px] text-slate-500">
              Klik tombol <strong>{kindMeta.openLabel}</strong> atau <strong>Unduh PDF</strong> di atas untuk melihat file.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

const LpjkPdfCanvasPreview: React.FC<{
  item: LpjkDocumentRecord;
  adminSessionToken?: string | null;
  onDownload: (item: LpjkDocumentRecord) => void;
  downloadingId: string | null;
  onBack: () => void;
  canEdit?: boolean;
  onRequestDelete?: (item: LpjkDocumentRecord) => void;
}> = ({
  item,
  adminSessionToken,
  onDownload,
  downloadingId,
  onBack,
  canEdit,
  onRequestDelete,
}) => {
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    setPageImages([]);

    const loadAndRender = async () => {
      try {
        const bearer = await resolveBearerToken(adminSessionToken);
        const res = await fetch(`/api/lpjk/${encodeURIComponent(item.id)}/file`, {
          credentials: 'include',
          cache: 'no-store',
          headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
        });
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? 'File PDF LPJK tidak ditemukan di server.'
              : 'Gagal memuat dokumen PDF untuk pratinjau.'
          );
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length === 0) {
          throw new Error('File PDF kosong.');
        }

        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        const pdfDoc = await loadingTask.promise;
        const rendered: string[] = [];

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const targetWidth = Math.min(1300, Math.max(760, baseViewport.width * 1.9));
          const scale = targetWidth / baseViewport.width;
          const viewport = page.getViewport({ scale });

          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          rendered.push(canvas.toDataURL('image/png'));
        }

        if (!cancelled) {
          setPageImages(rendered);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Dokumen PDF tidak dapat ditampilkan pada pratinjau perangkat ini.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadAndRender();
    return () => {
      cancelled = true;
    };
  }, [item.id, adminSessionToken]);

  return (
    <section className="space-y-4 animate-sisma-slide-in">
      <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali</span>
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide border rounded-sm shrink-0 bg-red-50 text-[#dd4b39] border-red-200">
                PDF
              </span>
              <span className="text-xs font-medium text-[#0e62a8] truncate">
                {item.activityTitle}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-[#222d32] break-words mt-0.5">
              {item.title}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onDownload(item)}
            disabled={downloadingId === item.id}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloadingId === item.id ? 'Mengunduh...' : 'Unduh PDF'}</span>
          </button>
          {canEdit && onRequestDelete && (
            <button
              type="button"
              onClick={() => onRequestDelete(item)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
          {item.lpjkNumber && (
            <span className="inline-flex items-center gap-1 font-mono">
              <Hash className="w-3.5 h-3.5 text-slate-400" />
              {item.lpjkNumber}
            </span>
          )}
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            {formatIndonesianDate(item.date)}
          </span>
          {item.fileSize > 0 && (
            <span className="font-mono tabular-nums text-slate-500">
              {formatFileSize(item.fileSize)}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5 text-slate-400" />
            {item.uploadedBy}
          </span>
        </div>
        {item.notes && (
          <p className="text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-2">
            {item.notes}
          </p>
        )}
      </div>

      <div className="border border-slate-200 rounded-sm bg-slate-100/80 overflow-hidden shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
          <span className="font-medium truncate">{item.fileName}</span>
          {pageImages.length > 0 && (
            <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
              {pageImages.length} halaman
            </span>
          )}
        </div>

        {loading ? (
          <div className="p-10 text-center space-y-2 bg-white">
            <RefreshCw className="w-6 h-6 text-[#1277c9] animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Menyiapkan pratinjau dokumen LPJK (PDF)...</p>
          </div>
        ) : errorMsg ? (
          <div className="p-8 text-center bg-white space-y-2">
            <AlertTriangle className="w-7 h-7 text-[#f39c12] mx-auto" />
            <p className="text-xs font-medium text-slate-700">{errorMsg}</p>
            <p className="text-[11px] text-slate-500">
              Silakan gunakan tombol Unduh PDF untuk membuka dokumen secara langsung.
            </p>
          </div>
        ) : (
          <div className="p-3 sm:p-4 space-y-4">
            {pageImages.map((imgUrl, idx) => (
              <div key={idx} className="flex flex-col items-center">
                <img
                  src={imgUrl}
                  alt={`${item.title} - Halaman ${idx + 1}`}
                  className="max-w-full rounded-sm border border-slate-200 shadow-xs bg-white"
                />
                {pageImages.length > 1 && (
                  <span className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                    Halaman {idx + 1} dari {pageImages.length}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export const LpjkDocumentsSection: React.FC<LpjkDocumentsSectionProps> = ({
  activityOptions,
  canEdit,
  defaultPicName,
  adminSessionToken,
  onReviewModeChange,
}) => {
  const [items, setItems] = useState<LpjkDocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [reviewItem, setReviewItem] = useState<LpjkDocumentRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LpjkDocumentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [sourceMode, setSourceMode] = useState<'link' | 'file'>('link');
  const [selectedPdf, setSelectedPdf] = useState<{
    fileName: string;
    fileSize: number;
    dataUrl: string;
  } | null>(null);
  const [readingPdf, setReadingPdf] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    activityTitle: activityOptions[0] || '',
    lpjkNumber: '',
    date: toLocalIsoDate(),
    notes: '',
    externalUrl: '',
  });

  const googleDetection = useMemo(
    () => detectGoogleDocumentLink(formData.externalUrl),
    [formData.externalUrl]
  );

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const bearer = await resolveBearerToken(adminSessionToken);
      const res = await fetch('/api/lpjk', {
        credentials: 'include',
        cache: 'no-store',
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Gagal memuat daftar dokumen LPJK.');
      }
      const json = (await res.json()) as { items?: LpjkDocumentRecord[] };
      setItems(Array.isArray(json.items) ? json.items : []);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat daftar dokumen LPJK.'
      );
    } finally {
      setLoading(false);
    }
  }, [adminSessionToken]);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    if (!reviewItem && !(canEdit && formOpen)) {
      onReviewModeChange?.(null);
      return;
    }
    if (reviewItem) {
      const kindMeta = getDocKindMeta(resolveItemDocKind(reviewItem));
      onReviewModeChange?.(kindMeta.previewLabel);
    } else {
      onReviewModeChange?.('Tambah Link Dokumen LPJK');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      if (reviewItem) {
        setReviewItem(null);
      } else {
        setFormOpen(false);
      }
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [reviewItem, canEdit, formOpen, onReviewModeChange]);

  useEffect(() => {
    return () => {
      onReviewModeChange?.(null);
    };
  }, [onReviewModeChange]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const kindMeta = getDocKindMeta(resolveItemDocKind(item));
      return (
        item.title.toLowerCase().includes(q) ||
        item.activityTitle.toLowerCase().includes(q) ||
        (item.lpjkNumber || '').toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.uploadedBy.toLowerCase().includes(q) ||
        kindMeta.serviceLabel.toLowerCase().includes(q) ||
        kindMeta.badge.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery]);

  const openAddModal = () => {
    setFormError('');
    setNotice(null);
    setSourceMode('link');
    setSelectedPdf(null);
    setReadingPdf(false);
    setFormData({
      title: '',
      activityTitle: activityOptions[0] || '',
      lpjkNumber: '',
      date: toLocalIsoDate(),
      notes: '',
      externalUrl: '',
    });
    setFormOpen(true);
  };

  const handlePdfFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError('');
    setReadingPdf(true);
    try {
      const parsed = await validateAndReadLpjkPdfFile(file);
      setSelectedPdf(parsed);
      setFormData((prev) => ({
        ...prev,
        title: prev.title.trim()
          ? prev.title
          : parsed.fileName.replace(/\.pdf$/i, '').slice(0, 140),
      }));
    } catch (err: unknown) {
      setSelectedPdf(null);
      setFormError(
        err instanceof Error ? err.message : 'File PDF tidak dapat diproses.'
      );
    } finally {
      setReadingPdf(false);
    }
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || readingPdf) return;
    if (!formData.title.trim() || !formData.activityTitle.trim()) {
      setFormError('Judul dokumen LPJK dan nama kegiatan wajib diisi.');
      return;
    }

    const cleanUrl = formData.externalUrl.trim();
    if (sourceMode === 'link') {
      if (!cleanUrl || !isSafeHttpsUrl(cleanUrl)) {
        setFormError(
          'Masukkan tautan Google Sheets, Google Dokumen, Google Drive, atau URL PDF HTTPS yang valid (diawali https://).'
        );
        return;
      }
    } else if (!selectedPdf?.dataUrl) {
      setFormError('Pilih file PDF LPJK terlebih dahulu (maksimal 3 MB).');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const bearer = await resolveBearerToken(adminSessionToken);
      const payload =
        sourceMode === 'file' && selectedPdf
          ? {
              title: formData.title.trim(),
              activityTitle: formData.activityTitle.trim(),
              lpjkNumber: formData.lpjkNumber.trim(),
              date: formData.date || toLocalIsoDate(),
              notes: formData.notes.trim(),
              sourceType: 'file',
              docKind: 'pdf',
              fileName: selectedPdf.fileName,
              mimeType: 'application/pdf',
              fileSize: selectedPdf.fileSize,
              dataUrl: selectedPdf.dataUrl,
              uploadedBy: defaultPicName || 'Bendahara Kegiatan',
            }
          : {
              title: formData.title.trim(),
              activityTitle: formData.activityTitle.trim(),
              lpjkNumber: formData.lpjkNumber.trim(),
              date: formData.date || toLocalIsoDate(),
              notes: formData.notes.trim(),
              sourceType: 'link',
              externalUrl: cleanUrl,
              uploadedBy: defaultPicName || 'Bendahara Kegiatan',
            };

      const res = await fetch('/api/lpjk', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        item?: LpjkDocumentRecord;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.item) {
        setFormError(json.error || 'Gagal menyimpan dokumen LPJK.');
        return;
      }

      setItems((prev) => [json.item as LpjkDocumentRecord, ...prev]);
      setFormOpen(false);
      setSelectedPdf(null);
      setNotice({
        type: 'success',
        text: `Dokumen LPJK "${json.item.title}" berhasil disimpan.`,
      });
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan dokumen LPJK.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (item: LpjkDocumentRecord) => {
    if (isLinkDocument(item)) return;
    setDownloadingId(item.id);
    setNotice(null);
    try {
      const bearer = await resolveBearerToken(adminSessionToken);
      const res = await fetch(
        `/api/lpjk/${encodeURIComponent(item.id)}/file?download=1`,
        {
          credentials: 'include',
          cache: 'no-store',
          headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
        }
      );
      if (!res.ok) {
        throw new Error('Gagal mengunduh file PDF LPJK.');
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = item.fileName || `${item.title}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Gagal mengunduh dokumen LPJK (PDF).',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || !canEdit) return;
    setDeleting(true);
    setNotice(null);
    try {
      const bearer = await resolveBearerToken(adminSessionToken);
      const res = await fetch(`/api/lpjk/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setNotice({
          type: 'error',
          text: json.error || 'Gagal menghapus dokumen LPJK.',
        });
        return;
      }
      const removedTitle = deleteTarget.title;
      setItems((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      if (reviewItem?.id === deleteTarget.id) {
        setReviewItem(null);
      }
      setNotice({
        type: 'success',
        text: `Dokumen LPJK "${removedTitle}" telah dihapus.`,
      });
    } catch {
      setNotice({
        type: 'error',
        text: 'Terjadi kesalahan saat menghapus dokumen LPJK.',
      });
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  if (reviewItem) {
    return (
      <div data-sisma-subpage="true">
        {isLinkDocument(reviewItem) ? (
          <LpjkLinkPreview
            item={reviewItem}
            onBack={() => setReviewItem(null)}
            canEdit={canEdit}
            onRequestDelete={(target) => setDeleteTarget(target)}
          />
        ) : (
          <LpjkPdfCanvasPreview
            item={reviewItem}
            adminSessionToken={adminSessionToken}
            onDownload={(target) => void handleDownload(target)}
            downloadingId={downloadingId}
            onBack={() => setReviewItem(null)}
            canEdit={canEdit}
            onRequestDelete={(target) => setDeleteTarget(target)}
          />
        )}

        {canEdit && (
          <ConfirmModal
            isOpen={Boolean(deleteTarget)}
            onClose={() => {
              if (!deleting) setDeleteTarget(null);
            }}
            onConfirm={() => {
              void handleDeleteConfirm();
            }}
            title="Hapus Dokumen LPJK"
            message={`Apakah Anda yakin ingin menghapus dokumen LPJK "${deleteTarget?.title}"? Tindakan ini tidak dapat dibatalkan.`}
            confirmLabel={deleting ? 'Menghapus...' : 'Ya, Hapus'}
          />
        )}
      </div>
    );
  }

  if (canEdit && formOpen) {
    return (
      <section data-sisma-subpage="true" className="max-w-3xl mx-auto space-y-4 animate-sisma-slide-in">
        <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (!saving) setFormOpen(false);
            }}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-sm transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali</span>
          </button>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#0e62a8] truncate">
              Dokumen LPJK
            </p>
            <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
              Tambah Link Dokumen LPJK
            </h2>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSaveSubmit(e)}
          className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 sm:p-6 space-y-4"
        >
          {formError && (
            <div className="p-3 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Sumber Dokumen LPJK
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSourceMode('link');
                  if (formError) setFormError('');
                }}
                disabled={saving}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-sm transition-colors cursor-pointer ${
                  sourceMode === 'link'
                    ? 'bg-[#1277c9] text-white border-[#1277c9]'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Link Google / URL</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('file');
                  if (formError) setFormError('');
                }}
                disabled={saving}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-sm transition-colors cursor-pointer ${
                  sourceMode === 'file'
                    ? 'bg-[#1277c9] text-white border-[#1277c9]'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload File PDF</span>
              </button>
            </div>
          </div>

          {sourceMode === 'link' ? (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Link Google Sheets / Google Dokumen / Google Drive (HTTPS)
              </label>
              <input
                type="url"
                value={formData.externalUrl}
                onChange={(e) => {
                  setFormData({ ...formData, externalUrl: e.target.value });
                  if (formError) setFormError('');
                }}
                placeholder="https://docs.google.com/spreadsheets/d/... atau .../document/d/..."
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
              {formData.externalUrl.trim() && googleDetection.isGoogle && (
                <p className="mt-1 text-[11px] text-[#008d4c] flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {googleDetection.fileId
                      ? `Link ${getDocKindMeta(googleDetection.docKind).serviceLabel} valid terdeteksi (pratinjau & ekspor PDF otomatis aktif).`
                      : 'Tautan Google terdeteksi. Pastikan memakai link dokumen (/spreadsheets/d/..., /document/d/..., atau /file/d/...).'}
                  </span>
                </p>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Upload File Dokumen LPJK (PDF)
              </label>
              {selectedPdf ? (
                <div className="p-3 border border-emerald-200 bg-emerald-50/70 rounded-sm flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-sm bg-red-50 text-[#dd4b39] border border-red-200 flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#222d32] truncate">
                        {selectedPdf.fileName}
                      </p>
                      <p className="text-[11px] text-[#008d4c] font-mono tabular-nums">
                        PDF siap disimpan · {formatFileSize(selectedPdf.fileSize)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPdf(null)}
                    disabled={saving}
                    title="Hapus file PDF terpilih"
                    aria-label="Hapus file PDF terpilih"
                    className="p-1.5 text-slate-500 hover:text-[#dd4b39] hover:bg-white rounded-sm border border-transparent hover:border-slate-200 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="block border border-dashed border-slate-300 hover:border-[#1277c9] bg-slate-50/70 hover:bg-sky-50/40 rounded-sm p-5 text-center transition-colors cursor-pointer">
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => void handlePdfFileChange(e)}
                    disabled={saving || readingPdf}
                    className="sr-only"
                  />
                  <Upload className="w-6 h-6 text-[#1277c9] mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-slate-700">
                    {readingPdf
                      ? 'Membaca file PDF...'
                      : 'Klik untuk memilih file PDF LPJK dari perangkat'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Format PDF (.pdf) · Maksimal 3 MB
                  </p>
                </label>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Judul Dokumen LPJK
            </label>
            <input
              type="text"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="Contoh: LPJK Maulid Akbar 2026"
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Kegiatan / Program
            </label>
            <input
              type="text"
              list="lpjk-activity-options"
              value={formData.activityTitle}
              onChange={(e) =>
                setFormData({ ...formData, activityTitle: e.target.value })
              }
              placeholder="Contoh: Maulid Akbar / Rutinan Malam Jumat"
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              required
            />
            <datalist id="lpjk-activity-options">
              {activityOptions.map((act) => (
                <option key={act} value={act} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nomor LPJK (Opsional)
              </label>
              <input
                type="text"
                value={formData.lpjkNumber}
                onChange={(e) =>
                  setFormData({ ...formData, lpjkNumber: e.target.value })
                }
                placeholder="001/LPJK-HF/XII/2026"
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal LPJK
              </label>
              <input
                type="date"
                value={formData.date}
                onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Catatan / Keterangan (Opsional)
            </label>
            <textarea
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Ringkasan realisasi dana atau catatan pengesahan LPJK..."
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              disabled={saving}
              className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || readingPdf}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
            >
              {sourceMode === 'file' ? (
                <Upload className="w-3.5 h-3.5" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              <span>
                {saving
                  ? 'Menyimpan...'
                  : sourceMode === 'file'
                    ? 'Simpan File PDF'
                    : 'Simpan Link Dokumen'}
              </span>
            </button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
        <div className="flex items-start gap-2.5">
          <FileText className="w-5 h-5 text-[#0e62a8] shrink-0 mt-0.5" />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-[#222d32]">
                Dokumen LPJK &amp; Arsip Kegiatan
              </h2>
              <span className="px-1.5 py-0.5 text-[11px] font-bold font-mono text-[#0e62a8] bg-sky-50 border border-sky-200 rounded-sm tabular-nums">
                {items.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Tautan Google Sheets, Google Dokumen, Google Drive, &amp; Upload PDF LPJK.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari LPJK atau kegiatan..."
              aria-label="Cari dokumen LPJK"
              className="w-40 sm:w-52 px-3 py-1.5 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
              <Search className="w-3.5 h-3.5" />
            </span>
          </div>

          <button
            type="button"
            onClick={() => void fetchItems()}
            title="Muat ulang daftar LPJK"
            aria-label="Muat ulang daftar LPJK"
            className="p-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Link LPJK</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          className={`mx-4 mt-3 px-3.5 py-2.5 text-xs rounded-sm border flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
              : 'bg-red-50 text-[#dd4b39] border-red-200'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span className="flex-1">{notice.text}</span>
        </div>
      )}

      {/* List */}
      <div className="p-4">
        {loading && items.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <RefreshCw className="w-5 h-5 text-[#1277c9] animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Memuat dokumen LPJK...</p>
          </div>
        ) : loadError ? (
          <div className="py-8 text-center space-y-2">
            <AlertTriangle className="w-6 h-6 text-[#dd4b39] mx-auto" />
            <p className="text-xs text-slate-700 font-medium">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchItems()}
              className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-200 rounded-sm bg-slate-50/50 space-y-2">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-600">
              {items.length === 0
                ? 'Belum ada tautan dokumen LPJK yang ditambahkan.'
                : 'Tidak ada dokumen LPJK yang cocok dengan pencarian.'}
            </p>
            <p className="text-xs text-slate-400">
              {canEdit
                ? 'Simpan tautan Google Sheets/Dokumen/Drive atau upload langsung file PDF LPJK agar dapat dipantau oleh pengurus.'
                : 'Dokumen LPJK yang ditambahkan Bendahara Kegiatan akan tampil di sini.'}
            </p>
            {canEdit && items.length === 0 && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah LPJK Pertama</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-sm overflow-hidden">
            {filteredItems.map((item) => {
              const isLink = isLinkDocument(item);
              const docKind = resolveItemDocKind(item);
              const kindMeta = getDocKindMeta(docKind);
              const safeDownloadUrl = isSafeHttpsUrl(item.downloadUrl)
                ? item.downloadUrl!
                : isSafeHttpsUrl(item.externalUrl)
                  ? item.externalUrl!
                  : '';

              return (
                <div
                  key={item.id}
                  className="p-3.5 sm:px-4 bg-white hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-sm border flex items-center justify-center shrink-0 mt-0.5 ${kindMeta.iconBoxClass}`}
                    >
                      {docKind === 'sheets' ? (
                        <FileSpreadsheet className="w-4 h-4" />
                      ) : docKind === 'slides' ? (
                        <Presentation className="w-4 h-4" />
                      ) : docKind === 'docs' || docKind === 'pdf' ? (
                        <FileText className="w-4 h-4" />
                      ) : (
                        <Link2 className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#222d32] break-words">
                          {item.title}
                        </h3>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide border rounded-sm shrink-0 ${kindMeta.badgeClass}`}
                        >
                          {kindMeta.badge}
                        </span>
                      </div>
                      <p className="text-xs text-[#0e62a8] font-medium mt-0.5 truncate">
                        {item.activityTitle}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        {item.lpjkNumber && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Hash className="w-3 h-3" />
                            {item.lpjkNumber}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Calendar className="w-3 h-3" />
                          {formatIndonesianDate(item.date)}
                        </span>
                        {!isLink && item.fileSize > 0 && (
                          <span className="font-mono tabular-nums">
                            {formatFileSize(item.fileSize)}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="w-3 h-3" />
                          {item.uploadedBy}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions: Review, Unduh, Hapus */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 pl-12 sm:pl-0">
                    <button
                      type="button"
                      onClick={() => setReviewItem(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Review</span>
                    </button>
                    {isLink && safeDownloadUrl ? (
                      <a
                        href={safeDownloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleDownload(item)}
                        disabled={downloadingId === item.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingId === item.id ? 'Mengunduh...' : 'Unduh'}</span>
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        title="Hapus dokumen LPJK"
                        aria-label={`Hapus ${item.title}`}
                        className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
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

      {/* Delete Confirmation Modal */}
      {canEdit && (
        <ConfirmModal
          isOpen={Boolean(deleteTarget)}
          onClose={() => {
            if (!deleting) setDeleteTarget(null);
          }}
          onConfirm={() => {
            void handleDeleteConfirm();
          }}
          title="Hapus Dokumen LPJK"
          message={`Apakah Anda yakin ingin menghapus dokumen LPJK "${deleteTarget?.title}"? Tindakan ini tidak dapat dibatalkan.`}
          confirmLabel={deleting ? 'Menghapus...' : 'Ya, Hapus'}
        />
      )}
    </section>
  );
};
