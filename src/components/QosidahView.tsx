import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  Check,
  Copy,
  FileText,
  Music,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Type,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { User as FirebaseUser } from 'firebase/auth';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL } from '../firebase';
import { QosidahCategory, QosidahRecord } from '../types/sisma';
import {
  deleteQosidahFromFirestore,
  saveQosidahToFirestore,
  subscribeQosidahList,
} from '../utils/firestoreSync';
import { Modal } from './SharedUI';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface QosidahViewProps {
  canUpload: boolean;
  uploaderName: string;
  firebaseUser?: FirebaseUser | null;
  firebaseIsAdmin?: boolean;
  adminSessionToken?: string | null;
  sharedQosidahItems?: QosidahRecord[];
  onUpsertSharedQosidah?: (item: QosidahRecord) => void;
  onDeleteSharedQosidah?: (id: string) => void;
}

const CATEGORIES: QosidahCategory[] = [
  'Sholawat',
  'Qosidah',
  'Maulid',
  'Syair & Nadhom',
  'Lainnya',
];

const CATEGORY_FILTER_OPTIONS: Array<'Semua' | 'Favorit' | QosidahCategory> = [
  'Semua',
  'Favorit',
  ...CATEGORIES,
];

const FAVORITES_STORAGE_KEY = 'sisma_qosidah_favorites_v1';
const CACHE_STORAGE_KEY = 'sisma_qosidah_cache_v1';

const ARABIC_SIZE_CLASSES = [
  'text-xl leading-[2.1]',
  'text-2xl leading-[2.15]',
  'text-3xl leading-[2.2]',
  'text-4xl leading-[2.25]',
];

const TEXT_SIZE_CLASSES = [
  'text-xs leading-relaxed',
  'text-sm leading-relaxed',
  'text-base leading-relaxed',
  'text-lg leading-relaxed',
];

const INDONESIAN_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agt',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function formatDateShort(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return `${dt.getDate()} ${INDONESIAN_MONTHS[dt.getMonth()] || ''} ${dt.getFullYear()}`;
  } catch {
    return '';
  }
}

function getCategoryBadgeClass(cat: QosidahCategory): string {
  switch (cat) {
    case 'Sholawat':
      return 'bg-sky-50 text-[#0e62a8] border border-sky-200/80';
    case 'Qosidah':
      return 'bg-emerald-50 text-[#008d4c] border border-emerald-200/80';
    case 'Maulid':
      return 'bg-violet-50 text-[#6d28d9] border border-violet-200/80';
    case 'Syair & Nadhom':
      return 'bg-amber-50 text-[#b45309] border border-amber-200/80';
    default:
      return 'bg-slate-100 text-slate-700 border border-slate-200';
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

function readCachedItems(): QosidahRecord[] {
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is QosidahRecord =>
            Boolean(x) &&
            typeof (x as QosidahRecord).id === 'string' &&
            typeof (x as QosidahRecord).title === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

function saveCachedItems(items: QosidahRecord[]): void {
  try {
    // Strip very large base64 dataUrls from localStorage cache so quota is never exceeded
    const light = items.slice(0, 60).map((item) => {
      if (item.dataUrl && item.dataUrl.length > 200_000) {
        return { ...item, dataUrl: undefined };
      }
      return item;
    });
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(light));
  } catch {
    // ignore storage quota errors
  }
}

function readFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

async function compressImageToDataUrl(file: File): Promise<{
  dataUrl: string;
  mimeType: string;
  fileSize: number;
}> {
  const originalDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  if (originalDataUrl.length <= 750_000) {
    return {
      dataUrl: originalDataUrl,
      mimeType: file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg',
      fileSize: file.size,
    };
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Gagal memproses gambar.'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      let quality = 0.82;
      let output = canvas.toDataURL('image/jpeg', quality);
      while (output.length > 880_000 && quality > 0.4) {
        quality -= 0.1;
        output = canvas.toDataURL('image/jpeg', quality);
      }
      const approxBytes = Math.round((output.length * 3) / 4);
      if (output.length > 930_000) {
        reject(
          new Error(
            'Ukuran gambar masih terlalu besar setelah kompresi. Gunakan gambar beresolusi lebih kecil.'
          )
        );
        return;
      }
      resolve({ dataUrl: output, mimeType: 'image/jpeg', fileSize: approxBytes });
    };
    img.onerror = () => reject(new Error('Format gambar tidak dapat dibaca.'));
    img.src = originalDataUrl;
  });
}

