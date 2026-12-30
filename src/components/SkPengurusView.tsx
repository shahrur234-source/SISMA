import React, { useEffect, useState } from 'react';
import {
  Calendar,
  FileText,
  Hash,
  RefreshCw,
  ScrollText,
  Upload,
  UserCheck,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { SkKepengurusanRecord } from '../types/sisma';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface SkPengurusViewProps {
  sk: SkKepengurusanRecord | null;
  loading?: boolean;
  isAdmin?: boolean;
  onNavigateToUpload?: () => void;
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
  loading = false,
  isAdmin = false,
  onNavigateToUpload,
}) => {
  const [imgLoadFailed, setImgLoadFailed] = useState(false);
  const isPdf = sk?.mimeType === 'application/pdf';
  const fileVersionQuery = sk ? `?v=${encodeURIComponent(sk.id)}` : '';
  const inlineFileUrl = sk
    ? sk.dataUrl && (sk.dataUrl.startsWith('data:') || sk.dataUrl.startsWith('https://'))
      ? sk.dataUrl
      : `/api/sk-pengurus/file${fileVersionQuery}`
    : '';

  useEffect(() => {
    setImgLoadFailed(false);
  }, [sk?.id, inlineFileUrl]);

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#1277c9] to-[#0e62a8] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-sm bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <ScrollText className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold leading-snug">
                SK Kepengurusan Majlis
              </h1>
            </div>
          </div>

          {isAdmin && onNavigateToUpload && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onNavigateToUpload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0e62a8] bg-white hover:bg-sky-50 rounded-sm shadow-xs transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{sk ? 'Perbarui SK di Akun' : 'Upload SK'}</span>
              </button>
            </div>
          )}
        </div>

        {loading && !sk ? (
          <div className="p-8 text-center space-y-2">
            <RefreshCw className="w-6 h-6 text-[#1277c9] animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Memuat dokumen SK Kepengurusan...</p>
          </div>
        ) : !sk ? (
          <div className="p-8 sm:p-10 text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
              <FileText className="w-7 h-7" />
            </div>
            <div className="max-w-md mx-auto space-y-1">
              <h2 className="text-sm font-semibold text-[#222d32]">
                SK Kepengurusan Belum Diunggah
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Administrator majlis belum mengunggah file Surat Keputusan (SK) kepengurusan terbaru. Setelah diunggah di menu Akun Administrator, dokumen akan langsung tampil di halaman ini.
              </p>
            </div>
            {isAdmin && onNavigateToUpload && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onNavigateToUpload}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload SK di Menu Akun</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-4">
            {/* Document Metadata & Actions */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 rounded-sm bg-slate-50 border border-slate-200">
              <div className="space-y-2 min-w-0">
                <h2 className="text-base font-bold text-[#222d32] break-words">
                  {sk.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                  {sk.skNumber && (
                    <span className="inline-flex items-center gap-1">
                      <Hash className="w-3.5 h-3.5 text-[#1277c9]" />
                      <span>No. SK: <strong className="text-[#222d32]">{sk.skNumber}</strong></span>
                    </span>
                  )}
                  {sk.period && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#1277c9]" />
                      <span>Periode: <strong className="text-[#222d32]">{sk.period}</strong></span>
                    </span>
                  )}
                  {(() => {
                    const rawDate =
                      sk.uploadedAt ||
                      (sk as SkKepengurusanRecord & { updatedAt?: string }).updatedAt ||
                      '';
                    const formattedDate = rawDate ? formatUploadedAt(rawDate) : '';
                    if (!formattedDate && !sk.uploadedBy) return null;
                    return (
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5 text-[#1277c9]" />
                        <span>
                          {formattedDate
                            ? `Diunggah pada ${formattedDate}`
                            : `Diunggah oleh ${sk.uploadedBy}`}
                        </span>
                      </span>
                    );
                  })()}
                </div>

                {sk.notes && (
                  <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-sm px-3 py-2 leading-relaxed">
                    {sk.notes}
                  </p>
                )}
              </div>
            </div>

            {/* Preview Container */}
            <div className="border border-slate-200 rounded-sm bg-slate-100/80 overflow-hidden">
              <div className="px-4 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-medium truncate">{sk.fileName}</span>
                <span className="text-[11px] text-slate-400 shrink-0">
                  Pratinjau Dokumen
                </span>
              </div>

              {isPdf ? (
                <PdfInlinePreview
                  dataUrl={sk.dataUrl}
                  inlineFileUrl={inlineFileUrl}
                  title={sk.title}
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
                    alt={sk.title}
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
