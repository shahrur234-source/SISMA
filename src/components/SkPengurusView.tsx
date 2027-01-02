import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ClipboardList,
  Crown,
  Eye,
  FileCheck2,
  FileText,
  Hash,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { auth } from '../firebase';
import {
  SkKepengurusanRecord,
  SkLegalitasCategory,
  SkLegalitasMap,
} from '../types/sisma';
import {
  deleteSkPengurusFromFirestore,
  fetchBeritaAcaraFile,
  saveSkPengurusToFirestore,
} from '../utils/firestoreSync';
import { prepareSkUploadPayload } from './SettingsView';
import { SismaMenuIcon, SismaMenuIconId } from './SismaMenuIcons';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type SkLegalitasCategoryId =
  | 'sk_kepala_majlis'
  | 'sk_kepengurusan'
  | 'legalitas_organisasi'
  | 'sk_kepanitiaan'
  | 'berita_acara';

interface CategoryConfig {
  id: SkLegalitasCategoryId;
  menuIconId: SismaMenuIconId;
  title: string;
  shortDesc: string;
  emptyTitle: string;
  emptyDescription: string;
  icon: React.ComponentType<{ className?: string }>;
  cardHoverClass: string;
  headerGradientClass: string;
  accentTextClass: string;
}

const SK_LEGALITAS_CATEGORIES: CategoryConfig[] = [
  {
    id: 'sk_kepala_majlis',
    menuIconId: 'sk-kepala-majlis',
    title: 'SK Kepala Majlis',
    shortDesc: 'Penetapan Kepala Majlis',
    emptyTitle: 'SK Kepala Majlis Belum Diunggah',
    emptyDescription:
      'Administrator majlis belum mengunggah file Surat Keputusan (SK) Kepala Majlis. Dokumen yang telah diunggah akan otomatis tampil di halaman ini.',
    icon: Crown,
    cardHoverClass: 'hover:border-amber-300 hover:bg-amber-50/30',
    headerGradientClass: 'from-amber-500 to-amber-600',
    accentTextClass: 'text-amber-600',
  },
  {
    id: 'sk_kepengurusan',
    menuIconId: 'sk-kepengurusan',
    title: 'SK Kepengurusan',
    shortDesc: 'Struktur & Masa Bakti',
    emptyTitle: 'SK Kepengurusan Belum Diunggah',
    emptyDescription:
      'Administrator majlis belum mengunggah file Surat Keputusan (SK) kepengurusan terbaru. Setelah diunggah di menu Akun Administrator, dokumen akan langsung tampil di halaman ini.',
    icon: ScrollText,
    cardHoverClass: 'hover:border-[#1277c9]/50 hover:bg-sky-50/30',
    headerGradientClass: 'from-[#1277c9] to-[#0e62a8]',
    accentTextClass: 'text-[#1277c9]',
  },
  {
    id: 'legalitas_organisasi',
    menuIconId: 'legalitas-organisasi',
    title: 'Legalitas Organisasi',
    shortDesc: 'Akta & Izin Resmi',
    emptyTitle: 'Dokumen Legalitas Belum Diunggah',
    emptyDescription:
      'Administrator majlis belum mengunggah dokumen legalitas organisasi (seperti akta, surat keterangan, atau izin resmi). Dokumen yang telah diunggah akan otomatis tampil di halaman ini.',
    icon: ShieldCheck,
    cardHoverClass: 'hover:border-emerald-300 hover:bg-emerald-50/30',
    headerGradientClass: 'from-emerald-600 to-emerald-700',
    accentTextClass: 'text-emerald-600',
  },
  {
    id: 'sk_kepanitiaan',
    menuIconId: 'sk-kepanitiaan',
    title: 'SK Kepanitiaan',
    shortDesc: 'Panitia Kegiatan Majlis',
    emptyTitle: 'SK Kepanitiaan Belum Diunggah',
    emptyDescription:
      'Administrator majlis belum mengunggah file Surat Keputusan (SK) kepanitiaan kegiatan. Dokumen yang telah diunggah akan otomatis tampil di halaman ini.',
    icon: ClipboardList,
    cardHoverClass: 'hover:border-sky-300 hover:bg-sky-50/30',
    headerGradientClass: 'from-sky-600 to-blue-700',
    accentTextClass: 'text-sky-600',
  },
  {
    id: 'berita_acara',
    menuIconId: 'berita-acara',
    title: 'Berita Acara',
    shortDesc: 'Laporan & Dokumentasi',
    emptyTitle: 'Belum Ada Laporan Berita Acara',
    emptyDescription:
      'Administrator majlis belum mengunggah laporan Berita Acara. Setiap laporan (PDF atau gambar) yang diunggah akan langsung tampil dalam tabel dengan tombol aksi Preview dan Hapus.',
    icon: FileCheck2,
    cardHoverClass: 'hover:border-rose-300 hover:bg-rose-50/30',
    headerGradientClass: 'from-rose-600 to-rose-700',
    accentTextClass: 'text-rose-600',
  },
];

