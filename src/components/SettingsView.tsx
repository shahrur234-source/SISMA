import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Bell,
  BellRing,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Fingerprint,
  Headphones,
  History,
  ImagePlus,
  Info,
  Loader2,
  LogOut,
  Mail,
  Phone,
  QrCode,
  RotateCcw,
  Save,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useBiometricAuth } from '../hooks/useBiometricAuth';
import { auth } from '../firebase';
import {
  AdminProfile,
  KopSuratConfig,
  MemberRecord,
  SismaBackupPayload,
  SkKepengurusanRecord,
  SkLegalitasCategory,
  SkLegalitasMap,
} from '../types/sisma';
import {
  deleteSkPengurusFromFirestore,
  fetchBeritaAcaraFile,
  RegisteredAccountRecord,
  saveSkPengurusToFirestore,
} from '../utils/firestoreSync';
import { CloudAdminsPanel } from './CloudAdminsPanel';
import { DigitalKtaCard } from './DigitalKtaModal';
import { LoggedInMembersCard } from './LoggedInMembersCard';
import { PushNotificationPanel } from './PushNotificationPanel';
import { SismaMenuIcon, SismaMenuIconId } from './SismaMenuIcons';
import {
  isCompleteLogoUrl,
  isSameKopSurat,
  normalizeKopSurat,
  OfficialLetterhead,
  PATENTED_KOP_SURAT,
  persistSavedKopSurat,
  persistSavedLetterLogo,
  readSavedLetterLogo,
  resizeLetterLogoDataUrl,
  resolveKopSurat,
  resolveLetterLogoUrl,
} from './OfficialLetterhead';
import {
  getSavedSessionKind,
  removeSavedUserAvatar,
  saveUserAvatar,
  UserAvatar,
} from './SharedUI';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const SK_UPLOAD_CATEGORIES: Array<{
  id: SkLegalitasCategory;
  iconId: SismaMenuIconId;
  label: string;
  shortLabel: string;
  defaultTitle: (orgName: string) => string;
  titlePlaceholder: string;
  numberLabel: string;
  numberPlaceholder: string;
  notesPlaceholder: string;
}> = [
  {
    id: 'sk_kepala_majlis',
    iconId: 'sk-kepala-majlis',
    label: 'SK Kepala Majlis',
    shortLabel: 'Kepala Majlis',
    defaultTitle: (org) => `SK Kepala Majlis ${org}`,
    titlePlaceholder: 'Contoh: SK Penetapan Kepala Majlis Hijratulfata',
    numberLabel: 'Nomor SK (Opsional)',
    numberPlaceholder: 'Contoh: 001/SK-KM/MJF/2026',
    notesPlaceholder: 'Contoh: Penetapan masa khidmat Kepala Majlis',
  },
  {
    id: 'sk_kepengurusan',
    iconId: 'sk-kepengurusan',
    label: 'SK Kepengurusan',
    shortLabel: 'Kepengurusan',
    defaultTitle: (org) => `SK Kepengurusan ${org}`,
    titlePlaceholder: 'Contoh: SK Kepengurusan Majlis Hijratulfata',
    numberLabel: 'Nomor SK (Opsional)',
    numberPlaceholder: 'Contoh: 001/SK-MJF/IV/2026',
    notesPlaceholder: 'Contoh: Disahkan dalam Musyawarah Besar',
  },
  {
    id: 'legalitas_organisasi',
    iconId: 'legalitas-organisasi',
    label: 'Legalitas Organisasi',
    shortLabel: 'SK Legalitas',
    defaultTitle: (org) => `Legalitas Organisasi ${org}`,
    titlePlaceholder: 'Contoh: Akta Pendirian / SK Kemenkumham Majlis',
    numberLabel: 'Nomor Dokumen (Opsional)',
    numberPlaceholder: 'Contoh: AHU-0001234.AH.01.04.2026',
    notesPlaceholder: 'Contoh: Dokumen legalitas resmi organisasi',
  },
  {
    id: 'sk_kepanitiaan',
    iconId: 'sk-kepanitiaan',
    label: 'SK Kepanitiaan',
    shortLabel: 'Kepanitiaan',
    defaultTitle: (org) => `SK Kepanitiaan ${org}`,
    titlePlaceholder: 'Contoh: SK Panitia Maulid Akbar 2026',
    numberLabel: 'Nomor SK (Opsional)',
    numberPlaceholder: 'Contoh: 005/SK-PAN/MJF/2026',
    notesPlaceholder: 'Contoh: Susunan panitia kegiatan majlis',
  },
  {
    id: 'berita_acara',
    iconId: 'berita-acara',
    label: 'Berita Acara',
    shortLabel: 'Berita Acara',
    defaultTitle: () => 'Laporan Berita Acara',
    titlePlaceholder: 'Contoh: Berita Acara Rapat Pengurus Jan 2027',
    numberLabel: 'Nomor Berita Acara (Opsional)',
    numberPlaceholder: 'Contoh: 001/BA/MJF/2027',
    notesPlaceholder: 'Contoh: Hasil rapat atau dokumentasi kegiatan',
  },
];

const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB before compression
const SISMA_APP_VERSION = 'v2.42.0.27';

function formatBaFileSizeKb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatBaUploadedAt(iso?: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function decodeBaBase64DataUrl(dataUrl: string): Uint8Array | null {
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

const BaInlinePdfPreview: React.FC<{ dataUrl: string; inlineFileUrl: string; title: string }> = ({
  dataUrl,
  inlineFileUrl,
  title,
}) => {
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    setRenderError(false);
    setPageImages([]);

    const renderPdf = async () => {
      try {
        let bytes = dataUrl ? decodeBaBase64DataUrl(dataUrl) : null;
        if (!bytes && inlineFileUrl) {
          const res = await fetch(inlineFileUrl, { cache: 'no-store' });
          if (!res.ok) throw new Error('Gagal memuat PDF');
          bytes = new Uint8Array(await res.arrayBuffer());
        }
        if (!bytes || bytes.length === 0) throw new Error('Data PDF kosong');

        const pdfDoc = await pdfjsLib.getDocument({ data: bytes }).promise;
        const rendered: string[] = [];
        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const targetWidth = Math.min(1200, Math.max(700, baseViewport.width * 1.8));
          const viewport = page.getViewport({ scale: targetWidth / baseViewport.width });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          rendered.push(canvas.toDataURL('image/png'));
        }
        if (!cancelled) setPageImages(rendered);
      } catch {
        if (!cancelled) setRenderError(true);
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    void renderPdf();
    return () => {
      cancelled = true;
    };
  }, [dataUrl, inlineFileUrl]);

  if (rendering) {
    return (
      <div className="p-6 text-center space-y-2 bg-white">
        <Loader2 className="w-5 h-5 text-[#1277c9] animate-spin mx-auto" />
        <p className="text-xs text-slate-500">Menyiapkan pratinjau dokumen PDF...</p>
      </div>
    );
  }
  if (renderError || pageImages.length === 0) {
    return (
      <div className="p-6 text-center space-y-2 bg-white">
        <FileText className="w-7 h-7 text-slate-400 mx-auto" />
        <p className="text-xs text-slate-600">Pratinjau PDF tidak dapat dimuat di perangkat ini.</p>
      </div>
    );
  }
  return (
    <div className="p-3 space-y-3 overflow-auto max-h-[600px] bg-slate-100/70">
      {pageImages.map((src, idx) => (
        <img
          key={idx}
          src={src}
          alt={`${title} - Halaman ${idx + 1}`}
          className="w-full max-w-[820px] mx-auto block rounded-lg border border-slate-200 bg-white shadow-xs"
        />
      ))}
    </div>
  );
};

function resizeImageToAvatarDataUrl(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }
        const minDim = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - minDim) / 2;
        const sy = (img.naturalHeight - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File gambar tidak dapat dibaca.'));
    };
    img.src = objectUrl;
  });
}

const MAX_SK_BINARY_BYTES = 3_000_000;
const MAX_FIRESTORE_SK_DATAURL_CHARS = 900_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file.'));
      }
    };
    reader.onerror = () => reject(new Error('File tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
}

function estimateBase64ByteSize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.max(1, Math.round((base64.length * 3) / 4));
}

function resizeSkImageDataUrl(
  file: File,
  maxDim = 1800,
  quality = 0.88
): Promise<string> {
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
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gambar SK tidak dapat dibaca.'));
    };
    img.src = objectUrl;
  });
}

export async function prepareSkUploadPayload(
  file: File,
  forFirestore = false
): Promise<{ dataUrl: string; fileName: string; mimeType: string; fileSize: number }> {
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  const isImage =
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    /\.(jpe?g|png|webp)$/.test(lowerName);

  if (!isPdf && !isImage) {
    throw new Error('Format file harus PDF, JPG, PNG, atau WEBP.');
  }

  if (isPdf) {
    if (file.size > MAX_SK_BINARY_BYTES) {
      throw new Error('Ukuran file PDF maksimal 3 MB.');
    }
    let dataUrl = await readFileAsDataUrl(file);
    if (dataUrl.startsWith('data:application/octet-stream;base64,')) {
      dataUrl = dataUrl.replace(
        'data:application/octet-stream;base64,',
        'data:application/pdf;base64,'
      );
    }
    if (!dataUrl.startsWith('data:application/pdf;base64,')) {
      throw new Error('File PDF tidak valid.');
    }
    if (forFirestore && dataUrl.length > MAX_FIRESTORE_SK_DATAURL_CHARS) {
      throw new Error(
        'Ukuran file PDF terlalu besar untuk penyimpanan Firebase (maksimal ~650 KB). Kompres PDF atau unggah sebagai gambar JPG/PNG.'
      );
    }
    return {
      dataUrl,
      fileName: file.name || 'SK-Kepengurusan.pdf',
      mimeType: 'application/pdf',
      fileSize: estimateBase64ByteSize(dataUrl),
    };
  }

  let dataUrl = '';
  if (forFirestore) {
    const attempts: Array<[number, number]> = [
      [1600, 0.82],
      [1280, 0.74],
      [1024, 0.66],
      [820, 0.58],
    ];
    for (const [dim, quality] of attempts) {
      dataUrl = await resizeSkImageDataUrl(file, dim, quality);
      if (dataUrl.length <= MAX_FIRESTORE_SK_DATAURL_CHARS) break;
    }
    if (dataUrl.length > MAX_FIRESTORE_SK_DATAURL_CHARS) {
      throw new Error(
        'Ukuran gambar SK masih terlalu besar untuk penyimpanan Firebase. Gunakan gambar beresolusi lebih kecil.'
      );
    }
  } else {
    dataUrl = await resizeSkImageDataUrl(file, 1800, 0.88);
    if (dataUrl.length > 4_000_000) {
      dataUrl = await resizeSkImageDataUrl(file, 1280, 0.82);
    }
    if (dataUrl.length > 4_100_000) {
      throw new Error('Ukuran gambar SK terlalu besar. Gunakan gambar di bawah 3 MB.');
    }
  }

  const normalizedName = file.name.replace(/\.(png|webp|jpeg|jpg)$/i, '.jpg');
  return {
    dataUrl,
    fileName: normalizedName || 'SK-Kepengurusan.jpg',
    mimeType: 'image/jpeg',
    fileSize: estimateBase64ByteSize(dataUrl),
  };
}

interface AccountMenuRowProps {
  icon: React.FC<{ className?: string }>;
  label: string;
  trailingText?: string;
  trailingNode?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  hideChevron?: boolean;
}

