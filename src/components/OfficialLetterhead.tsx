import React, { useEffect, useState } from 'react';
import { KopSuratConfig } from '../types/sisma';

export const OFFICIAL_KOP_LOGO_PATH = '/assets/aistudio/THUMNAIL_RECORD_7a27c823.png';
export const LETTER_LOGO_STORAGE_KEY = 'sisma_sekretaris_letter_logo_v1';
export const KOP_SURAT_STORAGE_KEY = 'sisma_kop_surat_v1';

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

export function isCompleteLogoUrl(url?: string | null): boolean {
  const clean = typeof url === 'string' ? url.trim() : '';
  if (!clean) return false;
  if (clean.startsWith('/') || clean.startsWith('https://') || clean.startsWith('http://')) {
    return true;
  }
  const lower = clean.toLowerCase();
  const isPng = lower.startsWith('data:image/png;base64,');
  const isJpeg =
    lower.startsWith('data:image/jpeg;base64,') || lower.startsWith('data:image/jpg;base64,');
  const isWebp = lower.startsWith('data:image/webp;base64,');
  if (!isPng && !isJpeg && !isWebp) return false;

  const commaIdx = clean.indexOf(',');
  if (commaIdx < 0) return false;
  const b64 = clean.slice(commaIdx + 1).replace(/\s+/g, '');
  if (b64.length < 24) return false;

  try {
    const start = Math.max(0, b64.length - 24) & ~3;
    const tail = atob(b64.slice(start));
    if (isPng) {
      // Valid PNG must end with IEND chunk + CRC: 49 45 4E 44 AE 42 60 82
      if (tail.length < 8) return false;
      const n = tail.length;
      return (
        tail.charCodeAt(n - 8) === 0x49 &&
        tail.charCodeAt(n - 7) === 0x45 &&
        tail.charCodeAt(n - 6) === 0x4e &&
        tail.charCodeAt(n - 5) === 0x44 &&
        tail.charCodeAt(n - 4) === 0xae &&
        tail.charCodeAt(n - 3) === 0x42 &&
        tail.charCodeAt(n - 2) === 0x60 &&
        tail.charCodeAt(n - 1) === 0x82
      );
    }
    if (isJpeg) {
      // Valid JPEG must end with EOI marker: FF D9
      if (tail.length < 2) return false;
      const n = tail.length;
      return tail.charCodeAt(n - 2) === 0xff && tail.charCodeAt(n - 1) === 0xd9;
    }
    return true;
  } catch {
    return false;
  }
}

export function readSavedLetterLogo(): string {
  try {
    const saved = localStorage.getItem(LETTER_LOGO_STORAGE_KEY)?.trim() || '';
    return isCompleteLogoUrl(saved) ? saved : '';
  } catch {
    return '';
  }
}

export function resolveLetterLogoUrl(logoDataUrl?: string | null): string {
  const synced = typeof logoDataUrl === 'string' ? logoDataUrl.trim() : '';
  if (isCompleteLogoUrl(synced)) return synced;
  const saved = readSavedLetterLogo();
  if (saved) return saved;
  return OFFICIAL_KOP_LOGO_PATH;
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

export function normalizeKopSurat(input?: Partial<KopSuratConfig> | null): KopSuratConfig {
  const clean = (val: unknown, fallback: string) => {
    const s = typeof val === 'string' ? val.trim() : '';
    return s || fallback;
  };
  return {
    line1: clean(input?.line1, PATENTED_KOP_SURAT.line1),
    line2: clean(input?.line2, PATENTED_KOP_SURAT.line2),
    line3: clean(input?.line3, PATENTED_KOP_SURAT.line3),
    line4: clean(input?.line4, PATENTED_KOP_SURAT.line4),
    line5: clean(input?.line5, PATENTED_KOP_SURAT.line5),
  };
}

export function isSameKopSurat(a?: KopSuratConfig | null, b?: KopSuratConfig | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.line1 === b.line1 &&
    a.line2 === b.line2 &&
    a.line3 === b.line3 &&
    a.line4 === b.line4 &&
    a.line5 === b.line5
  );
}

