import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ClipboardList,
  Crown,
  FileText,
  Hash,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Upload,
  UserCheck,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  SkKepengurusanRecord,
  SkLegalitasCategory,
  SkLegalitasMap,
} from '../types/sisma';
import { SismaMenuIcon, SismaMenuIconId } from './SismaMenuIcons';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type SkLegalitasCategoryId =
  | 'sk_kepala_majlis'
  | 'sk_kepengurusan'
  | 'legalitas_organisasi'
  | 'sk_kepanitiaan';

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
];

interface SkPengurusViewProps {
  sk: SkKepengurusanRecord | null;
  skDocuments?: SkLegalitasMap;
  loading?: boolean;
  isAdmin?: boolean;
  onNavigateToUpload?: (category?: SkLegalitasCategory) => void;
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

export const SkPengurusView: React.FC<SkPengurusViewProps> = ({
  sk,
  skDocuments,
  loading = false,
  isAdmin = false,
  onNavigateToUpload,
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
  const activeDoc = activeConfig ? resolvedDocs[activeConfig.id] || null : null;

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
                  Pilih kategori dokumen resmi dan legalitas majlis
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
              {SK_LEGALITAS_CATEGORIES.map((category) => {
                const catDoc = resolvedDocs[category.id] || null;
                const isAvailable = Boolean(catDoc);
                const isChecking = loading && !catDoc;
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
                      {isChecking
                        ? 'Memeriksa...'
                        : isAvailable
                          ? 'Dokumen tersedia'
                          : 'Belum diunggah'}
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
                      Silakan unggah ulang file SK melalui tombol &quot;Perbarui SK di Akun&quot;.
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
