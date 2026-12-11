import React, { useState } from 'react';
import {
  Calendar,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Hash,
  RefreshCw,
  ScrollText,
  Upload,
  UserCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SkKepengurusanRecord } from '../types/sisma';

interface SkPengurusViewProps {
  sk: SkKepengurusanRecord | null;
  loading?: boolean;
  isAdmin?: boolean;
  onNavigateToUpload?: () => void;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUploadedAt(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const SkPengurusView: React.FC<SkPengurusViewProps> = ({
  sk,
  loading = false,
  isAdmin = false,
  onNavigateToUpload,
}) => {
  const [imageZoomed, setImageZoomed] = useState(false);

  const isPdf = sk?.mimeType === 'application/pdf';
  const fileVersionQuery = sk ? `?v=${encodeURIComponent(sk.id)}` : '';
  const inlineFileUrl = sk ? `/api/sk-pengurus/file${fileVersionQuery}` : '';
  const downloadFileUrl = sk
    ? `/api/sk-pengurus/file?download=1&v=${encodeURIComponent(sk.id)}`
    : '';

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#0f72c3] to-[#0c5da1] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0c5da1] bg-white hover:bg-sky-50 rounded-sm shadow-xs transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{sk ? 'Perbarui SK di Akun' : 'Upload SK'}</span>
              </button>
            </div>
          )}
        </div>

        {loading && !sk ? (
          <div className="p-8 text-center space-y-2">
            <RefreshCw className="w-6 h-6 text-[#0f72c3] animate-spin mx-auto" />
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors cursor-pointer"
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
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-emerald-100 text-[#007a42] rounded-sm">
                    <FileCheck2 className="w-3 h-3" />
                    <span>SK Resmi Aktif</span>
                  </span>
                  <span className="px-2 py-0.5 text-[11px] font-mono bg-white border border-slate-200 text-slate-600 rounded-sm">
                    {isPdf ? 'PDF' : 'Gambar'} • {formatFileSize(sk.fileSize)}
                  </span>
                </div>

                <h2 className="text-base font-bold text-[#222d32] break-words">
                  {sk.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                  {sk.skNumber && (
                    <span className="inline-flex items-center gap-1">
                      <Hash className="w-3.5 h-3.5 text-[#0f72c3]" />
                      <span>No. SK: <strong className="text-[#222d32]">{sk.skNumber}</strong></span>
                    </span>
                  )}
                  {sk.period && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#0f72c3]" />
                      <span>Periode: <strong className="text-[#222d32]">{sk.period}</strong></span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-[#0f72c3]" />
                    <span>Diunggah oleh {sk.uploadedBy} ({formatUploadedAt(sk.uploadedAt)})</span>
                  </span>
                </div>

                {sk.notes && (
                  <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-sm px-3 py-2 leading-relaxed">
                    {sk.notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!isPdf && (
                  <button
                    type="button"
                    onClick={() => setImageZoomed((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0e6cb6] bg-white hover:bg-sky-50 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                  >
                    {imageZoomed ? (
                      <>
                        <ZoomOut className="w-3.5 h-3.5" />
                        <span>Perkecil</span>
                      </>
                    ) : (
                      <>
                        <ZoomIn className="w-3.5 h-3.5" />
                        <span>Perbesar</span>
                      </>
                    )}
                  </button>
                )}
                <a
                  href={inlineFileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0e6cb6] bg-white hover:bg-sky-50 border border-sky-200 rounded-sm transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka File</span>
                </a>
                <a
                  href={downloadFileUrl}
                  download={sk.fileName}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh SK</span>
                </a>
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
                <div className="p-2 sm:p-4">
                  <object
                    data={inlineFileUrl}
                    type="application/pdf"
                    aria-label={sk.title}
                    className="w-full h-[520px] sm:h-[680px] rounded-sm border border-slate-200 bg-white"
                  >
                    <div className="p-6 text-center bg-white border border-slate-200 rounded-sm space-y-3">
                      <FileText className="w-9 h-9 text-[#0f72c3] mx-auto" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[#222d32]">
                          Pratinjau PDF langsung tidak didukung di perangkat ini
                        </p>
                        <p className="text-xs text-slate-500">
                          Gunakan tombol di bawah untuk membuka atau mengunduh dokumen SK Kepengurusan ({sk.fileName}).
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <a
                          href={inlineFileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Buka PDF</span>
                        </a>
                        <a
                          href={downloadFileUrl}
                          download={sk.fileName}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Unduh PDF</span>
                        </a>
                      </div>
                    </div>
                  </object>
                </div>
              ) : (
                <div className="p-3 sm:p-5 overflow-auto flex justify-center">
                  <img
                    src={sk.dataUrl}
                    alt={sk.title}
                    onClick={() => setImageZoomed((prev) => !prev)}
                    className={`rounded-sm border border-slate-200 shadow-xs bg-white transition-all cursor-pointer ${
                      imageZoomed
                        ? 'w-auto max-w-none min-w-full sm:min-w-[900px]'
                        : 'max-w-full max-h-[760px] object-contain'
                    }`}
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
