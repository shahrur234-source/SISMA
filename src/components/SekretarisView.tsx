import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileImage,
  FilePlus2,
  FileText,
  ImagePlus,
  Lock,
  Pencil,
  Printer,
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

const INITIAL_ARCHIVE_LETTER_NUMBER = '115/PPPH/MMWTH/S.E.M/prd.V/XII/2026';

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

function resizeLetterLogoDataUrl(file: File, maxDim = 200): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > 90_000) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        }
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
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
  const bodyLines = wrapCanvasText(
    measureCtx,
    letter.summary || '-',
    contentWidth
  );
  const bodyLineHeight = 38;
  const estimatedHeight = Math.max(
    1754,
    620 + bodyLines.length * bodyLineHeight + 340
  );

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = estimatedHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // White A4 background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasWidth, estimatedHeight);

  // Load logo if present
  const logoImg = letter.logoDataUrl
    ? await loadImageElement(letter.logoDataUrl)
    : null;

  const kopTopY = 78;
  const logoSize = 134;
  if (logoImg) {
    const scale = Math.min(logoSize / logoImg.width, logoSize / logoImg.height);
    const drawW = logoImg.width * scale;
    const drawH = logoImg.height * scale;
    const drawX = paddingX + (logoSize - drawW) / 2;
    const drawY = kopTopY + (logoSize - drawH) / 2;
    ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
  }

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
  let y = ruleY + 46;
  ctx.textAlign = 'left';
  ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
  ctx.fillStyle = '#0f172a';

  ctx.fillText('Nomor', paddingX, y);
  ctx.fillText(':', paddingX + 120, y);
  ctx.font = 'bold 24px "Times New Roman", Times, "Liberation Serif", serif';
  ctx.fillText(letter.docNumber || '-', paddingX + 142, y);

  y += 38;
  ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
  ctx.fillText('Perihal', paddingX, y);
  ctx.fillText(':', paddingX + 120, y);
  ctx.font = 'bold 24px "Times New Roman", Times, "Liberation Serif", serif';
  const titleLines = wrapCanvasText(ctx, letter.title || '-', contentWidth - 142);
  for (const tLine of titleLines) {
    ctx.fillText(tLine, paddingX + 142, y);
    y += 34;
  }

  // Body content
  y += 34;
  ctx.font = '24px "Times New Roman", Times, "Liberation Serif", serif';
  for (const bLine of bodyLines) {
    if (bLine === '') {
      y += 22;
    } else {
      ctx.fillText(bLine, paddingX, y);
      y += bodyLineHeight;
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

function buildSuggestedDocNumber(
  category: SekretarisDocCategory,
  count: number,
  isoDate: string
): string {
  const num = String(count + 1).padStart(3, '0');
  const parsedDate = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  const monthIdx = Number.isNaN(parsedDate.getTime())
    ? new Date().getMonth()
    : parsedDate.getMonth();
  const year = Number.isNaN(parsedDate.getTime())
    ? new Date().getFullYear()
    : parsedDate.getFullYear();
  const romanMonth = ROMAN_MONTHS[monthIdx] || 'I';

  const prefix =
    category === 'Surat Masuk'
      ? 'SM'
      : category === 'Surat Keluar'
        ? 'SEK-HF'
        : category === 'Notulen Rapat'
          ? 'NOT-HF'
          : 'SK-HF';

  return `${num}/${prefix}/${romanMonth}/${year}`;
}

const A4_WIDTH_PX = 794;
const A4_MIN_HEIGHT_PX = 1123;

interface OfficialLetterSheetProps {
  logoDataUrl?: string;
  docNumber: string;
  title: string;
  summary: string;
  date: string;
  picName: string;
}

const OfficialLetterSheet: React.FC<OfficialLetterSheetProps> = ({
  logoDataUrl,
  docNumber,
  title,
  summary,
  date,
  picName,
}) => {
  const formattedPengesahanDate = formatFullIndonesianDate(date);
  const outerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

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
  }, [logoDataUrl, docNumber, title, summary, date, picName]);

  return (
    <div ref={outerRef} className="a4-preview-outer w-full flex justify-center overflow-hidden">
      <div ref={frameRef} className="a4-preview-frame relative shrink-0">
        <div
          ref={sheetRef}
          className="a4-preview-scaler letter-print-sheet absolute top-0 left-0 origin-top-left w-[794px] min-h-[1123px] px-[67px] py-[50px] bg-white text-slate-950 font-times border border-slate-300 shadow-[0_2px_10px_rgba(15,23,42,0.08)]"
        >
          {/* Patented Kop Surat */}
          <OfficialLetterhead logoDataUrl={logoDataUrl} className="mb-[30px]" />

          {/* Nomor Surat & Perihal */}
          <div className="space-y-1.5 mb-[26px] text-[15.5px] leading-[1.45]">
            <div className="flex items-baseline gap-2.5">
              <span className="w-[76px] shrink-0">Nomor</span>
              <span>:</span>
              <span className="font-semibold break-all">
                {docNumber.trim() || '...'}
              </span>
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="w-[76px] shrink-0">Perihal</span>
              <span>:</span>
              <span className="font-semibold break-words">
                {title.trim() || '...'}
              </span>
            </div>
          </div>

          {/* Isi Surat */}
          <div className="whitespace-pre-wrap leading-[1.58] break-words text-[15.5px] min-h-[260px] mb-[48px]">
            {summary.trim() || 'Isi surat akan tampil di sini...'}
          </div>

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

  const previousLetterNumber = useMemo(() => {
    const outgoing = documents
      .filter((d) => d.category === 'Surat Keluar' && d.docNumber.trim())
      .sort((a, b) => {
        const cmp = b.date.localeCompare(a.date);
        if (cmp !== 0) return cmp;
        return b.id.localeCompare(a.id);
      });
    return outgoing[0]?.docNumber || `${INITIAL_ARCHIVE_LETTER_NUMBER} (arsip awal)`;
  }, [documents]);

  const activityOptions = useMemo(() => {
    const unique = new Set<string>();
    for (const act of activities) {
      if (act.title.trim()) unique.add(act.title.trim());
    }
    return Array.from(unique);
  }, [activities]);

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
  const [letterNumber, setLetterNumber] = useState('');
  const [letterSubject, setLetterSubject] = useState('');
  const [letterBody, setLetterBody] = useState('');
  const [letterDate, setLetterDate] = useState(toLocalIsoDate());
  const [letterSignerName, setLetterSignerName] = useState(defaultPicName);
  const [letterError, setLetterError] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const letterLogoInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    const nextTitle = activeLetterPage
      ? editingLetterId
        ? 'Edit Surat Resmi'
        : 'Buat Surat Resmi'
      : activeNotulenFormPage
        ? editingNotulen
          ? 'Edit Notulen Rapat'
          : 'Buat Notulen Rapat'
        : activeNotulenPreviewPage
          ? 'Notulensi Rapat'
          : lpjkSubPageTitle;
    onSubPageTitleChange?.(nextTitle);
  }, [
    activeLetterPage,
    editingLetterId,
    activeNotulenFormPage,
    editingNotulen,
    activeNotulenPreviewPage,
    lpjkSubPageTitle,
    onSubPageTitleChange,
  ]);

  useEffect(() => {
    return () => {
      onSubPageTitleChange?.(null);
    };
  }, [onSubPageTitleChange]);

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
      setLetterModalOpen(false);
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [activeLetterPage]);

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
    setEditingLetterId(null);
    setLetterLogoDataUrl(effectiveSyncedLogo);
    setLetterNumber(buildSuggestedDocNumber('Surat Keluar', documents.length, today));
    setLetterSubject('');
    setLetterBody('');
    setLetterDate(today);
    setLetterSignerName(resolveDefaultSigner());
    setLetterError('');
    setLetterModalOpen(true);
  };

  const openLetterEditorModal = (item: SekretarisRecord) => {
    if (!canEdit) return;
    setEditingLetterId(item.id);
    setLetterLogoDataUrl(item.letterLogoDataUrl || effectiveSyncedLogo);
    setLetterNumber(item.docNumber);
    setLetterSubject(item.title);
    setLetterBody(item.summary);
    setLetterDate(item.date || toLocalIsoDate());
    setLetterSignerName(item.picName || resolveDefaultSigner());
    setLetterError('');
    setLetterModalOpen(true);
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
      const resized = await resizeLetterLogoDataUrl(file, 200);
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
    if (!letterNumber.trim() || !letterSubject.trim() || !letterBody.trim()) {
      setLetterError('Nomor surat, perihal, dan isi surat wajib diisi.');
      return;
    }
    if (!letterDate || !letterSignerName.trim()) {
      setLetterError('Tanggal pengesahan dan atas nama pengesahan wajib diisi.');
      return;
    }

    const existingRecord = editingLetterId
      ? documents.find((d) => d.id === editingLetterId)
      : undefined;

    const payload: Omit<SekretarisRecord, 'id'> = {
      docNumber: letterNumber.trim(),
      title: letterSubject.trim(),
      category: existingRecord?.category || 'Surat Keluar',
      date: letterDate,
      senderOrRecipient: existingRecord?.senderOrRecipient || 'Surat Resmi Majlis',
      picName: letterSignerName.trim(),
      status: existingRecord?.status || 'Disahkan',
      summary: letterBody.trim(),
      attachmentNote: existingRecord?.attachmentNote,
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
      await downloadOfficialLetterPng({
        logoDataUrl: item.letterLogoDataUrl || effectiveSyncedLogo,
        docNumber: item.docNumber,
        title: item.title,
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
      {activeLetterPage && (
        <section className="no-print space-y-4 animate-sisma-slide-in">
          <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLetterModalOpen(false)}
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

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    2. Nomor Surat
                  </label>
                  <input
                    type="text"
                    value={letterNumber}
                    onChange={(e) => setLetterNumber(e.target.value)}
                    placeholder="Contoh: 116/PPPH/MMWTH/S.E.M/prd.V/XII/2026"
                    className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    3. Perihal
                  </label>
                  <input
                    type="text"
                    value={letterSubject}
                    onChange={(e) => setLetterSubject(e.target.value)}
                    placeholder="Contoh: Undangan Rapat Koordinasi Majlis"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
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
                    placeholder="Assalamu'alaikum Wr. Wb.&#10;&#10;Dengan hormat, mengharap kehadiran..."
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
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
                      onChange={(e) => setLetterDate(e.target.value)}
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
                onClick={() => setLetterModalOpen(false)}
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
        </section>
      )}

      {/* Full-Page Notulensi Rapat Form (Create / Edit) */}
      {activeNotulenFormPage && (
        <NotulensiFormPage
          editingRecord={editingNotulen}
          existingCount={notulenDocs.length}
          defaultNotulis={defaultPicName}
          defaultLeader={resolveDefaultSigner()}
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
      {!activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive &&
        previewLetter && (
        <section className="space-y-3">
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
            <OfficialLetterSheet
              logoDataUrl={previewLetter.letterLogoDataUrl || effectiveSyncedLogo}
              docNumber={previewLetter.docNumber}
              title={previewLetter.title}
              summary={previewLetter.summary}
              date={previewLetter.date}
              picName={previewLetter.picName}
            />
          </div>
        </section>
      )}

      {/* Compact Summary Strip */}
      {!activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive && (
        <section
          className={`${
            previewLetter ? 'no-print ' : ''
          }bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]`}
        >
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
        </section>
      )}

      {/* Notulensi Rapat Section */}
      {!activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive && (
          <div className={previewLetter ? 'no-print' : undefined}>
            <NotulensiListSection
              records={notulenDocs}
              canEdit={canEdit}
              onCreate={openNotulenCreator}
              onView={(item) => setPreviewNotulen(item)}
              onEdit={openNotulenEditor}
              onDelete={(item) => setDeleteTarget(item)}
            />
          </div>
        )}

      {/* LPJK PDF Documents Upload, Review & Download */}
      <div
        className={
          activeLetterPage || activeNotulenFormPage || activeNotulenPreviewPage
            ? 'hidden'
            : previewLetter && !lpjkReviewActive
              ? 'no-print'
              : undefined
        }
      >
        <LpjkDocumentsSection
          activityOptions={activityOptions}
          canEdit={canEdit}
          defaultPicName={defaultPicName}
          adminSessionToken={adminSessionToken}
          onReviewModeChange={handleLpjkReviewModeChange}
        />
      </div>

      {/* Main Administration Table */}
      {!activeLetterPage &&
        !activeNotulenFormPage &&
        !activeNotulenPreviewPage &&
        !lpjkReviewActive && (
        <section
          className={`${
            previewLetter ? 'no-print ' : ''
          }bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]`}
        >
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
                      <p className="font-medium text-slate-800">{item.title}</p>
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
                              ? 'Lihat notulen & cetak PDF'
                              : 'Lihat surat & unduh'
                          }
                          aria-label={`Lihat dokumen ${item.title}`}
                          className="p-1.5 rounded-sm bg-[#1277c9] hover:bg-[#0e62a8] text-white transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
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
