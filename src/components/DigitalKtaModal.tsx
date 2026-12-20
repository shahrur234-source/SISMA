import React, { useEffect, useState } from 'react';
import { Download, Printer, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { MemberRecord } from '../types/sisma';
import {
  formatIndonesianDate,
  Modal,
  SISMA_LOGO_PATH,
  SismaLogo,
  UserAvatar,
} from './SharedUI';

interface DigitalKtaModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: MemberRecord | null;
  organizationName: string;
  period: string;
  avatarUrl?: string;
}

function getInitials(name: string): string {
  return (
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'SM'
  );
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 3 && ctx.measureText(`${result}...`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}...`;
}

export interface DigitalKtaCardProps {
  member: MemberRecord | null;
  organizationName: string;
  period: string;
  avatarUrl?: string;
}

export const DigitalKtaCard: React.FC<DigitalKtaCardProps> = ({
  member,
  organizationName,
  period,
  avatarUrl = '',
}) => {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!member) {
      setQrDataUrl('');
      setNotice(null);
      return;
    }

    let cancelled = false;
    setNotice(null);
    const payload = `SISMA-KTA|${member.nia}|${member.id}|${member.name}|${member.division}`;
    QRCode.toDataURL(payload, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [member]);

  if (!member) return null;

  const statusTone =
    member.status === 'Aktif'
      ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
      : member.status === 'Cuti'
        ? 'bg-amber-50 text-[#b45309] border-amber-200'
        : 'bg-slate-100 text-slate-600 border-slate-200';

  const handleDownloadPng = async () => {
    if (!member) return;
    setDownloading(true);
    setNotice(null);

    try {
      const width = 960;
      const height = 580;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas tidak tersedia di perangkat ini.');
      }

      // Base background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      // Outer border
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, width - 4, height - 4);

      // Header band (#0c5da1 -> #083b6e)
      const headerHeight = 142;
      const headerGrad = ctx.createLinearGradient(0, 0, width, headerHeight);
      headerGrad.addColorStop(0, '#0c5da1');
      headerGrad.addColorStop(1, '#083b6e');
      ctx.fillStyle = headerGrad;
      ctx.fillRect(0, 0, width, headerHeight);

      // Gold/cyan hairline accent
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, headerHeight, width, 4);

      // Load Logo safely
      const logoImg = await loadCanvasImage(SISMA_LOGO_PATH);
      if (logoImg) {
        try {
          ctx.drawImage(logoImg, 40, 32, 76, 76);
        } catch {
          // Ignore tainted logo if any
        }
      }

      // Header Typography
      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText('KARTU TANDA ANGGOTA DIGITAL', 136, 52);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(
        truncateText(ctx, organizationName || 'Majlis Hijratulfata', 660),
        136,
        88
      );

      ctx.fillStyle = '#e0f2fe';
      ctx.font = '18px sans-serif';
      ctx.fillText(`SISMA · Periode ${period || '-'}`, 136, 118);

      // Avatar circle on left
      const avatarX = 112;
      const avatarY = 264;
      const avatarR = 68;

      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarX, avatarY, avatarR + 4, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.restore();

      let avatarDrawn = false;
      if (avatarUrl) {
        const avatarImg = await loadCanvasImage(avatarUrl);
        if (avatarImg) {
          try {
            ctx.save();
            ctx.beginPath();
            ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
            ctx.clip();
            const minSide = Math.min(avatarImg.naturalWidth, avatarImg.naturalHeight);
            const sx = (avatarImg.naturalWidth - minSide) / 2;
            const sy = (avatarImg.naturalHeight - minSide) / 2;
            ctx.drawImage(
              avatarImg,
              sx,
              sy,
              minSide,
              minSide,
              avatarX - avatarR,
              avatarY - avatarR,
              avatarR * 2,
              avatarR * 2
            );
            ctx.restore();
            avatarDrawn = true;
          } catch {
            avatarDrawn = false;
          }
        }
      }

      if (!avatarDrawn) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
        ctx.fillStyle = '#0f72c3';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 42px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(getInitials(member.name), avatarX, avatarY + 2);
        ctx.restore();
      }

      // Status tag below avatar
      drawRoundedRect(ctx, 48, 356, 128, 34, 4);
      ctx.fillStyle =
        member.status === 'Aktif'
          ? '#ecfdf5'
          : member.status === 'Cuti'
            ? '#fffbeb'
            : '#f1f5f9';
      ctx.fill();
      ctx.strokeStyle =
        member.status === 'Aktif'
          ? '#a7f3d0'
          : member.status === 'Cuti'
            ? '#fde68a'
            : '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle =
        member.status === 'Aktif'
          ? '#047857'
          : member.status === 'Cuti'
            ? '#b45309'
            : '#475569';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`STATUS: ${member.status.toUpperCase()}`, 112, 374);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      // Member Identity Details
      const infoX = 224;
      const maxInfoWidth = 445;

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText('NAMA LENGKAP', infoX, 200);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText(truncateText(ctx, member.name.toUpperCase(), maxInfoWidth), infoX, 234);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('NOMOR INDUK ANGGOTA (NIA)', infoX, 274);

      ctx.fillStyle = '#0c5da1';
      ctx.font = 'bold 24px monospace';
      ctx.fillText(member.nia || '-', infoX, 304);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('JABATAN & DIVISI', infoX, 344);

      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(truncateText(ctx, member.position || '-', maxInfoWidth), infoX, 372);

      ctx.fillStyle = '#475569';
      ctx.font = '18px sans-serif';
      ctx.fillText(truncateText(ctx, member.division || '-', maxInfoWidth), infoX, 398);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('BERGABUNG SEJAK', infoX, 440);

      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(formatIndonesianDate(member.joinedAt), infoX, 466);

      // QR Code container on right
      const qrBoxX = 708;
      const qrBoxY = 190;
      const qrBoxSize = 208;
      drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (qrDataUrl) {
        const qrImg = await loadCanvasImage(qrDataUrl);
        if (qrImg) {
          ctx.drawImage(qrImg, qrBoxX + 12, qrBoxY + 12, qrBoxSize - 24, qrBoxSize - 24);
        }
      }

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PINDAI QR VERIFIKASI', qrBoxX + qrBoxSize / 2, qrBoxY + qrBoxSize + 24);
      ctx.fillStyle = '#64748b';
      ctx.font = '12px monospace';
      ctx.fillText(member.nia, qrBoxX + qrBoxSize / 2, qrBoxY + qrBoxSize + 44);
      ctx.textAlign = 'left';

      // Footer strip
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(4, height - 64, width - 8, 60);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(4, height - 64);
      ctx.lineTo(width - 4, height - 64);
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.font = '14px sans-serif';
      ctx.fillText(
        `Dokumen identitas resmi keanggotaan ${organizationName || 'Majlis Hijratulfata'} · SISMA`,
        36,
        height - 28
      );

      let dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch {
        // Fallback retry without external images if canvas somehow got tainted
        const safeCanvas = document.createElement('canvas');
        safeCanvas.width = width;
        safeCanvas.height = height;
        const sCtx = safeCanvas.getContext('2d');
        if (!sCtx) throw new Error('Gagal mengekspor gambar KTA.');
        sCtx.drawImage(canvas, 0, 0);
        dataUrl = safeCanvas.toDataURL('image/png');
      }

      const safeSlug = (member.name || 'anggota')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `KTA-${member.nia || 'SISMA'}-${safeSlug || 'anggota'}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setNotice({
        type: 'success',
        text: 'Kartu Tanda Anggota (PNG) berhasil diunduh ke perangkat Anda.',
      });
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mengunduh gambar KTA Digital.',
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
        {/* Card Preview */}
        <div
          id="sisma-digital-kta-card"
          className="border border-slate-300 rounded-sm overflow-hidden bg-white shadow-sm"
        >
          {/* Card Header */}
          <div className="bg-gradient-to-r from-[#0c5da1] to-[#083b6e] px-5 py-4 text-white border-b-4 border-sky-400">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <SismaLogo sizeClass="w-11 h-11" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold tracking-[0.14em] text-sky-200 uppercase">
                    Kartu Tanda Anggota Digital
                  </p>
                  <h3 className="text-base sm:text-lg font-bold tracking-tight truncate">
                    {organizationName || 'Majlis Hijratulfata'}
                  </h3>
                  <p className="text-xs text-sky-100/90 font-mono tabular-nums">
                    SISMA · Periode {period || '-'}
                  </p>
                </div>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold bg-white/15 border border-white/25 rounded-sm shrink-0">
                <QrCode className="w-3.5 h-3.5" />
                <span>RESMI</span>
              </span>
            </div>
          </div>

          {/* Card Body */}
          <div className="p-5 grid grid-cols-1 sm:grid-cols-[auto_1fr_auto] gap-5 items-center">
            <div className="flex flex-col items-center gap-2.5">
              <UserAvatar
                src={avatarUrl}
                name={member.name}
                sizeClass="w-20 h-20 ring-2 ring-[#0f72c3]/25"
              />
              <span
                className={`inline-block px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide border rounded-sm ${statusTone}`}
              >
                {member.status}
              </span>
            </div>

            <div className="min-w-0 space-y-2.5 text-center sm:text-left">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Nama Lengkap
                </p>
                <p className="text-base sm:text-lg font-bold text-[#222d32] uppercase leading-snug break-words">
                  {member.name}
                </p>
              </div>

              <div className="grid grid-cols-1 xs:grid-cols-2 gap-2.5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Nomor Induk (NIA)
                  </p>
                  <p className="text-sm font-bold font-mono text-[#0c5da1] tabular-nums">
                    {member.nia || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Tanggal Bergabung
                  </p>
                  <p className="text-xs font-semibold font-mono text-slate-700 tabular-nums">
                    {formatIndonesianDate(member.joinedAt)}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Jabatan &amp; Divisi
                </p>
                <p className="text-xs font-semibold text-slate-800">{member.position}</p>
                <p className="text-xs text-slate-600">{member.division}</p>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center shrink-0">
              <div className="p-2 bg-white border border-slate-200 rounded-sm">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR Verifikasi KTA ${member.name}`}
                    className="w-28 h-28 object-contain"
                  />
                ) : (
                  <div className="w-28 h-28 bg-slate-100 flex items-center justify-center text-slate-400 text-xs">
                    Memuat QR...
                  </div>
                )}
              </div>
              <p className="mt-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                Verifikasi QR
              </p>
            </div>
          </div>

          {/* Card Footer */}
          <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>{member.email || '-'}</span>
            <span className="font-mono tabular-nums">{member.phone || '-'}</span>
          </div>
        </div>

        {notice && (
          <div
            className={`px-3.5 py-2.5 text-xs rounded-sm border ${
              notice.type === 'success'
                ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
                : 'bg-red-50 text-[#dd4b39] border-red-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-sm transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak KTA</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Menyiapkan PNG...' : 'Unduh KTA (PNG)'}</span>
          </button>
        </div>
      </div>
  );
};

export const DigitalKtaModal: React.FC<DigitalKtaModalProps> = ({
  isOpen,
  onClose,
  member,
  organizationName,
  period,
  avatarUrl = '',
}) => {
  if (!isOpen || !member) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Kartu Tanda Anggota (KTA) Digital"
      maxWidthClass="max-w-2xl"
    >
      <DigitalKtaCard
        member={member}
        organizationName={organizationName}
        period={period}
        avatarUrl={avatarUrl}
      />
    </Modal>
  );
};
