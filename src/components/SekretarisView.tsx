import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileImage,
  FilePlus2,
  FileText,
  Hash,
  History,
  ImagePlus,
  Link2,
  Lock,
  Pencil,
  Printer,
  RotateCcw,
  Scale,
  Search,
  Trash2,
} from 'lucide-react';
import {
  ActivityRecord,
  MemberRecord,
  SekretarisDocCategory,
  SekretarisDocStatus,
  SekretarisRecord,
} from '../types/sisma';
import {
  extractLetterCodeFromText,
  findLetterClassificationByCode,
  LETTER_CLASSIFICATION_GROUPS,
  LetterClassificationCard,
} from './LetterClassificationCard';
import { LpjkDocumentsSection } from './LpjkDocumentsSection';
import {
  NotulensiFormPage,
  NotulensiListSection,
  NotulensiPreviewPage,
} from './NotulensiRapatSection';
import {
  formatFullIndonesianDate,
  OfficialLetterhead,
  PATENTED_KOP_SURAT,
  persistSavedLetterLogo,
  readSavedLetterLogo,
} from './OfficialLetterhead';
import {
  ConfirmModal,
  formatIndonesianDate,
  Modal,
  SISMA_LOGO_PATH,
  toLocalIsoDate,
} from './SharedUI';
import {
  triggerDownloadBlob,
  triggerDownloadDataUrl,
  triggerPrintDocument,
} from '../utils/exportHelper';

interface SekretarisViewProps {
  documents: SekretarisRecord[];
  activities?: ActivityRecord[];
  members: MemberRecord[];
  canEdit?: boolean;
  defaultPicName?: string;
  letterLogoDataUrl?: string;
  onUpdateLetterLogo?: (logoDataUrl: string) => void;
  adminSessionToken?: string | null;
  onSubPageTitleChange?: (title: string | null) => void;
  onAdd: (item: Omit<SekretarisRecord, 'id'>) => void;
  onUpdate: (updated: SekretarisRecord) => void;
  onDelete: (id: string) => void;
}

const CATEGORIES: readonly SekretarisDocCategory[] = [
  'Surat Masuk',
  'Surat Keluar',
  'Notulen Rapat',
  'Proposal & SK',
];

const STATUSES: readonly SekretarisDocStatus[] = [
  'Draft',
  'Diproses',
  'Disahkan',
  'Diarsipkan',
];

const ROMAN_MONTHS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
];

type LetterNatureCode = 'B' | 'P' | 'R' | 'SR';

const LETTER_NATURE_OPTIONS: readonly { code: LetterNatureCode; label: string }[] = [
  { code: 'B', label: 'B — Biasa' },
  { code: 'P', label: 'P — Penting' },
  { code: 'R', label: 'R — Rahasia' },
  { code: 'SR', label: 'SR — Sangat Rahasia' },
];

const LETTER_ORG_CODE = 'MHF';
const LETTER_PERIOD_CODE = 'PRD.VI';

const SK_KOP_SURAT = {
  line1: 'PERSATUAN PARA PEMUDA HIJRAH',
  line2: "MAJLIS MAULID WAT TA’LIM HIJRATULFATA",
  line3: 'NSKP : 4480Kk.13.35.6BA.01102023 SKD : 4732103135.072109122023',
  line4: 'Sekretariat Jl. Rajawali Dsn. Sonotengah RT. 62A RW. 13 Desa Kebonagung',
  line5Prefix: 'Kec. Pakisaji Kab. Malang – Kode Pos 65162 Email : ',
  line5Email: 'majlishijratulfata@gmail.com',
} as const;

const DEFAULT_LEGAL_BASIS_A =
  "Bahwa demi kelancaran, ketertiban, dan efektivitas roda organisasi serta peningkatan kualitas pelayanan dakwah dan kegiatan Majlis Maulid Wat Ta'lim Hijratulfata, dipandang perlu untuk mengangkat dan menetapkan susunan kepengurusan baru;";

const DEFAULT_LEGAL_BASIS_B =
  'Bahwa nama yang tercantum dalam Surat Keputusan ini dinilai cakap, memiliki integritas, serta berkomitmen tinggi untuk menjalankan tugas dan tanggung jawab kepengurusan pada Periode tersebut dan Masa Jabatan masa jabatan yang aktif sesuai dengan Kepala Majlis.';

interface LegalBasisPoint {
  label: string;
  text: string;
}

interface ParsedOutgoingLetterMeta {
  code: string;
  tentang: string;
  legalBasisA: string;
  legalBasisB: string;
}

function serializeOutgoingLetterAttachmentNote(params: {
  classificationCode: string;
  tentang?: string;
  legalBasisA?: string;
  legalBasisB?: string;
  fallbackNote?: string;
}): string | undefined {
  const resolved = findLetterClassificationByCode(params.classificationCode);
  if (!resolved) {
    return params.fallbackNote;
  }

  const segments: string[] = [`${resolved.code} · ${resolved.label}`];
  if (resolved.code === '01.01') {
    const rawTentang = (params.tentang || '').replace(/\r\n/g, '\n').trim();
    const cleanTentang = rawTentang.replace(/\s*\|\s*/g, ' - ').replace(/\s+/g, ' ');
    if (cleanTentang) {
      segments.push(`Tentang: ${cleanTentang}`);
      if (rawTentang.includes('\n') || rawTentang.includes('|')) {
        segments.push(`TentangRaw:${encodeURIComponent(rawTentang)}`);
      }
    }
    const cleanA = (params.legalBasisA || '').trim();
    const cleanB = (params.legalBasisB || '').trim();
    if (cleanA && cleanA !== DEFAULT_LEGAL_BASIS_A) {
      segments.push(`DasarA:${encodeURIComponent(cleanA)}`);
    }
    if (cleanB && cleanB !== DEFAULT_LEGAL_BASIS_B) {
      segments.push(`DasarB:${encodeURIComponent(cleanB)}`);
    }
  }
  return segments.join(' | ');
}

function parseOutgoingLetterMeta(record?: Partial<SekretarisRecord> | null): ParsedOutgoingLetterMeta {
  const rawNote = record?.attachmentNote || '';
  const detectedCode =
    extractLetterCodeFromText(rawNote) ||
    extractLetterCodeFromText(record?.docNumber);

  let tentang = '';
  let hasRawTentang = false;
  let legalBasisA = detectedCode === '01.01' ? DEFAULT_LEGAL_BASIS_A : '';
  let legalBasisB = detectedCode === '01.01' ? DEFAULT_LEGAL_BASIS_B : '';

  if (rawNote) {
    const parts = rawNote.split(/\s*\|\s*/);
    for (const part of parts) {
      if (part.startsWith('TentangRaw:')) {
        try {
          const decoded = decodeURIComponent(part.slice('TentangRaw:'.length).trim());
          if (decoded) {
            tentang = decoded;
            hasRawTentang = true;
          }
        } catch {
          // Ignore malformed encoding and keep default
        }
      } else if (part.startsWith('Tentang:') && !hasRawTentang) {
        const val = part.slice('Tentang:'.length).trim();
        if (val) tentang = val;
      } else if (part.startsWith('DasarA:')) {
        try {
          const decoded = decodeURIComponent(part.slice('DasarA:'.length).trim());
          if (decoded) legalBasisA = decoded;
        } catch {
          // Ignore malformed encoding and keep default
        }
      } else if (part.startsWith('DasarB:')) {
        try {
          const decoded = decodeURIComponent(part.slice('DasarB:'.length).trim());
          if (decoded) legalBasisB = decoded;
        } catch {
          // Ignore malformed encoding and keep default
        }
      }
    }
  }

  return {
    code: detectedCode,
    tentang,
    legalBasisA,
    legalBasisB,
  };
}

const MAX_LETTER_LOGO_DATA_URL_LEN = 42_000;

function resizeLetterLogoDataUrl(file: File, maxDim = 240): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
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

        // 1. Coba PNG transparan dulu jika muat aman di 1 sel Google Sheets (< 42.000 karakter)
        for (const pngDim of [Math.min(200, maxDim), 160]) {
          drawToCanvas(pngDim, false);
          const pngUrl = canvas.toDataURL('image/png');
          if (pngUrl.length <= MAX_LETTER_LOGO_DATA_URL_LEN) {
            URL.revokeObjectURL(objectUrl);
            resolve(pngUrl);
            return;
          }
        }

        // 2. Kompres ke JPEG berlatar putih agar tetap tajam namun jauh di bawah batas 48.000 karakter
        const jpegDims = [maxDim, 200, 180, 160, 140];
        const jpegQualities = [0.9, 0.84, 0.76, 0.68, 0.58];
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

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = (text || '').replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const trimmedRight = paragraph.replace(/\s+$/, '');
    if (!trimmedRight) {
      lines.push('');
      continue;
    }
    const words = trimmedRight.split(/\s+/);
    let currentLine = '';
    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(testLine).width <= maxWidth) {
        currentLine = testLine;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          // Break unusually long unspaced token
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          currentLine = chunk;
        }
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
  }
  return lines;
}