const AccountMenuRow: React.FC<AccountMenuRowProps> = ({
  icon: Icon,
  label,
  trailingText,
  trailingNode,
  onClick,
  disabled = false,
  hideChevron = false,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left bg-white hover:bg-slate-50/90 active:bg-slate-100/80 disabled:opacity-60 transition-colors cursor-pointer"
  >
    <Icon className="w-[19px] h-[19px] text-[#1277c9] stroke-[1.85] shrink-0" />
    <span className="flex-1 min-w-0 text-[14px] font-medium text-[#1e293b] truncate">
      {label}
    </span>
    {trailingText && (
      <span className="text-[12px] font-medium text-slate-400 tabular-nums shrink-0 max-w-[120px] truncate">
        {trailingText}
      </span>
    )}
    {trailingNode}
    {!trailingNode && !hideChevron && (
      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
    )}
  </button>
);

type ActiveAccountSubpage =
  | null
  | 'profile'
  | 'email'
  | 'kta'
  | 'security'
  | 'devices'
  | 'broadcast'
  | 'sk_upload'
  | 'kop_resmi'
  | 'cloud_admins'
  | 'backup'
  | 'about';

interface SettingsViewProps {
  profile: AdminProfile;
  canEdit?: boolean;
  isAdmin?: boolean;
  canBroadcast?: boolean;
  isMobileView?: boolean;
  notificationCount?: number;
  adminSessionToken?: string | null;
  registeredAccounts?: RegisteredAccountRecord[];
  members?: MemberRecord[];
  skPengurus?: SkKepengurusanRecord | null;
  skDocuments?: SkLegalitasMap;
  beritaAcaraList?: SkKepengurusanRecord[];
  initialSkUploadCategory?: SkLegalitasCategory | null;
  matchedMember?: MemberRecord | null;
  backupStats?: {
    members: number;
    activities: number;
    finance: number;
    arisan: number;
    sekretaris: number;
    assets: number;
    visitors: number;
    auditLogs: number;
  };
  onGoBack?: () => void;
  onOpenNotifications?: () => void;
  onSkPengurusUpdated?: (sk: SkKepengurusanRecord | null) => void;
  onSkDocumentUpdated?: (category: SkLegalitasCategory, sk: SkKepengurusanRecord | null) => void;
  onBeritaAcaraAdded?: (doc: SkKepengurusanRecord) => void;
  onBeritaAcaraDeleted?: (id: string) => void;
  onNavigateToSkView?: () => void;
  onNavigateToHelp?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToAccessLog?: () => void;
  onNavigateToAuditLog?: () => void;
  onNavigateToKinerjaPengurus?: () => void;
  onAnnouncementSent?: (announcement: { title: string; body: string }) => void;
  onUpdateProfile: (profile: AdminProfile) => void;
  onUpdateLetterLogo?: (logoDataUrl: string) => void;
  onUpdateKopSurat?: (kopSurat: KopSuratConfig) => void;
  onChangeEmail?: (payload: {
    newEmail: string;
    newPhone?: string;
    name?: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    email?: string;
    phone?: string;
    unchanged?: boolean;
    phoneChanged?: boolean;
  }>;
  onExportBackup?: (actorName?: string) => SismaBackupPayload;
  onRestoreBackup?: (
    backup: SismaBackupPayload,
    actorName?: string
  ) => { ok: boolean; error?: string };
  onResetAllData?: () => void;
  onLogout?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  canEdit = true,
  isAdmin = false,
  canBroadcast = false,
  isMobileView = false,
  notificationCount = 0,
  adminSessionToken = null,
  registeredAccounts = [],
  members = [],
  skPengurus = null,
  skDocuments,
  beritaAcaraList = [],
  initialSkUploadCategory = null,
  matchedMember = null,
  backupStats,
  onGoBack,
  onOpenNotifications,
  onSkPengurusUpdated,
  onSkDocumentUpdated,
  onBeritaAcaraAdded,
  onBeritaAcaraDeleted,
  onNavigateToSkView,
  onNavigateToHelp,
  onNavigateToProfile,
  onNavigateToAccessLog,
  onNavigateToAuditLog,
  onNavigateToKinerjaPengurus,
  onAnnouncementSent,
  onUpdateProfile,
  onUpdateLetterLogo,
  onUpdateKopSurat,
  onChangeEmail,
  onExportBackup,
  onRestoreBackup,
  onLogout,
}) => {
  const [formData, setFormData] = useState<AdminProfile>(profile);
  const [whatsappPhone, setWhatsappPhone] = useState<string>(
    matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : ''
  );
  const [activeSubpage, setActiveSubpage] = useState<ActiveAccountSubpage>(null);
  const [closingSubpage, setClosingSubpage] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoNotice, setPhotoNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const biometric = useBiometricAuth();
  const [kopLogoDataUrl, setKopLogoDataUrl] = useState<string>(() => {
    const raw = profile.letterLogoDataUrl?.trim() || readSavedLetterLogo();
    return isCompleteLogoUrl(raw) ? raw : '';
  });
  const [kopDraft, setKopDraft] = useState<KopSuratConfig>(() =>
    resolveKopSurat(profile.kopSurat)
  );
  const [kopTextNotice, setKopTextNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [kopLogoUploading, setKopLogoUploading] = useState(false);
  const [kopCopied, setKopCopied] = useState(false);
  const [kopNotice, setKopNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const kopLogoInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const synced = profile.letterLogoDataUrl?.trim();
    if (synced !== undefined && synced !== '' && isCompleteLogoUrl(synced)) {
      setKopLogoDataUrl(synced);
    }
  }, [profile.letterLogoDataUrl]);
  useEffect(() => {
    setKopDraft(resolveKopSurat(profile.kopSurat));
  }, [
    profile.kopSurat?.line1,
    profile.kopSurat?.line2,
    profile.kopSurat?.line3,
    profile.kopSurat?.line4,
    profile.kopSurat?.line5,
  ]);
  const [biometricNotice, setBiometricNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingRestore, setPendingRestore] = useState<SismaBackupPayload | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const skFileInputRef = useRef<HTMLInputElement | null>(null);
  const [skCategory, setSkCategory] = useState<SkLegalitasCategory>(
    initialSkUploadCategory || 'sk_kepengurusan'
  );
  const resolvedSkDocs: SkLegalitasMap = useMemo(
    () =>
      skDocuments && Object.keys(skDocuments).length > 0
        ? skDocuments
        : { sk_kepengurusan: skPengurus },
    [skDocuments, skPengurus]
  );
  const activeSkCategoryMeta = useMemo(
    () =>
      SK_UPLOAD_CATEGORIES.find((cat) => cat.id === skCategory) ||
      SK_UPLOAD_CATEGORIES[1],
    [skCategory]
  );
  const isBeritaAcaraCat = skCategory === 'berita_acara';
  const activeSkDoc = !isBeritaAcaraCat ? resolvedSkDocs[skCategory] || null : null;
  const uploadedSkCount = useMemo(
    () =>
      SK_UPLOAD_CATEGORIES.filter((cat) =>
        cat.id === 'berita_acara'
          ? beritaAcaraList.length > 0
          : Boolean(resolvedSkDocs[cat.id])
      ).length,
    [resolvedSkDocs, beritaAcaraList.length]
  );

  const [skTitle, setSkTitle] = useState(
    activeSkDoc?.title || activeSkCategoryMeta.defaultTitle(profile.organizationName || 'Majlis')
  );
  const [skNumber, setSkNumber] = useState(activeSkDoc?.skNumber || '');
  const [skPeriod, setSkPeriod] = useState(activeSkDoc?.period || profile.period || '');
  const [skNotes, setSkNotes] = useState(activeSkDoc?.notes || '');
  const [skSelectedFile, setSkSelectedFile] = useState<File | null>(null);
  const [skUploading, setSkUploading] = useState(false);
  const [skDeleting, setSkDeleting] = useState(false);
  const [skDeletingBaId, setSkDeletingBaId] = useState<string | null>(null);
  const [skConfirmDeleteBaId, setSkConfirmDeleteBaId] = useState<string | null>(null);
  const [skBaPreviewItem, setSkBaPreviewItem] = useState<SkKepengurusanRecord | null>(null);
  const [skBaPreviewLoading, setSkBaPreviewLoading] = useState(false);
  const [skBaPreviewImgFailed, setSkBaPreviewImgFailed] = useState(false);
  const [skConfirmDelete, setSkConfirmDelete] = useState(false);
  const [skNotice, setSkNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (initialSkUploadCategory) {
      setSkCategory(initialSkUploadCategory);
      setActiveSubpage('sk_upload');
    }
  }, [initialSkUploadCategory]);

  useEffect(() => {
    if (skCategory === 'berita_acara') {
      setSkTitle('');
      setSkNumber('');
      setSkPeriod('');
      setSkNotes('');
      return;
    }
    if (!activeSkDoc) {
      setSkTitle(activeSkCategoryMeta.defaultTitle(profile.organizationName || 'Majlis'));
      setSkNumber('');
      setSkPeriod(profile.period || '');
      setSkNotes('');
      return;
    }
    setSkTitle(
      activeSkDoc.title || activeSkCategoryMeta.defaultTitle(profile.organizationName || 'Majlis')
    );
    setSkNumber(activeSkDoc.skNumber || '');
    setSkPeriod(activeSkDoc.period || profile.period || '');
    setSkNotes(activeSkDoc.notes || '');
  }, [skCategory, activeSkDoc, activeSkCategoryMeta, profile.organizationName, profile.period]);

  useEffect(() => {
    setFormData(profile);
  }, [profile]);

  useEffect(() => {
    setWhatsappPhone(
      matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : ''
    );
  }, [matchedMember?.phone]);

  const roleBadgeLabel = useMemo(() => {
    if (isAdmin) return 'Administrator SISMA';
    if (canEdit) {
      const cleanedRole = (profile.role || '').trim();
      return cleanedRole ? `Pengurus • ${cleanedRole}` : 'Pengurus SISMA';
    }
    return 'Anggota SISMA';
  }, [isAdmin, canEdit, profile.role]);

  const identityIdLabel = useMemo(() => {
    if (matchedMember?.nia && matchedMember.nia !== '-') {
      return `NIA: ${matchedMember.nia}`;
    }
    if (isAdmin) return 'ID: ADMIN-SISMA';
    if (canEdit) return 'ID: PENGURUS-SISMA';
    return 'ID: ANGGOTA-SISMA';
  }, [matchedMember, isAdmin, canEdit]);

  const [firebaseUid, setFirebaseUid] = useState<string>(() => auth.currentUser?.uid || '');
  const [copiedBannerUid, setCopiedBannerUid] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUid(user?.uid || '');
    });
    return () => unsub();
  }, []);

  const matchedMemberOwnerUid =
    (matchedMember as (MemberRecord & { ownerUid?: string }) | null)?.ownerUid || '';
  const matchedRegisteredGoogleUid = useMemo(() => {
    const emailKey = profile.email.trim().toLowerCase();
    const memberIdKey = matchedMember?.id?.trim() || '';
    const match = registeredAccounts.find(
      (acc) =>
        (memberIdKey && acc.memberId?.trim() === memberIdKey) ||
        (emailKey && acc.email.trim().toLowerCase() === emailKey)
    );
    const raw = (match?.googleUid || '').trim();
    return raw && !/^USR-/i.test(raw) ? raw : '';
  }, [registeredAccounts, profile.email, matchedMember]);
  const activeFirebaseUid = (
    firebaseUid ||
    matchedMemberOwnerUid ||
    matchedRegisteredGoogleUid
  ).trim();

  const handleCopyBannerUid = () => {
    if (!activeFirebaseUid) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(activeFirebaseUid)
        .then(() => {
          setCopiedBannerUid(true);
          window.setTimeout(() => setCopiedBannerUid(false), 1800);
        })
        .catch(() => {});
    }
  };

  const primaryContactLine = useMemo(() => {
    if (matchedMember?.phone && matchedMember.phone !== '-') {
      return matchedMember.phone;
    }
    return profile.email;
  }, [matchedMember, profile.email]);

  const handleSkFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    setSkNotice(null);
    if (!picked) return;
    setSkSelectedFile(picked);
  };

  const handleOpenBaPreview = async (item: SkKepengurusanRecord) => {
    setSkBaPreviewImgFailed(false);
    if (skBaPreviewItem?.id === item.id) {
      setSkBaPreviewItem(null);
      return;
    }
    setSkBaPreviewItem(item);
    if (
      item.dataUrl &&
      (item.dataUrl.startsWith('data:') || item.dataUrl.startsWith('https://'))
    ) {
      setSkBaPreviewLoading(false);
      return;
    }
    setSkBaPreviewLoading(true);
    try {
      const fullDoc = await fetchBeritaAcaraFile(item.id);
      if (fullDoc && fullDoc.dataUrl) {
        setSkBaPreviewItem(fullDoc);
      }
    } finally {
      setSkBaPreviewLoading(false);
    }
  };

  const notifySkUpdated = (cat: SkLegalitasCategory, doc: SkKepengurusanRecord | null) => {
    if (onSkDocumentUpdated) {
      onSkDocumentUpdated(cat, doc);
    } else if (cat === 'sk_kepengurusan') {
      onSkPengurusUpdated?.(doc);
    }
  };

  const handleDeleteBeritaAcaraItem = async (id: string) => {
    if (!isAdmin) return;
    setSkDeletingBaId(id);
    setSkNotice(null);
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
      if (skBaPreviewItem?.id === id) {
        setSkBaPreviewItem(null);
      }
      setSkConfirmDeleteBaId(null);
      onBeritaAcaraDeleted?.(id);
      setSkNotice({ type: 'success', text: 'Laporan Berita Acara berhasil dihapus.' });
    } catch (err) {
      setSkNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus laporan Berita Acara.',
      });
    } finally {
      setSkDeletingBaId(null);
    }
  };

  const handleUploadSk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    if (skCategory === 'berita_acara') {
      if (!skSelectedFile) {
        setSkNotice({
          type: 'error',
          text: 'Pilih file laporan Berita Acara (PDF, JPG, PNG, atau WEBP) terlebih dahulu.',
        });
        return;
      }
      setSkUploading(true);
      setSkNotice(null);
      try {
        const firebaseUser = auth.currentUser;
        const useFirebase = Boolean(firebaseUser && firebaseUser.emailVerified);
        const prepared = await prepareSkUploadPayload(skSelectedFile, useFirebase);
        const cleanBase = skSelectedFile.name
          .replace(/\.[^/.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim();
        const resolvedTitle = skTitle.trim() || cleanBase || 'Laporan Berita Acara';
        if (useFirebase && firebaseUser) {
          const saved = await saveSkPengurusToFirestore(
            {
              category: 'berita_acara',
              title: resolvedTitle,
              skNumber: skNumber.trim() || undefined,
              period: skPeriod.trim() || undefined,
              notes: skNotes.trim() || undefined,
              fileName: prepared.fileName,
              mimeType: prepared.mimeType,
              fileSize: prepared.fileSize,
              dataUrl: prepared.dataUrl,
              uploadedBy: profile.name || 'Administrator',
            },
            firebaseUser
          );
          onBeritaAcaraAdded?.({ ...saved, category: 'berita_acara' });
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
              skNumber: skNumber.trim(),
              period: skPeriod.trim(),
              notes: skNotes.trim(),
              fileName: prepared.fileName,
              mimeType: prepared.mimeType,
              fileSize: prepared.fileSize,
              dataUrl: prepared.dataUrl,
              uploadedAt: new Date().toISOString(),
              uploadedBy: profile.name || 'Administrator',
            }),
          });
          const json = (await res.json()) as {
            ok?: boolean;
            sk?: SkKepengurusanRecord;
            error?: string;
          };
          if (!res.ok || !json?.ok || !json.sk) {
            throw new Error(json?.error || `Gagal mengupload ${skSelectedFile.name}`);
          }
          onBeritaAcaraAdded?.({ ...json.sk, category: 'berita_acara' });
        }
        setSkSelectedFile(null);
        setSkTitle('');
        setSkNumber('');
        setSkPeriod('');
        setSkNotes('');
        setSkNotice({
          type: 'success',
          text: 'Laporan Berita Acara berhasil diupload dan langsung tampil pada tabel di bawah.',
        });
      } catch (err) {
        setSkNotice({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal mengupload laporan Berita Acara.',
        });
      } finally {
        setSkUploading(false);
      }
      return;
    }

    if (!skSelectedFile) {
      setSkNotice({
        type: 'error',
        text: `Pilih file ${activeSkCategoryMeta.label} (PDF, JPG, PNG, atau WEBP) terlebih dahulu.`,
      });
      return;
    }

    setSkUploading(true);
    setSkNotice(null);
    try {
      const firebaseUser = auth.currentUser;
      const useFirebase = Boolean(firebaseUser && firebaseUser.emailVerified);
      const prepared = await prepareSkUploadPayload(skSelectedFile, useFirebase);
      const resolvedTitle =
        skTitle.trim() || activeSkCategoryMeta.defaultTitle(profile.organizationName || 'Majlis');

      if (useFirebase && firebaseUser) {
        const savedSk = await saveSkPengurusToFirestore(
          {
            category: skCategory,
            title: resolvedTitle,
            skNumber: skNumber.trim() || undefined,
            period: skPeriod.trim() || undefined,
            notes: skNotes.trim() || undefined,
            fileName: prepared.fileName,
            mimeType: prepared.mimeType,
            fileSize: prepared.fileSize,
            dataUrl: prepared.dataUrl,
            uploadedBy: profile.name || 'Administrator',
          },
          firebaseUser
        );
        setSkSelectedFile(null);
        setSkConfirmDelete(false);
        notifySkUpdated(skCategory, { ...savedSk, category: skCategory });
        setSkNotice({
          type: 'success',
          text: `${activeSkCategoryMeta.label} berhasil disimpan dan langsung tampil di menu SK & Legalitas.`,
        });
        return;
      }

      const res = await fetch('/api/sk-pengurus', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
        },
        body: JSON.stringify({
          category: skCategory,
          title: resolvedTitle,
          skNumber: skNumber.trim(),
          period: skPeriod.trim(),
          notes: skNotes.trim(),
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          fileSize: prepared.fileSize,
          dataUrl: prepared.dataUrl,
          uploadedAt: new Date().toISOString(),
          uploadedBy: profile.name || 'Administrator',
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        sk?: SkKepengurusanRecord;
        error?: string;
      };
      if (!res.ok || !json?.ok || !json.sk) {
        setSkNotice({
          type: 'error',
          text: json?.error || `Gagal mengunggah dokumen ${activeSkCategoryMeta.label}.`,
        });
        return;
      }
      setSkSelectedFile(null);
      setSkConfirmDelete(false);
      notifySkUpdated(skCategory, { ...json.sk, category: skCategory });
      setSkNotice({
        type: 'success',
        text: `${activeSkCategoryMeta.label} berhasil diupload dan langsung tampil di menu SK & Legalitas.`,
      });
    } catch (err: unknown) {
      setSkNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat memproses file dokumen.',
      });
    } finally {
      setSkUploading(false);
    }
  };

  const handleDeleteSk = async () => {
    if (!isAdmin) return;
    setSkDeleting(true);
    setSkNotice(null);
    try {
      const firebaseUser = auth.currentUser;
      if (firebaseUser && firebaseUser.emailVerified) {
        await deleteSkPengurusFromFirestore(skCategory);
        setSkConfirmDelete(false);
        setSkSelectedFile(null);
        notifySkUpdated(skCategory, null);
        setSkNotice({
          type: 'success',
          text: `Dokumen ${activeSkCategoryMeta.label} berhasil dihapus.`,
        });
        return;
      }

      const res = await fetch(`/api/sk-pengurus?category=${encodeURIComponent(skCategory)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
        },
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json?.ok) {
        setSkNotice({
          type: 'error',
          text: json?.error || `Gagal menghapus dokumen ${activeSkCategoryMeta.label}.`,
        });
        return;
      }
      setSkConfirmDelete(false);
      setSkSelectedFile(null);
      notifySkUpdated(skCategory, null);
      setSkNotice({
        type: 'success',
        text: `Dokumen ${activeSkCategoryMeta.label} berhasil dihapus.`,
      });
    } catch {
      setSkNotice({
        type: 'error',
        text: 'Tidak dapat terhubung ke server.',
      });
    } finally {
      setSkDeleting(false);
    }
  };

  const handleActivateBiometric = async () => {
    setBiometricNotice(null);
    const result = await biometric.registerBiometric(
      profile.email,
      profile.name
    );
    if (result.ok) {
      setBiometricNotice({
        type: 'success',
        text: 'Sidik jari berhasil diaktifkan! Saat login berikutnya, Anda dapat langsung menekan tombol sidik jari.',
      });
    } else {
      setBiometricNotice({
        type: 'error',
        text: result.message || 'Gagal mengaktifkan sidik jari di perangkat ini.',
      });
    }
  };

  const handleRemoveBiometric = async () => {
    setBiometricNotice(null);
    const result = await biometric.removeBiometric();
    if (result.ok) {
      setBiometricNotice({
        type: 'success',
        text: 'Login sidik jari untuk perangkat ini telah dinonaktifkan.',
      });
    } else {
      setBiometricNotice({
        type: 'error',
        text: result.error || 'Gagal menonaktifkan sidik jari di server. Silakan coba lagi.',
      });
    }
  };

  const handleToggleBiometric = () => {
    if (biometric.loading) return;
    if (biometric.isRegisteredOnServer) {
      void handleRemoveBiometric();
      return;
    }
    if (biometric.isNativePluginMissing) {
      setBiometricNotice({
        type: 'error',
        text: 'Fitur sidik jari di aplikasi Android memerlukan pembaruan APK terbaru.',
      });
      return;
    }
    if (!biometric.isSupported) {
      setBiometricNotice({
        type: 'error',
        text: biometric.isNativeAndroid
          ? 'Sensor sidik jari tidak tersedia atau belum aktif di HP ini.'
          : 'Browser ini belum mendukung login sidik jari / Face ID (WebAuthn).',
      });
      return;
    }
    void handleActivateBiometric();
  };

  const handleTriggerPhotoPicker = () => {
    setPhotoNotice(null);
    fileInputRef.current?.click();
  };

  const handleAvatarFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setPhotoNotice({
        type: 'error',
        text: 'Pilih file gambar yang valid (JPG, PNG, atau WEBP).',
      });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setPhotoNotice({
        type: 'error',
        text: 'Ukuran foto maksimal 10 MB.',
      });
      return;
    }

    setUploadingPhoto(true);
    setPhotoNotice(null);
    try {
      const dataUrl = await resizeImageToAvatarDataUrl(file, 256);
      const targetEmail = formData.email || profile.email;
      saveUserAvatar(targetEmail, dataUrl);
      if (profile.email && profile.email !== targetEmail) {
        saveUserAvatar(profile.email, dataUrl);
      }
      const normTargetEmail = targetEmail.trim().toLowerCase();
      if (
        getSavedSessionKind() === 'admin' &&
        (normTargetEmail === 'admin@hijratulfata.org' || normTargetEmail === 'admin@gmail.com')
      ) {
        saveUserAvatar('admin@hijratulfata.org', dataUrl);
      }
      const updated = { ...formData, avatarUrl: dataUrl };
      setFormData(updated);
      onUpdateProfile(updated);
      try {
        const res = await fetch('/api/profile/avatar', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: targetEmail, avatarUrl: dataUrl }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (res.ok && json?.ok) {
          setPhotoNotice({
            type: 'success',
            text: 'Foto profil tersimpan di database & disinkronkan ke semua perangkat.',
          });
        } else {
          setPhotoNotice({
            type: 'error',
            text:
              json?.error ||
              'Foto tampil di perangkat ini, namun gagal tersimpan ke server. Pastikan Code.gs sudah di-deploy ulang.',
          });
        }
      } catch {
        setPhotoNotice({
          type: 'error',
          text: 'Foto tampil di perangkat ini, namun gagal terhubung ke server untuk sinkronisasi.',
        });
      }
    } catch {
      setPhotoNotice({
        type: 'error',
        text: 'Gagal memproses foto. Coba pilih gambar lain.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    const targetEmail = formData.email || profile.email;
    removeSavedUserAvatar(targetEmail);
    if (profile.email && profile.email !== targetEmail) {
      removeSavedUserAvatar(profile.email);
    }
    const normTargetEmail = targetEmail.trim().toLowerCase();
    if (
      getSavedSessionKind() === 'admin' &&
      (normTargetEmail === 'admin@hijratulfata.org' || normTargetEmail === 'admin@gmail.com')
    ) {
      removeSavedUserAvatar('admin@hijratulfata.org');
    }
    const updated = { ...formData, avatarUrl: '' };
    setFormData(updated);
    onUpdateProfile(updated);
    try {
      const res = await fetch('/api/profile/avatar', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, avatarUrl: '' }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && json?.ok) {
        setPhotoNotice({
          type: 'success',
          text: 'Foto profil dihapus dari perangkat & database.',
        });
      } else {
        setPhotoNotice({
          type: 'error',
          text:
            json?.error ||
            'Foto dihapus di perangkat ini, namun gagal memperbarui database server.',
        });
      }
    } catch {
      setPhotoNotice({
        type: 'error',
        text: 'Foto dihapus di perangkat ini, namun gagal terhubung ke server.',
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);

    const trimmedName = canEdit ? formData.name.trim() : profile.name.trim();
    if (canEdit && !trimmedName) {
      setProfileNotice({
        type: 'error',
        text: 'Nama admin / pengelola wajib diisi.',
      });
      return;
    }

    const trimmedNewEmail = formData.email.trim().toLowerCase();
    const currentEmailLower = profile.email.trim().toLowerCase();
    if (!trimmedNewEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedNewEmail)) {
      setProfileNotice({
        type: 'error',
        text: 'Masukkan alamat email aktif yang valid.',
      });
      return;
    }

    const emailChanged = trimmedNewEmail !== currentEmailLower;
    const isEmailSubpage = activeSubpage === 'email';
    const rawCurrentPhone =
      matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone.trim() : '';
    const rawInputPhone = whatsappPhone.trim();
    const normalizeWaLocal = (val: string): string => {
      const digits = val.replace(/\D+/g, '');
      if (!digits) return '';
      let norm = digits;
      if (norm.startsWith('620')) norm = `62${norm.slice(3)}`;
      else if (norm.startsWith('0')) norm = `62${norm.slice(1)}`;
      else if (norm.startsWith('8')) norm = `62${norm}`;
      if (!/^62\d{8,13}$/.test(norm)) return '';
      return norm;
    };
    const inputWaNorm = rawInputPhone ? normalizeWaLocal(rawInputPhone) : '';
    const currentWaNorm = rawCurrentPhone ? normalizeWaLocal(rawCurrentPhone) : '';

    if (isEmailSubpage && rawInputPhone && !inputWaNorm) {
      setProfileNotice({
        type: 'error',
        text: 'Format nomor WhatsApp tidak valid. Gunakan contoh: 081234567890.',
      });
      return;
    }

    const phoneChanged = Boolean(
      isEmailSubpage &&
        rawInputPhone &&
        inputWaNorm &&
        inputWaNorm !== currentWaNorm
    );
    const formattedPhoneForSave = inputWaNorm
      ? inputWaNorm.startsWith('62')
        ? `0${inputWaNorm.slice(2)}`
        : inputWaNorm
      : '';

    if (isEmailSubpage && !emailChanged && !phoneChanged) {
      setProfileNotice({
        type: 'success',
        text: 'Email dan nomor WhatsApp akun Anda sudah sesuai dengan data di server.',
      });
      return;
    }

    if (!canEdit && !emailChanged && !phoneChanged) {
      setProfileNotice({
        type: 'success',
        text: 'Email akun Anda sudah sesuai dengan data yang tercatat di server.',
      });
      return;
    }

    if (emailChanged || phoneChanged) {
      if (!onChangeEmail) {
        setProfileNotice({
          type: 'error',
          text: 'Layanan pembaruan akun server belum tersedia.',
        });
        return;
      }
      setSavingProfile(true);
      try {
        const result = await onChangeEmail({
          newEmail: trimmedNewEmail,
          ...(phoneChanged && formattedPhoneForSave ? { newPhone: formattedPhoneForSave } : {}),
          ...(canEdit ? { name: trimmedName } : {}),
        });
        if (!result.ok) {
          setProfileNotice({
            type: 'error',
            text: result.error || 'Gagal menyimpan perubahan akun ke server database.',
          });
          return;
        }
        const finalEmail = (result.email || trimmedNewEmail).trim().toLowerCase();
        const finalPhone = (result.phone || formattedPhoneForSave || rawCurrentPhone).trim();
        if (formData.avatarUrl) {
          saveUserAvatar(finalEmail, formData.avatarUrl);
          if (
            getSavedSessionKind() === 'admin' &&
            (finalEmail === 'admin@hijratulfata.org' || finalEmail === 'admin@gmail.com')
          ) {
            saveUserAvatar('admin@hijratulfata.org', formData.avatarUrl);
          }
        }
        setFormData((prev) => ({
          ...prev,
          email: finalEmail,
          name: canEdit ? trimmedName : prev.name,
        }));
        if (finalPhone && finalPhone !== '-') {
          setWhatsappPhone(finalPhone);
        }
        let successText = 'Perubahan akun berhasil disimpan ke server database.';
        if (result.unchanged && !result.phoneChanged) {
          successText = 'Data akun Anda sudah sesuai dengan server database.';
        } else if (emailChanged && phoneChanged) {
          successText = `Email (${finalEmail}) dan nomor WhatsApp (${finalPhone}) berhasil diperbarui serta disinkronkan ke data anggota.`;
        } else if (phoneChanged) {
          successText = `Nomor WhatsApp berhasil diubah ke ${finalPhone} dan ikut diperbarui pada data anggota.`;
        } else if (emailChanged) {
          successText = `Email akun berhasil diperbarui ke ${finalEmail} dan langsung direkam oleh server database.`;
        }
        setProfileNotice({
          type: 'success',
          text: successText,
        });
      } finally {
        setSavingProfile(false);
      }
      return;
    }

    if (!canEdit) return;
    if (formData.avatarUrl) {
      saveUserAvatar(formData.email || profile.email, formData.avatarUrl);
      const normAvatarEmail = (formData.email || profile.email).trim().toLowerCase();
      if (
        getSavedSessionKind() === 'admin' &&
        (normAvatarEmail === 'admin@hijratulfata.org' || normAvatarEmail === 'admin@gmail.com')
      ) {
        saveUserAvatar('admin@hijratulfata.org', formData.avatarUrl);
      }
    }
    onUpdateProfile({
      ...formData,
      name: trimmedName,
      role: profile.role,
      organizationName: profile.organizationName,
      period: profile.period,
      email: profile.email,
    });
    setProfileNotice({
      type: 'success',
      text: 'Perubahan profil dan identitas organisasi berhasil disimpan.',
    });
  };

  const ktaMemberRecord = useMemo<MemberRecord>(
    () =>
      matchedMember || {
        id: 'SISMA-PROFILE',
        nia: isAdmin ? 'ADMIN-SISMA' : canEdit ? 'PENGURUS-INTI' : 'ANGGOTA-SISMA',
        name: formData.name || profile.name,
        division: isAdmin || canEdit ? 'Pengurus Inti' : 'Anggota Majlis',
        position: profile.role,
        phone: '-',
        email: profile.email,
        joinedAt: '2024-01-01',
        status: 'Aktif',
      },
    [matchedMember, isAdmin, canEdit, formData.name, profile.name, profile.role, profile.email]
  );

  const handleDownloadFullBackup = () => {
    if (!onExportBackup) return;
    setBackupNotice(null);
    try {
      const payload = onExportBackup(profile.name);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const now = new Date();
      const dateSlug = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;
      link.href = url;
      link.download = `sisma-backup-${dateSlug}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setBackupNotice({
        type: 'success',
        text: 'File backup lengkap (.json) berhasil diunduh dan tercatat di Jejak Audit.',
      });
    } catch {
      setBackupNotice({
        type: 'error',
        text: 'Gagal membuat file backup sistem.',
      });
    }
  };

  const handlePickRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setBackupNotice(null);
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<SismaBackupPayload> | null;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.format !== 'sisma-backup-v1' ||
        !parsed.data ||
        typeof parsed.data !== 'object' ||
        !Array.isArray(parsed.data.members) ||
        !Array.isArray(parsed.data.activities)
      ) {
        setBackupNotice({
          type: 'error',
          text: 'File JSON tidak valid atau bukan format backup resmi SISMA (sisma-backup-v1).',
        });
        return;
      }
      setPendingRestore(parsed as SismaBackupPayload);
    } catch {
      setBackupNotice({
        type: 'error',
        text: 'File tidak dapat dibaca sebagai JSON yang valid.',
      });
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore || !onRestoreBackup) return;
    const res = onRestoreBackup(pendingRestore, profile.name);
    if (res.ok) {
      setBackupNotice({
        type: 'success',
        text: 'Seluruh data majlis berhasil dipulihkan dari file backup dan disinkronkan.',
      });
      setPendingRestore(null);
    } else {
      setBackupNotice({
        type: 'error',
        text: res.error || 'Gagal memulihkan data dari file backup.',
      });
      setPendingRestore(null);
    }
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeSubpage || !isMobileView) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activeSubpage, isMobileView]);

  const openSubpage = (page: Exclude<ActiveAccountSubpage, null>) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosingSubpage(false);
    setActiveSubpage(page);
  };

  const closeSubpage = useCallback(() => {
    if (!activeSubpage || closingSubpage) return;
    if (!isMobileView) {
      setActiveSubpage(null);
      return;
    }
    setClosingSubpage(true);
    closeTimerRef.current = window.setTimeout(() => {
      setActiveSubpage(null);
      setClosingSubpage(false);
      closeTimerRef.current = null;
    }, 220);
  }, [activeSubpage, closingSubpage, isMobileView]);

  useEffect(() => {
    if (!activeSubpage) return;
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      closeSubpage();
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [activeSubpage, closeSubpage]);

  const openProfileModal = () => {
    setProfileNotice(null);
    setPhotoNotice(null);
    openSubpage('profile');
  };

  const openEmailModal = () => {
    setProfileNotice(null);
    setWhatsappPhone(
      matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : ''
    );
    openSubpage('email');
  };

  const subpageTitle = useMemo(() => {
    switch (activeSubpage) {
      case 'profile':
        return 'Profil & Foto Akun';
      case 'email':
        return 'Ubah email/No Whatsapp';
      case 'kta':
        return 'KTA Digital';
      case 'devices':
        return canEdit ? 'Perangkat & Anggota Login' : 'Perangkat Terhubung';
      case 'security':
        return 'Kelola Aktivitas & Sesi';
      case 'broadcast':
        return 'Notifikasi & Siaran Majlis';
      case 'sk_upload':
        return 'Upload SK & Legalitas';
      case 'kop_resmi':
        return 'Kop Resmi';
      case 'cloud_admins':
        return 'Admin Cloud (Firestore)';
      case 'backup':
        return 'Backup & Restore Data';
      case 'about':
        return 'Tentang SISMA';
      default:
        return '';
    }
  }, [activeSubpage, canEdit]);

  const renderSubpageContent = () => {
    switch (activeSubpage) {
      case 'profile':
        return (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-5">
            <div className="flex flex-col items-center text-center pb-5 border-b border-slate-100">
              <div className="relative">
                <UserAvatar
                  src={formData.avatarUrl}
                  name={formData.name || profile.name}
                  sizeClass="w-24 h-24 ring-2 ring-[#1277c9]/25"
                />
                <button
                  type="button"
                  onClick={handleTriggerPhotoPicker}
                  disabled={uploadingPhoto}
                  aria-label="Ubah foto profil"
                  className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#1277c9] hover:bg-[#0e62a8] text-white border-2 border-white shadow-sm flex items-center justify-center cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleTriggerPhotoPicker}
                  disabled={uploadingPhoto}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPhoto ? 'Mengunggah...' : 'Upload Foto Profil'}</span>
                </button>
                {formData.avatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    disabled={uploadingPhoto}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 border border-slate-200 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Format JPG, PNG, atau WEBP (maks. 10 MB)
              </p>
              {photoNotice && (
                <div
                  className={`mt-3 w-full px-3 py-2 text-xs font-medium rounded-lg border flex items-center gap-2 text-left ${
                    photoNotice.type === 'success'
                      ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                      : 'text-[#dd4b39] bg-red-50 border-red-200'
                  }`}
                >
                  {photoNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span className="flex-1">{photoNotice.text}</span>
                </div>
              )}
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {profileNotice && (
                <div
                  className={`flex items-start gap-2 p-3 text-xs font-medium rounded-lg border leading-relaxed ${
                    profileNotice.type === 'success'
                      ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                      : 'text-[#dd4b39] bg-red-50 border-red-200'
                  }`}
                >
                  {profileNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{profileNotice.text}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {canEdit ? 'Nama Admin / Pengelola' : 'Nama Lengkap Anggota'}
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  readOnly={!canEdit}
                  disabled={!canEdit || savingProfile}
                  className={`w-full px-3.5 py-2.5 text-sm border rounded-lg ${
                    canEdit
                      ? 'border-slate-300 focus:outline-none focus:border-[#1277c9]'
                      : 'border-slate-200 bg-slate-100 text-slate-600 cursor-not-allowed'
                  }`}
                  required={canEdit}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Peran / Jabatan
                  </label>
                  <input
                    type="text"
                    value={profile.role}
                    readOnly
                    disabled
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-slate-100 text-slate-500 cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Periode Kepengurusan
                  </label>
                  <input
                    type="text"
                    value={profile.period}
                    readOnly
                    disabled
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg bg-slate-100 text-slate-500 cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Organisasi
                </label>
                <input
                  type="text"
                  value={profile.organizationName}
                  readOnly
                  disabled
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-slate-100 text-slate-500 cursor-not-allowed"
                />
              </div>

              {canEdit && (
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                  >
                    {savingProfile ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    <span>{savingProfile ? 'Menyimpan...' : 'Simpan Profil'}</span>
                  </button>
                </div>
              )}
            </form>
          </div>
        );

      case 'email':
        return (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5">
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {profileNotice && (
                <div
                  className={`flex items-start gap-2 p-3 text-xs font-medium rounded-lg border leading-relaxed ${
                    profileNotice.type === 'success'
                      ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                      : 'text-[#dd4b39] bg-red-50 border-red-200'
                  }`}
                >
                  {profileNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{profileNotice.text}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="settings-account-email"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
                >
                  <Mail className="w-3.5 h-3.5 text-[#1277c9]" />
                  <span>Alamat Email Aktif</span>
                </label>
                <input
                  id="settings-account-email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => {
                    setFormData({ ...formData, email: e.target.value });
                    setProfileNotice(null);
                  }}
                  disabled={savingProfile}
                  placeholder="nama@email.com"
                  autoComplete="email"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1277c9] disabled:bg-slate-50 disabled:text-slate-500"
                  required
                />
                <p className="mt-2 text-xs text-slate-500 leading-relaxed">
                  Email ini digunakan untuk login, sinkronisasi data antar perangkat, serta notifikasi SISMA. Perubahan email langsung direkam ke server database.
                </p>
              </div>

              <div>
                <label
                  htmlFor="settings-account-whatsapp"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
                >
                  <Phone className="w-3.5 h-3.5 text-[#00a65a]" />
                  <span>Ubah Nomor WhatsApp</span>
                </label>
                <input
                  id="settings-account-whatsapp"
                  type="tel"
                  inputMode="tel"
                  value={whatsappPhone}
                  onChange={(e) => {
                    setWhatsappPhone(e.target.value);
                    setProfileNotice(null);
                  }}
                  disabled={savingProfile}
                  placeholder="Contoh: 081234567890"
                  autoComplete="tel"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1277c9] disabled:bg-slate-50 disabled:text-slate-500"
                />
                <p className="mt-2 text-xs text-slate-500 leading-relaxed">
                  Perubahan nomor WhatsApp akan langsung ikut diperbarui pada data anggota pengurus/admin.
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                >
                  {savingProfile ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{savingProfile ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </form>
          </div>
        );

      case 'kta':
        return (
          <div className="space-y-4">
            <DigitalKtaCard
              member={ktaMemberRecord}
              organizationName={formData.organizationName || profile.organizationName}
              period={formData.period || profile.period}
              avatarUrl={formData.avatarUrl || profile.avatarUrl}
            />
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 text-xs text-slate-600 leading-relaxed">
              Kartu Tanda Anggota Digital ini berlaku sebagai identitas resmi di lingkungan{' '}
              <strong>{profile.organizationName || 'Majlis Hijratulfata'}</strong> untuk periode{' '}
              <strong className="font-mono">{profile.period}</strong>.
            </div>
          </div>
        );

      case 'devices':
        return canEdit ? (
          <LoggedInMembersCard adminSessionToken={adminSessionToken} />
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
            {biometricNotice && (
              <div
                className={`p-3 text-xs rounded-lg border leading-relaxed ${
                  biometricNotice.type === 'success'
                    ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                    : 'text-[#dd4b39] bg-red-50 border-red-200'
                }`}
              >
                {biometricNotice.text}
              </div>
            )}

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#1e293b]">
                <Fingerprint className="w-4 h-4 text-[#1277c9]" />
                <span>
                  {biometric.isRegisteredOnServer
                    ? 'Sidik Jari Aktif di Perangkat Ini'
                    : 'Sidik Jari Belum Diaktifkan'}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {biometric.isNativePluginMissing
                  ? 'Fitur sidik jari di aplikasi Android memerlukan pembaruan APK terbaru.'
                  : !biometric.isSupported
                    ? biometric.isNativeAndroid
                      ? 'Sensor sidik jari tidak tersedia atau belum aktif di HP ini.'
                      : 'Browser ini belum mendukung WebAuthn (sidik jari / Face ID).'
                    : biometric.isRegisteredOnServer && biometric.localInfo
                      ? `Tertaut ke akun ${biometric.localInfo.email}. Anda dapat langsung login menggunakan sensor sidik jari / Face ID perangkat ini.`
                      : 'Tautkan sensor sidik jari, Face ID, atau kunci layar HP agar bisa login cepat tanpa mengetik ulang kata sandi.'}
              </p>
              {biometric.isInIframe && (
                <p className="text-[11px] text-amber-700">
                  Tip: Untuk memakai sensor sidik jari asli, buka aplikasi di tab browser baru atau melalui aplikasi yang sudah dipasang (PWA).
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {biometric.isRegisteredOnServer ? (
                <>
                  <button
                    type="button"
                    disabled={biometric.loading || !biometric.isSupported}
                    onClick={() => void handleActivateBiometric()}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#1277c9] bg-sky-50 hover:bg-sky-100 border border-sky-200 disabled:opacity-50 rounded-xl cursor-pointer"
                  >
                    <Fingerprint className="w-4 h-4" />
                    <span>{biometric.loading ? 'Memproses...' : 'Daftarkan Ulang'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={biometric.loading}
                    onClick={() => void handleRemoveBiometric()}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 rounded-xl cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Hapus</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={biometric.loading || !biometric.isSupported}
                  onClick={() => void handleActivateBiometric()}
                  className="w-full h-11 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{biometric.loading ? 'Menunggu Sensor...' : 'Aktifkan Sidik Jari'}</span>
                </button>
              )}
            </div>
          </div>
        );

      case 'security':
        return (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100 text-xs">
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <span className="text-slate-500">Nama Akun</span>
                <span className="font-semibold text-[#1e293b] truncate">
                  {formData.name || profile.name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <span className="text-slate-500">Peran</span>
                <span className="font-semibold text-[#1277c9]">{roleBadgeLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <span className="text-slate-500">Email Aktif</span>
                <span className="font-medium text-[#1e293b] truncate">{profile.email}</span>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <span className="text-slate-500">Login Biometrik</span>
                <span
                  className={`font-semibold ${
                    biometric.isRegisteredOnServer ? 'text-[#008d4c]' : 'text-slate-500'
                  }`}
                >
                  {biometric.isRegisteredOnServer ? 'Aktif' : 'Nonaktif'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <span className="text-slate-500">Periode</span>
                <span className="font-mono text-[#1e293b] tabular-nums">{profile.period}</span>
              </div>
            </div>

            {canEdit && onNavigateToAccessLog && (
              <button
                type="button"
                onClick={() => {
                  setActiveSubpage(null);
                  onNavigateToAccessLog();
                }}
                className="w-full h-11 rounded-xl bg-[#1277c9] hover:bg-[#0e62a8] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Lihat Log Akses Aplikasi
              </button>
            )}
          </div>
        );

      case 'broadcast':
        return canEdit && canBroadcast ? (
          <PushNotificationPanel
            userLabel={formData.name}
            userEmail={formData.email}
            userName={formData.name}
            canEdit={canEdit && canBroadcast}
            adminSessionToken={adminSessionToken}
            registeredAccounts={registeredAccounts}
            members={members}
            onAnnouncementSent={onAnnouncementSent}
          />
        ) : null;

      case 'sk_upload':
        return isAdmin ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Pilih kategori dokumen lalu unggah file resmi (format PDF atau gambar JPG/PNG/WEBP, maks. 3 MB). Dokumen akan langsung tampil pada menu <strong>SK &amp; Legalitas</strong> sesuai kategorinya.
            </p>

            {/* Category Selector */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              {SK_UPLOAD_CATEGORIES.map((cat) => {
                const isSelected = skCategory === cat.id;
                const isBa = cat.id === 'berita_acara';
                const hasDoc = isBa
                  ? beritaAcaraList.length > 0
                  : Boolean(resolvedSkDocs[cat.id]);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSkCategory(cat.id);
                      setSkSelectedFile(null);
                      setSkBaPreviewItem(null);
                      setSkConfirmDelete(false);
                      setSkConfirmDeleteBaId(null);
                      setSkNotice(null);
                    }}
                    className={`flex flex-col items-center text-center gap-1.5 p-3 rounded-xl border transition-all active:scale-[0.98] cursor-pointer ${
                      isSelected
                        ? 'border-[#1277c9] bg-sky-50/70 ring-1 ring-[#1277c9]/20'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-11 h-11 rounded-[14px] bg-[#EAF3FC] flex items-center justify-center">
                      <SismaMenuIcon id={cat.iconId} className="w-7 h-7" />
                    </span>
                    <span
                      className={`text-[11px] font-bold leading-tight ${
                        isSelected ? 'text-[#0e62a8]' : 'text-[#1F2937]'
                      }`}
                    >
                      {cat.label}
                    </span>
                    <span
                      className={`text-[10px] font-medium ${
                        hasDoc ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    >
                      {isBa
                        ? beritaAcaraList.length > 0
                          ? `${beritaAcaraList.length} Laporan`
                          : 'Kosong'
                        : hasDoc
                          ? 'Tersedia'
                          : 'Kosong'}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeSkDoc && (
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <FileCheck2 className="w-4 h-4 text-[#008d4c] shrink-0" />
                    <span className="text-xs font-semibold text-[#1e293b] truncate">
                      {activeSkDoc.title}
                    </span>
                    {activeSkDoc.skNumber && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono bg-white border border-emerald-200 text-slate-700 rounded-sm">
                        {activeSkDoc.skNumber}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 truncate">
                    File aktif: <strong>{activeSkDoc.fileName}</strong> • Periode{' '}
                    {activeSkDoc.period || '-'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onNavigateToSkView && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubpage(null);
                        onNavigateToSkView();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0e6cb6] bg-white hover:bg-sky-50 border border-sky-200 rounded-lg cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka Menu SK</span>
                    </button>
                  )}
                  {skConfirmDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={skDeleting}
                        onClick={() => void handleDeleteSk()}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c23b2b] rounded-lg disabled:opacity-60 cursor-pointer"
                      >
                        {skDeleting ? 'Menghapus...' : 'Ya, Hapus'}
                      </button>
                      <button
                        type="button"
                        disabled={skDeleting}
                        onClick={() => setSkConfirmDelete(false)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSkConfirmDelete(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#dd4b39] bg-white hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Dokumen</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={(e) => void handleUploadSk(e)} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul {activeSkCategoryMeta.label}
                  </label>
                  <input
                    type="text"
                    value={skTitle}
                    onChange={(e) => setSkTitle(e.target.value)}
                    placeholder={activeSkCategoryMeta.titlePlaceholder}
                    className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#1277c9]"
                    required={!isBeritaAcaraCat}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Periode / Tahun
                  </label>
                  <input
                    type="text"
                    value={skPeriod}
                    onChange={(e) => setSkPeriod(e.target.value)}
                    placeholder="Contoh: 2025 - 2028"
                    className="w-full px-3 py-2.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#1277c9]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {activeSkCategoryMeta.numberLabel}
                  </label>
                  <input
                    type="text"
                    value={skNumber}
                    onChange={(e) => setSkNumber(e.target.value)}
                    placeholder={activeSkCategoryMeta.numberPlaceholder}
                    className="w-full px-3 py-2.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#1277c9]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Catatan Singkat (Opsional)
                  </label>
                  <input
                    type="text"
                    value={skNotes}
                    onChange={(e) => setSkNotes(e.target.value)}
                    placeholder={activeSkCategoryMeta.notesPlaceholder}
                    className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#1277c9]"
                  />
                </div>
              </div>

              <input
                ref={skFileInputRef}
                type="file"
                accept="application/pdf,image/jpeg,image/jpg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                onChange={handleSkFilePick}
                className="hidden"
              />

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={skUploading}
                  onClick={() => skFileInputRef.current?.click()}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold text-[#0e6cb6] bg-sky-50 hover:bg-sky-100 border border-dashed border-[#1277c9] rounded-xl disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span className="truncate max-w-[300px]">
                    {skSelectedFile
                      ? `${skSelectedFile.name} (${formatBaFileSizeKb(skSelectedFile.size)})`
                      : isBeritaAcaraCat
                        ? 'Pilih File Berita Acara (PDF / Gambar)'
                        : activeSkDoc
                          ? `Pilih File ${activeSkCategoryMeta.shortLabel} Baru (PDF / Gambar)`
                          : `Pilih File ${activeSkCategoryMeta.label} (PDF / Gambar)`}
                  </span>
                </button>

                <button
                  type="submit"
                  disabled={skUploading || !skSelectedFile}
                  className="w-full h-11 inline-flex items-center justify-center gap-1.5 px-4 text-sm font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {skUploading
                      ? `Mengupload ${activeSkCategoryMeta.shortLabel}...`
                      : isBeritaAcaraCat
                        ? 'Upload Laporan Berita Acara'
                        : activeSkDoc
                          ? `Upload & Perbarui ${activeSkCategoryMeta.label}`
                          : `Upload ${activeSkCategoryMeta.label}`}
                  </span>
                </button>
              </div>
            </form>

            {isBeritaAcaraCat && skBaPreviewItem && (() => {
              const previewIsPdf = skBaPreviewItem.mimeType === 'application/pdf';
              const previewUrl =
                skBaPreviewItem.dataUrl &&
                (skBaPreviewItem.dataUrl.startsWith('data:') ||
                  skBaPreviewItem.dataUrl.startsWith('https://'))
                  ? skBaPreviewItem.dataUrl
                  : `/api/sk-pengurus/file?category=berita_acara&id=${encodeURIComponent(skBaPreviewItem.id)}`;
              return (
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                  <div className="px-3.5 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1e293b] truncate">
                        {skBaPreviewItem.title}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {skBaPreviewItem.fileName}
                        {skBaPreviewItem.skNumber ? ` • ${skBaPreviewItem.skNumber}` : ''}
                        {skBaPreviewItem.period ? ` • ${skBaPreviewItem.period}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSkBaPreviewItem(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Tutup</span>
                    </button>
                  </div>
                  {skBaPreviewLoading ? (
                    <div className="p-6 text-center space-y-2 bg-white">
                      <Loader2 className="w-5 h-5 text-[#1277c9] animate-spin mx-auto" />
                      <p className="text-xs text-slate-500">Memuat file laporan Berita Acara...</p>
                    </div>
                  ) : previewIsPdf ? (
                    <BaInlinePdfPreview
                      dataUrl={skBaPreviewItem.dataUrl}
                      inlineFileUrl={previewUrl}
                      title={skBaPreviewItem.title}
                    />
                  ) : skBaPreviewImgFailed || !previewUrl ? (
                    <div className="p-6 text-center bg-white space-y-1.5">
                      <FileText className="w-7 h-7 text-slate-400 mx-auto" />
                      <p className="text-xs text-slate-600">
                        File laporan tidak dapat dimuat pada perangkat ini.
                      </p>
                    </div>
                  ) : (
                    <div className="p-3 flex justify-center overflow-auto max-h-[520px]">
                      <img
                        src={previewUrl}
                        alt={skBaPreviewItem.title}
                        onError={() => setSkBaPreviewImgFailed(true)}
                        className="max-w-full max-h-[480px] object-contain rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            {isBeritaAcaraCat && beritaAcaraList.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-700">
                  Tabel Laporan Berita Acara ({beritaAcaraList.length})
                </p>
                <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
                  <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                        <th className="py-2.5 px-3 w-10 text-center">No</th>
                        <th className="py-2.5 px-3">Judul Laporan</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Nomor BA</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Tanggal / Periode</th>
                        <th className="py-2.5 px-3">File</th>
                        <th className="py-2.5 px-3 text-center whitespace-nowrap w-[160px]">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {beritaAcaraList.map((item, idx) => {
                        const isSelectedPreview = skBaPreviewItem?.id === item.id;
                        const formattedDate = formatBaUploadedAt(item.uploadedAt);
                        const sizeText = formatBaFileSizeKb(item.fileSize);
                        const isItemPdf = item.mimeType === 'application/pdf';
                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${
                              isSelectedPreview ? 'bg-sky-50/70' : 'hover:bg-slate-50/80'
                            }`}
                          >
                            <td className="py-2.5 px-3 text-center font-mono text-slate-500 tabular-nums align-middle">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 align-middle">
                              <p className="font-semibold text-[#1e293b] leading-snug">
                                {item.title}
                              </p>
                              {item.notes && (
                                <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                  {item.notes}
                                </p>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap align-middle">
                              {item.skNumber || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap align-middle">
                              <div>{item.period || formattedDate}</div>
                              {item.period && formattedDate !== '-' && (
                                <div className="text-[10px] text-slate-400">
                                  Diunggah {formattedDate}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 align-middle">
                              <div className="flex items-center gap-1.5 min-w-0 max-w-[170px]">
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
                            <td className="py-2.5 px-3 text-center whitespace-nowrap align-middle">
                              <div className="inline-flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleOpenBaPreview(item)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer ${
                                    isSelectedPreview
                                      ? 'bg-[#1277c9] text-white'
                                      : 'bg-sky-50 text-[#0e62a8] border border-sky-200 hover:bg-sky-100'
                                  }`}
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>Preview</span>
                                </button>
                                {skConfirmDeleteBaId === item.id ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={skDeletingBaId === item.id}
                                      onClick={() => void handleDeleteBeritaAcaraItem(item.id)}
                                      className="px-2 py-1 text-[11px] font-semibold text-white bg-[#dd4b39] hover:bg-[#c23b2b] rounded-lg disabled:opacity-60 cursor-pointer"
                                    >
                                      {skDeletingBaId === item.id ? '...' : 'Ya'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={skDeletingBaId === item.id}
                                      onClick={() => setSkConfirmDeleteBaId(null)}
                                      className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-lg cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setSkConfirmDeleteBaId(item.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Hapus</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {skNotice && (
              <div
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs rounded-lg px-3 py-2.5 border ${
                  skNotice.type === 'success'
                    ? 'bg-emerald-50 text-[#007a42] border-emerald-200'
                    : 'bg-red-50 text-[#dd4b39] border-red-200'
                }`}
              >
                <span>{skNotice.text}</span>
                {skNotice.type === 'success' && onNavigateToSkView && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubpage(null);
                      onNavigateToSkView();
                    }}
                    className="inline-flex items-center gap-1 font-semibold underline shrink-0 cursor-pointer"
                  >
                    <span>Lihat di Menu SK &amp; Legalitas &rarr;</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : null;

      case 'cloud_admins':
        return isAdmin ? <CloudAdminsPanel members={members} /> : null;

      case 'backup':
        return isAdmin && onExportBackup && onRestoreBackup ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 space-y-4">
            {pendingRestore ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-[#92400e]">
                  <ShieldAlert className="w-5 h-5 text-[#d97706] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      Perhatian: Tindakan ini akan mengganti seluruh data aplikasi aktif!
                    </p>
                    <p>
                      Pastikan Anda sudah mengunduh backup kondisi terbaru sebelum melanjutkan pemulihan data.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Organisasi</span>
                    <span className="font-semibold text-slate-800">
                      {pendingRestore.organizationName || '-'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Diekspor Oleh</span>
                    <span className="font-semibold text-slate-800">
                      {pendingRestore.exportedBy || '-'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Waktu Backup</span>
                    <span className="font-mono text-slate-800 tabular-nums">
                      {pendingRestore.exportedAt
                        ? new Date(pendingRestore.exportedAt).toLocaleString('id-ID')
                        : '-'}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2 text-[11px]">
                    <span>Anggota: <strong className="font-mono">{pendingRestore.data.members?.length || 0}</strong></span>
                    <span>Kegiatan: <strong className="font-mono">{pendingRestore.data.activities?.length || 0}</strong></span>
                    <span>Peserta Arisan: <strong className="font-mono">{pendingRestore.data.arisan?.participants?.length || 0}</strong></span>
                    <span>Dok. Sekretaris: <strong className="font-mono">{pendingRestore.data.sekretarisDocs?.length || 0}</strong></span>
                    <span>Kas Utama: <strong className="font-mono">{pendingRestore.data.bendaharaUtamaRecords?.length || 0}</strong></span>
                    <span>Kas Kegiatan: <strong className="font-mono">{pendingRestore.data.bendaharaKegiatanRecords?.length || 0}</strong></span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPendingRestore(null)}
                    className="flex-1 h-11 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    className="flex-1 h-11 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-xl cursor-pointer"
                  >
                    Ya, Pulihkan Data Sekarang
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Unduh salinan lengkap seluruh database SISMA dalam format JSON atau pulihkan sistem dari file cadangan resmi.
                </p>

                {backupStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      { label: 'Anggota', count: backupStats.members },
                      { label: 'Kegiatan', count: backupStats.activities },
                      { label: 'Kas & LPJ', count: backupStats.finance },
                      { label: 'Peserta Arisan', count: backupStats.arisan },
                      { label: 'Dok. Sekretaris', count: backupStats.sekretaris },
                      { label: 'Inventaris', count: backupStats.assets },
                      { label: 'Tamu Hadir', count: backupStats.visitors },
                      { label: 'Log Audit', count: backupStats.auditLogs },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl"
                      >
                        <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
                        <p className="text-sm font-bold text-[#1e293b] font-mono tabular-nums mt-0.5">
                          {item.count}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadFullBackup}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-xl transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Unduh Backup Lengkap (.json)</span>
                  </button>

                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handlePickRestoreFile(e)}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => restoreInputRef.current?.click()}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-[#b45309] bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Restore dari File Backup (.json)</span>
                  </button>
                </div>

                {backupNotice && (
                  <div
                    className={`px-3.5 py-2.5 text-xs rounded-lg border ${
                      backupNotice.type === 'success'
                        ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
                        : 'bg-red-50 text-[#dd4b39] border-red-200'
                    }`}
                  >
                    {backupNotice.text}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null;

      case 'kop_resmi':
        return isAdmin ? (
          <div className="space-y-4">
            {/* Pratinjau Langsung Kop Resmi */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-[#1e293b]">
                    Pratinjau Kop Surat Resmi
                  </h4>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">
                    Digunakan otomatis pada surat keluar, laporan resmi, notulensi, dan profil majlis.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const text = [
                      kopDraft.line1,
                      kopDraft.line2,
                      kopDraft.line3,
                      kopDraft.line4,
                      kopDraft.line5,
                    ].join('\n');
                    navigator.clipboard?.writeText(text).then(
                      () => {
                        setKopCopied(true);
                        window.setTimeout(() => setKopCopied(false), 2000);
                      },
                      () => {
                        setKopNotice({
                          type: 'error',
                          text: 'Tidak dapat menyalin teks kop ke clipboard.',
                        });
                      }
                    );
                  }}
                  className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
                >
                  {kopCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#00a65a]" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Teks</span>
                    </>
                  )}
                </button>
              </div>
              <div className="p-4 bg-slate-50/70 overflow-x-auto">
                <div className="bg-white border border-slate-200 rounded-md px-4 py-5 sm:px-6 min-w-[320px] shadow-2xs">
                  <OfficialLetterhead
                    logoDataUrl={kopLogoDataUrl}
                    kopSurat={kopDraft}
                    compact
                    className="!mb-0"
                  />
                </div>
              </div>
            </div>

            {/* Pengaturan Logo Kop Resmi */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 sm:p-5 space-y-4">
              <div>
                <h4 className="text-sm font-bold text-[#1e293b]">Logo Kop Resmi Majlis</h4>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Gambar akan dikompresi otomatis agar tersimpan utuh di server maupun Google Sheets (batas aman di bawah 36 KB).
                </p>
              </div>

              <input
                ref={kopLogoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (!file.type.startsWith('image/')) {
                    setKopNotice({
                      type: 'error',
                      text: 'Logo harus berupa file gambar (PNG, JPG, atau WEBP).',
                    });
                    return;
                  }
                  setKopLogoUploading(true);
                  setKopNotice(null);
                  try {
                    const resized = await resizeLetterLogoDataUrl(file, 240);
                    setKopLogoDataUrl(resized);
                    persistSavedLetterLogo(resized);
                    onUpdateLetterLogo?.(resized);
                    setKopNotice({
                      type: 'success',
                      text: 'Logo Kop Resmi berhasil diperbarui dan disinkronkan.',
                    });
                  } catch (err: unknown) {
                    setKopNotice({
                      type: 'error',
                      text:
                        err instanceof Error
                          ? err.message
                          : 'Gagal memuat gambar logo kop resmi.',
                    });
                  } finally {
                    setKopLogoUploading(false);
                  }
                }}
              />

              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                <div className="w-20 h-20 rounded-xl bg-white border border-slate-200 p-1.5 flex items-center justify-center shrink-0">
                  <img
                    src={resolveLetterLogoUrl(kopLogoDataUrl)}
                    alt="Logo Kop Resmi"
                    className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    disabled={kopLogoUploading}
                    onClick={() => kopLogoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {kopLogoUploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {kopLogoUploading
                        ? 'Memproses...'
                        : kopLogoDataUrl
                          ? 'Ganti Logo'
                          : 'Upload Logo'}
                    </span>
                  </button>

                  {kopLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setKopLogoDataUrl('');
                        persistSavedLetterLogo('');
                        onUpdateLetterLogo?.('');
                        setKopNotice({
                          type: 'success',
                          text: 'Logo khusus telah dihapus.',
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>

              {kopNotice && (
                <div
                  className={`px-3.5 py-2.5 text-xs rounded-lg border flex items-start gap-2 ${
                    kopNotice.type === 'success'
                      ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
                      : 'bg-red-50 text-[#dd4b39] border-red-200'
                  }`}
                >
                  {kopNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{kopNotice.text}</span>
                </div>
              )}
            </div>

            {/* Rincian Identitas Kop Resmi (Dapat Diedit) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cleaned = normalizeKopSurat(kopDraft);
                setKopDraft(cleaned);
                persistSavedKopSurat(cleaned);
                onUpdateKopSurat?.(cleaned);
                setKopTextNotice({
                  type: 'success',
                  text: 'Teks Kop Resmi berhasil disimpan dan diterapkan ke seluruh dokumen.',
                });
              }}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-[#1e293b]">Rincian Teks Kop Resmi</h4>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">
                    Ubah teks di bawah ini — pratinjau di atas akan otomatis menyesuaikan.
                  </p>
                </div>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {(
                  [
                    {
                      key: 'line1',
                      label: 'Induk / Lembaga',
                      placeholder: PATENTED_KOP_SURAT.line1,
                    },
                    {
                      key: 'line2',
                      label: 'Nama Majlis',
                      placeholder: PATENTED_KOP_SURAT.line2,
                    },
                    {
                      key: 'line3',
                      label: 'Nomor Registrasi',
                      placeholder: PATENTED_KOP_SURAT.line3,
                    },
                    {
                      key: 'line4',
                      label: 'Alamat Sekretariat',
                      placeholder: PATENTED_KOP_SURAT.line4,
                    },
                    {
                      key: 'line5',
                      label: 'Wilayah & Email',
                      placeholder: PATENTED_KOP_SURAT.line5,
                    },
                  ] as const
                ).map((field) => (
                  <div
                    key={field.key}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4"
                  >
                    <label
                      htmlFor={`kop-${field.key}`}
                      className="text-slate-500 font-medium sm:w-40 shrink-0"
                    >
                      {field.label}
                    </label>
                    <input
                      id={`kop-${field.key}`}
                      type="text"
                      value={kopDraft[field.key]}
                      placeholder={field.placeholder}
                      onChange={(e) => {
                        setKopTextNotice(null);
                        setKopDraft((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }));
                      }}
                      className="flex-1 min-w-0 px-3 py-2 text-xs font-semibold text-[#1e293b] bg-slate-50/70 focus:bg-white border border-slate-200 focus:border-[#1277c9] focus:outline-none rounded-lg transition-colors"
                    />
                  </div>
                ))}
              </div>

              <div className="px-4 py-3.5 bg-slate-50/60 border-t border-slate-100 space-y-3">
                {kopTextNotice && (
                  <div
                    className={`px-3.5 py-2.5 text-xs rounded-lg border flex items-start gap-2 ${
                      kopTextNotice.type === 'success'
                        ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
                        : 'bg-red-50 text-[#dd4b39] border-red-200'
                    }`}
                  >
                    {kopTextNotice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{kopTextNotice.text}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const defaults = { ...PATENTED_KOP_SURAT };
                      setKopDraft(defaults);
                      persistSavedKopSurat(defaults);
                      onUpdateKopSurat?.(defaults);
                      setKopTextNotice({
                        type: 'success',
                        text: 'Teks Kop Resmi dikembalikan ke standar awal.',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Default</span>
                  </button>
                  <button
                    type="submit"
                    disabled={isSameKopSurat(
                      normalizeKopSurat(kopDraft),
                      resolveKopSurat(profile.kopSurat)
                    )}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Simpan Teks Kop</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        ) : null;

      case 'about':
        return (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 space-y-5 text-center">
            <div className="space-y-1.5">
              <h3 className="text-2xl font-bold tracking-tight text-[#1277c9]">SISMA</h3>
              <p className="text-sm font-semibold text-[#1e293b]">
                {profile.organizationName || "Majlis Maulid Wat Ta'lim Hijratulfata"}
              </p>
              <p className="text-xs font-mono text-slate-400 tabular-nums">
                Versi {SISMA_APP_VERSION.replace(/^v/, '')} • Periode {profile.period}
              </p>
            </div>
            <p className="text-[13px] text-slate-600 leading-relaxed text-left">
              Sistem Informasi Manajemen Organisasi (SISMA) dirancang untuk membantu pengelolaan data anggota, kegiatan ta&apos;lim, keuangan/kas, arisan, inventaris, surat menyurat, serta laporan majlis secara terintegrasi dan aman.
            </p>
            <div className="pt-4 border-t border-slate-100 text-[11.5px] text-slate-400">
              &copy; {new Date().getFullYear()} Majlis Hijratulfata. Seluruh hak cipta dilindungi.
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div
      className={
        isMobileView
          ? 'min-h-[100dvh] bg-[#f1f5f9] pb-28 flex flex-col'
          : 'max-w-3xl mx-auto pb-8'
      }
    >
      {/* Hidden shared avatar file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleAvatarFileChange(e)}
        className="hidden"
      />

      {/* ================= TOP BLUE PROFILE HERO ================= */}
      <section
        className={`relative overflow-hidden text-white bg-[linear-gradient(to_bottom,#1277C9_0%,#1277C9_24%,#0d62ad_78%,#0a5293_100%)] ${
          isMobileView
            ? 'pt-[var(--safe-top)] rounded-b-[28px] shadow-[0_8px_24px_rgba(10,82,147,0.18)]'
            : 'rounded-2xl shadow-sm'
        }`}
      >
        {/* Subtle decorative corner glow (fades from top edge so status bar remains seamless) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -bottom-14 w-56 h-56 rounded-full bg-white/[0.06]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-14 -top-12 w-36 h-36 rounded-full bg-white/[0.05] [mask-image:linear-gradient(to_bottom,transparent_0%,black_60%)]"
        />

        {/* Mobile Header Bar (< Kembali | Akun | Bell) */}
        {isMobileView && (
          <div className="relative z-10 h-[52px] px-2 flex items-center justify-between max-w-2xl mx-auto">
            <button
              type="button"
              onClick={onGoBack}
              aria-label="Kembali ke halaman sebelumnya"
              className="min-h-[44px] px-2 inline-flex items-center gap-0.5 text-[14px] font-medium text-white/95 hover:text-white active:opacity-80 transition-opacity cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5 stroke-[2.2]" />
              <span>Kembali</span>
            </button>

            <h1 className="absolute left-1/2 -translate-x-1/2 text-[17px] font-bold tracking-tight text-white pointer-events-none">
              Akun
            </h1>

            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label="Notifikasi"
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/15 transition-colors cursor-pointer"
            >
              <Bell className="w-[21px] h-[21px] text-white stroke-[1.9]" />
              {notificationCount > 0 && (
                <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#dd4b39] text-white text-[9px] font-bold flex items-center justify-center tabular-nums ring-2 ring-[#1277C9]">
                  {notificationCount > 99 ? '99+' : notificationCount}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Profile Banner Content */}
        <div
          className={`relative z-10 flex items-center gap-4 max-w-2xl mx-auto ${
            isMobileView ? 'px-5 pt-2.5 pb-7' : 'px-7 py-7'
          }`}
        >
          {/* Double-ringed circular photo avatar */}
          <div className="relative shrink-0">
            <div className="w-[94px] h-[94px] p-[4px] rounded-full border-[1.5px] border-white/60 flex items-center justify-center">
              <UserAvatar
                src={formData.avatarUrl}
                name={formData.name || profile.name}
                sizeClass="w-full h-full border-[2px] border-white shadow-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleTriggerPhotoPicker}
              disabled={uploadingPhoto}
              aria-label="Ubah foto profil"
              title="Ubah foto profil"
              className="absolute bottom-0.5 right-0.5 w-7 h-7 rounded-full bg-white hover:bg-slate-50 text-[#1277c9] shadow-md border border-slate-100 flex items-center justify-center transition-colors disabled:opacity-60 cursor-pointer"
            >
              {uploadingPhoto ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* User identity details */}
          <div className="min-w-0 flex-1 text-left">
            <h2 className="text-[19px] sm:text-[21px] font-bold text-white leading-tight truncate">
              {formData.name || profile.name}
            </h2>
            <p className="mt-0.5 text-[12px] text-white/80 font-normal truncate">
              {identityIdLabel}
            </p>
            {activeFirebaseUid ? (
              <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                <span
                  title="UID Firebase"
                  className="font-mono text-[11.5px] text-white/80 truncate"
                >
                  UID: {activeFirebaseUid.slice(0, 5)}
                  {activeFirebaseUid.length > 5 ? '**********' : ''}
                </span>
                <button
                  type="button"
                  onClick={handleCopyBannerUid}
                  title={copiedBannerUid ? 'UID tersalin' : 'Salin UID Firebase'}
                  aria-label="Salin UID Firebase"
                  className="shrink-0 p-0.5 rounded text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                >
                  {copiedBannerUid ? (
                    <Check className="w-3 h-3 text-emerald-200" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            ) : (
              <p className="mt-0.5 font-mono text-[11.5px] text-white/75 truncate">
                UID: Belum login Google
              </p>
            )}
            <p className="mt-0.5 text-[12px] text-white/85 font-normal truncate">
              {primaryContactLine}
            </p>

            {/* Verified Role Badge Pill */}
            <div className="mt-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-[2px] max-w-full">
                <BadgeCheck className="w-3.5 h-3.5 text-white shrink-0" />
                <span className="truncate">{roleBadgeLabel}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ================= INLINE NOTICES ================= */}
      {(photoNotice || biometricNotice) && (
        <div className={`space-y-2 ${isMobileView ? 'px-4 pt-3' : 'pt-4'}`}>
          {photoNotice && (
            <div
              className={`px-3.5 py-2.5 text-xs font-medium rounded-xl border flex items-center gap-2 ${
                photoNotice.type === 'success'
                  ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                  : 'text-[#dd4b39] bg-red-50 border-red-200'
              }`}
            >
              {photoNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="flex-1">{photoNotice.text}</span>
            </div>
          )}
          {biometricNotice && (
            <div
              className={`px-3.5 py-2.5 text-xs font-medium rounded-xl border flex items-center gap-2 ${
                biometricNotice.type === 'success'
                  ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                  : 'text-[#dd4b39] bg-red-50 border-red-200'
              }`}
            >
              {biometricNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="flex-1">{biometricNotice.text}</span>
            </div>
          )}
        </div>
      )}

      {/* ================= GROUPED MENU CARDS ================= */}
      <div className={`space-y-5 ${isMobileView ? 'px-4 pt-5 max-w-2xl mx-auto w-full' : 'pt-6'}`}>
        {/* Group 1: Pengaturan */}
        <section>
          <h3 className="px-1 mb-2 text-[14px] font-bold text-[#1e293b] tracking-tight">
            Pengaturan
          </h3>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100">
            <AccountMenuRow
              icon={UserRound}
              label="Profil & Foto Akun"
              onClick={openProfileModal}
            />
            <AccountMenuRow
              icon={Mail}
              label="Ubah email/No Whatsapp"
              onClick={openEmailModal}
            />
            <AccountMenuRow
              icon={QrCode}
              label="Kartu Anggota (KTA Digital)"
              trailingText={matchedMember?.nia && matchedMember.nia !== '-' ? matchedMember.nia : 'Lihat'}
              onClick={() => openSubpage('kta')}
            />
          </div>
        </section>

        {/* Group 2: Keamanan */}
        <section>
          <h3 className="px-1 mb-2 text-[14px] font-bold text-[#1e293b] tracking-tight">
            Keamanan
          </h3>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100">
            <AccountMenuRow
              icon={Smartphone}
              label={canEdit ? 'Perangkat & Anggota Login' : 'Perangkat Terhubung'}
              onClick={() => openSubpage('devices')}
            />
            <AccountMenuRow
              icon={ShieldCheck}
              label="Kelola Aktivitas & Sesi"
              onClick={() => openSubpage('security')}
            />
            {canEdit && canBroadcast && (
              <AccountMenuRow
                icon={BellRing}
                label="Notifikasi & Siaran Majlis"
                onClick={() => openSubpage('broadcast')}
              />
            )}
            {canEdit && onNavigateToAccessLog && (
              <AccountMenuRow
                icon={History}
                label="Log Akses Aplikasi"
                onClick={onNavigateToAccessLog}
              />
            )}
            {canEdit && onNavigateToAuditLog && (
              <AccountMenuRow
                icon={Activity}
                label="Jejak Audit Sistem"
                onClick={onNavigateToAuditLog}
              />
            )}
            {!isAdmin && canEdit && onNavigateToKinerjaPengurus && (
              <AccountMenuRow
                icon={BarChart3}
                label="E-Kinerja"
                trailingText="Peran Saya"
                onClick={onNavigateToKinerjaPengurus}
              />
            )}
          </div>
        </section>

        {/* Group 3: Administrasi (Khusus Administrator) */}
        {isAdmin && (
          <section>
            <h3 className="px-1 mb-2 text-[14px] font-bold text-[#1e293b] tracking-tight">
              Administrasi
            </h3>
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100">
              {onNavigateToKinerjaPengurus && (
                <AccountMenuRow
                  icon={BarChart3}
                  label="E-Kinerja"
                  trailingText="Admin"
                  onClick={onNavigateToKinerjaPengurus}
                />
              )}
              <AccountMenuRow
                icon={ScrollText}
                label="Upload SK & Legalitas"
                trailingText={uploadedSkCount > 0 ? `${uploadedSkCount}/5 Aktif` : 'Belum ada'}
                onClick={() => {
                  setSkNotice(null);
                  openSubpage('sk_upload');
                }}
              />
              <AccountMenuRow
                icon={FileText}
                label="Kop Resmi"
                trailingText={kopLogoDataUrl ? 'Aktif' : 'Default'}
                onClick={() => {
                  setKopNotice(null);
                  setKopCopied(false);
                  openSubpage('kop_resmi');
                }}
              />
              <AccountMenuRow
                icon={Cloud}
                label="Admin Cloud (Firestore)"
                trailingText="Kelola"
                onClick={() => openSubpage('cloud_admins')}
              />
              {onExportBackup && onRestoreBackup && (
                <AccountMenuRow
                  icon={Database}
                  label="Backup & Restore Data"
                  onClick={() => {
                    setBackupNotice(null);
                    setPendingRestore(null);
                    openSubpage('backup');
                  }}
                />
              )}
            </div>
          </section>
        )}

        {/* Group 4: Informasi & Bantuan */}
        <section>
          <h3 className="px-1 mb-2 text-[14px] font-bold text-[#1e293b] tracking-tight">
            Informasi &amp; Bantuan
          </h3>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden divide-y divide-slate-100">
            <AccountMenuRow
              icon={Headphones}
              label="Pusat Bantuan (Kontak Majlis)"
              onClick={onNavigateToHelp}
            />
            <AccountMenuRow
              icon={Building2}
              label="Profil Majlis"
              onClick={onNavigateToProfile}
            />
            <AccountMenuRow
              icon={FileText}
              label="SK Kepengurusan"
              onClick={onNavigateToSkView}
            />
            <AccountMenuRow
              icon={Info}
              label="Tentang SISMA"
              trailingText={`Versi ${SISMA_APP_VERSION.replace(/^v/, '')}`}
              onClick={() => openSubpage('about')}
            />
          </div>
        </section>

        {/* Bottom Outlined Red Logout Button */}
        {onLogout && (
          <div className="pt-1 pb-2">
            <button
              type="button"
              onClick={onLogout}
              className="w-full h-[46px] rounded-xl bg-white hover:bg-red-50 active:scale-[0.99] border border-[#d94848]/75 text-[#d94848] font-semibold text-[14.5px] flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <LogOut className="w-[18px] h-[18px] stroke-[2]" />
              <span>Keluar</span>
            </button>
          </div>
        )}
      </div>

      {/* ================= FULL-SCREEN SUBPAGE (Kontak Kami / Sumber Lisensi style) ================= */}
      {activeSubpage && isMobileView && (
        <div
          role="region"
          data-sisma-subpage="true"
          aria-label={`Halaman ${subpageTitle}`}
          className={`fixed inset-0 z-50 bg-[#f1f5f9] flex flex-col overflow-hidden ${
            closingSubpage
              ? 'animate-sisma-slide-out-right pointer-events-none'
              : 'animate-sisma-slide-in'
          }`}
        >
          <header className="bg-[#1277c9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
            <div className="h-[52px] px-2 flex items-center justify-between max-w-2xl mx-auto">
              <button
                type="button"
                onClick={closeSubpage}
                aria-label="Kembali ke halaman Akun"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-[16px] font-bold tracking-tight truncate px-2">
                {subpageTitle}
              </h1>
              <span className="min-h-[44px] min-w-[44px]" aria-hidden="true" />
            </div>
          </header>

          <div className="flex-1 overflow-y-auto pb-[calc(var(--safe-bottom)+1.5rem)]">
            <div className="max-w-2xl mx-auto px-4 py-5 space-y-4">
              {renderSubpageContent()}
            </div>
          </div>
        </div>
      )}

      {/* Desktop in-page subview (no floating popup) */}
      {activeSubpage && !isMobileView && (
        <div
          role="region"
          data-sisma-subpage="true"
          aria-label={`Halaman ${subpageTitle}`}
          className="fixed inset-0 z-40 bg-[#ecf0f5] flex flex-col overflow-hidden animate-sisma-page-enter"
        >
          <header className="bg-[#1277c9] text-white shrink-0 shadow-xs">
            <div className="max-w-3xl mx-auto h-[56px] px-4 flex items-center justify-between">
              <button
                type="button"
                onClick={closeSubpage}
                aria-label="Kembali ke halaman Akun"
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/10 active:bg-white/20 text-sm font-medium transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
                <span>Kembali ke Akun</span>
              </button>
              <h1 className="text-[16px] font-bold tracking-tight truncate px-2">
                {subpageTitle}
              </h1>
              <span className="w-24" aria-hidden="true" />
            </div>
          </header>

          <div className="flex-1 overflow-y-auto">
            <div className="max-w-3xl mx-auto px-6 py-6 space-y-4">
              {renderSubpageContent()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