const QosidahPdfPreview: React.FC<{
  dataUrl?: string;
  fileUrl: string;
  title: string;
}> = ({ dataUrl, fileUrl, title }) => {
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    setRenderError(false);
    setPageImages([]);

    const run = async () => {
      try {
        let bytes = dataUrl ? decodeBase64DataUrl(dataUrl) : null;
        if (!bytes && fileUrl) {
          const res = await fetch(fileUrl, { cache: 'no-store' });
          if (!res.ok) throw new Error('Gagal memuat PDF');
          bytes = new Uint8Array(await res.arrayBuffer());
        }
        if (!bytes || bytes.length === 0) throw new Error('Data PDF kosong');

        const pdfDoc = await pdfjsLib.getDocument({ data: bytes }).promise;
        const rendered: string[] = [];
        const maxPages = Math.min(pdfDoc.numPages, 12);
        for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const targetWidth = Math.min(1200, Math.max(720, baseViewport.width * 1.8));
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
        if (!cancelled) setPageImages(rendered);
      } catch {
        if (!cancelled) setRenderError(true);
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [dataUrl, fileUrl]);

  if (rendering) {
    return (
      <div className="p-6 text-center space-y-2 bg-white rounded-sm border border-slate-200">
        <RefreshCw className="w-5 h-5 text-[#1277c9] animate-spin mx-auto" />
        <p className="text-xs text-slate-500">Menyiapkan pratinjau PDF lirik...</p>
      </div>
    );
  }

  if (renderError || pageImages.length === 0) {
    return (
      <div className="p-6 text-center bg-white rounded-sm border border-slate-200 space-y-2">
        <FileText className="w-7 h-7 text-slate-400 mx-auto" />
        <p className="text-xs text-slate-600">
          Lampiran PDF tidak dapat ditampilkan pada perangkat ini.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {pageImages.map((src, idx) => (
        <div key={idx} className="flex flex-col items-center">
          <img
            src={src}
            alt={`${title} - Halaman ${idx + 1}`}
            className="max-w-full rounded-sm border border-slate-200 shadow-2xs bg-white"
          />
          {pageImages.length > 1 && (
            <span className="mt-1 text-[11px] text-slate-500 tabular-nums">
              Halaman {idx + 1} dari {pageImages.length}
            </span>
          )}
        </div>
      ))}
    </div>
  );
};

interface FormState {
  id?: string;
  title: string;
  category: QosidahCategory;
  artist: string;
  arabicLyrics: string;
  latinLyrics: string;
  translation: string;
  notes: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
}

const EMPTY_FORM: FormState = {
  title: '',
  category: 'Sholawat',
  artist: '',
  arabicLyrics: '',
  latinLyrics: '',
  translation: '',
  notes: '',
  fileName: '',
  mimeType: '',
  fileSize: 0,
  dataUrl: '',
};

type ReaderTab = 'semua' | 'arab' | 'latin' | 'terjemahan';

export const QosidahView: React.FC<QosidahViewProps> = ({
  canUpload,
  uploaderName,
  firebaseUser = null,
  firebaseIsAdmin = false,
  adminSessionToken = null,
  sharedQosidahItems = [],
  onUpsertSharedQosidah,
  onDeleteSharedQosidah,
}) => {
  const [items, setItems] = useState<QosidahRecord[]>(() => {
    const map = new Map<string, QosidahRecord>();
    for (const item of readCachedItems()) map.set(item.id, item);
    for (const item of sharedQosidahItems) map.set(item.id, item);
    return Array.from(map.values()).sort((a, b) =>
      (b.uploadedAt || '').localeCompare(a.uploadedAt || '')
    );
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'Semua' | 'Favorit' | QosidahCategory>('Semua');
  const [favorites, setFavorites] = useState<string[]>(() => readFavorites());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [readerTab, setReaderTab] = useState<ReaderTab>('semua');
  const [fontScaleIdx, setFontScaleIdx] = useState<number>(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<QosidahRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const firestoreItemsRef = useRef<QosidahRecord[]>([]);
  const prevFirestoreIdsRef = useRef<Set<string>>(new Set());
  const serverItemsRef = useRef<QosidahRecord[]>([]);
  const sharedItemsRef = useRef<QosidahRecord[]>(sharedQosidahItems);
  const localSavedItemsRef = useRef<QosidahRecord[]>(readCachedItems());
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const hasFirestoreSnapshotRef = useRef<boolean>(false);
  const hasServerSnapshotRef = useRef<boolean>(false);
  const backfilledIdsRef = useRef<Set<string>>(new Set());
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const txtImportInputRef = useRef<HTMLInputElement | null>(null);
  const [txtImportTarget, setTxtImportTarget] = useState<'arabicLyrics' | 'latinLyrics' | 'translation'>('latinLyrics');

  const showNotice = useCallback((type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
  }, []);

  useEffect(() => {
    if (!notice || notice.type === 'error') return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const commitMergedItems = useCallback(() => {
    const map = new Map<string, QosidahRecord>();
    const deleted = deletedIdsRef.current;
    const putItem = (item: QosidahRecord) => {
      if (deleted.has(item.id)) return;
      const existing = map.get(item.id);
      if (existing?.dataUrl && !item.dataUrl && item.fileName === existing.fileName) {
        map.set(item.id, { ...item, dataUrl: existing.dataUrl });
      } else {
        map.set(item.id, item);
      }
    };
    // Priority: local cache/optimistic < shared state < server < firestore
    for (const item of localSavedItemsRef.current) putItem(item);
    for (const item of sharedItemsRef.current) putItem(item);
    for (const item of serverItemsRef.current) putItem(item);
    for (const item of firestoreItemsRef.current) putItem(item);
    const merged = Array.from(map.values()).sort((a, b) =>
      (b.uploadedAt || '').localeCompare(a.uploadedAt || '')
    );
    saveCachedItems(merged);
    setItems(merged);
  }, []);

  const backfillMissingToFirestore = useCallback(() => {
    if (!canUpload || !hasFirestoreSnapshotRef.current || !hasServerSnapshotRef.current) return;
    const activeFbUser = firebaseUser ?? auth.currentUser;
    const isFbAdmin = Boolean(
      activeFbUser &&
        activeFbUser.emailVerified &&
        (firebaseIsAdmin ||
          activeFbUser.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL)
    );
    if (!isFbAdmin || !activeFbUser) return;

    const existingFsIds = new Set(firestoreItemsRef.current.map((x) => x.id));
    const candidates = new Map<string, QosidahRecord>();
    const putCandidate = (item: QosidahRecord) => {
      const existing = candidates.get(item.id);
      if (existing?.dataUrl && !item.dataUrl && item.fileName === existing.fileName) {
        candidates.set(item.id, { ...item, dataUrl: existing.dataUrl });
      } else {
        candidates.set(item.id, item);
      }
    };
    for (const item of sharedItemsRef.current) putCandidate(item);
    for (const item of serverItemsRef.current) putCandidate(item);

    for (const item of candidates.values()) {
      if (
        existingFsIds.has(item.id) ||
        deletedIdsRef.current.has(item.id) ||
        backfilledIdsRef.current.has(item.id)
      ) {
        continue;
      }
      const hasLyricsOrAttachment = Boolean(
        item.arabicLyrics?.trim() ||
          item.latinLyrics?.trim() ||
          item.translation?.trim() ||
          item.dataUrl?.trim()
      );
      if (!hasLyricsOrAttachment) continue;
      backfilledIdsRef.current.add(item.id);
      void saveQosidahToFirestore(
        {
          id: item.id,
          title: item.title,
          category: item.category,
          artist: item.artist,
          arabicLyrics: item.arabicLyrics,
          latinLyrics: item.latinLyrics,
          translation: item.translation,
          notes: item.notes,
          fileName: item.fileName,
          mimeType: item.mimeType,
          fileSize: item.fileSize,
          dataUrl: item.dataUrl,
          published: item.published,
          uploadedAt: item.uploadedAt,
          uploadedBy: item.uploadedBy,
          isUpdate: false,
        },
        activeFbUser
      ).catch(() => {
        backfilledIdsRef.current.delete(item.id);
      });
    }
  }, [canUpload, firebaseUser, firebaseIsAdmin]);

  useEffect(() => {
    sharedItemsRef.current = sharedQosidahItems;
    commitMergedItems();
    backfillMissingToFirestore();
  }, [sharedQosidahItems, commitMergedItems, backfillMissingToFirestore]);

  const fetchFromServer = useCallback(async () => {
    try {
      const res = await fetch('/api/qosidah', {
        credentials: 'include',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { items?: QosidahRecord[] };
      if (!Array.isArray(data.items)) return;
      hasServerSnapshotRef.current = true;
      serverItemsRef.current = data.items;
      commitMergedItems();
      backfillMissingToFirestore();
    } catch {
      // ignore offline errors; cached items remain visible
    } finally {
      setLoading(false);
    }
  }, [commitMergedItems, backfillMissingToFirestore]);

  useEffect(() => {
    const activeFbUser = firebaseUser ?? auth.currentUser;
    const isFbAdminQuery = Boolean(
      firebaseIsAdmin ||
        (activeFbUser?.emailVerified &&
          activeFbUser.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL)
    );
    const unsubscribe = subscribeQosidahList(
      (fsItems, hasSnapshot) => {
        if (hasSnapshot) {
          hasFirestoreSnapshotRef.current = true;
          const nextIds = new Set(fsItems.map((x) => x.id));
          // Remove from localSaved/server/shared only items that previously existed in Firestore and were deleted remotely
          if (prevFirestoreIdsRef.current.size > 0) {
            const removedFromFs = new Set<string>();
            for (const oldId of prevFirestoreIdsRef.current) {
              if (!nextIds.has(oldId)) removedFromFs.add(oldId);
            }
            if (removedFromFs.size > 0) {
              for (const removedId of removedFromFs) {
                deletedIdsRef.current.add(removedId);
                onDeleteSharedQosidah?.(removedId);
              }
              localSavedItemsRef.current = localSavedItemsRef.current.filter(
                (x) => !removedFromFs.has(x.id)
              );
              serverItemsRef.current = serverItemsRef.current.filter(
                (x) => !removedFromFs.has(x.id)
              );
              sharedItemsRef.current = sharedItemsRef.current.filter(
                (x) => !removedFromFs.has(x.id)
              );
            }
          }
          prevFirestoreIdsRef.current = nextIds;
          firestoreItemsRef.current = fsItems;
          commitMergedItems();
          setLoading(false);
          if (fsItems.length === 0) {
            void fetchFromServer();
          }
          backfillMissingToFirestore();
        } else {
          void fetchFromServer();
        }
      },
      isFbAdminQuery
    );

    void fetchFromServer();

    const handleServerUpdate = () => {
      void fetchFromServer();
    };
    window.addEventListener('sisma:qosidah-updated', handleServerUpdate);
    return () => {
      unsubscribe();
      window.removeEventListener('sisma:qosidah-updated', handleServerUpdate);
    };
  }, [
    firebaseIsAdmin,
    firebaseUser,
    fetchFromServer,
    commitMergedItems,
    backfillMissingToFirestore,
    onDeleteSharedQosidah,
  ]);

  // Register Android/browser back button step to close reader view first
  useEffect(() => {
    if (!selectedId) return;
    const prev = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      setSelectedId(null);
      return true;
    };
    return () => {
      window.__sismaModuleBackPress = prev;
    };
  }, [selectedId]);

  const selectedItem = useMemo(
    () => (selectedId ? items.find((x) => x.id === selectedId) ?? null : null),
    [items, selectedId]
  );

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategory === 'Favorit' && !favorites.includes(item.id)) return false;
      if (
        activeCategory !== 'Semua' &&
        activeCategory !== 'Favorit' &&
        item.category !== activeCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.artist || '').toLowerCase().includes(q) ||
        (item.latinLyrics || '').toLowerCase().includes(q) ||
        (item.arabicLyrics || '').toLowerCase().includes(q) ||
        (item.translation || '').toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, activeCategory, favorites, searchQuery]);

  const openCreateModal = () => {
    if (!canUpload) return;
    setForm(EMPTY_FORM);
    setFormError('');
    setFormOpen(true);
  };

  const openEditModal = (item: QosidahRecord) => {
    if (!canUpload) return;
    setForm({
      id: item.id,
      title: item.title,
      category: item.category,
      artist: item.artist || '',
      arabicLyrics: item.arabicLyrics || '',
      latinLyrics: item.latinLyrics || '',
      translation: item.translation || '',
      notes: item.notes || '',
      fileName: item.fileName || '',
      mimeType: item.mimeType || '',
      fileSize: item.fileSize || 0,
      dataUrl: item.dataUrl || '',
    });
    setFormError('');
    setFormOpen(true);
  };

  const handleAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError('');
    setReadingFile(true);
    try {
      const mime = file.type.toLowerCase();
      if (mime === 'application/pdf') {
        if (file.size > 680_000) {
          throw new Error(
            'Ukuran file PDF maksimal sekitar 680 KB agar dapat tersimpan dengan cepat di cloud.'
          );
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Gagal membaca file PDF.'));
          reader.readAsDataURL(file);
        });
        setForm((prev) => ({
          ...prev,
          fileName: file.name,
          mimeType: 'application/pdf',
          fileSize: file.size,
          dataUrl,
        }));
      } else if (mime.startsWith('image/')) {
        const compressed = await compressImageToDataUrl(file);
        setForm((prev) => ({
          ...prev,
          fileName: file.name,
          mimeType: compressed.mimeType,
          fileSize: compressed.fileSize,
          dataUrl: compressed.dataUrl,
        }));
      } else {
        throw new Error('Format lampiran harus berupa PDF atau gambar (JPG/PNG/WebP).');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal membaca file lampiran.');
    } finally {
      setReadingFile(false);
    }
  };

  const handleTxtImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.trim()) {
        setFormError('File teks kosong.');
        return;
      }
      setForm((prev) => ({
        ...prev,
        [txtImportTarget]: text.trim().slice(0, 20000),
      }));
    } catch {
      setFormError('Gagal membaca file teks.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpload) return;

    const cleanTitle = form.title.trim();
    if (!cleanTitle) {
      setFormError('Judul qosidah wajib diisi.');
      return;
    }
    const hasContent =
      form.arabicLyrics.trim() ||
      form.latinLyrics.trim() ||
      form.translation.trim() ||
      form.dataUrl.trim();
    if (!hasContent) {
      setFormError(
        'Isi minimal salah satu teks lirik (Arab / Latin / Terjemahan) atau unggah file PDF/gambar lirik.'
      );
      return;
    }

    setSaving(true);
    setFormError('');

    const payload = {
      id: form.id || `QSD-${Date.now()}`,
      title: cleanTitle,
      category: form.category,
      artist: form.artist.trim() || undefined,
      arabicLyrics: form.arabicLyrics.trim() || undefined,
      latinLyrics: form.latinLyrics.trim() || undefined,
      translation: form.translation.trim() || undefined,
      notes: form.notes.trim() || undefined,
      fileName: form.dataUrl ? form.fileName.trim() || 'Lirik-Qosidah' : undefined,
      mimeType: form.dataUrl ? form.mimeType || undefined : undefined,
      fileSize: form.dataUrl ? form.fileSize || undefined : undefined,
      dataUrl: form.dataUrl.trim() || undefined,
      published: true,
      uploadedAt: new Date().toISOString(),
      uploadedBy: uploaderName || 'Pengurus Majlis',
      isUpdate: Boolean(form.id),
    };

    let savedRecord: QosidahRecord | null = null;
    let savedToFirestore = false;
    let savedToServer = false;
    let firestoreError = '';
    let serverError = '';

    const activeFbUser = firebaseUser ?? auth.currentUser;
    const isVerifiedFbAdmin = Boolean(
      activeFbUser &&
        activeFbUser.emailVerified &&
        (firebaseIsAdmin ||
          activeFbUser.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL)
    );
    const bearerToken =
      adminSessionToken ||
      (activeFbUser ? await activeFbUser.getIdToken().catch(() => '') : '');

    // 1. Primary cloud write: Firebase Firestore (permanent across all devices & serverless instances)
    if (isVerifiedFbAdmin && activeFbUser) {
      try {
        savedRecord = await saveQosidahToFirestore(payload, activeFbUser);
        savedToFirestore = true;
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : '';
        if (rawMsg.includes('permission-denied') || rawMsg.includes('PERMISSION_DENIED')) {
          firestoreError =
            'Akun Google Anda belum terdaftar sebagai Admin/Pengurus di database cloud.';
        } else {
          firestoreError = rawMsg || 'Gagal menyimpan ke database cloud.';
        }
      }
    }

    // 2. Server API write/mirror (supports Admin/Pengurus sessions without Google Sign-In & shared snapshot)
    try {
      const res = await fetch(
        form.id ? `/api/qosidah/${encodeURIComponent(payload.id)}` : '/api/qosidah',
        {
          method: form.id ? 'PUT' : 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
          },
          body: JSON.stringify(payload),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as { item?: QosidahRecord };
        if (!savedRecord && json.item) {
          savedRecord = json.item;
        }
        savedToServer = true;
      } else if (!savedToFirestore) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        serverError =
          errJson.error ||
          'Akses ditolak. Pastikan Anda login sebagai Admin atau Pengurus untuk mengupload lirik.';
      }
    } catch {
      if (!savedToFirestore) {
        serverError = 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.';
      }
    }

    if (!savedRecord || (!savedToFirestore && !savedToServer)) {
      setFormError(
        firestoreError ||
          serverError ||
          'Gagal menyimpan lirik. Pastikan akun Anda memiliki akses Admin/Pengurus.'
      );
      setSaving(false);
      return;
    }

    deletedIdsRef.current.delete(savedRecord.id);
    if (savedToFirestore) {
      firestoreItemsRef.current = [
        savedRecord,
        ...firestoreItemsRef.current.filter((x) => x.id !== savedRecord!.id),
      ];
      prevFirestoreIdsRef.current.add(savedRecord.id);
    }
    if (savedToServer) {
      serverItemsRef.current = [
        savedRecord,
        ...serverItemsRef.current.filter((x) => x.id !== savedRecord!.id),
      ];
    }
    sharedItemsRef.current = [
      savedRecord,
      ...sharedItemsRef.current.filter((x) => x.id !== savedRecord!.id),
    ];
    localSavedItemsRef.current = [
      savedRecord,
      ...localSavedItemsRef.current.filter((x) => x.id !== savedRecord!.id),
    ];
    onUpsertSharedQosidah?.(savedRecord);
    commitMergedItems();

    // Ensure the newly uploaded qosidah is immediately visible in the list
    if (!form.id) {
      setActiveCategory('Semua');
      setSearchQuery('');
    }
    setSaving(false);
    setFormOpen(false);
    setForm(EMPTY_FORM);
    showNotice(
      'success',
      form.id
        ? `Lirik "${savedRecord.title}" berhasil diperbarui.`
        : `Lirik "${savedRecord.title}" berhasil diunggah dan tampil di daftar qosidah.`
    );
  };

  const handleConfirmDelete = async () => {
    if (!canUpload || !deleteTarget) return;
    setDeleting(true);
    const target = deleteTarget;
    let deletedAny = false;
    let lastError = '';

    const activeFbUser = firebaseUser ?? auth.currentUser;
    const isVerifiedFbAdmin = Boolean(
      activeFbUser &&
        activeFbUser.emailVerified &&
        (firebaseIsAdmin ||
          activeFbUser.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL)
    );
    const bearerToken =
      adminSessionToken ||
      (activeFbUser ? await activeFbUser.getIdToken().catch(() => '') : '');

    if (isVerifiedFbAdmin && activeFbUser) {
      try {
        await deleteQosidahFromFirestore(target.id);
        deletedAny = true;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Gagal menghapus dari cloud.';
      }
    }

    try {
      const res = await fetch(`/api/qosidah/${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {},
      });
      if (res.ok) {
        deletedAny = true;
      } else if (!deletedAny) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        lastError =
          errJson.error || 'Akses ditolak. Hanya Admin/Pengurus yang dapat menghapus lirik.';
      }
    } catch {
      if (!deletedAny) lastError = 'Koneksi ke server terputus.';
    }

    setDeleting(false);
    if (!deletedAny) {
      setDeleteTarget(null);
      showNotice('error', lastError || 'Gagal menghapus lirik qosidah.');
      return;
    }

    deletedIdsRef.current.add(target.id);
    firestoreItemsRef.current = firestoreItemsRef.current.filter((x) => x.id !== target.id);
    prevFirestoreIdsRef.current.delete(target.id);
    serverItemsRef.current = serverItemsRef.current.filter((x) => x.id !== target.id);
    sharedItemsRef.current = sharedItemsRef.current.filter((x) => x.id !== target.id);
    localSavedItemsRef.current = localSavedItemsRef.current.filter((x) => x.id !== target.id);
    onDeleteSharedQosidah?.(target.id);
    commitMergedItems();
    if (selectedId === target.id) setSelectedId(null);
    setDeleteTarget(null);
    showNotice('success', `Lirik "${target.title}" telah dihapus.`);
  };

  const handleCopyLyrics = async (item: QosidahRecord) => {
    const sections: string[] = [item.title];
    if (item.artist) sections.push(item.artist);
    if (item.arabicLyrics) sections.push('', item.arabicLyrics);
    if (item.latinLyrics) sections.push('', item.latinLyrics);
    if (item.translation) sections.push('', `Terjemahan:\n${item.translation}`);
    try {
      await navigator.clipboard.writeText(sections.join('\n').trim());
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === item.id ? null : cur));
      }, 2000);
    } catch {
      showNotice('error', 'Browser tidak mengizinkan penyalinan otomatis.');
    }
  };

  const getAvailableTabs = (item: QosidahRecord): Array<{ id: ReaderTab; label: string }> => {
    const tabs: Array<{ id: ReaderTab; label: string }> = [];
    const count =
      (item.arabicLyrics ? 1 : 0) +
      (item.latinLyrics ? 1 : 0) +
      (item.translation ? 1 : 0);
    if (count > 1) tabs.push({ id: 'semua', label: 'Semua' });
    if (item.arabicLyrics) tabs.push({ id: 'arab', label: 'Arab' });
    if (item.latinLyrics) tabs.push({ id: 'latin', label: 'Latin' });
    if (item.translation) tabs.push({ id: 'terjemahan', label: 'Terjemahan' });
    return tabs;
  };

  const openReader = (item: QosidahRecord) => {
    setSelectedId(item.id);
    const tabs = getAvailableTabs(item);
    setReaderTab(tabs[0]?.id || 'semua');
  };

  // ==================== READER DETAIL VIEW ====================
  if (selectedItem) {
    const isFav = favorites.includes(selectedItem.id);
    const tabs = getAvailableTabs(selectedItem);
    const hasTextLyrics = Boolean(
      selectedItem.arabicLyrics || selectedItem.latinLyrics || selectedItem.translation
    );
    const isPdf = selectedItem.mimeType === 'application/pdf';
    const fileUrl =
      selectedItem.dataUrl &&
      (selectedItem.dataUrl.startsWith('data:') || selectedItem.dataUrl.startsWith('https://'))
        ? selectedItem.dataUrl
        : `/api/qosidah/${encodeURIComponent(selectedItem.id)}/file`;

    return (
      <div className="space-y-4">
        {notice && (
          <div
            className={`px-3.5 py-2.5 rounded-sm border text-xs font-medium flex items-center justify-between gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-[#008d4c]'
                : 'bg-rose-50 border-rose-200 text-[#dd4b39]'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-0.5 hover:opacity-70 cursor-pointer"
              aria-label="Tutup pemberitahuan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-4 sm:px-5 py-4 bg-gradient-to-r from-[#1277c9] to-[#0e62a8] text-white">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/95 hover:text-white bg-white/15 hover:bg-white/25 px-2.5 py-1.5 rounded-sm transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali</span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleFavorite(selectedItem.id)}
                  aria-label={isFav ? 'Hapus dari favorit' : 'Simpan ke favorit'}
                  title={isFav ? 'Hapus dari favorit' : 'Simpan ke favorit'}
                  className={`p-1.5 rounded-sm transition-colors cursor-pointer ${
                    isFav
                      ? 'bg-amber-400 text-slate-900'
                      : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                >
                  <Bookmark className="w-4 h-4" />
                </button>
                {hasTextLyrics && (
                  <button
                    type="button"
                    onClick={() => void handleCopyLyrics(selectedItem)}
                    aria-label="Salin lirik"
                    title="Salin lirik"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-white/15 hover:bg-white/25 text-white text-xs font-medium transition-colors cursor-pointer"
                  >
                    {copiedId === selectedItem.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Disalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Salin</span>
                      </>
                    )}
                  </button>
                )}
                {canUpload && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedItem)}
                      aria-label="Edit lirik qosidah"
                      title="Edit lirik"
                      className="p-1.5 rounded-sm bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(selectedItem)}
                      aria-label="Hapus lirik qosidah"
                      title="Hapus lirik"
                      className="p-1.5 rounded-sm bg-rose-500/80 hover:bg-rose-600 text-white transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="mt-3 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-sm bg-white/20 text-[10px] font-semibold uppercase tracking-wide">
                  {selectedItem.category}
                </span>
                {selectedItem.artist && (
                  <span className="text-xs text-white/90">{selectedItem.artist}</span>
                )}
              </div>
              <h1 className="text-lg sm:text-xl font-bold leading-snug break-words">
                {selectedItem.title}
              </h1>
              <p className="text-[11px] text-white/80 inline-flex items-center gap-1">
                <UserCheck className="w-3 h-3" />
                <span>
                  Diunggah oleh {selectedItem.uploadedBy}
                  {selectedItem.uploadedAt ? ` · ${formatDateShort(selectedItem.uploadedAt)}` : ''}
                </span>
              </p>
            </div>
          </div>

          {selectedItem.notes && (
            <div className="px-4 sm:px-5 py-2.5 bg-amber-50/70 border-b border-amber-200/70 text-xs text-amber-900">
              <strong className="font-semibold">Catatan:</strong> {selectedItem.notes}
            </div>
          )}

          {/* Controls Bar: Tab switcher + Font Size */}
          {hasTextLyrics && (
            <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReaderTab(tab.id)}
                    className={`px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
                      readerTab === tab.id
                        ? 'bg-[#1277c9] text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-sm p-0.5">
                <span className="px-1.5 text-[11px] text-slate-500 inline-flex items-center gap-1">
                  <Type className="w-3 h-3" />
                </span>
                <button
                  type="button"
                  onClick={() => setFontScaleIdx((i) => Math.max(0, i - 1))}
                  disabled={fontScaleIdx === 0}
                  aria-label="Perkecil huruf"
                  className="px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 rounded-sm cursor-pointer"
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFontScaleIdx((i) => Math.min(TEXT_SIZE_CLASSES.length - 1, i + 1))
                  }
                  disabled={fontScaleIdx === TEXT_SIZE_CLASSES.length - 1}
                  aria-label="Perbesar huruf"
                  className="px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 rounded-sm cursor-pointer"
                >
                  A+
                </button>
              </div>
            </div>
          )}

          {/* Lyrics Content */}
          <div className="p-4 sm:p-6 space-y-6">
            {selectedItem.arabicLyrics && (readerTab === 'semua' || readerTab === 'arab') && (
              <div className="space-y-2">
                {readerTab === 'semua' && (
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0e62a8]">
                    Syair Arab
                  </p>
                )}
                <div
                  dir="rtl"
                  lang="ar"
                  className={`font-serif text-right whitespace-pre-wrap text-[#1e293b] bg-sky-50/40 border border-sky-100 rounded-sm p-4 sm:p-5 ${ARABIC_SIZE_CLASSES[fontScaleIdx]}`}
                >
                  {selectedItem.arabicLyrics}
                </div>
              </div>
            )}

            {selectedItem.latinLyrics && (readerTab === 'semua' || readerTab === 'latin') && (
              <div className="space-y-2">
                {readerTab === 'semua' && (
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0e62a8]">
                    Teks Latin
                  </p>
                )}
                <div
                  className={`whitespace-pre-wrap text-slate-800 bg-white border border-slate-200/80 rounded-sm p-4 sm:p-5 ${TEXT_SIZE_CLASSES[fontScaleIdx]}`}
                >
                  {selectedItem.latinLyrics}
                </div>
              </div>
            )}

            {selectedItem.translation &&
              (readerTab === 'semua' || readerTab === 'terjemahan') && (
                <div className="space-y-2">
                  {readerTab === 'semua' && (
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#008d4c]">
                      Terjemahan
                    </p>
                  )}
                  <div
                    className={`whitespace-pre-wrap text-slate-700 italic bg-emerald-50/40 border border-emerald-100 rounded-sm p-4 sm:p-5 ${TEXT_SIZE_CLASSES[fontScaleIdx]}`}
                  >
                    {selectedItem.translation}
                  </div>
                </div>
              )}

            {/* Optional Attachment Preview */}
            {(selectedItem.dataUrl || selectedItem.fileName) && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#222d32]">
                    <Paperclip className="w-3.5 h-3.5 text-[#1277c9]" />
                    <span>{selectedItem.fileName || 'Lampiran Lirik'}</span>
                  </span>
                </div>
                {isPdf ? (
                  <QosidahPdfPreview
                    dataUrl={selectedItem.dataUrl}
                    fileUrl={fileUrl}
                    title={selectedItem.title}
                  />
                ) : (
                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-sm flex justify-center">
                    <img
                      src={selectedItem.dataUrl || fileUrl}
                      alt={selectedItem.title}
                      className="max-w-full max-h-[820px] object-contain rounded-sm bg-white"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Delete Confirm Modal */}
        <Modal
          isOpen={Boolean(deleteTarget)}
          onClose={() => !deleting && setDeleteTarget(null)}
          title="Hapus Lirik Qosidah"
          maxWidthClass="max-w-md"
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              Hapus lirik <strong>{deleteTarget?.title}</strong> dari daftar Qosidah Majlis?
              Tindakan ini akan menghapusnya dari semua perangkat anggota.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c23321] rounded-sm cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </Modal>

        {/* Edit Form Modal (reused) */}
        {canUpload && (
          <QosidahFormModal
            isOpen={formOpen}
            onClose={() => !saving && setFormOpen(false)}
            form={form}
            setForm={setForm}
            formError={formError}
            saving={saving}
            readingFile={readingFile}
            onSubmit={handleSave}
            onAttachmentChange={handleAttachmentChange}
            attachmentInputRef={attachmentInputRef}
            txtImportInputRef={txtImportInputRef}
            onTriggerTxtImport={(target) => {
              setTxtImportTarget(target);
              txtImportInputRef.current?.click();
            }}
            onTxtImport={handleTxtImport}
          />
        )}
      </div>
    );
  }

  // ==================== LIBRARY LIST VIEW ====================
  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`px-3.5 py-2.5 rounded-sm border text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-[#008d4c]'
              : 'bg-rose-50 border-rose-200 text-[#dd4b39]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-0.5 hover:opacity-70 cursor-pointer"
            aria-label="Tutup pemberitahuan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header Card */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#1277c9] to-[#0e62a8] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-sm bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <Music className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold leading-snug">
                Qosidah &amp; Sholawat
              </h1>
              <p className="text-xs text-white/85">
                {canUpload
                  ? 'Kelola dan unggah lirik qosidah majlis untuk seluruh anggota.'
                  : 'Kumpulan lirik qosidah dan sholawat majlis yang diunggah pengurus.'}
              </p>
            </div>
          </div>

          {canUpload && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0e62a8] bg-white hover:bg-sky-50 rounded-sm shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Upload Lirik</span>
            </button>
          )}
        </div>

        {/* Search & Filter */}
        <div className="p-4 border-b border-slate-100 space-y-3 bg-slate-50/60">
          <div className="bg-white border border-slate-200 rounded-sm px-3 flex items-center gap-2 focus-within:border-[#1277c9]">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul qosidah, vokalis, atau potongan lirik..."
              aria-label="Cari lirik qosidah"
              className="w-full py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CATEGORY_FILTER_OPTIONS.map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-3 py-1.5 rounded-sm text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1277c9] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {cat === 'Favorit'
                    ? `Favorit (${favorites.filter((id) => items.some((x) => x.id === id)).length})`
                    : cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* List / Empty State */}
        <div className="p-4">
          {loading && items.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <RefreshCw className="w-6 h-6 text-[#1277c9] animate-spin mx-auto" />
              <p className="text-xs text-slate-500">Memuat daftar lirik qosidah...</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-full bg-sky-50 text-[#1277c9] flex items-center justify-center">
                <BookOpen className="w-7 h-7" />
              </div>
              <div className="max-w-md mx-auto space-y-1">
                <h2 className="text-sm font-semibold text-[#222d32]">
                  {items.length === 0
                    ? 'Belum Ada Lirik Qosidah'
                    : 'Tidak Ditemukan'}
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {items.length === 0
                    ? canUpload
                      ? 'Mulai tambahkan lirik qosidah atau sholawat majlis (teks Arab, Latin, Terjemahan, atau file PDF/gambar).'
                      : 'Admin atau pengurus majlis belum mengunggah lirik qosidah. Lirik yang diunggah akan langsung tampil di sini.'
                    : 'Coba ubah kata kunci pencarian atau pilih kategori lain.'}
                </p>
              </div>
              {canUpload && items.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Lirik Pertama</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredItems.map((item) => {
                const isFav = favorites.includes(item.id);
                const snippet = (
                  item.latinLyrics ||
                  item.translation ||
                  item.arabicLyrics ||
                  ''
                )
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean)[0];
                const hasAttachment = Boolean(item.dataUrl || item.fileName);

                return (
                  <article
                    key={item.id}
                    className="group border border-slate-200 hover:border-[#1277c9]/60 rounded-sm bg-white p-3.5 transition-colors flex flex-col gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => openReader(item)}
                      className="text-left space-y-1.5 flex-1 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-sm text-[10px] font-semibold uppercase tracking-wide ${getCategoryBadgeClass(
                            item.category
                          )}`}
                        >
                          {item.category}
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0">
                          {hasAttachment && (
                            <span
                              title={item.fileName || 'Ada lampiran file'}
                              className="inline-flex items-center gap-0.5 text-[#1277c9]"
                            >
                              <Paperclip className="w-3 h-3" />
                            </span>
                          )}
                          <span>{formatDateShort(item.uploadedAt)}</span>
                        </div>
                      </div>

                      <h2 className="text-sm font-bold text-[#222d32] group-hover:text-[#1277c9] transition-colors line-clamp-1">
                        {item.title}
                      </h2>

                      {item.artist && (
                        <p className="text-xs text-slate-500 truncate">{item.artist}</p>
                      )}

                      {snippet && (
                        <p
                          dir={!item.latinLyrics && !item.translation && item.arabicLyrics ? 'rtl' : 'ltr'}
                          className="text-xs text-slate-600 line-clamp-2 leading-relaxed"
                        >
                          {snippet}
                        </p>
                      )}
                    </button>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openReader(item)}
                        className="text-xs font-semibold text-[#1277c9] hover:text-[#0e62a8] cursor-pointer"
                      >
                        Baca Lirik &rarr;
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleFavorite(item.id)}
                          aria-label={isFav ? 'Hapus dari favorit' : 'Simpan ke favorit'}
                          className={`p-1.5 rounded-sm transition-colors cursor-pointer ${
                            isFav
                              ? 'bg-amber-50 text-amber-600'
                              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'
                          }`}
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                        </button>
                        {canUpload && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              aria-label={`Edit ${item.title}`}
                              className="p-1.5 rounded-sm text-slate-500 hover:bg-sky-50 hover:text-[#1277c9] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`Hapus ${item.title}`}
                              className="p-1.5 rounded-sm text-slate-500 hover:bg-rose-50 hover:text-[#dd4b39] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Delete Confirm Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Hapus Lirik Qosidah"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            Hapus lirik <strong>{deleteTarget?.title}</strong> dari daftar Qosidah Majlis?
            Tindakan ini akan menghapusnya dari semua perangkat anggota.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c23321] rounded-sm cursor-pointer disabled:opacity-50"
            >
              {deleting ? 'Menghapus...' : 'Ya, Hapus'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Upload / Edit Modal (Admin / Pengurus Only) */}
      {canUpload && (
        <QosidahFormModal
          isOpen={formOpen}
          onClose={() => !saving && setFormOpen(false)}
          form={form}
          setForm={setForm}
          formError={formError}
          saving={saving}
          readingFile={readingFile}
          onSubmit={handleSave}
          onAttachmentChange={handleAttachmentChange}
          attachmentInputRef={attachmentInputRef}
          txtImportInputRef={txtImportInputRef}
          onTriggerTxtImport={(target) => {
            setTxtImportTarget(target);
            txtImportInputRef.current?.click();
          }}
          onTxtImport={handleTxtImport}
        />
      )}
    </div>
  );
};

