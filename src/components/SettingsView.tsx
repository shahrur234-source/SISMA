import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Fingerprint,
  Loader2,
  Mail,
  QrCode,
  RotateCcw,
  Save,
  ScrollText,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useBiometricAuth } from '../hooks/useBiometricAuth';
import { auth } from '../firebase';
import {
  AdminProfile,
  MemberRecord,
  SismaBackupPayload,
  SkKepengurusanRecord,
} from '../types/sisma';
import {
  deleteSkPengurusFromFirestore,
  RegisteredAccountRecord,
  saveSkPengurusToFirestore,
} from '../utils/firestoreSync';
import { DigitalKtaModal } from './DigitalKtaModal';
import { LoggedInMembersCard } from './LoggedInMembersCard';
import { PushNotificationPanel } from './PushNotificationPanel';
import {
  getSavedSessionKind,
  Modal,
  removeSavedUserAvatar,
  saveUserAvatar,
  UserAvatar,
} from './SharedUI';

const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB before compression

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

async function prepareSkUploadPayload(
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

interface SettingsViewProps {
  profile: AdminProfile;
  canEdit?: boolean;
  isAdmin?: boolean;
  canBroadcast?: boolean;
  adminSessionToken?: string | null;
  registeredAccounts?: RegisteredAccountRecord[];
  members?: MemberRecord[];
  skPengurus?: SkKepengurusanRecord | null;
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
  onSkPengurusUpdated?: (sk: SkKepengurusanRecord | null) => void;
  onNavigateToSkView?: () => void;
  onAnnouncementSent?: (announcement: { title: string; body: string }) => void;
  onUpdateProfile: (profile: AdminProfile) => void;
  onChangeEmail?: (payload: {
    newEmail: string;
    name?: string;
  }) => Promise<{ ok: boolean; error?: string; email?: string; unchanged?: boolean }>;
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
  adminSessionToken = null,
  registeredAccounts = [],
  members = [],
  skPengurus = null,
  matchedMember = null,
  backupStats,
  onSkPengurusUpdated,
  onNavigateToSkView,
  onAnnouncementSent,
  onUpdateProfile,
  onChangeEmail,
  onExportBackup,
  onRestoreBackup,
}) => {
  const [formData, setFormData] = useState<AdminProfile>(profile);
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
  const [biometricNotice, setBiometricNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [ktaOpen, setKtaOpen] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingRestore, setPendingRestore] = useState<SismaBackupPayload | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const skFileInputRef = useRef<HTMLInputElement | null>(null);
  const [skTitle, setSkTitle] = useState(
    skPengurus?.title || `SK Kepengurusan ${profile.organizationName || 'Majlis'}`
  );
  const [skNumber, setSkNumber] = useState(skPengurus?.skNumber || '');
  const [skPeriod, setSkPeriod] = useState(skPengurus?.period || profile.period || '');
  const [skNotes, setSkNotes] = useState(skPengurus?.notes || '');
  const [skSelectedFile, setSkSelectedFile] = useState<File | null>(null);
  const [skUploading, setSkUploading] = useState(false);
  const [skDeleting, setSkDeleting] = useState(false);
  const [skConfirmDelete, setSkConfirmDelete] = useState(false);
  const [skNotice, setSkNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!skPengurus) {
      setSkTitle(`SK Kepengurusan ${profile.organizationName || 'Majlis'}`);
      setSkNumber('');
      setSkPeriod(profile.period || '');
      setSkNotes('');
      return;
    }
    setSkTitle(skPengurus.title || `SK Kepengurusan ${profile.organizationName || 'Majlis'}`);
    setSkNumber(skPengurus.skNumber || '');
    setSkPeriod(skPengurus.period || profile.period || '');
    setSkNotes(skPengurus.notes || '');
  }, [skPengurus, profile.organizationName, profile.period]);

  const handleSkFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    setSkNotice(null);
    if (!file) return;
    setSkSelectedFile(file);
  };

  const handleUploadSk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!skSelectedFile) {
      setSkNotice({
        type: 'error',
        text: 'Pilih file SK Kepengurusan (PDF, JPG, PNG, atau WEBP) terlebih dahulu.',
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
        skTitle.trim() || `SK Kepengurusan ${profile.organizationName || 'Majlis'}`;

      if (useFirebase && firebaseUser) {
        const savedSk = await saveSkPengurusToFirestore(
          {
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
        onSkPengurusUpdated?.(savedSk);
        setSkNotice({
          type: 'success',
          text: 'SK Kepengurusan berhasil disimpan permanen ke Firebase dan langsung tampil di menu SK Pengurus.',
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
          title: resolvedTitle,
          skNumber: skNumber.trim(),
          period: skPeriod.trim(),
          notes: skNotes.trim(),
          fileName: prepared.fileName,
          dataUrl: prepared.dataUrl,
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
          text: json?.error || 'Gagal mengunggah dokumen SK Kepengurusan.',
        });
        return;
      }
      setSkSelectedFile(null);
      setSkConfirmDelete(false);
      onSkPengurusUpdated?.(json.sk);
      setSkNotice({
        type: 'success',
        text: 'SK Kepengurusan berhasil diupload dan langsung tampil di menu SK Pengurus.',
      });
    } catch (err: unknown) {
      setSkNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat memproses file SK.',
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
        await deleteSkPengurusFromFirestore();
        setSkConfirmDelete(false);
        setSkSelectedFile(null);
        onSkPengurusUpdated?.(null);
        setSkNotice({
          type: 'success',
          text: 'Dokumen SK Kepengurusan berhasil dihapus dari Firebase.',
        });
        return;
      }

      const res = await fetch('/api/sk-pengurus', {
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
          text: json?.error || 'Gagal menghapus dokumen SK Kepengurusan.',
        });
        return;
      }
      setSkConfirmDelete(false);
      setSkSelectedFile(null);
      onSkPengurusUpdated?.(null);
      setSkNotice({
        type: 'success',
        text: 'Dokumen SK Kepengurusan berhasil dihapus.',
      });
    } catch {
      setSkNotice({
        type: 'error',
        text: 'Tidak dapat terhubung ke server atau Firebase.',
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
    await biometric.removeBiometric();
    setBiometricNotice({
      type: 'success',
      text: 'Login sidik jari untuk perangkat ini telah dinonaktifkan.',
    });
  };

  useEffect(() => {
    setFormData(profile);
  }, [profile]);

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
      if (getSavedSessionKind() === 'admin') {
        saveUserAvatar('admin@hijratulfata.org', dataUrl);
      }
      const updated = { ...formData, avatarUrl: dataUrl };
      setFormData(updated);
      onUpdateProfile(updated);
      setPhotoNotice({
        type: 'success',
        text: 'Foto profil berhasil diperbarui.',
      });
    } catch {
      setPhotoNotice({
        type: 'error',
        text: 'Gagal memproses foto. Coba pilih gambar lain.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    const targetEmail = formData.email || profile.email;
    removeSavedUserAvatar(targetEmail);
    if (profile.email && profile.email !== targetEmail) {
      removeSavedUserAvatar(profile.email);
    }
    if (getSavedSessionKind() === 'admin') {
      removeSavedUserAvatar('admin@hijratulfata.org');
    }
    const updated = { ...formData, avatarUrl: '' };
    setFormData(updated);
    onUpdateProfile(updated);
    setPhotoNotice({
      type: 'success',
      text: 'Foto profil dihapus.',
    });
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

    if (!canEdit && !emailChanged) {
      setProfileNotice({
        type: 'success',
        text: 'Email akun Anda sudah sesuai dengan data yang tercatat di server.',
      });
      return;
    }

    if (emailChanged) {
      if (!onChangeEmail) {
        setProfileNotice({
          type: 'error',
          text: 'Layanan ubah email server belum tersedia.',
        });
        return;
      }
      setSavingProfile(true);
      try {
        const result = await onChangeEmail({
          newEmail: trimmedNewEmail,
          ...(canEdit ? { name: trimmedName } : {}),
        });
        if (!result.ok) {
          setProfileNotice({
            type: 'error',
            text: result.error || 'Gagal menyimpan perubahan email ke server database.',
          });
          return;
        }
        const finalEmail = (result.email || trimmedNewEmail).trim().toLowerCase();
        if (formData.avatarUrl) {
          saveUserAvatar(finalEmail, formData.avatarUrl);
          if (getSavedSessionKind() === 'admin') {
            saveUserAvatar('admin@hijratulfata.org', formData.avatarUrl);
          }
        }
        setFormData((prev) => ({
          ...prev,
          email: finalEmail,
          name: canEdit ? trimmedName : prev.name,
        }));
        setProfileNotice({
          type: 'success',
          text: result.unchanged
            ? 'Email akun Anda sudah tercatat di server database.'
            : `Email akun berhasil diperbarui ke ${finalEmail} dan langsung direkam oleh server database.`,
        });
      } finally {
        setSavingProfile(false);
      }
      return;
    }

    if (!canEdit) return;
    if (formData.avatarUrl) {
      saveUserAvatar(formData.email || profile.email, formData.avatarUrl);
      if (getSavedSessionKind() === 'admin') {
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
        nia: isAdmin ? 'ADMIN-SISMA' : 'PENGURUS-INTI',
        name: formData.name || profile.name,
        division: 'Pengurus Inti',
        position: profile.role,
        phone: '-',
        email: profile.email,
        joinedAt: '2024-01-01',
        status: 'Aktif',
      },
    [matchedMember, isAdmin, formData.name, profile.name, profile.role, profile.email]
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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-6 flex flex-col items-center text-center">
        <div className="relative">
          <UserAvatar
            src={formData.avatarUrl}
            name={formData.name}
            sizeClass="w-24 h-24 ring-2 ring-[#0f72c3]/20"
          />
          <button
            type="button"
            onClick={handleTriggerPhotoPicker}
            disabled={uploadingPhoto}
            aria-label="Ubah foto profil"
            title="Ubah foto profil"
            className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#0f72c3] hover:bg-[#0c5da1] text-white border-2 border-white shadow-sm flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleAvatarFileChange(e)}
            className="hidden"
          />
        </div>

        <h2 className="mt-4 text-lg font-bold text-[#222d32]">{formData.name}</h2>
        <p className="text-xs font-medium text-[#0f72c3] mt-0.5">{formData.role}</p>
        <p className="text-xs text-slate-500 mt-2">{formData.organizationName}</p>
        <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
          Periode {formData.period}
        </p>

        <div className="mt-4 w-full flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={handleTriggerPhotoPicker}
            disabled={uploadingPhoto}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploadingPhoto ? 'Mengunggah...' : 'Upload Foto Profil'}</span>
          </button>
          {formData.avatarUrl && (
            <button
              type="button"
              onClick={handleRemovePhoto}
              disabled={uploadingPhoto}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 border border-slate-200 disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
              title="Hapus foto profil"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] text-slate-400">
          Format JPG, PNG, atau WEBP (maks. 10 MB)
        </p>

        <div className="mt-3 w-full">
          <button
            type="button"
            onClick={() => setKtaOpen(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0c5da1] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Lihat KTA Digital</span>
          </button>
        </div>

        {photoNotice && (
          <div
            className={`mt-2.5 w-full px-3 py-2 text-xs rounded-sm border ${
              photoNotice.type === 'success'
                ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                : 'text-[#dd4b39] bg-red-50 border-red-200'
            }`}
          >
            {photoNotice.text}
          </div>
        )}

      </section>

      <section className="lg:col-span-2 bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-base font-semibold text-[#222d32]">
            Pengaturan Akun &amp; Identitas
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {canEdit
              ? 'Kelola identitas pengelola dan ubah email akun Anda. Perubahan email langsung direkam oleh server database.'
              : 'Lihat identitas keanggotaan dan ubah email akun Anda. Perubahan email langsung direkam oleh server database.'}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {profileNotice && (
            <div
              className={`flex items-start gap-2 p-3 text-xs font-medium rounded-sm border leading-relaxed ${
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                title={!canEdit ? 'Nama anggota dikelola oleh pengurus' : undefined}
                className={`w-full px-3 py-2 text-sm border rounded-sm ${
                  canEdit
                    ? 'border-slate-300 focus:outline-none focus:border-[#0f72c3] disabled:bg-slate-50 disabled:text-slate-600'
                    : 'border-slate-200 bg-slate-100 text-slate-600 cursor-not-allowed select-none'
                }`}
                required={canEdit}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Peran / Jabatan Sistem
              </label>
              <input
                type="text"
                value={profile.role}
                readOnly
                disabled
                title="Kolom ini tidak dapat diubah"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-sm bg-slate-100 text-slate-500 cursor-not-allowed select-none"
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
              title="Kolom ini tidak dapat diubah"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-sm bg-slate-100 text-slate-500 cursor-not-allowed select-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Periode Kepengurusan
              </label>
              <input
                type="text"
                value={profile.period}
                readOnly
                disabled
                title="Kolom ini tidak dapat diubah"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-sm bg-slate-100 text-slate-500 cursor-not-allowed select-none"
              />
            </div>

            <div>
              <label
                htmlFor="settings-account-email"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
              >
                <Mail className="w-3.5 h-3.5 text-[#0f72c3]" />
                <span>Ubah Email Akun</span>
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3] disabled:bg-slate-50 disabled:text-slate-500"
                required
              />
              <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                Dipakai untuk login, sinkronisasi data, dan notifikasi. Langsung direkam ke server database.
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400">
              {formData.email.trim().toLowerCase() !== profile.email.trim().toLowerCase()
                ? 'Email baru siap direkam ke server database.'
                : 'Email saat ini tersinkron dengan server.'}
            </span>
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-60 rounded-sm transition-colors cursor-pointer shrink-0"
            >
              {savingProfile ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {savingProfile
                  ? 'Menyimpan ke Server...'
                  : canEdit
                    ? 'Simpan Pengaturan'
                    : 'Simpan Perubahan Email'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {canEdit ? (
        <LoggedInMembersCard adminSessionToken={adminSessionToken} />
      ) : (
        <section className="lg:col-span-3 bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-[#0f72c3]" />
            <h2 className="text-base font-semibold text-[#222d32]">
              Keamanan Login Sidik Jari / Biometrik
            </h2>
          </div>

          <div className="p-5 space-y-4">
            {biometricNotice && (
              <div
                className={`p-3 text-xs rounded-sm border leading-relaxed ${
                  biometricNotice.type === 'success'
                    ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                    : 'text-[#dd4b39] bg-red-50 border-red-200'
                }`}
              >
                {biometricNotice.text}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-sm">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#222d32]">
                  {biometric.isRegisteredOnServer
                    ? 'Sidik Jari Aktif di Perangkat Ini'
                    : 'Sidik Jari Belum Diaktifkan'}
                </p>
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

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {biometric.isRegisteredOnServer ? (
                  <>
                    <button
                      type="button"
                      disabled={biometric.loading || !biometric.isSupported}
                      onClick={() => void handleActivateBiometric()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0f72c3] bg-sky-50 hover:bg-sky-100 border border-sky-200 disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                    >
                      <Fingerprint className="w-3.5 h-3.5" />
                      <span>{biometric.loading ? 'Memproses...' : 'Daftarkan Ulang'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={biometric.loading}
                      onClick={() => void handleRemoveBiometric()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={biometric.loading || !biometric.isSupported}
                    onClick={() => void handleActivateBiometric()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                  >
                    <Fingerprint className="w-3.5 h-3.5" />
                    <span>
                      {biometric.loading ? 'Menunggu Sensor...' : 'Aktifkan Sidik Jari'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {canEdit && canBroadcast && (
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
      )}

      {isAdmin && (
        <section className="lg:col-span-3 bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <ScrollText className="w-4 h-4 text-[#7c3aed] shrink-0" />
              <h2 className="text-sm font-semibold text-[#222d32] truncate">
                Upload SK Kepengurusan (Khusus Administrator)
              </h2>
            </div>
            {skPengurus && onNavigateToSkView && (
              <button
                type="button"
                onClick={onNavigateToSkView}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0e6cb6] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors shrink-0 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Lihat di SK Pengurus</span>
              </button>
            )}
          </div>

          <div className="p-5 space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Unggah dokumen resmi <strong>SK Kepengurusan</strong> (format PDF atau gambar JPG/PNG/WEBP, maks. 3 MB). Setelah berhasil diunggah, dokumen langsung tampil pada menu <strong>SK Pengurus</strong> dan dapat dilihat oleh seluruh pengurus maupun anggota.
            </p>

            {skPengurus && (
              <div className="p-3.5 rounded-sm bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <FileCheck2 className="w-4 h-4 text-[#008d4c] shrink-0" />
                    <span className="text-xs font-semibold text-[#222d32] truncate">
                      {skPengurus.title}
                    </span>
                    {skPengurus.skNumber && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono bg-white border border-emerald-200 text-slate-700 rounded-sm">
                        {skPengurus.skNumber}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 truncate">
                    File aktif: <strong>{skPengurus.fileName}</strong> • Periode{' '}
                    {skPengurus.period || '-'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onNavigateToSkView && (
                    <button
                      type="button"
                      onClick={onNavigateToSkView}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0e6cb6] bg-white hover:bg-sky-50 border border-sky-200 rounded-sm cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Buka Menu SK</span>
                    </button>
                  )}
                  {skConfirmDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={skDeleting}
                        onClick={() => void handleDeleteSk()}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c23b2b] rounded-sm disabled:opacity-60 cursor-pointer"
                      >
                        {skDeleting ? 'Menghapus...' : 'Ya, Hapus SK'}
                      </button>
                      <button
                        type="button"
                        disabled={skDeleting}
                        onClick={() => setSkConfirmDelete(false)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-sm cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSkConfirmDelete(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#dd4b39] bg-white hover:bg-red-50 border border-red-200 rounded-sm cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus SK</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={(e) => void handleUploadSk(e)} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul Dokumen SK
                  </label>
                  <input
                    type="text"
                    value={skTitle}
                    onChange={(e) => setSkTitle(e.target.value)}
                    placeholder="Contoh: SK Kepengurusan Majlis Hijratulfata"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Periode SK
                  </label>
                  <input
                    type="text"
                    value={skPeriod}
                    onChange={(e) => setSkPeriod(e.target.value)}
                    placeholder="Contoh: 2025 - 2028"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor SK (Opsional)
                  </label>
                  <input
                    type="text"
                    value={skNumber}
                    onChange={(e) => setSkNumber(e.target.value)}
                    placeholder="Contoh: 001/SK-MJF/IV/2026"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
                    placeholder="Contoh: Disahkan dalam Musyawarah Besar"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={skUploading}
                  onClick={() => skFileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0e6cb6] bg-sky-50 hover:bg-sky-100 border border-dashed border-[#0f72c3] rounded-sm disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[260px]">
                    {skSelectedFile
                      ? `${skSelectedFile.name} (${Math.max(1, Math.round(skSelectedFile.size / 1024))} KB)`
                      : skPengurus
                        ? 'Pilih File SK Baru (PDF / Gambar)'
                        : 'Pilih File SK (PDF / Gambar)'}
                  </span>
                </button>

                <button
                  type="submit"
                  disabled={skUploading || !skSelectedFile}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7c3aed] hover:bg-[#6d28d9] disabled:opacity-50 rounded-sm transition-colors cursor-pointer shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {skUploading
                      ? 'Mengupload SK...'
                      : skPengurus
                        ? 'Upload & Perbarui SK'
                        : 'Upload SK Kepengurusan'}
                  </span>
                </button>
              </div>
            </form>

            {skNotice && (
              <div
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs rounded-sm px-3 py-2.5 border ${
                  skNotice.type === 'success'
                    ? 'bg-emerald-50 text-[#007a42] border-emerald-200'
                    : 'bg-red-50 text-[#dd4b39] border-red-200'
                }`}
              >
                <span>{skNotice.text}</span>
                {skNotice.type === 'success' && onNavigateToSkView && (
                  <button
                    type="button"
                    onClick={onNavigateToSkView}
                    className="inline-flex items-center gap-1 font-semibold underline shrink-0 cursor-pointer"
                  >
                    <span>Lihat di Menu SK Pengurus &rarr;</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {isAdmin && onExportBackup && onRestoreBackup && (
        <section className="lg:col-span-3 bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#0c5da1] shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-[#222d32]">
                  Backup &amp; Restore Data Lengkap (Khusus Administrator)
                </h2>
                <p className="text-xs text-slate-500">
                  Unduh salinan lengkap seluruh database SISMA dalam format JSON atau pulihkan sistem dari file cadangan.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {backupStats && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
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
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-sm"
                  >
                    <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
                    <p className="text-sm font-bold text-[#222d32] font-mono tabular-nums mt-0.5">
                      {item.count}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={handleDownloadFullBackup}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors cursor-pointer"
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
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#b45309] bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-sm transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>Restore dari File Backup (.json)</span>
              </button>
            </div>

            {backupNotice && (
              <div
                className={`px-3.5 py-2.5 text-xs rounded-sm border ${
                  backupNotice.type === 'success'
                    ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
                    : 'bg-red-50 text-[#dd4b39] border-red-200'
                }`}
              >
                {backupNotice.text}
              </div>
            )}
          </div>
        </section>
      )}

      <DigitalKtaModal
        isOpen={ktaOpen}
        onClose={() => setKtaOpen(false)}
        member={ktaMemberRecord}
        organizationName={formData.organizationName || profile.organizationName}
        period={formData.period || profile.period}
        avatarUrl={formData.avatarUrl || profile.avatarUrl}
      />

      <Modal
        isOpen={Boolean(pendingRestore)}
        onClose={() => setPendingRestore(null)}
        title="Konfirmasi Restore Data SISMA"
        maxWidthClass="max-w-lg"
      >
        {pendingRestore && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3.5 bg-amber-50 border border-amber-200 rounded-sm text-xs text-[#92400e]">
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

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-sm space-y-2 text-xs">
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

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm cursor-pointer"
              >
                Ya, Pulihkan Data Sekarang
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