export function readSavedKopSurat(): KopSuratConfig | null {
  try {
    const raw = localStorage.getItem(KOP_SURAT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<KopSuratConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizeKopSurat(parsed);
  } catch {
    return null;
  }
}

export function persistSavedKopSurat(kop: KopSuratConfig | null): void {
  try {
    if (kop) {
      localStorage.setItem(KOP_SURAT_STORAGE_KEY, JSON.stringify(normalizeKopSurat(kop)));
    } else {
      localStorage.removeItem(KOP_SURAT_STORAGE_KEY);
    }
  } catch {
    // ignore storage limits
  }
}

export function resolveKopSurat(kop?: Partial<KopSuratConfig> | null): KopSuratConfig {
  if (kop && typeof kop === 'object') {
    return normalizeKopSurat(kop);
  }
  const saved = readSavedKopSurat();
  if (saved) return saved;
  return { ...PATENTED_KOP_SURAT };
}

export const MAX_LETTER_LOGO_DATA_URL_LEN = 36_000;

export function resizeLetterLogoDataUrl(file: File, maxDim = 240): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // lanjutkan jika browser tidak mendukung decode() untuk sumber ini
          }
        }
        const naturalMax = Math.max(img.naturalWidth, img.naturalHeight);
        if (!naturalMax) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Dimensi gambar logo tidak valid.'));
          return;
        }
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }

        const drawToCanvas = (dim: number, withWhiteBg: boolean) => {
          const scale = Math.min(1, dim / naturalMax);
          const width = Math.max(1, Math.round(img.naturalWidth * scale));
          const height = Math.max(1, Math.round(img.naturalHeight * scale));
          canvas.width = width;
          canvas.height = height;
          ctx.clearRect(0, 0, width, height);
          if (withWhiteBg) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
          }
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);
        };

        // 1. Coba PNG transparan dulu jika muat aman di 1 sel Google Sheets (< 36.000 karakter)
        for (const pngDim of [Math.min(200, maxDim), 160]) {
          drawToCanvas(pngDim, false);
          const pngUrl = canvas.toDataURL('image/png');
          if (pngUrl.length <= MAX_LETTER_LOGO_DATA_URL_LEN) {
            URL.revokeObjectURL(objectUrl);
            resolve(pngUrl);
            return;
          }
        }

        // 2. Kompres ke JPEG berlatar putih agar tetap tajam namun jauh di bawah batas 48.000 karakter Google Sheets
        const jpegDims = [maxDim, 200, 180, 160, 140, 120, 100];
        const jpegQualities = [0.9, 0.84, 0.76, 0.68, 0.58, 0.48, 0.38];
        let bestUrl = '';
        for (const dim of jpegDims) {
          drawToCanvas(dim, true);
          for (const q of jpegQualities) {
            const candidate = canvas.toDataURL('image/jpeg', q);
            bestUrl = candidate;
            if (candidate.length <= MAX_LETTER_LOGO_DATA_URL_LEN) {
              URL.revokeObjectURL(objectUrl);
              resolve(candidate);
              return;
            }
          }
        }

        URL.revokeObjectURL(objectUrl);
        if (bestUrl.length > MAX_LETTER_LOGO_DATA_URL_LEN) {
          reject(
            new Error(
              'Ukuran logo terlalu besar untuk disimpan utuh. Gunakan file gambar yang lebih sederhana/kecil.'
            )
          );
          return;
        }
        resolve(bestUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File logo tidak dapat dibaca.'));
    };
    img.src = objectUrl;
  });
}

interface OfficialLetterheadProps {
  logoDataUrl?: string;
  kopSurat?: KopSuratConfig;
  compact?: boolean;
  forceA4?: boolean;
  className?: string;
}

export const OfficialLetterhead: React.FC<OfficialLetterheadProps> = ({
  logoDataUrl,
  kopSurat,
  compact = false,
  forceA4 = false,
  className = '',
}) => {
  const resolvedLogo = resolveLetterLogoUrl(logoDataUrl);
  const [imgSrc, setImgSrc] = useState(resolvedLogo);
  const effectiveKop = resolveKopSurat(kopSurat);

  useEffect(() => {
    setImgSrc(resolvedLogo);
  }, [resolvedLogo]);

  return (
    <div
      className={`flex items-center ${forceA4 ? 'gap-4' : 'gap-3 sm:gap-4'} border-b-[4px] border-double border-slate-900 font-times text-slate-950 ${
        compact ? 'pb-3.5 mb-5' : 'pb-[18px] mb-[26px]'
      } ${className}`}
    >
      <img
        src={imgSrc}
        alt="Logo Majlis Hijratulfata"
        onError={() => {
          if (imgSrc !== OFFICIAL_KOP_LOGO_PATH) {
            setImgSrc(OFFICIAL_KOP_LOGO_PATH);
          }
        }}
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
          {effectiveKop.line1}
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
          {effectiveKop.line2}
        </p>
        <p
          className={`${
            forceA4 ? 'text-[11px]' : 'text-[9.5px] sm:text-[11px]'
          } font-bold leading-[1.3] mt-1`}
        >
          {effectiveKop.line3}
        </p>
        <p
          className={`${
            forceA4 ? 'text-[11.5px]' : 'text-[9.5px] sm:text-[11.5px]'
          } leading-[1.3] mt-0.5`}
        >
          {effectiveKop.line4}
        </p>
        <p
          className={`${
            forceA4 ? 'text-[11.5px]' : 'text-[9.5px] sm:text-[11.5px]'
          } leading-[1.3]`}
        >
          {effectiveKop.line5}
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