interface QosidahFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  formError: string;
  saving: boolean;
  readingFile: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onAttachmentChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  attachmentInputRef: React.RefObject<HTMLInputElement | null>;
  txtImportInputRef: React.RefObject<HTMLInputElement | null>;
  onTriggerTxtImport: (target: 'arabicLyrics' | 'latinLyrics' | 'translation') => void;
  onTxtImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const QosidahFormModal: React.FC<QosidahFormModalProps> = ({
  isOpen,
  onClose,
  form,
  setForm,
  formError,
  saving,
  readingFile,
  onSubmit,
  onAttachmentChange,
  attachmentInputRef,
  txtImportInputRef,
  onTriggerTxtImport,
  onTxtImport,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={form.id ? 'Edit Lirik Qosidah' : 'Upload Lirik Qosidah Baru'}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {formError && (
          <div className="px-3 py-2 rounded-sm bg-rose-50 border border-rose-200 text-xs text-[#dd4b39]">
            {formError}
          </div>
        )}

        <input
          ref={txtImportInputRef}
          type="file"
          accept=".txt,text/plain"
          className="hidden"
          onChange={onTxtImport}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Judul Qosidah / Sholawat <span className="text-[#dd4b39]">*</span>
            </label>
            <input
              type="text"
              value={form.title}
              maxLength={160}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="Contoh: Ya Habibal Qolbi"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Kategori
            </label>
            <select
              value={form.category}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  category: e.target.value as QosidahCategory,
                }))
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Pengarang / Munsyid (Opsional)
            </label>
            <input
              type="text"
              value={form.artist}
              maxLength={120}
              onChange={(e) => setForm((p) => ({ ...p, artist: e.target.value }))}
              placeholder="Contoh: Habib Syech / Hadroh Majlis"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Catatan / Maqom / Reff (Opsional)
            </label>
            <input
              type="text"
              value={form.notes}
              maxLength={500}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Contoh: Dibaca saat Mahalul Qiyam"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-xs font-semibold text-slate-700">
              Syair Arab (Opsional)
            </label>
            <button
              type="button"
              onClick={() => onTriggerTxtImport('arabicLyrics')}
              className="text-[11px] font-medium text-[#1277c9] hover:underline cursor-pointer"
            >
              Impor .txt
            </button>
          </div>
          <textarea
            dir="rtl"
            lang="ar"
            rows={4}
            maxLength={20000}
            value={form.arabicLyrics}
            onChange={(e) => setForm((p) => ({ ...p, arabicLyrics: e.target.value }))}
            placeholder="اكتب القصيدة هنا..."
            className="w-full px-3 py-2 text-base font-serif leading-loose border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-xs font-semibold text-slate-700">
              Lirik Latin (Opsional)
            </label>
            <button
              type="button"
              onClick={() => onTriggerTxtImport('latinLyrics')}
              className="text-[11px] font-medium text-[#1277c9] hover:underline cursor-pointer"
            >
              Impor .txt
            </button>
          </div>
          <textarea
            rows={4}
            maxLength={20000}
            value={form.latinLyrics}
            onChange={(e) => setForm((p) => ({ ...p, latinLyrics: e.target.value }))}
            placeholder="Tempel atau ketik lirik latin di sini..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-xs font-semibold text-slate-700">
              Terjemahan Bahasa Indonesia (Opsional)
            </label>
            <button
              type="button"
              onClick={() => onTriggerTxtImport('translation')}
              className="text-[11px] font-medium text-[#1277c9] hover:underline cursor-pointer"
            >
              Impor .txt
            </button>
          </div>
          <textarea
            rows={3}
            maxLength={20000}
            value={form.translation}
            onChange={(e) => setForm((p) => ({ ...p, translation: e.target.value }))}
            placeholder="Tempel atau ketik arti/terjemahan di sini..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
          />
        </div>

        {/* Optional File Attachment (Image or PDF) */}
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-sm space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-700">
                Lampiran Foto / PDF Lirik (Opsional)
              </p>
              <p className="text-[11px] text-slate-500">
                JPG, PNG, WebP (dikompres otomatis) atau PDF ringan (maks ~680 KB).
              </p>
            </div>
            <input
              ref={attachmentInputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={onAttachmentChange}
            />
            <button
              type="button"
              disabled={readingFile}
              onClick={() => attachmentInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0e62a8] bg-white border border-sky-200 hover:bg-sky-50 rounded-sm cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{readingFile ? 'Memproses...' : form.dataUrl ? 'Ganti File' : 'Pilih File'}</span>
            </button>
          </div>

          {form.dataUrl && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-sm text-xs">
              <span className="inline-flex items-center gap-1.5 truncate text-slate-700">
                <Paperclip className="w-3.5 h-3.5 text-[#1277c9] shrink-0" />
                <span className="truncate">{form.fileName || 'Lampiran Lirik'}</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    fileName: '',
                    mimeType: '',
                    fileSize: 0,
                    dataUrl: '',
                  }))
                }
                className="text-[#dd4b39] hover:underline font-medium shrink-0 cursor-pointer"
              >
                Hapus
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || readingFile}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm cursor-pointer disabled:opacity-50"
          >
            {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? 'Menyimpan...' : form.id ? 'Simpan Perubahan' : 'Upload Lirik'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