interface SkPengurusViewProps {
  sk: SkKepengurusanRecord | null;
  skDocuments?: SkLegalitasMap;
  beritaAcaraList?: SkKepengurusanRecord[];
  loading?: boolean;
  isAdmin?: boolean;
  adminSessionToken?: string | null;
  uploaderName?: string;
  onNavigateToUpload?: (category?: SkLegalitasCategory) => void;
  onBeritaAcaraAdded?: (doc: SkKepengurusanRecord) => void;
  onBeritaAcaraDeleted?: (id: string) => void;
  onSubPageTitleChange?: (title: string | null) => void;
}

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function formatUploadedAt(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const day = dt.getDate();
    const month = INDONESIAN_MONTHS[dt.getMonth()] || '';
    const year = dt.getFullYear();
    return `${day} ${month} ${year}`.trim();
  } catch {
    return iso;
  }
}

function formatFileSizeKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function decodeBase64DataUrl(dataUrl: string): Uint8Array | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const base64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

const PdfInlinePreview: React.FC<{ dataUrl: string; inlineFileUrl: string; title: string }> = ({
  dataUrl,
  inlineFileUrl,
  title,
}) => {
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [rendering, setRendering] = useState<boolean>(true);
  const [renderError, setRenderError] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    setRenderError(false);
    setPageImages([]);

    const renderPdf = async () => {
      try {
        let bytes = dataUrl ? decodeBase64DataUrl(dataUrl) : null;
        if (!bytes && inlineFileUrl) {
          const res = await fetch(inlineFileUrl, { cache: 'no-store' });
          if (!res.ok) throw new Error('Gagal memuat PDF');
          bytes = new Uint8Array(await res.arrayBuffer());
        }
        if (!bytes || bytes.length === 0) {
          throw new Error('Data PDF kosong');
        }

        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        const pdfDoc = await loadingTask.promise;
        const rendered: string[] = [];

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const targetWidth = Math.min(1400, Math.max(800, baseViewport.width * 2));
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
      } catch {
        if (!cancelled) {
          setRenderError(true);
        }
      } finally {
        if (!cancelled) {
          setRendering(false);
        }
      }
    };

    void renderPdf();
    return () => {
      cancelled = true;
    };
  }, [dataUrl, inlineFileUrl]);

  if (rendering) {
    return (
      <div className="p-8 text-center space-y-2 bg-white">
        <RefreshCw className="w-6 h-6 text-[#1277c9] animate-spin mx-auto" />
        <p className="text-xs text-slate-500">Menyiapkan pratinjau dokumen PDF...</p>
      </div>
    );
  }

  if (renderError || pageImages.length === 0) {
    return (
      <div className="p-6 text-center bg-white space-y-2">
        <FileText className="w-8 h-8 text-slate-400 mx-auto" />
        <p className="text-xs font-medium text-slate-600">
          Dokumen PDF tidak dapat ditampilkan pada pratinjau perangkat ini.
        </p>
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-5 space-y-4">
      {pageImages.map((imgUrl, idx) => (
        <div key={idx} className="flex flex-col items-center">
          <img
            src={imgUrl}
            alt={`${title} - Halaman ${idx + 1}`}
            className="max-w-full rounded-sm border border-slate-200 shadow-xs bg-white"
          />
          {pageImages.length > 1 && (
            <span className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
              Halaman {idx + 1} dari {pageImages.length}
            </span>
          )}
        </div>
      ))}
    </div>
  );
};