async function downloadOfficialLetterPng(letter: {
  logoDataUrl?: string;
  docNumber: string;
  title: string;
  tentang?: string;
  isSk?: boolean;
  legalBasisPoints?: LegalBasisPoint[];
  summary: string;
  date: string;
  picName: string;
}): Promise<void> {
  const canvasWidth = 1240;
  const paddingX = 105;
  const contentWidth = canvasWidth - paddingX * 2;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) return;

  measureCtx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
  const cleanTentang = (letter.tentang || '').trim();
  const effectiveSkTentang = letter.isSk ? cleanTentang.toUpperCase() : cleanTentang;
  const cleanTitle = (letter.title || '').trim();
  const showPerihal = Boolean(
    !letter.isSk && cleanTitle && (!cleanTentang || cleanTitle !== cleanTentang)
  );
  const legalPoints = (letter.legalBasisPoints || []).filter((p) => p.text.trim());

  const skTentangLines =
    letter.isSk && effectiveSkTentang
      ? wrapCanvasText(measureCtx, effectiveSkTentang, contentWidth - 40)
      : [];
  const tentangLines =
    !letter.isSk && cleanTentang
      ? wrapCanvasText(measureCtx, cleanTentang, contentWidth - 142)
      : [];
  const perihalLines = showPerihal
    ? wrapCanvasText(measureCtx, cleanTitle, contentWidth - 142)
    : [];

  let legalExtraHeight = 0;
  if (legalPoints.length > 0) {
    legalExtraHeight += 40; // "Menimbang:"
    for (const pt of legalPoints) {
      const wrapped = wrapCanvasText(measureCtx, pt.text.trim(), contentWidth - 94);
      legalExtraHeight += Math.max(1, wrapped.length) * 35 + 10;
    }
    legalExtraHeight += 18;
  }

  const hasSummary = Boolean((letter.summary || '').trim());
  const bodyLines = hasSummary
    ? wrapCanvasText(measureCtx, letter.summary.trim(), contentWidth)
    : letter.isSk
      ? []
      : ['-'];
  const bodyLineHeight = 38;
  const estimatedHeight = Math.max(
    1754,
    (letter.isSk ? 680 + skTentangLines.length * 36 : 620) +
      tentangLines.length * 34 +
      perihalLines.length * 34 +
      legalExtraHeight +
      bodyLines.length * bodyLineHeight +
      360
  );

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = estimatedHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // White A4 background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasWidth, estimatedHeight);

  // Load logo (fallback to official SISMA emblem)
  const logoSrc = letter.logoDataUrl?.trim() || SISMA_LOGO_PATH;
  const logoImg = await loadImageElement(logoSrc);

  const kopTopY = 78;
  const logoSize = 136;
  if (logoImg) {
    const scale = Math.min(logoSize / logoImg.width, logoSize / logoImg.height);
    const drawW = logoImg.width * scale;
    const drawH = logoImg.height * scale;
    const drawX = paddingX + (logoSize - drawW) / 2;
    const drawY = kopTopY + (logoSize - drawH) / 2;
    ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
  }

  let y = kopTopY + 188;

  if (letter.isSk) {
    const rightEdgeX = canvasWidth - paddingX;
    const maxRightKopWidth = logoImg ? contentWidth - logoSize - 24 : contentWidth;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';

    ctx.font = '25px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(SK_KOP_SURAT.line1, rightEdgeX, kopTopY + 2, maxRightKopWidth);

    ctx.font = 'bold 31px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(SK_KOP_SURAT.line2, rightEdgeX, kopTopY + 36, maxRightKopWidth);

    ctx.font = '20px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(SK_KOP_SURAT.line3, rightEdgeX, kopTopY + 78, maxRightKopWidth);
    ctx.fillText(SK_KOP_SURAT.line4, rightEdgeX, kopTopY + 106, maxRightKopWidth);

    const emailWidth = ctx.measureText(SK_KOP_SURAT.line5Email).width;
    ctx.fillStyle = '#0563c1';
    ctx.fillText(SK_KOP_SURAT.line5Email, rightEdgeX, kopTopY + 134);
    ctx.strokeStyle = '#0563c1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rightEdgeX - emailWidth, kopTopY + 156);
    ctx.lineTo(rightEdgeX, kopTopY + 156);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.fillText(SK_KOP_SURAT.line5Prefix, rightEdgeX - emailWidth, kopTopY + 134);

    // Centered SURAT KEPUTUSAN title & Nomor & Tentang block
    const centerX = canvasWidth / 2;
    ctx.textAlign = 'center';
    y = kopTopY + 196;

    ctx.font = 'bold 30px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText('SURAT KEPUTUSAN', centerX, y);
    y += 40;

    ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(`Nomor : ${letter.docNumber || '-'}`, centerX, y);
    y += 52;

    ctx.fillText('Tentang :', centerX, y);
    y += 44;

    for (const skLine of skTentangLines) {
      if (skLine === '') {
        y += 18;
      } else {
        ctx.fillText(skLine, centerX, y);
        y += 34;
      }
    }
    y += 10;
    ctx.textAlign = 'left';
  } else {
    const kopTextMaxWidth = logoImg ? contentWidth - logoSize - 24 : contentWidth;
    const textCenterX = logoImg
      ? paddingX + logoSize + 24 + kopTextMaxWidth / 2
      : canvasWidth / 2;

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    ctx.font = 'bold 26px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(PATENTED_KOP_SURAT.line1, textCenterX, kopTopY + 2, kopTextMaxWidth);

    ctx.font = 'bold 31px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(PATENTED_KOP_SURAT.line2, textCenterX, kopTopY + 36, kopTextMaxWidth);

    ctx.font = 'bold 17px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(PATENTED_KOP_SURAT.line3, textCenterX, kopTopY + 76, kopTextMaxWidth);

    ctx.font = '18px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(PATENTED_KOP_SURAT.line4, textCenterX, kopTopY + 102, kopTextMaxWidth);
    ctx.fillText(PATENTED_KOP_SURAT.line5, textCenterX, kopTopY + 126, kopTextMaxWidth);

    // Double horizontal border under Kop Surat
    const ruleY = kopTopY + 162;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(paddingX, ruleY);
    ctx.lineTo(canvasWidth - paddingX, ruleY);
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(paddingX, ruleY + 7);
    ctx.lineTo(canvasWidth - paddingX, ruleY + 7);
    ctx.stroke();

    // Letter Nomor & Perihal
    y = ruleY + 46;
    ctx.textAlign = 'left';
    ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillStyle = '#0f172a';

    ctx.fillText('Nomor', paddingX, y);
    ctx.fillText(':', paddingX + 120, y);
    ctx.font = 'bold 24px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText(letter.docNumber || '-', paddingX + 142, y);

    if (cleanTentang) {
      y += 38;
      ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
      ctx.fillText('Tentang', paddingX, y);
      ctx.fillText(':', paddingX + 120, y);
      ctx.font = 'bold 24px "Times New Roman", Times, "Liberation Serif", serif';
      for (const tgLine of tentangLines) {
        ctx.fillText(tgLine, paddingX + 142, y);
        y += 34;
      }
    }

    if (showPerihal || !cleanTentang) {
      y += cleanTentang ? 6 : 38;
      ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
      ctx.fillText('Perihal', paddingX, y);
      ctx.fillText(':', paddingX + 120, y);
      ctx.font = 'bold 24px "Times New Roman", Times, "Liberation Serif", serif';
      const titleLines = wrapCanvasText(ctx, cleanTitle || '-', contentWidth - 142);
      for (const tLine of titleLines) {
        ctx.fillText(tLine, paddingX + 142, y);
        y += 34;
      }
    } else {
      y += 8;
    }
  }

  // Dasar Hukum (Menimbang)
  if (legalPoints.length > 0) {
    y += 22;
    ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
    ctx.fillText('Menimbang:', paddingX, y);
    y += 36;
    for (const pt of legalPoints) {
      ctx.fillText(pt.label, paddingX + 16, y);
      ctx.fillText(':', paddingX + 68, y);
      const ptLines = wrapCanvasText(ctx, pt.text.trim(), contentWidth - 94);
      for (const pLine of ptLines) {
        ctx.fillText(pLine, paddingX + 94, y);
        y += 35;
      }
      y += 10;
    }
  }

  // Body content
  if (bodyLines.length > 0) {
    y += 28;
    ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
    for (const bLine of bodyLines) {
      if (bLine === '') {
        y += 22;
      } else {
        ctx.fillText(bLine, paddingX, y);
        y += bodyLineHeight;
      }
    }
  }

  // Signature / Pengesahan block (bottom right)
  y += 64;
  const signBlockRightX = canvasWidth - paddingX - 20;
  const formattedDate = formatFullIndonesianDate(letter.date);

  ctx.textAlign = 'center';
  const signCenterX = signBlockRightX - 165;
  ctx.font = '23px "Times New Roman", Times, "Liberation Serif", serif';
  ctx.fillText(`Malang, ${formattedDate}`, signCenterX, y);
  y += 34;
  ctx.fillText('Mengetahui,', signCenterX, y);
  y += 32;
  ctx.font = 'bold 23px "Times New Roman", Times, "Liberation Serif", serif';
  ctx.fillText('Kepala Majlis', signCenterX, y);
  y += 110;
  ctx.font = 'bold 24px "Times New Roman", Times, "Liberation Serif", serif';
  ctx.fillText(letter.picName || '-', signCenterX, y);

  const safeDocName = (letter.docNumber || 'Surat-Resmi')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  const pngDataUrl = canvas.toDataURL('image/png');
  await triggerDownloadDataUrl(
    pngDataUrl,
    `Surat-${safeDocName || 'Majlis'}.png`,
    'image/png'
  );
}

function getDateParts(isoDate: string): {
  month2: string;
  romanMonth: string;
  year: number;
} {
  const parsedDate = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const monthIdx = safeDate.getMonth();
  return {
    month2: String(monthIdx + 1).padStart(2, '0'),
    romanMonth: ROMAN_MONTHS[monthIdx] || 'I',
    year: safeDate.getFullYear(),
  };
}

