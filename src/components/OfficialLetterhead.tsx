import React from 'react';
import { SISMA_LOGO_PATH } from './SharedUI';

export const LETTER_LOGO_STORAGE_KEY = 'sisma_sekretaris_letter_logo_v1';

export const PATENTED_KOP_SURAT = {
  line1: 'PERSATUAN PEMUDA HIJRAH',
  line2: "MAJLIS MAULID WAT TA'LIM HIJRATULFATA",
  line3: 'NSKP : 4480Kk.13.35.6BA.01102023 SKD : 4732103135.072109122023',
  line4: 'Sekretariat Jl. Rajawali Dsn. Sonotengah RT. 62A RW. 13 Desa Kebonagung',
  line5:
    'Kec. Pakisaji Kab. Malang - Kode Pos 65162 Email : majlishijratulfata@gmail.com',
} as const;

export const FULL_MONTHS_ID = [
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

export const WEEKDAYS_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export function formatFullIndonesianDate(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const monthName = FULL_MONTHS_ID[monthIdx] || parts[1];
  if (!Number.isFinite(day)) return isoDate;
  return `${day} ${monthName} ${year}`;
}

export function formatIndonesianDayAndDate(isoDate: string): string {
  if (!isoDate) return '-';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return formatFullIndonesianDate(isoDate);
  const dayName = WEEKDAYS_ID[parsed.getDay()] || '';
  const fullDate = formatFullIndonesianDate(isoDate);
  return dayName ? `${dayName}, ${fullDate}` : fullDate;
}

export function readSavedLetterLogo(): string {
  try {
    return localStorage.getItem(LETTER_LOGO_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function persistSavedLetterLogo(dataUrl: string): void {
  try {
    if (dataUrl.trim()) {
      localStorage.setItem(LETTER_LOGO_STORAGE_KEY, dataUrl.trim());
    } else {
      localStorage.removeItem(LETTER_LOGO_STORAGE_KEY);
    }
  } catch {
    // ignore storage limits
  }
}

interface OfficialLetterheadProps {
  logoDataUrl?: string;
  compact?: boolean;
  forceA4?: boolean;
  className?: string;
}

export const OfficialLetterhead: React.FC<OfficialLetterheadProps> = ({
  logoDataUrl,
  compact = false,
  forceA4 = false,
  className = '',
}) => {
  const effectiveLogo = logoDataUrl?.trim() || SISMA_LOGO_PATH;

  return (
    <div
      className={`flex items-center ${forceA4 ? 'gap-4' : 'gap-3 sm:gap-4'} border-b-[4px] border-double border-slate-900 font-times text-slate-950 ${
        compact ? 'pb-3.5 mb-5' : 'pb-[18px] mb-[26px]'
      } ${className}`}
    >
      <img
        src={effectiveLogo}
        alt="Logo Majlis Hijratulfata"
        className={`${
          compact
            ? forceA4
              ? 'w-[76px] h-[76px]'
              : 'w-16 h-16 sm:w-[76px] sm:h-[76px]'
            : forceA4
              ? 'w-[86px] h-[86px]'
              : 'w-[76px] h-[76px] sm:w-[86px] sm:h-[86px]'
        } object-contain shrink-0`}
      />

      <div className="flex-1 text-center leading-snug min-w-0">
        <p
          className={`${
            compact
              ? forceA4
                ? 'text-[15px]'
                : 'text-xs sm:text-[15px]'
              : forceA4
                ? 'text-[17px]'
                : 'text-sm sm:text-[17px]'
          } font-bold uppercase tracking-[0.02em] leading-[1.2]`}
        >
          {PATENTED_KOP_SURAT.line1}
        </p>
        <p
          className={`${
            compact
              ? forceA4
                ? 'text-[17px] mt-1'
                : 'text-[13px] sm:text-[17px] mt-0.5 sm:mt-1'
              : forceA4
                ? 'text-[18.5px] mt-1'
                : 'text-[15px] sm:text-[18.5px] mt-0.5 sm:mt-1'
          } font-extrabold uppercase tracking-[0.01em] leading-[1.2]`}
        >
          {PATENTED_KOP_SURAT.line2}
        </p>
        <p
          className={`${
            forceA4 ? 'text-[11px]' : 'text-[9.5px] sm:text-[11px]'
          } font-bold leading-[1.3] mt-1`}
        >
          {PATENTED_KOP_SURAT.line3}
        </p>
        <p
          className={`${
            forceA4 ? 'text-[11.5px]' : 'text-[9.5px] sm:text-[11.5px]'
          } leading-[1.3] mt-0.5`}
        >
          {PATENTED_KOP_SURAT.line4}
        </p>
        <p
          className={`${
            forceA4 ? 'text-[11.5px]' : 'text-[9.5px] sm:text-[11.5px]'
          } leading-[1.3]`}
        >
          {PATENTED_KOP_SURAT.line5}
        </p>
      </div>
    </div>
  );
};

interface OfficialSignatureBlockProps {
  date: string;
  signerTitle?: string;
  signerName: string;
  secondaryTitle?: string;
  secondaryLabel?: string;
  secondaryName?: string;
  footerLeftNote?: string;
  forceA4?: boolean;
}

export const OfficialSignatureBlock: React.FC<OfficialSignatureBlockProps> = ({
  date,
  signerTitle = 'Kepala Majlis',
  signerName,
  secondaryTitle,
  secondaryLabel,
  secondaryName,
  footerLeftNote,
  forceA4 = false,
}) => {
  const formattedDate = formatFullIndonesianDate(date);
  const hasSecondary = Boolean(secondaryTitle && secondaryName);

  return (
    <div
      className={`print-avoid-break font-times text-slate-950 ${
        forceA4 ? 'mt-10' : 'mt-8 sm:mt-10'
      } pt-2`}
    >
      {hasSecondary ? (
        <div
          className={`grid grid-cols-2 gap-6 text-center ${
            forceA4 ? 'text-[14.5px]' : 'text-[13px] sm:text-[14.5px]'
          } leading-[1.45]`}
        >
          <div>
            <p className="invisible select-none">Malang, {formattedDate}</p>
            <p className="mt-0.5">{secondaryLabel || 'Dibuat oleh,'}</p>
            <p className="font-semibold">{secondaryTitle}</p>
            <div className={forceA4 ? 'h-[70px]' : 'h-16 sm:h-[70px]'} />
            <p className="font-bold underline decoration-slate-900 underline-offset-4">
              {secondaryName?.trim() || '-'}
            </p>
          </div>
          <div>
            <p>Malang, {formattedDate}</p>
            <p className="mt-0.5">Mengetahui,</p>
            <p className="font-semibold">{signerTitle}</p>
            <div className={forceA4 ? 'h-[70px]' : 'h-16 sm:h-[70px]'} />
            <p className="font-bold underline decoration-slate-900 underline-offset-4">
              {signerName.trim() || signerTitle}
            </p>
          </div>
        </div>
      ) : (
        <div
          className={
            forceA4
              ? 'flex flex-row items-end justify-between gap-4'
              : 'flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4'
          }
        >
          {footerLeftNote ? (
            <p
              className={`text-[11px] font-sans text-slate-500 ${
                forceA4 ? 'order-1' : 'order-2 sm:order-1'
              }`}
            >
              {footerLeftNote}
            </p>
          ) : (
            <div className={forceA4 ? 'block' : 'hidden sm:block'} />
          )}
          <div
            className={`text-center min-w-[215px] self-end ${
              forceA4 ? 'text-[14.5px] order-2' : 'text-[13px] sm:text-[14.5px] order-1 sm:order-2'
            } leading-[1.45]`}
          >
            <p>Malang, {formattedDate}</p>
            <p className="mt-0.5">Mengetahui,</p>
            <p className="font-semibold">{signerTitle}</p>
            <div className={forceA4 ? 'h-[70px]' : 'h-16 sm:h-[70px]'} />
            <p className="font-bold underline decoration-slate-900 underline-offset-4">
              {signerName.trim() || signerTitle}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