interface BeritaAcaraSubpageProps {
  config: CategoryConfig;
  items: SkKepengurusanRecord[];
  loading: boolean;
  isAdmin: boolean;
  adminSessionToken?: string | null;
  uploaderName?: string;
  onBack: () => void;
  onItemAdded?: (doc: SkKepengurusanRecord) => void;
  onItemDeleted?: (id: string) => void;
}

const BeritaAcaraSubpage: React.FC<BeritaAcaraSubpageProps> = ({
  config,
  items,
  loading,
  isAdmin,
  adminSessionToken = null,
  uploaderName = 'Administrator',
  onBack,
  onItemAdded,
  onItemDeleted,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadPanelOpen, setUploadPanelOpen] = useState(false);
  const [baTitle, setBaTitle] = useState('');
  const [baNumber, setBaNumber] = useState('');
  const [baPeriod, setBaPeriod] = useState('');
  const [baNotes, setBaNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [previewItem, setPreviewItem] = useState<SkKepengurusanRecord | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewImgFailed, setPreviewImgFailed] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!previewItem) return;
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      setPreviewItem(null);
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [previewItem]);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] || null;
    e.target.value = '';
    setNotice(null);
    if (!picked) return;
    setSelectedFile(picked);
  };

  const handleUploadReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!selectedFile) {
      setNotice({
        type: 'error',
        text: 'Pilih file laporan Berita Acara (PDF, JPG, PNG, atau WEBP) terlebih dahulu.',
      });
      return;
    }

    setUploading(true);
    setNotice(null);

    try {
      const firebaseUser = auth.currentUser;
      const useFirebase = Boolean(firebaseUser && firebaseUser.emailVerified);
      const prepared = await prepareSkUploadPayload(selectedFile, useFirebase);
      const resolvedTitle =
        baTitle.trim() || stripExtension(selectedFile.name) || 'Laporan Berita Acara';

      if (useFirebase && firebaseUser) {
        const savedDoc = await saveSkPengurusToFirestore(
          {
            category: 'berita_acara',
            title: resolvedTitle,
            skNumber: baNumber.trim() || undefined,
            period: baPeriod.trim() || undefined,
            notes: baNotes.trim() || undefined,
            fileName: prepared.fileName,
            mimeType: prepared.mimeType,
            fileSize: prepared.fileSize,
            dataUrl: prepared.dataUrl,
            uploadedBy: uploaderName || 'Administrator',
          },
          firebaseUser
        );
        onItemAdded?.({ ...savedDoc, category: 'berita_acara' });
      } else {
        const res = await fetch('/api/sk-pengurus', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
          },
          body: JSON.stringify({
            category: 'berita_acara',
            title: resolvedTitle,
            skNumber: baNumber.trim(),
            period: baPeriod.trim(),
            notes: baNotes.trim(),
            fileName: prepared.fileName,
            mimeType: prepared.mimeType,
            fileSize: prepared.fileSize,
            dataUrl: prepared.dataUrl,
            uploadedAt: new Date().toISOString(),
            uploadedBy: uploaderName || 'Administrator',
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          sk?: SkKepengurusanRecord;
          error?: string;
        };
        if (!res.ok || !json?.ok || !json.sk) {
          throw new Error(json?.error || `Gagal mengunggah ${selectedFile.name}`);
        }
        onItemAdded?.({ ...json.sk, category: 'berita_acara' });
      }

      setSelectedFile(null);
      setBaTitle('');
      setBaNumber('');
      setBaPeriod('');
      setBaNotes('');
      setUploadPanelOpen(false);
      setNotice({
        type: 'success',
        text: 'Laporan Berita Acara berhasil diunggah dan ditampilkan pada tabel.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Gagal mengunggah laporan Berita Acara.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleOpenPreview = async (item: SkKepengurusanRecord) => {
    setPreviewImgFailed(false);
    setNotice(null);
    if (item.dataUrl && (item.dataUrl.startsWith('data:') || item.dataUrl.startsWith('https://'))) {
      setPreviewItem(item);
      setPreviewLoading(false);
      return;
    }
    setPreviewItem(item);
    setPreviewLoading(true);
    try {
      const fullDoc = await fetchBeritaAcaraFile(item.id);
      if (fullDoc && fullDoc.dataUrl) {
        setPreviewItem(fullDoc);
      }
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDeleteReport = async (id: string) => {
    if (!isAdmin) return;
    setDeletingId(id);
    setNotice(null);
    try {
      const firebaseUser = auth.currentUser;
      if (firebaseUser && firebaseUser.emailVerified) {
        await deleteSkPengurusFromFirestore('berita_acara', id);
      } else {
        const res = await fetch(
          `/api/sk-pengurus?category=berita_acara&id=${encodeURIComponent(id)}`,
          {
            method: 'DELETE',
            credentials: 'include',
            headers: {
              ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
            },
          }
        );
        const json = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !json?.ok) {
          throw new Error(json?.error || 'Gagal menghapus laporan Berita Acara.');
        }
      }
      if (previewItem?.id === id) {
        setPreviewItem(null);
      }
      setConfirmDeleteId(null);
      onItemDeleted?.(id);
      setNotice({
        type: 'success',
        text: 'Laporan Berita Acara berhasil dihapus.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Gagal menghapus laporan Berita Acara.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const ActiveIcon = config.icon;
  const previewIsPdf = previewItem?.mimeType === 'application/pdf';
  const previewFileUrl = previewItem
    ? previewItem.dataUrl &&
      (previewItem.dataUrl.startsWith('data:') || previewItem.dataUrl.startsWith('https://'))
      ? previewItem.dataUrl
      : `/api/sk-pengurus/file?category=berita_acara&id=${encodeURIComponent(previewItem.id)}`
    : '';

  return (
    <div data-sisma-subpage="true" className="space-y-5 animate-sisma-slide-in">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        {/* Header */}
        <div
          className={`px-5 py-4 bg-gradient-to-r ${config.headerGradientClass} text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => (previewItem ? setPreviewItem(null) : onBack())}
              aria-label="Kembali"
              className="w-9 h-9 rounded-sm bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-white" />
            </button>
            <div className="w-10 h-10 rounded-sm bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <ActiveIcon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold leading-snug">
                {config.title}
              </h1>
              <p className="text-[11px] text-white/80 mt-0.5 tabular-nums">
                SK &amp; Legalitas &rsaquo; {items.length} laporan tersimpan
              </p>
            </div>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setUploadPanelOpen((prev) => !prev);
                setPreviewItem(null);
                setNotice(null);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 rounded-sm shadow-xs transition-colors shrink-0 cursor-pointer"
            >
              {uploadPanelOpen ? (
                <>
                  <X className="w-3.5 h-3.5" />
                  <span>Tutup Form Upload</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Laporan</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {notice && (
            <div
              className={`text-xs rounded-sm px-3.5 py-2.5 border ${
                notice.type === 'success'
                  ? 'bg-emerald-50 text-[#007a42] border-emerald-200'
                  : 'bg-red-50 text-[#dd4b39] border-red-200'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* Inline Single-File Upload Form (Admin Only) */}
          {isAdmin && uploadPanelOpen && (
            <form
              onSubmit={(e) => void handleUploadReport(e)}
              className="p-4 rounded-sm bg-rose-50/40 border border-rose-200 space-y-3.5"
            >
              <div>
                <h2 className="text-xs sm:text-sm font-bold text-[#222d32]">
                  Upload Laporan Berita Acara
                </h2>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Unggah file laporan (PDF atau gambar JPG/PNG/WEBP, maks. 3 MB). Laporan yang diunggah langsung tampil pada tabel di bawah.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul Laporan
                  </label>
                  <input
                    type="text"
                    value={baTitle}
                    onChange={(e) => setBaTitle(e.target.value)}
                    placeholder="Contoh: Berita Acara Rapat Pengurus Jan 2027"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal / Periode
                  </label>
                  <input
                    type="text"
                    value={baPeriod}
                    onChange={(e) => setBaPeriod(e.target.value)}
                    placeholder="Contoh: Januari 2027"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Berita Acara (Opsional)
                  </label>
                  <input
                    type="text"
                    value={baNumber}
                    onChange={(e) => setBaNumber(e.target.value)}
                    placeholder="Contoh: 001/BA/MJF/2027"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Catatan Singkat (Opsional)
                  </label>
                  <input
                    type="text"
                    value={baNotes}
                    onChange={(e) => setBaNotes(e.target.value)}
                    placeholder="Contoh: Hasil rapat evaluasi kegiatan"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,image/jpeg,image/jpg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                onChange={handleFilePick}
                className="hidden"
              />

              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-dashed border-rose-400 rounded-sm disabled:opacity-60 transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-[320px]">
                  {selectedFile
                    ? `${selectedFile.name} (${formatFileSizeKb(selectedFile.size)})`
                    : 'Pilih File Berita Acara (PDF / Gambar)'}
                </span>
              </button>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => {
                    setUploadPanelOpen(false);
                    setSelectedFile(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-sm cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={uploading || !selectedFile}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Mengunggah...' : 'Upload Laporan'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Selected Report Preview */}
          {previewItem && (
            <div className="border border-slate-200 rounded-sm bg-slate-100/80 overflow-hidden">
              <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#222d32] truncate">
                    {previewItem.title}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {previewItem.fileName}
                    {previewItem.skNumber ? ` • ${previewItem.skNumber}` : ''}
                    {previewItem.period ? ` • ${previewItem.period}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Tutup Preview</span>
                </button>
              </div>

              {previewLoading ? (
                <div className="p-8 text-center space-y-2 bg-white">
                  <RefreshCw className="w-6 h-6 text-rose-600 animate-spin mx-auto" />
                  <p className="text-xs text-slate-500">Memuat file laporan Berita Acara...</p>
                </div>
              ) : previewIsPdf ? (
                <PdfInlinePreview
                  dataUrl={previewItem.dataUrl}
                  inlineFileUrl={previewFileUrl}
                  title={previewItem.title}
                />
              ) : previewImgFailed || !previewFileUrl ? (
                <div className="p-6 text-center bg-white space-y-2">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs font-medium text-slate-600">
                    File laporan tidak dapat dimuat pada perangkat ini.
                  </p>
                </div>
              ) : (
                <div className="p-3 sm:p-5 overflow-auto flex justify-center">
                  <img
                    src={previewFileUrl}
                    alt={previewItem.title}
                    onError={() => setPreviewImgFailed(true)}
                    className="max-w-full max-h-[760px] object-contain rounded-sm border border-slate-200 shadow-xs bg-white"
                  />
                </div>
              )}
            </div>
          )}

          {/* Report Table */}
          {loading && items.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <RefreshCw className="w-6 h-6 text-rose-600 animate-spin mx-auto" />
              <p className="text-xs text-slate-500">Memuat daftar laporan Berita Acara...</p>
            </div>
          ) : items.length === 0 ? (
            !uploadPanelOpen && (
              <div className="p-8 sm:p-10 text-center space-y-3">
                <div className="w-16 h-16 mx-auto rounded-[18px] bg-[#EAF3FC] flex items-center justify-center">
                  <SismaMenuIcon id={config.menuIconId} className="w-10 h-10" />
                </div>
                <div className="max-w-md mx-auto space-y-1">
                  <h2 className="text-sm font-semibold text-[#222d32]">
                    {config.emptyTitle}
                  </h2>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {config.emptyDescription}
                  </p>
                </div>
                <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setUploadPanelOpen(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-sm transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Laporan Berita Acara</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onBack}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Kembali ke SK &amp; Legalitas</span>
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="border border-slate-200 rounded-sm overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    <th className="py-2.5 px-3 w-12 text-center">No</th>
                    <th className="py-2.5 px-3">Judul Laporan</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Nomor BA</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Tanggal / Periode</th>
                    <th className="py-2.5 px-3">File</th>
                    <th className="py-2.5 px-3 text-center whitespace-nowrap w-[170px]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {items.map((item, idx) => {
                    const isSelectedPreview = previewItem?.id === item.id;
                    const formattedDate = item.uploadedAt ? formatUploadedAt(item.uploadedAt) : '-';
                    const sizeText = formatFileSizeKb(item.fileSize);
                    const isItemPdf = item.mimeType === 'application/pdf';
                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          isSelectedPreview ? 'bg-rose-50/60' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-3 text-center font-mono text-slate-500 tabular-nums align-middle">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3 align-middle">
                          <p className="font-semibold text-[#222d32] leading-snug">
                            {item.title}
                          </p>
                          {item.notes && (
                            <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                              {item.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap align-middle">
                          {item.skNumber || '-'}
                        </td>
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap align-middle">
                          <div>{item.period || formattedDate}</div>
                          {item.period && formattedDate && formattedDate !== '-' && (
                            <div className="text-[10px] text-slate-400">
                              Diunggah {formattedDate}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 align-middle">
                          <div className="flex items-center gap-1.5 min-w-0 max-w-[190px]">
                            <FileText
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isItemPdf ? 'text-rose-600' : 'text-[#1277c9]'
                              }`}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[11px] text-slate-700 font-medium">
                                {item.fileName}
                              </p>
                              {sizeText && (
                                <p className="text-[10px] text-slate-400 tabular-nums">
                                  {sizeText}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap align-middle">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenPreview(item)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-sm transition-colors cursor-pointer ${
                                isSelectedPreview
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-sky-50 text-[#0e62a8] border border-sky-200 hover:bg-sky-100'
                              }`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview</span>
                            </button>

                            {isAdmin &&
                              (confirmDeleteId === item.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={deletingId === item.id}
                                    onClick={() => void handleDeleteReport(item.id)}
                                    className="px-2 py-1.5 text-[11px] font-semibold text-white bg-[#dd4b39] hover:bg-[#c23b2b] rounded-sm disabled:opacity-60 cursor-pointer"
                                  >
                                    {deletingId === item.id ? '...' : 'Ya'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingId === item.id}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-sm cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export const SkPengurusView: React.FC<SkPengurusViewProps> = ({
  sk,
  skDocuments,
  beritaAcaraList = [],
  loading = false,
  isAdmin = false,
  adminSessionToken = null,
  uploaderName = 'Administrator',
  onNavigateToUpload,
  onBeritaAcaraAdded,
  onBeritaAcaraDeleted,
  onSubPageTitleChange,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<SkLegalitasCategoryId | null>(null);
  const [imgLoadFailed, setImgLoadFailed] = useState(false);

  const resolvedDocs: SkLegalitasMap =
    skDocuments && Object.keys(skDocuments).length > 0
      ? skDocuments
      : { sk_kepengurusan: sk };

  const activeConfig = selectedCategory
    ? SK_LEGALITAS_CATEGORIES.find((cat) => cat.id === selectedCategory) || null
    : null;
  const activeDoc =
    activeConfig && activeConfig.id !== 'berita_acara'
      ? resolvedDocs[activeConfig.id] || null
      : null;

  const isPdf = activeDoc?.mimeType === 'application/pdf';
  const fileVersionQuery =
    activeDoc && activeConfig
      ? `?category=${encodeURIComponent(activeConfig.id)}&v=${encodeURIComponent(activeDoc.id)}`
      : '';
  const inlineFileUrl = activeDoc
    ? activeDoc.dataUrl &&
      (activeDoc.dataUrl.startsWith('data:') || activeDoc.dataUrl.startsWith('https://'))
      ? activeDoc.dataUrl
      : `/api/sk-pengurus/file${fileVersionQuery}`
    : '';

  useEffect(() => {
    setImgLoadFailed(false);
  }, [activeDoc?.id, inlineFileUrl]);

  useEffect(() => {
    if (!activeConfig) {
      onSubPageTitleChange?.(null);
      return;
    }
    onSubPageTitleChange?.(activeConfig.title);
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      setSelectedCategory(null);
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [activeConfig, onSubPageTitleChange]);

  useEffect(() => {
    return () => {
      onSubPageTitleChange?.(null);
    };
  }, [onSubPageTitleChange]);

  // Menu Pilihan Ikon SK & Legalitas
  if (!activeConfig) {
    return (
      <div className="space-y-5">
        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-5 py-4 bg-gradient-to-r from-[#1277c9] to-[#0e62a8] text-white">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-sm bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <ScrollText className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold leading-snug">
                  SK &amp; Legalitas
                </h1>
                <p className="text-xs text-sky-100 mt-0.5">
                  Pilih kategori dokumen resmi, legalitas, dan berita acara majlis
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-4">
              {SK_LEGALITAS_CATEGORIES.map((category) => {
                const isBa = category.id === 'berita_acara';
                const catDoc = !isBa ? resolvedDocs[category.id] || null : null;
                const isAvailable = isBa ? beritaAcaraList.length > 0 : Boolean(catDoc);
                const isChecking = loading && !isAvailable;
                const statusLabel = isChecking
                  ? 'Memeriksa...'
                  : isBa
                    ? beritaAcaraList.length > 0
                      ? `${beritaAcaraList.length} laporan`
                      : 'Belum diunggah'
                    : isAvailable
                      ? 'Dokumen tersedia'
                      : 'Belum diunggah';
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(category.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`group flex flex-col items-center text-center gap-2.5 p-4 sm:p-5 rounded-xl bg-white border border-slate-200/80 shadow-xs transition-all active:scale-[0.97] cursor-pointer ${category.cardHoverClass}`}
                  >
                    <span className="w-[56px] h-[56px] sm:w-[60px] sm:h-[60px] rounded-[18px] bg-[#EAF3FC] flex items-center justify-center transition-transform group-hover:scale-105">
                      <SismaMenuIcon id={category.menuIconId} className="w-9 h-9 sm:w-10 sm:h-10" />
                    </span>
                    <div className="space-y-0.5 min-w-0 w-full">
                      <h2 className="text-[13px] sm:text-sm font-bold text-[#1F2937] leading-snug">
                        {category.title}
                      </h2>
                      <p className="text-[11px] text-slate-500 leading-tight">
                        {category.shortDesc}
                      </p>
                    </div>
                    <span
                      className={`mt-auto text-[11px] font-medium ${
                        isAvailable ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    );
  }

  // Dedicated Multi-Report Sub-Page for Berita Acara
  if (activeConfig.id === 'berita_acara') {
    return (
      <BeritaAcaraSubpage
        config={activeConfig}
        items={beritaAcaraList}
        loading={loading}
        isAdmin={isAdmin}
        adminSessionToken={adminSessionToken}
        uploaderName={uploaderName}
        onBack={() => setSelectedCategory(null)}
        onItemAdded={onBeritaAcaraAdded}
        onItemDeleted={onBeritaAcaraDeleted}
      />
    );
  }

  const ActiveIcon = activeConfig.icon;

  return (
    <div data-sisma-subpage="true" className="space-y-5 animate-sisma-slide-in">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        {/* Header Card */}
        <div
          className={`px-5 py-4 bg-gradient-to-r ${activeConfig.headerGradientClass} text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              aria-label="Kembali ke SK & Legalitas"
              className="w-9 h-9 rounded-sm bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-white" />
            </button>
            <div className="w-10 h-10 rounded-sm bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <ActiveIcon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold leading-snug">
                {activeConfig.title}
              </h1>
              <p className="text-[11px] text-white/80 mt-0.5">
                SK &amp; Legalitas &rsaquo; {activeConfig.title}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && onNavigateToUpload && (
              <button
                type="button"
                onClick={() => onNavigateToUpload(activeConfig.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0e62a8] bg-white hover:bg-sky-50 rounded-sm shadow-xs transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{activeDoc ? 'Perbarui Dokumen' : 'Upload Dokumen'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Content */}
        {loading && !activeDoc ? (
          <div className="p-8 text-center space-y-2">
            <RefreshCw className="w-6 h-6 text-[#1277c9] animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Memuat dokumen {activeConfig.title}...</p>
          </div>
        ) : !activeDoc ? (
          <div className="p-8 sm:p-10 text-center space-y-3">
            <div className="w-16 h-16 mx-auto rounded-[18px] bg-[#EAF3FC] flex items-center justify-center">
              <SismaMenuIcon id={activeConfig.menuIconId} className="w-10 h-10" />
            </div>
            <div className="max-w-md mx-auto space-y-1">
              <h2 className="text-sm font-semibold text-[#222d32]">
                {activeConfig.emptyTitle}
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                {activeConfig.emptyDescription}
              </p>
            </div>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
              {isAdmin && onNavigateToUpload && (
                <button
                  type="button"
                  onClick={() => onNavigateToUpload(activeConfig.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload di Menu Akun</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke SK &amp; Legalitas</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            {/* Document Metadata */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 rounded-sm bg-slate-50 border border-slate-200">
              <div className="space-y-2 min-w-0">
                <h2 className="text-base font-bold text-[#222d32] break-words">
                  {activeDoc.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                  {activeDoc.skNumber && (
                    <span className="inline-flex items-center gap-1">
                      <Hash className={`w-3.5 h-3.5 ${activeConfig.accentTextClass}`} />
                      <span>
                        No. SK: <strong className="text-[#222d32]">{activeDoc.skNumber}</strong>
                      </span>
                    </span>
                  )}
                  {activeDoc.period && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className={`w-3.5 h-3.5 ${activeConfig.accentTextClass}`} />
                      <span>
                        Periode: <strong className="text-[#222d32]">{activeDoc.period}</strong>
                      </span>
                    </span>
                  )}
                  {(() => {
                    const rawDate =
                      activeDoc.uploadedAt ||
                      (activeDoc as SkKepengurusanRecord & { updatedAt?: string }).updatedAt ||
                      '';
                    const formattedDate = rawDate ? formatUploadedAt(rawDate) : '';
                    if (!formattedDate && !activeDoc.uploadedBy) return null;
                    return (
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className={`w-3.5 h-3.5 ${activeConfig.accentTextClass}`} />
                        <span>
                          {formattedDate
                            ? `Diunggah pada ${formattedDate}`
                            : `Diunggah oleh ${activeDoc.uploadedBy}`}
                        </span>
                      </span>
                    );
                  })()}
                </div>

                {activeDoc.notes && (
                  <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-sm px-3 py-2 leading-relaxed">
                    {activeDoc.notes}
                  </p>
                )}
              </div>
            </div>

            {/* Preview Container */}
            <div className="border border-slate-200 rounded-sm bg-slate-100/80 overflow-hidden">
              <div className="px-4 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-medium truncate">{activeDoc.fileName}</span>
                <span className="text-[11px] text-slate-400 shrink-0">
                  Pratinjau Dokumen
                </span>
              </div>

              {isPdf ? (
                <PdfInlinePreview
                  dataUrl={activeDoc.dataUrl}
                  inlineFileUrl={inlineFileUrl}
                  title={activeDoc.title}
                />
              ) : imgLoadFailed || !inlineFileUrl ? (
                <div className="p-6 text-center bg-white space-y-2">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs font-medium text-slate-600">
                    Gambar SK tidak dapat dimuat karena data file terpotong atau rusak saat penyimpanan sebelumnya.
                  </p>
                  {isAdmin && (
                    <p className="text-[11px] text-slate-500">
                      Silakan unggah ulang file SK melalui tombol &quot;Perbarui Dokumen&quot;.
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-3 sm:p-5 overflow-auto flex justify-center">
                  <img
                    src={inlineFileUrl}
                    alt={activeDoc.title}
                    onError={() => setImgLoadFailed(true)}
                    className="max-w-full max-h-[760px] object-contain rounded-sm border border-slate-200 shadow-xs bg-white"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