function getNextOutgoingSequence(
  documents: SekretarisRecord[],
  _isoDate: string,
  classificationCode = '',
  excludeDocId?: string | null
): number {
  const isSkTrack = classificationCode.trim() === '01.01';
  const baseStart = isSkTrack ? 8 : 130;
  let maxTrackSeq = 0;

  for (const doc of documents) {
    if (doc.category !== 'Surat Keluar') continue;
    if (excludeDocId && doc.id === excludeDocId) continue;

    const prdMatch = doc.docNumber
      .trim()
      .match(/^([^/]+)\/(?:B|P|R|SR)-(\d+)\/MHF\/PRD\.VI\//i);
    if (!prdMatch) continue;

    const docCode = prdMatch[1].trim();
    const docIsSk = docCode === '01.01';
    if (docIsSk !== isSkTrack) continue;

    const seqNum = Number.parseInt(prdMatch[2], 10);
    if (Number.isFinite(seqNum) && seqNum > maxTrackSeq) {
      maxTrackSeq = seqNum;
    }
  }

  return Math.max(baseStart, maxTrackSeq + 1);
}

function buildOfficialLetterNumber(params: {
  classificationCode?: string;
  natureCode?: LetterNatureCode;
  sequenceNumber: number | string;
  isoDate: string;
}): string {
  const code = (params.classificationCode || '').trim() || '00';
  const nature = params.natureCode || 'B';
  const rawSeq = String(params.sequenceNumber || '1').replace(/\D/g, '');
  const seq = (rawSeq || '1').padStart(3, '0');
  const { month2, year } = getDateParts(params.isoDate);
  return `${code}/${nature}-${seq}/${LETTER_ORG_CODE}/${LETTER_PERIOD_CODE}/${month2}/${year}`;
}

function extractLetterNatureCode(docNumber?: string | null): LetterNatureCode | null {
  const match = (docNumber || '')
    .trim()
    .match(/^(?:[^/]+\/)?(SR|B|P|R)-(\d{1,5})\//i);
  if (!match) return null;
  const upper = match[1].toUpperCase();
  if (upper === 'B' || upper === 'P' || upper === 'R' || upper === 'SR') {
    return upper;
  }
  return null;
}

function extractLetterSequencePart(docNumber?: string | null): string | null {
  const trimmed = (docNumber || '').trim();
  const newFormatMatch = trimmed.match(/^(?:[^/]+\/)?(?:SR|B|P|R)-(\d{1,5})\//i);
  if (newFormatMatch) {
    return newFormatMatch[1].padStart(3, '0');
  }
  const legacyMatch = trimmed.match(/^(\d{1,5})\//);
  if (legacyMatch) {
    return legacyMatch[1].padStart(3, '0');
  }
  return null;
}

function buildSuggestedDocNumber(
  category: SekretarisDocCategory,
  count: number,
  isoDate: string,
  classificationCode?: string,
  natureCode: LetterNatureCode = 'B'
): string {
  if (category === 'Surat Keluar') {
    const isSkTrack = (classificationCode || '').trim() === '01.01';
    return buildOfficialLetterNumber({
      classificationCode,
      natureCode,
      sequenceNumber: isSkTrack ? Math.max(8, count + 1) : Math.max(130, count + 1),
      isoDate,
    });
  }

  const num = String(count + 1).padStart(3, '0');
  const { romanMonth, year } = getDateParts(isoDate);
  const prefix =
    category === 'Surat Masuk'
      ? 'SM'
      : category === 'Notulen Rapat'
        ? 'NOT-HF'
        : 'SK-HF';

  return `${num}/${prefix}/${romanMonth}/${year}`;
}

function syncOfficialLetterNumber(params: {
  currentDocNumber: string;
  classificationCode: string;
  natureCode: LetterNatureCode;
  isoDate: string;
  fallbackSeq: number;
  sequenceOverride?: number | string;
}): string {
  const trimmed = params.currentDocNumber.trim();
  const overrideRaw =
    params.sequenceOverride !== undefined
      ? String(params.sequenceOverride).replace(/\D/g, '')
      : '';
  const seq =
    (overrideRaw ? overrideRaw.padStart(3, '0') : null) ||
    extractLetterSequencePart(trimmed) ||
    String(Math.max(1, params.fallbackSeq)).padStart(3, '0');

  return buildOfficialLetterNumber({
    classificationCode: params.classificationCode,
    natureCode: params.natureCode,
    sequenceNumber: seq,
    isoDate: params.isoDate,
  });
}

const A4_WIDTH_PX = 794;
const A4_MIN_HEIGHT_PX = 1123;

interface OfficialLetterSheetProps {
  logoDataUrl?: string;
  docNumber: string;
  title: string;
  tentang?: string;
  isSk?: boolean;
  legalBasisPoints?: LegalBasisPoint[];
  summary: string;
  date: string;
  picName: string;
}

const OfficialLetterSheet: React.FC<OfficialLetterSheetProps> = ({
  logoDataUrl,
  docNumber,
  title,
  tentang = '',
  isSk = false,
  legalBasisPoints = [],
  summary,
  date,
  picName,
}) => {
  const formattedPengesahanDate = formatFullIndonesianDate(date);
  const outerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const cleanTentang = tentang.trim();
  const effectiveSkTentang = isSk ? cleanTentang.toUpperCase() : cleanTentang;
  const cleanTitle = title.trim();
  const showPerihal = Boolean(
    !isSk && cleanTitle && (!cleanTentang || cleanTitle !== cleanTentang)
  );
  const activeLegalPoints = legalBasisPoints.filter((pt) => pt.text.trim());
  const effectiveLogo = logoDataUrl?.trim() || SISMA_LOGO_PATH;

  useEffect(() => {
    const outerEl = outerRef.current;
    const frameEl = frameRef.current;
    const sheetEl = sheetRef.current;
    if (!outerEl || !frameEl || !sheetEl) return;

    const applyScale = () => {
      const availableWidth = outerEl.clientWidth;
      if (availableWidth <= 0) return;
      const scale = Math.min(1, availableWidth / A4_WIDTH_PX);
      const naturalHeight = Math.max(A4_MIN_HEIGHT_PX, sheetEl.scrollHeight);
      frameEl.style.width = `${Math.floor(A4_WIDTH_PX * scale)}px`;
      frameEl.style.height = `${Math.ceil(naturalHeight * scale)}px`;
      sheetEl.style.transform = scale < 1 ? `scale(${scale})` : 'none';
    };

    applyScale();
    const ro = new ResizeObserver(applyScale);
    ro.observe(outerEl);
    ro.observe(sheetEl);
    return () => ro.disconnect();
  }, [logoDataUrl, docNumber, title, tentang, isSk, legalBasisPoints, summary, date, picName]);

  return (
    <div ref={outerRef} className="a4-preview-outer w-full flex justify-center overflow-hidden">
      <div ref={frameRef} className="a4-preview-frame relative shrink-0">
        <div
          ref={sheetRef}
          className="a4-preview-scaler letter-print-sheet absolute top-0 left-0 origin-top-left w-[794px] min-h-[1123px] px-[67px] py-[50px] bg-white text-slate-950 font-times border border-slate-300 shadow-[0_2px_10px_rgba(15,23,42,0.08)]"
        >
          {isSk ? (
            <>
              {/* Kop Surat Khusus Surat Keputusan (01.01) */}
              <div className="flex items-center justify-between gap-4 mb-[28px] text-slate-950">
                <img
                  src={effectiveLogo}
                  alt="Logo Majlis Hijratulfata"
                  className="w-[88px] h-[88px] object-contain shrink-0"
                />
                <div className="flex-1 text-right leading-[1.35] min-w-0">
                  <p className="text-[16px] uppercase tracking-[0.01em]">
                    {SK_KOP_SURAT.line1}
                  </p>
                  <p className="text-[20px] font-extrabold uppercase tracking-[0.01em] mt-0.5">
                    {SK_KOP_SURAT.line2}
                  </p>
                  <p className="text-[12.5px] mt-1">
                    {SK_KOP_SURAT.line3}
                  </p>
                  <p className="text-[12.5px] mt-0.5">
                    {SK_KOP_SURAT.line4}
                  </p>
                  <p className="text-[12.5px]">
                    {SK_KOP_SURAT.line5Prefix}
                    <span className="text-[#0563c1] underline">
                      {SK_KOP_SURAT.line5Email}
                    </span>
                  </p>
                </div>
              </div>

              {/* Judul Surat Keputusan, Nomor & Tentang Terpusat */}
              <div className="text-center mb-[22px] text-slate-950">
                <h2 className="text-[19px] font-bold uppercase tracking-[0.02em]">
                  SURAT KEPUTUSAN
                </h2>
                <p className="text-[15px] mt-0.5">
                  Nomor : {docNumber.trim() || '...'}
                </p>
                <p className="text-[15px] mt-5 mb-3">Tentang :</p>
                {effectiveSkTentang ? (
                  <p className="text-[15px] leading-[1.45] uppercase whitespace-pre-line break-words">
                    {effectiveSkTentang}
                  </p>
                ) : (
                  <p className="text-[14.5px] italic text-slate-400 print:hidden">
                    Isi kolom Tentang terlebih dahulu...
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Patented Kop Surat */}
              <OfficialLetterhead logoDataUrl={logoDataUrl} className="mb-[30px]" />

              {/* Nomor Surat, Tentang & Perihal */}
              <div className="space-y-1.5 mb-[24px] text-[15.5px] leading-[1.45]">
                <div className="flex items-baseline gap-2.5">
                  <span className="w-[76px] shrink-0">Nomor</span>
                  <span>:</span>
                  <span className="font-semibold break-all">
                    {docNumber.trim() || '...'}
                  </span>
                </div>
                {cleanTentang && (
                  <div className="flex items-baseline gap-2.5">
                    <span className="w-[76px] shrink-0">Tentang</span>
                    <span>:</span>
                    <span className="font-semibold break-words">
                      {cleanTentang}
                    </span>
                  </div>
                )}
                {(showPerihal || !cleanTentang) && (
                  <div className="flex items-baseline gap-2.5">
                    <span className="w-[76px] shrink-0">Perihal</span>
                    <span>:</span>
                    <span className="font-semibold break-words">
                      {cleanTitle || '...'}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Dasar Hukum (Menimbang) */}
          {activeLegalPoints.length > 0 && (
            <div className="mb-[22px] text-[15px] leading-[1.48] text-slate-950">
              <p className="mb-1">Menimbang:</p>
              <div className="space-y-1.5">
                {activeLegalPoints.map((pt) => (
                  <div
                    key={pt.label}
                    className="grid grid-cols-[34px_18px_1fr] items-start"
                  >
                    <span className="pl-[10px]">{pt.label}</span>
                    <span>:</span>
                    <span className="text-left break-words">{pt.text.trim()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Isi Surat */}
          {summary.trim() ? (
            <div className="whitespace-pre-wrap leading-[1.58] break-words text-[15.5px] min-h-[180px] mb-[48px]">
              {summary.trim()}
            </div>
          ) : !isSk ? (
            <div className="whitespace-pre-wrap leading-[1.58] break-words text-[15.5px] min-h-[240px] mb-[48px]">
              Isi surat akan tampil di sini...
            </div>
          ) : (
            <div className="print:hidden text-slate-400 italic text-[14.5px] min-h-[140px] mb-[48px]">
              Isi diktum keputusan / lanjutan surat akan tampil di sini...
            </div>
          )}

          {/* Pengesahan */}
          <div className="flex justify-end pr-[12px]">
            <div className="text-center min-w-[215px] text-[15px] leading-[1.45]">
              <p>Malang, {formattedPengesahanDate}</p>
              <p className="mt-0.5">Mengetahui,</p>
              <p className="font-semibold">Kepala Majlis</p>
              <div className="h-[74px]" />
              <p className="text-[15.5px] font-bold underline decoration-slate-900 underline-offset-4">
                {picName.trim() || 'Kepala Majlis'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const SekretarisStatusText: React.FC<{ status: SekretarisDocStatus }> = ({ status }) => {
  if (status === 'Disahkan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Disahkan</span>
      </span>
    );
  }
  if (status === 'Diproses') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Diproses</span>
      </span>
    );
  }
  if (status === 'Diarsipkan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1277c9]">
        <Archive className="w-3.5 h-3.5 shrink-0" />
        <span>Diarsipkan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <FileText className="w-3.5 h-3.5 shrink-0" />
      <span>Draft</span>
    </span>
  );
};

export const SekretarisView: React.FC<SekretarisViewProps> = ({
  documents,
  activities = [],
  members,
  canEdit = false,
  defaultPicName = 'Sekretaris Majlis',
  letterLogoDataUrl: syncedLetterLogo = '',
  onUpdateLetterLogo,
  adminSessionToken,
  onSubPageTitleChange,
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const effectiveSyncedLogo = syncedLetterLogo?.trim() || readSavedLetterLogo();

  const activityOptions = useMemo(() => {
    const unique = new Set<string>();
    for (const act of activities) {
      if (act.title.trim()) unique.add(act.title.trim());
    }
    return Array.from(unique);
  }, [activities]);

  type SekretarisSubMenu = 'klasifikasi' | 'surat' | 'notulen' | 'lpjk';
  const [activeMenu, setActiveMenu] = useState<SekretarisSubMenu | null>(null);

  const openSubMenu = useCallback((menu: SekretarisSubMenu) => {
    setActiveMenu(menu);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const [categoryFilter, setCategoryFilter] = useState<'Semua' | SekretarisDocCategory>('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | SekretarisDocStatus>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [lpjkSubPageTitle, setLpjkSubPageTitle] = useState<string | null>(null);
  const lpjkReviewActive = Boolean(lpjkSubPageTitle);

  const handleLpjkReviewModeChange = useCallback(
    (reviewSubPageTitle: string | null) => {
      setLpjkSubPageTitle(reviewSubPageTitle);
    },
    []
  );

  // Streamlined Official Letter Builder state
  const [letterModalOpen, setLetterModalOpen] = useState(false);
  const [returnToHubOnLetterClose, setReturnToHubOnLetterClose] = useState(false);
  const [editingLetterId, setEditingLetterId] = useState<string | null>(null);
  const [letterLogoDataUrl, setLetterLogoDataUrl] = useState<string>(
    () => effectiveSyncedLogo
  );
  const [printNotice, setPrintNotice] = useState<string>('');

  useEffect(() => {
    if (syncedLetterLogo?.trim()) {
      persistSavedLetterLogo(syncedLetterLogo.trim());
      if (!letterModalOpen) {
        setLetterLogoDataUrl(syncedLetterLogo.trim());
      }
    }
  }, [syncedLetterLogo, letterModalOpen]);
  const [letterTypeCode, setLetterTypeCode] = useState('');
  const [letterNature, setLetterNature] = useState<LetterNatureCode>('B');
  const [letterNumber, setLetterNumber] = useState('');
  const [letterTentang, setLetterTentang] = useState('');
  const [letterLegalBasisA, setLetterLegalBasisA] = useState(DEFAULT_LEGAL_BASIS_A);
  const [letterLegalBasisB, setLetterLegalBasisB] = useState(DEFAULT_LEGAL_BASIS_B);
  const [editingLegalBasis, setEditingLegalBasis] = useState(false);
  const [letterSubject, setLetterSubject] = useState('');
  const [letterBody, setLetterBody] = useState('');
  const [letterDate, setLetterDate] = useState(toLocalIsoDate());
  const [letterSignerName, setLetterSignerName] = useState(defaultPicName);
  const [letterError, setLetterError] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const letterLogoInputRef = useRef<HTMLInputElement | null>(null);
  const letterHistorySectionRef = useRef<HTMLDivElement | null>(null);

  const selectedClassification = useMemo(
    () => findLetterClassificationByCode(letterTypeCode),
    [letterTypeCode]
  );
  const isSk0101 = letterTypeCode.trim() === '01.01';
  const activeLegalBasisPoints = useMemo<LegalBasisPoint[]>(
    () =>
      isSk0101
        ? [
            { label: 'a.', text: letterLegalBasisA },
            { label: 'b.', text: letterLegalBasisB },
          ]
        : [],
    [isSk0101, letterLegalBasisA, letterLegalBasisB]
  );

  const previousLetterNumber = useMemo(() => {
    const cleanCode = letterTypeCode.trim();
    const isSkTrack = cleanCode === '01.01';
    const currentSeqStr = extractLetterSequencePart(letterNumber);
    const currentSeqNum = currentSeqStr ? Number.parseInt(currentSeqStr, 10) : 0;

    const trackOutgoing = documents
      .filter((d) => {
        if (d.category !== 'Surat Keluar') return false;
        if (editingLetterId && d.id === editingLetterId) return false;
        const m = d.docNumber
          .trim()
          .match(/^([^/]+)\/(B|P|R|SR)-(\d+)\/MHF\/PRD\.VI\//i);
        if (!m) return false;
        const docIsSk = m[1].trim() === '01.01';
        if (docIsSk !== isSkTrack) return false;
        if (editingLetterId && currentSeqNum > 0) {
          const seqNum = Number.parseInt(m[3], 10);
          if (Number.isFinite(seqNum) && seqNum >= currentSeqNum) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ma = a.docNumber
          .trim()
          .match(/^[^/]+\/(?:B|P|R|SR)-(\d+)\/MHF\/PRD\.VI\//i);
        const mb = b.docNumber
          .trim()
          .match(/^[^/]+\/(?:B|P|R|SR)-(\d+)\/MHF\/PRD\.VI\//i);
        const sa = ma ? Number.parseInt(ma[1], 10) : 0;
        const sb = mb ? Number.parseInt(mb[1], 10) : 0;
        if (sb !== sa) return sb - sa;
        const cmp = b.date.localeCompare(a.date);
        if (cmp !== 0) return cmp;
        return b.id.localeCompare(a.id);
      });

    if (trackOutgoing.length > 0) {
      return trackOutgoing[0].docNumber;
    }

    const fallbackSeq =
      editingLetterId && currentSeqNum > 1
        ? currentSeqNum - 1
        : isSkTrack
          ? 7
          : 129;

    return buildOfficialLetterNumber({
      classificationCode: cleanCode || '00',
      natureCode: isSkTrack ? 'P' : 'B',
      sequenceNumber: fallbackSeq,
      isoDate: letterDate,
    });
  }, [documents, letterTypeCode, letterNumber, letterDate, editingLetterId]);

  // Full Official Letter Preview / Print Screen
  const [previewLetter, setPreviewLetter] = useState<SekretarisRecord | null>(null);
  const [downloadingPng, setDownloadingPng] = useState(false);

  // Full-Page Notulensi Rapat state (stored in sekretarisDocs with category 'Notulen Rapat')
  const [notulenFormOpen, setNotulenFormOpen] = useState(false);
  const [editingNotulen, setEditingNotulen] = useState<SekretarisRecord | null>(null);
  const [previewNotulen, setPreviewNotulen] = useState<SekretarisRecord | null>(null);

  const notulenDocs = useMemo(
    () => documents.filter((d) => d.category === 'Notulen Rapat'),
    [documents]
  );

  const letterHistoryDocs = useMemo(
    () => documents.filter((d) => d.category !== 'Notulen Rapat'),
    [documents]
  );

  const latestReviewableLetter = useMemo(() => {
    if (letterHistoryDocs.length <= 1) return letterHistoryDocs[0] || null;
    return [...letterHistoryDocs].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] || null;
  }, [letterHistoryDocs]);

  useEffect(() => {
    if (!previewLetter || !previewLetter.id.startsWith('PREVIEW-')) return;
    const saved = documents.find(
      (d) =>
        d.docNumber === previewLetter.docNumber &&
        d.title === previewLetter.title &&
        d.date === previewLetter.date
    );
    if (saved) {
      setPreviewLetter(saved);
    }
  }, [documents, previewLetter]);

  useEffect(() => {
    if (!previewNotulen || !previewNotulen.id.startsWith('PREVIEW-NOT-')) return;
    const saved = documents.find(
      (d) =>
        d.category === 'Notulen Rapat' &&
        d.docNumber === previewNotulen.docNumber &&
        d.title === previewNotulen.title &&
        d.date === previewNotulen.date
    );
    if (saved) {
      setPreviewNotulen(saved);
    }
  }, [documents, previewNotulen]);

  const activeLetterPage = Boolean(canEdit && letterModalOpen);
  const activeNotulenFormPage = Boolean(canEdit && notulenFormOpen);
  const activeNotulenPreviewPage = Boolean(
    !activeLetterPage && !activeNotulenFormPage && !lpjkReviewActive && previewNotulen
  );

  const baseSubMenuTitle =
    activeMenu === 'klasifikasi'
      ? 'Klasifikasi Kode Surat'
      : activeMenu === 'surat'
        ? 'Riwayat Persuratan'
        : activeMenu === 'notulen'
          ? 'Buat Notulen'
          : activeMenu === 'lpjk'
            ? 'Tambah Link LPJK'
            : null;

  useEffect(() => {
    const nextTitle = previewLetter
      ? 'Pratinjau Surat Resmi'
      : activeLetterPage
        ? editingLetterId
          ? 'Edit Surat Resmi'
          : 'Buat Surat Resmi'
        : activeNotulenFormPage
          ? editingNotulen
            ? 'Edit Notulen Rapat'
            : 'Buat Notulen Rapat'
          : activeNotulenPreviewPage
            ? 'Notulensi Rapat'
            : lpjkSubPageTitle || baseSubMenuTitle;
    onSubPageTitleChange?.(nextTitle);
  }, [
    activeLetterPage,
    editingLetterId,
    previewLetter,
    activeNotulenFormPage,
    editingNotulen,
    activeNotulenPreviewPage,
    lpjkSubPageTitle,
    baseSubMenuTitle,
    onSubPageTitleChange,
  ]);

  useEffect(() => {
    return () => {
      onSubPageTitleChange?.(null);
    };
  }, [onSubPageTitleChange]);

  const closeLetterForm = useCallback(() => {
    setLetterModalOpen(false);
    setReturnToHubOnLetterClose((shouldReturn) => {
      if (shouldReturn) {
        setActiveMenu(null);
      }
      return false;
    });
  }, []);

  useEffect(() => {
    if (!activeMenu) return;
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      setActiveMenu(null);
      setReturnToHubOnLetterClose(false);
      setLetterModalOpen(false);
      setPreviewLetter(null);
      setNotulenFormOpen(false);
      setEditingNotulen(null);
      setPreviewNotulen(null);
      setLpjkSubPageTitle(null);
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [activeMenu]);

  useEffect(() => {
    if (!previewLetter) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      setPreviewLetter(null);
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [previewLetter]);

  useEffect(() => {
    if (!activeLetterPage) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      closeLetterForm();
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [activeLetterPage, closeLetterForm]);

  // Legacy Archive Form Modal (for Surat Masuk / Notulen / Proposal & SK)
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SekretarisRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SekretarisRecord | null>(null);
  const [formError, setFormError] = useState('');

  const todayIso = toLocalIsoDate();
  const [formData, setFormData] = useState<Omit<SekretarisRecord, 'id'>>({
    docNumber: buildSuggestedDocNumber('Surat Keluar', documents.length, todayIso),
    title: '',
    category: 'Surat Keluar',
    date: todayIso,
    senderOrRecipient: '',
    picName: defaultPicName,
    status: 'Draft',
    summary: '',
    attachmentNote: '',
  });

  const stats = useMemo(() => {
    let suratMasuk = 0;
    let suratKeluar = 0;
    let notulen = 0;
    let proposalSk = 0;
    for (const doc of documents) {
      if (doc.category === 'Surat Masuk') suratMasuk += 1;
      else if (doc.category === 'Surat Keluar') suratKeluar += 1;
      else if (doc.category === 'Notulen Rapat') notulen += 1;
      else if (doc.category === 'Proposal & SK') proposalSk += 1;
    }
    return {
      total: documents.length,
      suratMasuk,
      suratKeluar,
      notulenAndSk: notulen + proposalSk,
    };
  }, [documents]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((item) => {
      const matchCategory = categoryFilter === 'Semua' || item.category === categoryFilter;
      const matchStatus = statusFilter === 'Semua' || item.status === statusFilter;
      const matchQuery =
        !q ||
        item.docNumber.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.senderOrRecipient.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.picName.toLowerCase().includes(q);
      return matchCategory && matchStatus && matchQuery;
    });
  }, [documents, categoryFilter, statusFilter, searchQuery]);

  const resolveDefaultSigner = () => {
    const headMember = members.find((m) => {
      const pos = m.position.trim().toLowerCase();
      return pos.includes('kepala') || pos.includes('ketua');
    });
    return headMember?.name || defaultPicName || 'Kepala Majlis';
  };

  const openLetterCreatorModal = () => {
    if (!canEdit) return;
    const today = toLocalIsoDate();
    const nextSeq = getNextOutgoingSequence(documents, today, '');
    const defaultNature: LetterNatureCode = 'B';
    setEditingLetterId(null);
    setLetterLogoDataUrl(effectiveSyncedLogo);
    setLetterTypeCode('');
    setLetterNature(defaultNature);
    setLetterNumber(
      buildOfficialLetterNumber({
        classificationCode: '',
        natureCode: defaultNature,
        sequenceNumber: nextSeq,
        isoDate: today,
      })
    );
    setLetterTentang('');
    setLetterLegalBasisA(DEFAULT_LEGAL_BASIS_A);
    setLetterLegalBasisB(DEFAULT_LEGAL_BASIS_B);
    setEditingLegalBasis(false);
    setLetterSubject('');
    setLetterBody('');
    setLetterDate(today);
    setLetterSignerName(resolveDefaultSigner());
    setLetterError('');
    setLetterModalOpen(true);
  };

  const openLetterEditorModal = (item: SekretarisRecord) => {
    if (!canEdit) return;
    const parsedMeta = parseOutgoingLetterMeta(item);
    const detectedNature = extractLetterNatureCode(item.docNumber) || 'B';
    setEditingLetterId(item.id);
    setLetterLogoDataUrl(item.letterLogoDataUrl || effectiveSyncedLogo);
    setLetterTypeCode(parsedMeta.code);
    setLetterNature(detectedNature);
    setLetterNumber(item.docNumber);
    setLetterTentang(parsedMeta.tentang);
    setLetterLegalBasisA(parsedMeta.legalBasisA || DEFAULT_LEGAL_BASIS_A);
    setLetterLegalBasisB(parsedMeta.legalBasisB || DEFAULT_LEGAL_BASIS_B);
    setEditingLegalBasis(false);
    setLetterSubject(item.title);
    setLetterBody(item.summary);
    setLetterDate(item.date || toLocalIsoDate());
    setLetterSignerName(item.picName || resolveDefaultSigner());
    setLetterError('');
    setPreviewLetter(null);
    setLetterModalOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectLetterType = (nextCode: string) => {
    const cleanNext = nextCode.trim();
    const isNextSk = cleanNext === '01.01';
    const crossedTrack = (letterTypeCode.trim() === '01.01') !== isNextSk;
    const nextTrackSeq = getNextOutgoingSequence(
      documents,
      letterDate,
      cleanNext,
      editingLetterId
    );
    const nextNature: LetterNatureCode = isNextSk ? 'P' : 'B';

    setLetterTypeCode(nextCode);
    setLetterNature(nextNature);
    if (isNextSk) {
      setLetterLegalBasisA((prev) => prev.trim() || DEFAULT_LEGAL_BASIS_A);
      setLetterLegalBasisB((prev) => prev.trim() || DEFAULT_LEGAL_BASIS_B);
    } else {
      setEditingLegalBasis(false);
    }

    setLetterNumber((prev) =>
      syncOfficialLetterNumber({
        currentDocNumber: prev,
        classificationCode: nextCode,
        natureCode: nextNature,
        isoDate: letterDate,
        fallbackSeq: nextTrackSeq,
        sequenceOverride: !editingLetterId || crossedTrack ? nextTrackSeq : undefined,
      })
    );
    if (letterError) setLetterError('');
  };

  const handleSelectLetterNature = (nextNature: LetterNatureCode) => {
    setLetterNature(nextNature);
    const fallbackSeq = getNextOutgoingSequence(
      documents,
      letterDate,
      letterTypeCode,
      editingLetterId
    );
    setLetterNumber((prev) =>
      syncOfficialLetterNumber({
        currentDocNumber: prev,
        classificationCode: letterTypeCode,
        natureCode: nextNature,
        isoDate: letterDate,
        fallbackSeq,
      })
    );
    if (letterError) setLetterError('');
  };

  const handleLetterDateChange = (nextDate: string) => {
    setLetterDate(nextDate);
    if (
      !editingLetterId ||
      Boolean(extractLetterNatureCode(letterNumber))
    ) {
      const fallbackSeq = getNextOutgoingSequence(
        documents,
        nextDate,
        letterTypeCode,
        editingLetterId
      );
      setLetterNumber((prev) =>
        syncOfficialLetterNumber({
          currentDocNumber: prev,
          classificationCode: letterTypeCode,
          natureCode: letterNature,
          isoDate: nextDate,
          fallbackSeq,
        })
      );
    }
  };

  const handleLetterLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setLetterError('Logo harus berupa file gambar (PNG, JPG, atau WEBP).');
      return;
    }
    setLogoUploading(true);
    setLetterError('');
    try {
      const resized = await resizeLetterLogoDataUrl(file, 240);
      setLetterLogoDataUrl(resized);
      persistSavedLetterLogo(resized);
      onUpdateLetterLogo?.(resized);
    } catch (err: unknown) {
      setLetterError(
        err instanceof Error ? err.message : 'Gagal memuat gambar logo surat.'
      );
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSaveLetter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (isSk0101 && !letterTentang.trim()) {
      setLetterError('Kolom Tentang wajib diisi terlebih dahulu.');
      return;
    }
    const effectiveTitle =
      letterSubject.trim() ||
      (isSk0101
        ? letterTentang.trim().split('\n')[0] || 'Surat Keputusan Pengurus'
        : '');
    if (!letterNumber.trim() || !effectiveTitle || (!isSk0101 && !letterBody.trim())) {
      setLetterError(
        isSk0101
          ? 'Nomor surat dan kolom Tentang wajib diisi.'
          : 'Nomor surat, perihal, dan isi surat wajib diisi.'
      );
      return;
    }
    if (!letterDate || !letterSignerName.trim()) {
      setLetterError('Tanggal pengesahan dan atas nama pengesahan wajib diisi.');
      return;
    }

    const existingRecord = editingLetterId
      ? documents.find((d) => d.id === editingLetterId)
      : undefined;

    const existingWasClassification = Boolean(
      extractLetterCodeFromText(existingRecord?.attachmentNote)
    );
    const classificationNote = serializeOutgoingLetterAttachmentNote({
      classificationCode: letterTypeCode,
      tentang: letterTentang,
      legalBasisA: letterLegalBasisA,
      legalBasisB: letterLegalBasisB,
      fallbackNote: existingWasClassification
        ? undefined
        : existingRecord?.attachmentNote,
    });

    const payload: Omit<SekretarisRecord, 'id'> = {
      docNumber: letterNumber.trim(),
      title: effectiveTitle,
      category: existingRecord?.category || 'Surat Keluar',
      date: letterDate,
      senderOrRecipient: existingRecord?.senderOrRecipient || 'Surat Resmi Majlis',
      picName: letterSignerName.trim(),
      status: existingRecord?.status || 'Disahkan',
      summary: letterBody.trim(),
      attachmentNote: classificationNote,
      letterLogoDataUrl: letterLogoDataUrl.trim() || undefined,
    };

    if (editingLetterId) {
      const updatedRecord: SekretarisRecord = { ...payload, id: editingLetterId };
      onUpdate(updatedRecord);
      setPreviewLetter(updatedRecord);
    } else {
      onAdd(payload);
      setPreviewLetter({ ...payload, id: `PREVIEW-${Date.now()}` });
    }
    if (categoryFilter !== 'Semua' && categoryFilter !== payload.category) {
      setCategoryFilter('Semua');
    }
    if (statusFilter !== 'Semua' && statusFilter !== payload.status) {
      setStatusFilter('Semua');
    }
    if (searchQuery.trim()) {
      setSearchQuery('');
    }
    setActiveMenu('surat');
    setReturnToHubOnLetterClose(false);
    setLetterModalOpen(false);
  };

  const openNotulenCreator = () => {
    if (!canEdit) return;
    setEditingNotulen(null);
    setNotulenFormOpen(true);
  };

  const openNotulenEditor = (item: SekretarisRecord) => {
    if (!canEdit) return;
    setEditingNotulen(item);
    setPreviewNotulen(null);
    setNotulenFormOpen(true);
  };

  const handleSaveNotulen = (
    payload: Omit<SekretarisRecord, 'id'>,
    editingId?: string
  ) => {
    if (!canEdit) return;
    if (editingId) {
      const updatedRecord: SekretarisRecord = { ...payload, id: editingId };
      onUpdate(updatedRecord);
      setPreviewNotulen(updatedRecord);
    } else {
      onAdd(payload);
      setPreviewNotulen({ ...payload, id: `PREVIEW-NOT-${Date.now()}` });
    }
    setNotulenFormOpen(false);
    setEditingNotulen(null);
  };

  const handleNotulenStatusChange = (
    item: SekretarisRecord,
    nextStatus: SekretarisDocStatus
  ) => {
    if (!canEdit) return;
    const updated = { ...item, status: nextStatus };
    onUpdate(updated);
    setPreviewNotulen(updated);
  };

  const openArchiveEditModal = (item: SekretarisRecord) => {
    if (!canEdit) return;
    if (item.category === 'Notulen Rapat') {
      openNotulenEditor(item);
      return;
    }
    if (item.category === 'Surat Keluar' || Boolean(item.letterLogoDataUrl)) {
      openLetterEditorModal(item);
      return;
    }
    setEditingItem(item);
    setFormData({
      docNumber: item.docNumber,
      title: item.title,
      category: item.category,
      date: item.date,
      senderOrRecipient: item.senderOrRecipient,
      picName: item.picName,
      status: item.status,
      summary: item.summary,
      attachmentNote: item.attachmentNote || '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const handleArchiveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!formData.docNumber.trim() || !formData.title.trim()) {
      setFormError('Nomor dokumen dan perihal/judul wajib diisi.');
      return;
    }
    const cleanPayload: Omit<SekretarisRecord, 'id'> = {
      docNumber: formData.docNumber.trim(),
      title: formData.title.trim(),
      category: formData.category,
      date: formData.date || todayIso,
      senderOrRecipient: formData.senderOrRecipient.trim() || '-',
      picName: formData.picName.trim() || defaultPicName || 'Sekretaris Majlis',
      status: formData.status,
      summary: formData.summary.trim(),
      attachmentNote: formData.attachmentNote?.trim() || undefined,
      letterLogoDataUrl: editingItem?.letterLogoDataUrl,
    };

    if (editingItem) {
      onUpdate({ ...cleanPayload, id: editingItem.id });
    } else {
      onAdd(cleanPayload);
    }
    setFormModalOpen(false);
  };

  const handleQuickStatusUpdate = (item: SekretarisRecord, nextStatus: SekretarisDocStatus) => {
    if (!canEdit) return;
    const updated = { ...item, status: nextStatus };
    onUpdate(updated);
    setPreviewLetter(updated);
  };

  const handleDownloadLetterPng = async (item: SekretarisRecord) => {
    setDownloadingPng(true);
    try {
      const meta = parseOutgoingLetterMeta(item);
      const legalPoints: LegalBasisPoint[] =
        meta.code === '01.01'
          ? [
              { label: 'a.', text: meta.legalBasisA || DEFAULT_LEGAL_BASIS_A },
              { label: 'b.', text: meta.legalBasisB || DEFAULT_LEGAL_BASIS_B },
            ]
          : [];
      await downloadOfficialLetterPng({
        logoDataUrl: item.letterLogoDataUrl || effectiveSyncedLogo,
        docNumber: item.docNumber,
        title: item.title,
        tentang: meta.tentang,
        isSk: meta.code === '01.01',
        legalBasisPoints: legalPoints,
        summary: item.summary,
        date: item.date,
        picName: item.picName,
      });
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'ID',
      'Nomor Surat',
      'Tanggal Pengesahan',
      'Kategori',
      'Perihal',
      'Asal / Tujuan',
      'Atas Nama Pengesahan',
      'Status',
      'Isi Surat',
      'Lampiran',
    ];
    const escapeCell = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const rows = filtered.map((doc) =>
      [
        doc.id,
        doc.docNumber,
        doc.date,
        doc.category,
        doc.title,
        doc.senderOrRecipient,
        doc.picName,
        doc.status,
        doc.summary,
        doc.attachmentNote || '',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csvContent = [header.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
    void triggerDownloadBlob(blob, `administrasi-sekretaris-${toLocalIsoDate()}.csv`);
  };

  return (
    <div className="space-y-4">
      {/* Full-Page Official Letter Builder (Create / Edit) */}
      {activeLetterPage && !previewLetter && (
        <section data-sisma-subpage="true" className="no-print space-y-4 animate-sisma-slide-in">
          <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={closeLetterForm}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali</span>
              </button>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#0e62a8] truncate">
                  Administrasi Sekretaris
                </p>
                <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
                  {editingLetterId ? 'Edit Surat Resmi' : 'Buat Surat Resmi'}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                letterHistorySectionRef.current?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'start',
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors shrink-0 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>Riwayat Persuratan ({letterHistoryDocs.length})</span>
            </button>
          </div>

          <form
            onSubmit={handleSaveLetter}
            className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 sm:p-6 space-y-5"
          >
            {letterError && (
              <div className="p-3 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
                {letterError}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6">
              {/* 6 Requested Letter Inputs */}
              <div className="lg:col-span-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    1. Logo Kop Surat
                  </label>
                  <input
                    ref={letterLogoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/webp"
                    onChange={(e) => void handleLetterLogoFileChange(e)}
                    className="hidden"
                  />
                  <div className="flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-sm">
                    {letterLogoDataUrl ? (
                      <img
                        src={letterLogoDataUrl}
                        alt="Pratinjau logo surat"
                        className="w-12 h-12 object-contain bg-white border border-slate-200 rounded-sm p-1 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 bg-white border border-dashed border-slate-300 rounded-sm flex items-center justify-center text-slate-400 shrink-0">
                        <ImagePlus className="w-5 h-5" />
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={logoUploading}
                        onClick={() => letterLogoInputRef.current?.click()}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {logoUploading
                          ? 'Memproses...'
                          : letterLogoDataUrl
                            ? 'Ganti Logo'
                            : 'Upload Logo'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLetterLogoDataUrl(SISMA_LOGO_PATH);
                          persistSavedLetterLogo(SISMA_LOGO_PATH);
                          onUpdateLetterLogo?.(SISMA_LOGO_PATH);
                        }}
                        className="px-2.5 py-1.5 text-[11px] font-medium text-[#0e6cb6] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                      >
                        Logo Majlis
                      </button>
                      {letterLogoDataUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setLetterLogoDataUrl('');
                            persistSavedLetterLogo('');
                            onUpdateLetterLogo?.('');
                          }}
                          className="px-2 py-1.5 text-[11px] font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm transition-colors cursor-pointer"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="sisma-prev-letter-number"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                  >
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>Nomor Surat Sebelumnya</span>
                  </label>
                  <input
                    id="sisma-prev-letter-number"
                    type="text"
                    value={previousLetterNumber}
                    readOnly
                    disabled
                    aria-readonly="true"
                    className="w-full px-3 py-2.5 text-xs sm:text-sm font-mono bg-slate-100 text-slate-600 border border-slate-300 rounded-sm cursor-not-allowed select-all focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 lg:grid-cols-12 gap-3">
                  <div className="sm:col-span-8">
                    <label
                      htmlFor="sisma-letter-type"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Jenis Surat
                    </label>
                    <select
                      id="sisma-letter-type"
                      value={letterTypeCode}
                      onChange={(e) => handleSelectLetterType(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-sm text-slate-800 focus:outline-none focus:border-[#1277c9] cursor-pointer"
                    >
                      <option value="">-- Pilih Jenis Surat --</option>
                      {LETTER_CLASSIFICATION_GROUPS.map((group) => (
                        <optgroup
                          key={group.code}
                          label={`${group.code} : ${group.title}`}
                        >
                          {group.items.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.code} — {item.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="sisma-letter-class-code"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Kode Surat
                    </label>
                    <input
                      id="sisma-letter-class-code"
                      type="text"
                      value={selectedClassification?.code || ''}
                      readOnly
                      placeholder="Otomatis"
                      aria-readonly="true"
                      className={`w-full px-3 py-2.5 text-sm font-mono font-bold rounded-sm border focus:outline-none cursor-default ${
                        selectedClassification
                          ? 'bg-sky-50/80 text-[#0e62a8] border-sky-300'
                          : 'bg-slate-100 text-slate-500 border-slate-300'
                      }`}
                    />
                  </div>
                </div>
                {selectedClassification && (
                  <p className="-mt-2 text-[11px] text-[#0e62a8] bg-sky-50/60 border border-sky-100 rounded-sm px-2.5 py-1.5">
                    Klasifikasi{' '}
                    <span className="font-mono font-semibold">
                      {selectedClassification.groupCode}
                    </span>{' '}
                    · {selectedClassification.groupTitle}
                  </p>
                )}

                <div>
                  <label
                    htmlFor="sisma-letter-nature"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Sifat Surat
                  </label>
                  <select
                    id="sisma-letter-nature"
                    value={letterNature}
                    onChange={(e) =>
                      handleSelectLetterNature(e.target.value as LetterNatureCode)
                    }
                    className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-sm text-slate-800 focus:outline-none focus:border-[#1277c9] cursor-pointer"
                  >
                    {LETTER_NATURE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sisma-letter-number"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                  >
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>2. Nomor Surat</span>
                  </label>
                  <input
                    id="sisma-letter-number"
                    type="text"
                    value={letterNumber}
                    readOnly
                    disabled
                    aria-readonly="true"
                    className="w-full px-3 py-2.5 text-sm font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-300 rounded-sm cursor-not-allowed select-all focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Terisi otomatis dari Jenis Surat (format:{' '}
                    <span className="font-mono text-slate-600">
                      kode/sifat-urut/MHF/PRD.VI/bulan/tahun
                    </span>
                    )
                  </p>
                </div>

                {isSk0101 && (
                  <>
                    <div>
                      <label
                        htmlFor="sisma-letter-tentang"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Tentang
                      </label>
                      <textarea
                        id="sisma-letter-tentang"
                        rows={3}
                        value={letterTentang}
                        onChange={(e) => setLetterTentang(e.target.value)}
                        placeholder="Isi judul/tentang Surat Keputusan..."
                        required={isSk0101}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                      />
                    </div>

                    <div className="border border-slate-200 rounded-sm bg-slate-50/75 overflow-hidden">
                      <div className="px-3 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Scale className="w-3.5 h-3.5 text-[#0e62a8] shrink-0" />
                          <span className="text-xs font-bold text-[#222d32] truncate">
                            Dasar Hukum
                          </span>
                          <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#0e62a8] bg-sky-50 border border-sky-200 rounded-sm shrink-0">
                            01.01
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {(letterLegalBasisA !== DEFAULT_LEGAL_BASIS_A ||
                            letterLegalBasisB !== DEFAULT_LEGAL_BASIS_B) && (
                            <button
                              type="button"
                              onClick={() => {
                                setLetterLegalBasisA(DEFAULT_LEGAL_BASIS_A);
                                setLetterLegalBasisB(DEFAULT_LEGAL_BASIS_B);
                              }}
                              title="Kembalikan teks dasar hukum bawaan"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingLegalBasis((prev) => !prev)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>{editingLegalBasis ? 'Selesai' : 'Ubah'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="p-3">
                        {editingLegalBasis ? (
                          <div className="space-y-2.5">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Menimbang Poin a.
                              </label>
                              <textarea
                                rows={3}
                                value={letterLegalBasisA}
                                onChange={(e) => setLetterLegalBasisA(e.target.value)}
                                className="w-full px-2.5 py-2 text-xs font-times leading-relaxed bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Menimbang Poin b.
                              </label>
                              <textarea
                                rows={3}
                                value={letterLegalBasisB}
                                onChange={(e) => setLetterLegalBasisB(e.target.value)}
                                className="w-full px-2.5 py-2 text-xs font-times leading-relaxed bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="bg-white border border-slate-200/80 rounded-sm p-3 font-times text-[12.5px] leading-[1.52] text-slate-900">
                            <p className="mb-1">Menimbang:</p>
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-[24px_12px_1fr] items-start">
                                <span className="pl-1">a.</span>
                                <span>:</span>
                                <span className="text-left break-words">
                                  {letterLegalBasisA}
                                </span>
                              </div>
                              <div className="grid grid-cols-[24px_12px_1fr] items-start">
                                <span className="pl-1">b.</span>
                                <span>:</span>
                                <span className="text-left break-words">
                                  {letterLegalBasisB}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    3. Perihal
                  </label>
                  <input
                    type="text"
                    value={letterSubject}
                    onChange={(e) => setLetterSubject(e.target.value)}
                    placeholder={
                      isSk0101
                        ? 'Opsional jika sudah mengisi Tentang'
                        : 'Contoh: Undangan Rapat Koordinasi Majlis'
                    }
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required={!isSk0101}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    4. Isi Surat
                  </label>
                  <textarea
                    rows={6}
                    value={letterBody}
                    onChange={(e) => setLetterBody(e.target.value)}
                    placeholder={
                      isSk0101
                        ? 'Opsional: isi diktum lanjutan seperti MEMUTUSKAN: / Menetapkan...'
                        : "Assalamu'alaikum Wr. Wb.\n\nDengan hormat, mengharap kehadiran..."
                    }
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required={!isSk0101}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      5. Tanggal, Bulan, Tahun Pengesahan
                    </label>
                    <input
                      type="date"
                      value={letterDate}
                      onChange={(e) => handleLetterDateChange(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                      required
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Format pengesahan: <strong>Malang, {formatFullIndonesianDate(letterDate)}</strong>
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      6. Mengetahui, Kepala Majlis
                    </label>
                    <input
                      type="text"
                      value={letterSignerName}
                      onChange={(e) => setLetterSignerName(e.target.value)}
                      placeholder="Masukkan nama Kepala Majlis"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Live Preview with Patented Kop Surat */}
              <div className="lg:col-span-7 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#222d32]">
                    Pratinjau Surat (Kop Surat Paten)
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-semibold font-mono text-[#0e62a8] bg-sky-50 border border-sky-200 rounded-sm">
                    A4 · 210 × 297 mm
                  </span>
                </div>
                <div className="bg-slate-100 p-2 sm:p-4 rounded-sm border border-slate-200">
                  <OfficialLetterSheet
                    logoDataUrl={letterLogoDataUrl}
                    docNumber={letterNumber}
                    title={letterSubject}
                    tentang={isSk0101 ? letterTentang : ''}
                    isSk={isSk0101}
                    legalBasisPoints={activeLegalBasisPoints}
                    summary={letterBody}
                    date={letterDate}
                    picName={letterSignerName}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeLetterForm}
                className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors cursor-pointer"
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>{editingLetterId ? 'Simpan Perubahan Surat' : 'Simpan & Lihat Surat'}</span>
              </button>
            </div>
          </form>

          {/* Riwayat Persuratan langsung pada halaman Buat Surat */}
          <div
            ref={letterHistorySectionRef}
            className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-sm bg-sky-50 border border-sky-200 text-[#0e62a8] flex items-center justify-center shrink-0 mt-0.5">
                  <History className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[#222d32]">
                      Riwayat Persuratan
                    </h3>
                    <span className="px-2 py-0.5 text-[11px] font-mono font-semibold text-[#0e62a8] bg-sky-50 border border-sky-200 rounded-sm tabular-nums">
                      {letterHistoryDocs.length} Surat
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Setiap surat yang disimpan melalui Simpan &amp; Lihat Surat otomatis masuk ke daftar ini.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReturnToHubOnLetterClose(false);
                  setLetterModalOpen(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-sm transition-colors shrink-0 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Buka Arsip Lengkap</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                    <th className="py-2.5 px-4 whitespace-nowrap">Nomor Surat</th>
                    <th className="py-2.5 px-4">Perihal &amp; Isi Ringkas</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Pengesahan</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {letterHistoryDocs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 px-4 text-center">
                        <p className="text-xs sm:text-sm font-medium text-slate-600">
                          Belum ada riwayat persuratan tersimpan.
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          Isi formulir di atas lalu klik Simpan &amp; Lihat Surat untuk mencatat surat pertama.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    letterHistoryDocs.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                          {item.docNumber}
                        </td>
                        <td className="py-2.5 px-4 min-w-[200px] align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(() => {
                              const code =
                                extractLetterCodeFromText(item.attachmentNote) ||
                                extractLetterCodeFromText(item.docNumber);
                              if (!code) return null;
                              return (
                                <span className="px-1.5 py-0.5 text-[10.5px] font-bold font-mono text-[#0e62a8] bg-sky-50 border border-sky-200/80 rounded-sm shrink-0 tabular-nums">
                                  {code}
                                </span>
                              );
                            })()}
                            <p className="font-medium text-slate-800">{item.title}</p>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                            {item.summary || item.senderOrRecipient}
                          </p>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap align-top">
                          {item.picName}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                          {formatIndonesianDate(item.date)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-top">
                          <SekretarisStatusText status={item.status} />
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap align-top">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewLetter(item)}
                              title="Review surat & unduh"
                              aria-label={`Review surat ${item.title}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-[#1277c9] hover:bg-[#0e62a8] text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Review</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openLetterEditorModal(item)}
                              title="Edit surat"
                              aria-label={`Edit ${item.title}`}
                              className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              title="Hapus surat"
                              aria-label={`Hapus ${item.title}`}
                              className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Full-Page Notulensi Rapat Form (Create / Edit) */}
      {activeNotulenFormPage && (
        <NotulensiFormPage
          editingRecord={editingNotulen}
          existingCount={notulenDocs.length}
          existingRecords={notulenDocs}
          defaultNotulis={defaultPicName}
          defaultLeader={resolveDefaultSigner()}
          syncedLogoUrl={effectiveSyncedLogo}
          onCancel={() => {
            setNotulenFormOpen(false);
            setEditingNotulen(null);
          }}
          onSave={handleSaveNotulen}
        />
      )}

      {/* Full-Page Notulensi Rapat Viewer & Print Sheet */}
      {activeNotulenPreviewPage && previewNotulen && (
        <NotulensiPreviewPage
          record={previewNotulen}
          defaultLeader={resolveDefaultSigner()}
          syncedLogoUrl={effectiveSyncedLogo}
          canEdit={canEdit}
          onBack={() => setPreviewNotulen(null)}
          onEdit={(rec) => openNotulenEditor(rec)}
          onDelete={(rec) => setDeleteTarget(rec)}
          onStatusChange={handleNotulenStatusChange}
        />
      )}

      {/* Official Letter Viewer & Print Sheet */}
      {!activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive &&
        previewLetter && (
        <section data-sisma-subpage="true" className="space-y-3">
          <div className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setPreviewLetter(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali</span>
              </button>
              <div className="min-w-0">
                <p className="text-xs font-mono text-slate-500 truncate">
                  {previewLetter.docNumber}
                </p>
                <h2 className="text-sm font-semibold text-[#222d32] truncate">
                  {previewLetter.title}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canEdit && !previewLetter.id.startsWith('PREVIEW-') && (
                <>
                  <button
                    type="button"
                    onClick={() => openLetterEditorModal(previewLetter)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#f39c12] hover:bg-[#d9870a] rounded-sm transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit Surat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(previewLetter)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={downloadingPng}
                onClick={() => void handleDownloadLetterPng(previewLetter)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-60 rounded-sm transition-colors cursor-pointer"
              >
                <FileImage className="w-3.5 h-3.5" />
                <span>{downloadingPng ? 'Membuat Gambar...' : 'Unduh Surat (PNG)'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void triggerPrintDocument(`Surat-${previewLetter.docNumber || 'Majlis'}`).then(
                    (res) => {
                      if (!res.ok && res.message) {
                        setPrintNotice(res.message);
                      } else {
                        setPrintNotice('');
                      }
                    }
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak / PDF</span>
              </button>
            </div>
          </div>

          {printNotice && (
            <div className="no-print p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
              {printNotice}
            </div>
          )}

          {canEdit && !previewLetter.id.startsWith('PREVIEW-') && (
            <div className="no-print bg-white border border-slate-200/90 rounded-sm px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-600">Status Dokumen:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleQuickStatusUpdate(previewLetter, st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-sm border transition-colors cursor-pointer ${
                      previewLetter.status === st
                        ? 'bg-[#1277c9] text-white border-[#1277c9]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="print-container max-w-[820px] mx-auto">
            {(() => {
              const previewMeta = parseOutgoingLetterMeta(previewLetter);
              const previewLegalPoints: LegalBasisPoint[] =
                previewMeta.code === '01.01'
                  ? [
                      {
                        label: 'a.',
                        text: previewMeta.legalBasisA || DEFAULT_LEGAL_BASIS_A,
                      },
                      {
                        label: 'b.',
                        text: previewMeta.legalBasisB || DEFAULT_LEGAL_BASIS_B,
                      },
                    ]
                  : [];
              return (
                <OfficialLetterSheet
                  logoDataUrl={previewLetter.letterLogoDataUrl || effectiveSyncedLogo}
                  docNumber={previewLetter.docNumber}
                  title={previewLetter.title}
                  tentang={previewMeta.tentang}
                  isSk={previewMeta.code === '01.01'}
                  legalBasisPoints={previewLegalPoints}
                  summary={previewLetter.summary}
                  date={previewLetter.date}
                  picName={previewLetter.picName}
                />
              );
            })()}
          </div>
        </section>
      )}

      {/* Sekretaris 4-Menu Hub (shown when Menu Sekretaris is first clicked) */}
      {!activeMenu &&
        !activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive &&
        !previewLetter && (
          <section className="no-print space-y-4 animate-sisma-slide-in">
            <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0e62a8]">
                    Administrasi Sekretaris
                  </p>
                  <h2 className="text-base sm:text-lg font-bold text-[#222d32] mt-0.5">
                    Pilih Menu Layanan Kesekretariatan
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Silakan pilih salah satu menu di bawah ini untuk membuka halaman terkait.
                  </p>
                </div>
                <span className="self-start sm:self-center px-2.5 py-1 text-[11px] font-mono font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-sm tabular-nums">
                  {stats.total} Total Dokumen
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4 mt-4">
                <button
                  type="button"
                  onClick={() => openSubMenu('klasifikasi')}
                  className="group text-left bg-white hover:bg-sky-50/40 border border-slate-200 hover:border-[#1277c9] rounded-sm p-4 sm:p-5 shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-sm bg-sky-50 border border-sky-200 text-[#1277c9] flex items-center justify-center shrink-0 group-hover:bg-[#1277c9] group-hover:text-white group-hover:border-[#1277c9] transition-colors">
                      <Hash className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#222d32] group-hover:text-[#0e62a8] transition-colors">
                        Klasifikasi Kode Surat
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Lihat daftar pedoman kode klasifikasi surat resmi Majlis (00–05), cari kode, dan salin cepat.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono font-medium text-slate-600 tabular-nums">
                      6 Kategori · 26 Kode
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1277c9]">
                      <span>Buka Menu</span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (canEdit) {
                      setActiveMenu('surat');
                      setReturnToHubOnLetterClose(true);
                      openLetterCreatorModal();
                    } else {
                      openSubMenu('surat');
                    }
                  }}
                  className="group text-left bg-white hover:bg-emerald-50/40 border border-slate-200 hover:border-[#00a65a] rounded-sm p-4 sm:p-5 shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-sm bg-emerald-50 border border-emerald-200 text-[#008d4c] flex items-center justify-center shrink-0 group-hover:bg-[#00a65a] group-hover:text-white group-hover:border-[#00a65a] transition-colors">
                      <FilePlus2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#222d32] group-hover:text-[#008d4c] transition-colors">
                        Buat Surat
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Buat surat resmi &amp; SK dengan kop surat paten, penomoran otomatis, serta kelola arsip surat.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono font-medium text-slate-600 tabular-nums">
                      {stats.suratKeluar} Surat Keluar · {stats.suratMasuk} Masuk
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#008d4c]">
                      <span>Buka Menu</span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openSubMenu('notulen')}
                  className="group text-left bg-white hover:bg-amber-50/40 border border-slate-200 hover:border-[#f39c12] rounded-sm p-4 sm:p-5 shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-sm bg-amber-50 border border-amber-200 text-[#d97706] flex items-center justify-center shrink-0 group-hover:bg-[#f39c12] group-hover:text-white group-hover:border-[#f39c12] transition-colors">
                      <ClipboardList className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#222d32] group-hover:text-[#b45309] transition-colors">
                        Buat Notulen
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Catat notulensi rapat majlis, daftar hadir, pokok pembahasan, keputusan, &amp; cetak PDF.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono font-medium text-slate-600 tabular-nums">
                      {notulenDocs.length} Notulen Rapat
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#d97706]">
                      <span>Buka Menu</span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openSubMenu('lpjk')}
                  className="group text-left bg-white hover:bg-indigo-50/40 border border-slate-200 hover:border-[#0e6cb6] rounded-sm p-4 sm:p-5 shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-sm bg-sky-50 border border-sky-200 text-[#0e6cb6] flex items-center justify-center shrink-0 group-hover:bg-[#0e6cb6] group-hover:text-white group-hover:border-[#0e6cb6] transition-colors">
                      <Link2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#222d32] group-hover:text-[#0e6cb6] transition-colors">
                        Tambah Link LPJK
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Simpan &amp; pantau tautan Google Docs/Sheets/Drive atau upload file PDF dokumen LPJK kegiatan.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono font-medium text-slate-600">
                      Tautan &amp; PDF LPJK
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0e6cb6]">
                      <span>Buka Menu</span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openSubMenu('surat')}
                  className="group text-left bg-white hover:bg-slate-50/80 border border-slate-200 hover:border-[#222d32] rounded-sm p-4 sm:p-5 shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-sm bg-slate-100 border border-slate-200 text-[#222d32] flex items-center justify-center shrink-0 group-hover:bg-[#222d32] group-hover:text-white group-hover:border-[#222d32] transition-colors">
                      <History className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#222d32] transition-colors">
                        Riwayat Persuratan
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Lihat seluruh riwayat surat masuk, surat keluar, &amp; SK, filter status, serta ekspor arsip CSV.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono font-medium text-slate-600 tabular-nums">
                      {stats.total} Arsip Persuratan
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#222d32]">
                      <span>Buka Riwayat</span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (latestReviewableLetter) {
                      setPreviewLetter(latestReviewableLetter);
                    } else {
                      openSubMenu('surat');
                    }
                  }}
                  className="group text-left bg-white hover:bg-sky-50/40 border border-slate-200 hover:border-[#1277c9] rounded-sm p-4 sm:p-5 shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-sm bg-sky-50 border border-sky-200 text-[#1277c9] flex items-center justify-center shrink-0 group-hover:bg-[#1277c9] group-hover:text-white group-hover:border-[#1277c9] transition-colors">
                      <Eye className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#222d32] group-hover:text-[#0e62a8] transition-colors">
                        Review Surat
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed line-clamp-2">
                        {latestReviewableLetter
                          ? `Lihat kembali surat terakhir (${latestReviewableLetter.docNumber} · ${latestReviewableLetter.title}) atau cetak/unduh PNG.`
                          : 'Belum ada surat tersimpan. Buka halaman ini untuk mulai membuat dan mereview surat.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono font-medium text-slate-600 truncate max-w-[180px]">
                      {latestReviewableLetter
                        ? latestReviewableLetter.docNumber
                        : '0 Surat Tersimpan'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1277c9] shrink-0">
                      <span>{latestReviewableLetter ? 'Review Surat' : 'Buka Daftar'}</span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </button>
              </div>
            </div>
          </section>
        )}

      {/* Sub-Page 1: Klasifikasi Kode Surat */}
      {activeMenu === 'klasifikasi' &&
        !activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive &&
        !previewLetter && (
          <section data-sisma-subpage="true" className="no-print space-y-4 animate-sisma-slide-in">
            <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveMenu(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#0e62a8] truncate">
                    Administrasi Sekretaris
                  </p>
                  <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
                    Klasifikasi Kode Surat
                  </h2>
                </div>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveMenu('surat');
                    openLetterCreatorModal();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors shrink-0 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Lanjut Buat Surat</span>
                </button>
              )}
            </div>

            <LetterClassificationCard />
          </section>
        )}

      {/* Sub-Page 3: Buat Notulen Rapat */}
      {activeMenu === 'notulen' &&
        !activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive &&
        !previewLetter && (
          <section data-sisma-subpage="true" className="no-print space-y-4 animate-sisma-slide-in">
            <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveMenu(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#0e62a8] truncate">
                    Administrasi Sekretaris
                  </p>
                  <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
                    Buat &amp; Daftar Notulen Rapat
                  </h2>
                </div>
              </div>
            </div>

            <NotulensiListSection
              records={notulenDocs}
              canEdit={canEdit}
              onCreate={openNotulenCreator}
              onView={(item) => setPreviewNotulen(item)}
              onEdit={openNotulenEditor}
              onDelete={(item) => setDeleteTarget(item)}
            />
          </section>
        )}

      {/* Sub-Page 4: Tambah Link & Dokumen LPJK */}
      {activeMenu === 'lpjk' &&
        !activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !previewLetter && (
          <section data-sisma-subpage="true" className="space-y-4 animate-sisma-slide-in">
            {!lpjkReviewActive && (
              <div className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveMenu(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Kembali</span>
                  </button>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#0e62a8] truncate">
                      Administrasi Sekretaris
                    </p>
                    <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
                      Tambah Link &amp; Dokumen LPJK
                    </h2>
                  </div>
                </div>
              </div>
            )}

            <LpjkDocumentsSection
              activityOptions={activityOptions}
              canEdit={canEdit}
              defaultPicName={defaultPicName}
              adminSessionToken={adminSessionToken}
              onReviewModeChange={handleLpjkReviewModeChange}
            />
          </section>
        )}

      {/* Sub-Page 2: Buat Surat & Arsip Administrasi */}
      {activeMenu === 'surat' &&
        !activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive &&
        !previewLetter && (
          <section data-sisma-subpage="true" className="no-print space-y-4 animate-sisma-slide-in">
            <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveMenu(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#0e62a8] truncate">
                    Administrasi Sekretaris
                  </p>
                  <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
                    Riwayat Persuratan &amp; Arsip Surat
                  </h2>
                </div>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={openLetterCreatorModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors shrink-0 cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>Buat Surat</span>
                </button>
              )}
            </div>

            {/* Compact Summary Strip */}
            <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500">Total Arsip Surat &amp; Dokumen</p>
                  <p className="mt-1 text-xl font-bold text-[#222d32] font-mono tabular-nums">
                    {stats.total}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500">Surat Masuk</p>
                  <p className="mt-1 text-xl font-bold text-[#1277c9] font-mono tabular-nums">
                    {stats.suratMasuk}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500">Surat Keluar / Resmi</p>
                  <p className="mt-1 text-xl font-bold text-[#008d4c] font-mono tabular-nums">
                    {stats.suratKeluar}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500">Notulen Rapat &amp; SK</p>
                  <p className="mt-1 text-xl font-bold text-[#d97706] font-mono tabular-nums">
                    {stats.notulenAndSk}
                  </p>
                </div>
              </div>
            </div>

            {/* Main Administration Table */}
            <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
              <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
                  {(['Semua', ...CATEGORIES] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setCategoryFilter(tab)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        categoryFilter === tab
                          ? 'bg-white text-[#222d32] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'Semua' | SekretarisDocStatus)
                    }
                    aria-label="Filter status dokumen"
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  >
                    <option value="Semua">Semua Status</option>
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari no. surat atau perihal..."
                      aria-label="Cari dokumen administrasi sekretaris"
                      className="w-44 sm:w-56 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
                    />
                    <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                      <Search className="w-4 h-4" />
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor CSV</span>
                  </button>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={openLetterCreatorModal}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      <span>Buat Surat</span>
                    </button>
                  )}
                </div>
              </div>

              {!canEdit && (
                <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0e62a8]">
                  Mode Lihat Saja · Hanya jabatan Sekretaris dan Administrator yang dapat membuat atau mengubah surat di Administrasi Sekretaris.
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                      <th className="py-2.5 px-4 whitespace-nowrap">Nomor Surat</th>
                      <th className="py-2.5 px-4">Perihal &amp; Isi Ringkas</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Pengesahan</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 px-4 text-center">
                          <p className="text-slate-600 font-medium">
                            Belum ada surat atau dokumen pada filter ini.
                          </p>
                          <p className="text-xs text-slate-400 mt-1">
                            {canEdit
                              ? 'Buat surat resmi dengan kop surat paten Majlis Hijratulfata.'
                              : 'Belum ada surat yang dicatat oleh Sekretaris.'}
                          </p>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={openLetterCreatorModal}
                              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
                            >
                              <FilePlus2 className="w-4 h-4" />
                              <span>Buat Surat Pertama</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                      filtered.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                            {item.docNumber}
                          </td>
                          <td className="py-2.5 px-4 min-w-[220px] align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(() => {
                                const code =
                                  extractLetterCodeFromText(item.attachmentNote) ||
                                  extractLetterCodeFromText(item.docNumber);
                                if (!code) return null;
                                return (
                                  <span className="px-1.5 py-0.5 text-[10.5px] font-bold font-mono text-[#0e62a8] bg-sky-50 border border-sky-200/80 rounded-sm shrink-0 tabular-nums">
                                    {code}
                                  </span>
                                );
                              })()}
                              <p className="font-medium text-slate-800">{item.title}</p>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                              {item.summary || item.senderOrRecipient}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap align-top">
                            {item.picName}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                            {formatIndonesianDate(item.date)}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap align-top">
                            <SekretarisStatusText status={item.status} />
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap align-top">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  item.category === 'Notulen Rapat'
                                    ? setPreviewNotulen(item)
                                    : setPreviewLetter(item)
                                }
                                title={
                                  item.category === 'Notulen Rapat'
                                    ? 'Review notulen & cetak PDF'
                                    : 'Review surat & unduh'
                                }
                                aria-label={`Review dokumen ${item.title}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-[#1277c9] hover:bg-[#0e62a8] text-white text-xs font-semibold transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Review</span>
                              </button>
                              {canEdit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openArchiveEditModal(item)}
                                    title="Edit surat"
                                    aria-label={`Edit ${item.title}`}
                                    className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(item)}
                                    title="Hapus surat"
                                    aria-label={`Hapus ${item.title}`}
                                    className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

      {/* Modals strictly rendered ONLY for Sekretaris / Administrator */}
      {canEdit && (
        <>
          {/* Archive Edit Modal for existing non-letter records */}
          <Modal
            isOpen={formModalOpen}
            onClose={() => setFormModalOpen(false)}
            title="Edit Dokumen Arsip Sekretaris"
          >
            <form onSubmit={handleArchiveSubmit} className="space-y-3.5">
              {formError && (
                <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kategori Administrasi
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => {
                      const nextCat = e.target.value as SekretarisDocCategory;
                      setFormData((prev) => ({
                        ...prev,
                        category: nextCat,
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status Dokumen
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as SekretarisDocStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Surat / Dokumen
                  </label>
                  <input
                    type="text"
                    value={formData.docNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, docNumber: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Pengesahan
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
                  Perihal / Judul Dokumen
                </label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Atas Nama Pengesahan
                </label>
                <input
                  type="text"
                  value={formData.picName}
                  onChange={(e) => setFormData({ ...formData, picName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Isi / Ringkasan
                </label>
                <textarea
                  rows={4}
                  value={formData.summary}
                  onChange={(e) => setFormData({ ...formData, summary: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </Modal>

          <ConfirmModal
            isOpen={Boolean(deleteTarget)}
            onClose={() => setDeleteTarget(null)}
            onConfirm={() => {
              const target = deleteTarget;
              if (target && canEdit) {
                if (previewLetter?.id === target.id) {
                  setPreviewLetter(null);
                }
                if (previewNotulen?.id === target.id) {
                  setPreviewNotulen(null);
                }
                setDeleteTarget(null);
                onDelete(target.id);
              }
            }}
            title={
              deleteTarget?.category === 'Notulen Rapat'
                ? 'Hapus Notulen Rapat'
                : 'Hapus Surat Sekretaris'
            }
            message={`Apakah Anda yakin ingin menghapus dokumen "${deleteTarget?.docNumber} — ${deleteTarget?.title}"? Tindakan ini tidak dapat dibatalkan.`}
          />
        </>
      )}
    </div>
  );
};
