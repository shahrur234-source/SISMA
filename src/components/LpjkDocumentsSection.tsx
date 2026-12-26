import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Hash,
  RefreshCw,
  Search,
  Trash2,
  Upload,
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

const MAX_LPJK_PDF_BYTES = 5 * 1024 * 1024; // 5 MB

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

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file PDF.'));
    reader.readAsDataURL(file);
  });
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
      {/* Document Info Bar */}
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
            <span className="font-mono tabular-nums text-slate-500">
              {formatFileSize(item.fileSize)}
            </span>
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

      {/* Rendered PDF Pages */}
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

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
  });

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

  const openUploadModal = () => {
    setSelectedFile(null);
    setUploadError('');
    setNotice(null);
    setFormData({
      title: '',
      activityTitle: activityOptions[0] || '',
      lpjkNumber: '',
      date: toLocalIsoDate(),
      notes: '',
    });
    setUploadOpen(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    setUploadError('');
    if (!file) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setUploadError('Hanya file berformat PDF (.pdf) yang diperbolehkan.');
      setSelectedFile(null);
      return;
    }
    if (file.size <= 0 || file.size > MAX_LPJK_PDF_BYTES) {
      setUploadError('Ukuran file PDF maksimal 5 MB.');
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    setFormData((prev) => ({
      ...prev,
      title:
        prev.title.trim() ||
        file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim(),
    }));
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!formData.title.trim() || !formData.activityTitle.trim()) {
      setUploadError('Judul dokumen LPJK dan nama kegiatan wajib diisi.');
      return;
    }
    if (!selectedFile) {
      setUploadError('Pilih file LPJK berformat PDF terlebih dahulu.');
      return;
    }

    setUploading(true);
    setUploadError('');
    try {
      const dataUrl = await readFileAsDataUrl(selectedFile);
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
          fileName: selectedFile.name,
          dataUrl,
          uploadedBy: defaultPicName || 'Bendahara Kegiatan',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        item?: LpjkDocumentRecord;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.item) {
        setUploadError(json.error || 'Gagal mengunggah dokumen LPJK.');
        return;
      }

      setItems((prev) => [json.item as LpjkDocumentRecord, ...prev]);
      setUploadOpen(false);
      setSelectedFile(null);
      setNotice({
        type: 'success',
        text: `Dokumen LPJK "${json.item.title}" berhasil diunggah.`,
      });
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat mengunggah PDF.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (item: LpjkDocumentRecord) => {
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
              Arsip Laporan Pertanggungjawaban Kegiatan berformat PDF · Review dan unduh kapan saja.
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
              onClick={openUploadModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload LPJK (PDF)</span>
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

      {/* List / Table */}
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
                ? 'Belum ada dokumen LPJK (PDF) yang diunggah.'
                : 'Tidak ada dokumen LPJK yang cocok dengan pencarian.'}
            </p>
            <p className="text-xs text-slate-400">
              {canEdit
                ? 'Unggah laporan pertanggungjawaban kegiatan dalam format PDF (maks. 5 MB).'
                : 'Dokumen LPJK yang diunggah Bendahara Kegiatan akan tampil di sini.'}
            </p>
            {canEdit && items.length === 0 && (
              <button
                type="button"
                onClick={openUploadModal}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload LPJK Pertama</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-sm overflow-hidden">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="p-3.5 sm:px-4 bg-white hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-sm bg-red-50 text-[#dd4b39] border border-red-200/80 flex items-center justify-center shrink-0 mt-0.5">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#222d32] break-words">
                        {item.title}
                      </h3>
                      <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide bg-red-50 text-[#dd4b39] border border-red-200 rounded-sm shrink-0">
                        PDF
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
                      <span className="font-mono tabular-nums">
                        {formatFileSize(item.fileSize)}
                      </span>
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
                  <button
                    type="button"
                    onClick={() => void handleDownload(item)}
                    disabled={downloadingId === item.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingId === item.id ? 'Mengunduh...' : 'Unduh'}</span>
                  </button>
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
            ))}
          </div>
        )}
      </div>

      {/* Upload LPJK PDF Modal */}
      {canEdit && (
        <Modal
          isOpen={uploadOpen}
          onClose={() => setUploadOpen(false)}
          title="Upload Dokumen LPJK (PDF)"
          maxWidthClass="max-w-lg"
        >
          <form onSubmit={(e) => void handleUploadSubmit(e)} className="space-y-3.5">
            {uploadError && (
              <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
                {uploadError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                File LPJK (Format PDF, Maks. 5 MB)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full px-4 py-4 border-2 border-dashed border-slate-300 hover:border-[#1277c9] bg-slate-50 hover:bg-sky-50/40 rounded-sm text-center transition-colors cursor-pointer"
              >
                {selectedFile ? (
                  <div className="space-y-1">
                    <FileText className="w-6 h-6 text-[#dd4b39] mx-auto" />
                    <p className="text-xs font-semibold text-slate-800 break-all">
                      {selectedFile.name}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {formatFileSize(selectedFile.size)} · Ketuk untuk ganti file
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <Upload className="w-6 h-6 text-[#1277c9] mx-auto" />
                    <p className="text-xs font-semibold text-[#0e62a8]">
                      Pilih File LPJK (PDF)
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Hanya menerima dokumen berformat .pdf (maksimal 5 MB)
                    </p>
                  </div>
                )}
              </button>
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
                onClick={() => setUploadOpen(false)}
                disabled={uploading}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? 'Mengunggah...' : 'Simpan & Upload PDF'}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Review PDF Modal */}
      <Modal
        isOpen={Boolean(reviewItem)}
        onClose={() => setReviewItem(null)}
        title="Review Dokumen LPJK (PDF)"
        maxWidthClass="max-w-3xl"
      >
        {reviewItem && (
          <LpjkPdfCanvasPreview
            item={reviewItem}
            adminSessionToken={adminSessionToken}
            onDownload={(target) => void handleDownload(target)}
            downloadingId={downloadingId}
          />
        )}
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
          message={`Apakah Anda yakin ingin menghapus file PDF LPJK "${deleteTarget?.title}"? Tindakan ini tidak dapat dibatalkan.`}
          confirmLabel={deleting ? 'Menghapus...' : 'Ya, Hapus'}
        />
      )}
    </section>
  );
};
