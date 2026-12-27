import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Hash,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { auth } from '../firebase';
import { LpjkDocumentRecord } from '../types/sisma';
import {
  ConfirmModal,
  formatIndonesianDate,
  Modal,
  toLocalIsoDate,
} from './SharedUI';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface LpjkDocumentsSectionProps {
  activityOptions: string[];
  canEdit: boolean;
  defaultPicName: string;
  adminSessionToken?: string | null;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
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

function detectGoogleDriveLink(raw: string): { isDrive: boolean; fileId: string | null } {
  if (!isSafeHttpsUrl(raw)) return { isDrive: false, fileId: null };
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== 'drive.google.com' && host !== 'docs.google.com') {
      return { isDrive: false, fileId: null };
    }
    const pathMatch = parsed.pathname.match(
      /\/(?:file|document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{10,})/
    );
    if (pathMatch?.[1]) return { isDrive: true, fileId: pathMatch[1] };
    const openId = parsed.searchParams.get('id')?.trim();
    if (openId && /^[A-Za-z0-9_-]{10,}$/.test(openId)) {
      return { isDrive: true, fileId: openId };
    }
    return { isDrive: true, fileId: null };
  } catch {
    return { isDrive: false, fileId: null };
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

const LpjkLinkPreview: React.FC<{ item: LpjkDocumentRecord }> = ({ item }) => {
  const safeExternalUrl = isSafeHttpsUrl(item.externalUrl) ? item.externalUrl! : '';
  const safeDownloadUrl = isSafeHttpsUrl(item.downloadUrl)
    ? item.downloadUrl!
    : safeExternalUrl;
  const safeEmbedUrl = isSafeHttpsUrl(item.embedUrl)
    ? item.embedUrl!
    : safeExternalUrl && !item.driveFileId
      ? safeExternalUrl
      : '';
  const isDrive = Boolean(item.driveFileId);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-sm">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-bold text-[#222d32] break-words">{item.title}</h3>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
            <span className="font-medium text-[#0e62a8]">{item.activityTitle}</span>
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
          </div>
          {item.notes && (
            <p className="text-xs text-slate-600 pt-1 leading-relaxed">{item.notes}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {safeExternalUrl && (
            <a
              href={safeExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka</span>
            </a>
          )}
          {safeDownloadUrl && (
            <a
              href={safeDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh PDF</span>
            </a>
          )}
        </div>
      </div>

      <div className="border border-slate-200 rounded-sm bg-slate-100/80 overflow-hidden">
        <div className="px-3.5 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
          <span className="font-medium truncate">
            {isDrive ? 'Pratinjau Google Drive' : item.fileName}
          </span>
          <span className="text-[11px] text-slate-500 shrink-0">
            {isDrive ? 'Google Drive' : 'Tautan HTTPS'}
          </span>
        </div>

        {safeEmbedUrl ? (
          <iframe
            src={safeEmbedUrl}
            title={`Pratinjau ${item.title}`}
            className="w-full h-[60dvh] bg-white border-0"
            sandbox="allow-scripts allow-same-origin allow-popups"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="p-8 text-center bg-white space-y-2">
            <Link2 className="w-7 h-7 text-[#1277c9] mx-auto" />
            <p className="text-xs font-medium text-slate-700">
              Dokumen tersimpan sebagai tautan eksternal.
            </p>
            <p className="text-[11px] text-slate-500">
              Klik tombol <strong>Buka</strong> atau <strong>Unduh PDF</strong> di atas untuk melihat file.
            </p>
          </div>
        )}
      </div>

      {isDrive && (
        <p className="text-[11px] text-slate-500">
          Jika pratinjau meminta izin akses, pastikan di Google Drive file sudah diatur ke{' '}
          <strong>Siapa saja yang memiliki link (Pelihat)</strong>.
        </p>
      )}
    </div>
  );
};

const LpjkPdfCanvasPreview: React.FC<{
  item: LpjkDocumentRecord;
  adminSessionToken?: string | null;
  onDownload: (item: LpjkDocumentRecord) => void;
  downloadingId: string | null;
}> = ({ item, adminSessionToken, onDownload, downloadingId }) => {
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
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-sm">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-bold text-[#222d32] break-words">{item.title}</h3>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
            <span className="font-medium text-[#0e62a8]">{item.activityTitle}</span>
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
            {item.fileSize > 0 && (
              <span className="font-mono tabular-nums text-slate-500">
                {formatFileSize(item.fileSize)}
              </span>
            )}
          </div>
          {item.notes && (
            <p className="text-xs text-slate-600 pt-1 leading-relaxed">{item.notes}</p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onDownload(item)}
          disabled={downloadingId === item.id}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-50 rounded-sm transition-colors shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{downloadingId === item.id ? 'Mengunduh...' : 'Unduh PDF'}</span>
        </button>
      </div>

      <div className="border border-slate-200 rounded-sm bg-slate-100/80 overflow-hidden">
        <div className="px-3.5 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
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
          <div className="p-3 sm:p-4 space-y-4 max-h-[60dvh] overflow-y-auto">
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
    </div>
  );
};

export const LpjkDocumentsSection: React.FC<LpjkDocumentsSectionProps> = ({
  activityOptions,
  canEdit,
  defaultPicName,
  adminSessionToken,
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

  const [formData, setFormData] = useState({
    title: '',
    activityTitle: activityOptions[0] || '',
    lpjkNumber: '',
    date: toLocalIsoDate(),
    notes: '',
    externalUrl: '',
  });

  const driveDetection = useMemo(
    () => detectGoogleDriveLink(formData.externalUrl),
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

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.activityTitle.toLowerCase().includes(q) ||
        (item.lpjkNumber || '').toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.uploadedBy.toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const openAddModal = () => {
    setFormError('');
    setNotice(null);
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

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!formData.title.trim() || !formData.activityTitle.trim()) {
      setFormError('Judul dokumen LPJK dan nama kegiatan wajib diisi.');
      return;
    }
    const cleanUrl = formData.externalUrl.trim();
    if (!cleanUrl || !isSafeHttpsUrl(cleanUrl)) {
      setFormError(
        'Masukkan tautan Google Drive atau URL PDF HTTPS yang valid (diawali https://).'
      );
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const bearer = await resolveBearerToken(adminSessionToken);
      const res = await fetch('/api/lpjk', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify({
          title: formData.title.trim(),
          activityTitle: formData.activityTitle.trim(),
          lpjkNumber: formData.lpjkNumber.trim(),
          date: formData.date || toLocalIsoDate(),
          notes: formData.notes.trim(),
          externalUrl: cleanUrl,
          uploadedBy: defaultPicName || 'Bendahara Kegiatan',
        }),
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

  return (
    <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
        <div className="flex items-start gap-2.5">
          <FileText className="w-5 h-5 text-[#0e62a8] shrink-0 mt-0.5" />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-[#222d32]">
                Dokumen LPJK (PDF)
              </h2>
              <span className="px-1.5 py-0.5 text-[11px] font-bold font-mono text-[#0e62a8] bg-sky-50 border border-sky-200 rounded-sm tabular-nums">
                {items.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Arsip Laporan Pertanggungjawaban Kegiatan via tautan Google Drive / PDF · Ukuran bebas &amp; tersimpan permanen di Firestore.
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
                ? 'Belum ada dokumen LPJK (PDF) yang ditambahkan.'
                : 'Tidak ada dokumen LPJK yang cocok dengan pencarian.'}
            </p>
            <p className="text-xs text-slate-400">
              {canEdit
                ? 'Unggah file PDF ke Google Drive (ukuran bebas, termasuk >5 MB), lalu simpan tautannya di sini.'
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
              const isDrive = Boolean(item.driveFileId);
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
                      className={`w-9 h-9 rounded-sm border flex items-center justify-center shrink-0 mt-0.5 ${
                        isDrive
                          ? 'bg-sky-50 text-[#0e62a8] border-sky-200/80'
                          : isLink
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200/80'
                            : 'bg-red-50 text-[#dd4b39] border-red-200/80'
                      }`}
                    >
                      {isLink ? (
                        <Link2 className="w-4 h-4" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#222d32] break-words">
                          {item.title}
                        </h3>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide border rounded-sm shrink-0 ${
                            isDrive
                              ? 'bg-sky-50 text-[#0e62a8] border-sky-200'
                              : isLink
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : 'bg-red-50 text-[#dd4b39] border-red-200'
                          }`}
                        >
                          {isDrive ? 'DRIVE' : isLink ? 'LINK' : 'PDF'}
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

      {/* Add LPJK Link Modal */}
      {canEdit && (
        <Modal
          isOpen={formOpen}
          onClose={() => setFormOpen(false)}
          title="Tambah Link Dokumen LPJK (PDF)"
          maxWidthClass="max-w-lg"
        >
          <form onSubmit={(e) => void handleSaveSubmit(e)} className="space-y-3.5">
            {formError && (
              <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
                {formError}
              </div>
            )}

            <div className="p-3 bg-sky-50/70 border border-sky-200/80 rounded-sm text-xs text-slate-700 leading-relaxed">
              Unggah file PDF ke <strong>Google Drive</strong> → klik <strong>Bagikan</strong> → ubah
              akses ke <strong>Siapa saja yang memiliki link</strong> → tempel tautannya di bawah.
              Mendukung ukuran file di atas 5 MB &amp; tersimpan permanen.
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Link Google Drive / URL PDF (HTTPS)
              </label>
              <input
                type="url"
                value={formData.externalUrl}
                onChange={(e) => {
                  setFormData({ ...formData, externalUrl: e.target.value });
                  if (formError) setFormError('');
                }}
                placeholder="https://drive.google.com/file/d/.../view"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
              {formData.externalUrl.trim() && driveDetection.isDrive && (
                <p className="mt-1 text-[11px] text-[#008d4c] flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {driveDetection.fileId
                      ? 'Link Google Drive valid terdeteksi (pratinjau & unduh otomatis aktif).'
                      : 'Tautan Google Drive terdeteksi. Pastikan memakai link file (/file/d/...).'}
                  </span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Judul Dokumen LPJK
              </label>
              <input
                type="text"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="Contoh: LPJK Maulid Akbar 2026"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
              <datalist id="lpjk-activity-options">
                {activityOptions.map((act) => (
                  <option key={act} value={act} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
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
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catatan / Keterangan (Opsional)
              </label>
              <textarea
                rows={2}
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Ringkasan realisasi dana atau catatan pengesahan LPJK..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Link LPJK'}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Review Modal */}
      <Modal
        isOpen={Boolean(reviewItem)}
        onClose={() => setReviewItem(null)}
        title="Review Dokumen LPJK (PDF)"
        maxWidthClass="max-w-3xl"
      >
        {reviewItem &&
          (isLinkDocument(reviewItem) ? (
            <LpjkLinkPreview item={reviewItem} />
          ) : (
            <LpjkPdfCanvasPreview
              item={reviewItem}
              adminSessionToken={adminSessionToken}
              onDownload={(target) => void handleDownload(target)}
              downloadingId={downloadingId}
            />
          ))}
      </Modal>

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
