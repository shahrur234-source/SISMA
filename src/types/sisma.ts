export enum NavSection {
  BERANDA = 'beranda',
  SK_PENGURUS = 'sk_pengurus',
  QOSIDAH = 'qosidah',
  KEGIATAN = 'kegiatan',
  DIVISI_ASET = 'divisi_aset',
  ANGGOTA = 'anggota',
  KTA_DIGITAL = 'kta_digital',
  KEUANGAN = 'keuangan',
  ARISAN = 'arisan',
  SEKRETARIS = 'sekretaris',
  BENDAHARA_UTAMA = 'bendahara_utama',
  BENDAHARA_KEGIATAN = 'bendahara_kegiatan',
  PEMBERITAHUAN = 'pemberitahuan',
  TAMU_HADIR = 'tamu_hadir',
  LAPORAN = 'laporan',
  PROFIL_MAJLIS = 'profil_majlis',
  PENGATURAN = 'pengaturan',
  AUDIT_LOG = 'audit_log',
  ACCESS_LOG = 'access_log',
  KINERJA_PENGURUS = 'kinerja_pengurus',
  BANTUAN = 'bantuan',
}

export type ActivityType =
  | 'Program Kerja'
  | 'Rapat Kerja'
  | 'Peminjaman Aset'
  | 'Dana Kegiatan';

export type ActivityStatus = 'Terjadwal' | 'Berlangsung' | 'Selesai';

export interface ActivityRecord {
  id: string;
  memberName: string;
  title: string;
  division: string;
  type: ActivityType;
  date: string; // YYYY-MM-DD
  budget: number;
  status: ActivityStatus;
  notes: string;
}

export type MemberStatus = 'Aktif' | 'Cuti' | 'Alumni';

export interface MemberRecord {
  id: string;
  nia: string;
  name: string;
  division: string;
  position: string;
  phone: string;
  email: string;
  joinedAt: string; // YYYY-MM-DD
  status: MemberStatus;
  arrearsAmount?: number;
  arrearsNote?: string;
  fcm_token?: string;
  fcm_platform?: string;
  fcm_updated_at?: string;
}

export type AssetCategory = 'Inventaris' | 'Dokumen & Arsip' | 'Fasilitas';
export type AssetCondition = 'Baik' | 'Perlu Perawatan' | 'Dipinjam';

export interface AssetRecord {
  id: string;
  code: string;
  name: string;
  category: AssetCategory;
  division: string;
  quantity: number;
  condition: AssetCondition;
  picName: string;
}

export type VisitorCategory = 'Tamu Eksternal' | 'Rapat Anggota' | 'Studi Banding';

export interface VisitorRecord {
  id: string;
  visitorName: string;
  origin: string;
  purpose: string;
  hostName: string;
  visitDate: string; // YYYY-MM-DD
  checkInTime: string; // HH:mm
  category: VisitorCategory;
}

export interface ArisanParticipant {
  id: string;
  memberName: string;
  division: string;
  role?: string;
  memberNumber?: string;
  phone?: string;
  paid: boolean;
  paymentMethod?: 'Tunai' | 'QRIS' | 'Transfer';
  paidDate?: string;
  /** Map of YYYY-MM -> 2 checkboxes per month (ISO date string when checked, null when unchecked) */
  monthlyChecks?: Record<string, (string | null)[]>;
}

export interface ArisanExpense {
  id: string;
  type?: 'income' | 'expense';
  title: string;
  category: string;
  amount: number;
  date: string; // YYYY-MM-DD
  picName: string;
  notes?: string;
}

export interface ArisanState {
  currentRound: number;
  periodLabel: string;
  contributionAmount: number;
  participants: ArisanParticipant[];
  expenses?: ArisanExpense[];
}

export interface KopSuratConfig {
  line1: string;
  line2: string;
  line3: string;
  line4: string;
  line5: string;
}

export interface AdminProfile {
  name: string;
  role: string;
  organizationName: string;
  period: string;
  email: string;
  avatarUrl: string;
  letterLogoDataUrl?: string;
  kopSurat?: KopSuratConfig;
}

export type PaymentSubmissionStatus = 'Menunggu' | 'Disetujui' | 'Ditolak';

export interface PaymentSubmission {
  id: string;
  memberId?: string;
  memberName: string;
  memberEmail?: string;
  amount: number;
  note?: string;
  proofDataUrl?: string;
  status: PaymentSubmissionStatus;
  submittedAt: string; // ISO string
  reviewedAt?: string; // ISO string
  reviewedBy?: string;
  previousArrears?: number;
  remainingArrears?: number;
}

export type SupportTicketStatus =
  | 'Menunggu Tanggapan'
  | 'Diproses Pengurus'
  | 'Selesai';

export interface SupportTicket {
  id: string;
  reporterEmail: string;
  reporterName: string;
  topic: string;
  title: string;
  description: string;
  createdAt: string; // YYYY-MM-DD
  status: SupportTicketStatus;
  adminReply?: string;
  repliedBy?: string;
  repliedAt?: string; // ISO string
}

export type PasswordResetStatus = 'Menunggu' | 'Disetujui' | 'Selesai' | 'Ditolak';

export interface PasswordResetRequest {
  id: string;
  memberId?: string;
  memberName: string;
  memberEmail: string;
  division?: string;
  note?: string;
  status: PasswordResetStatus;
  requestedAt: string; // ISO string
  reviewedAt?: string; // ISO string
  reviewedBy?: string;
  completedAt?: string; // ISO string
}

export interface MemberReminderNotification {
  id: string;
  targetMemberId?: string;
  targetName: string;
  targetEmail?: string;
  title: string;
  body: string;
  url: string;
  sender: string;
  createdAt: string;
  pushSent?: number;
}

export type SekretarisDocCategory =
  | 'Surat Masuk'
  | 'Surat Keluar'
  | 'Notulen Rapat'
  | 'Proposal & SK';

export type SekretarisDocStatus =
  | 'Draft'
  | 'Diproses'
  | 'Disahkan'
  | 'Diarsipkan';

export interface SekretarisRecord {
  id: string;
  docNumber: string;
  title: string;
  category: SekretarisDocCategory;
  date: string; // YYYY-MM-DD
  senderOrRecipient: string;
  picName: string;
  status: SekretarisDocStatus;
  summary: string;
  attachmentNote?: string;
  letterLogoDataUrl?: string;
}

export type BendaharaKegiatanCategory =
  | 'Dana Kas / Anggaran'
  | 'Donasi & Infaq Acara'
  | 'Konsumsi & Akomodasi'
  | 'Perlengkapan & Sound'
  | 'Santunan & Honor'
  | 'Lain-lain';

export type BendaharaKegiatanStatus =
  | 'Rencana / RAB'
  | 'Direalisasikan'
  | 'LPJ Disahkan';

export interface BendaharaKegiatanRecord {
  id: string;
  txNumber: string;
  activityTitle: string;
  title: string;
  type: 'Pemasukan' | 'Pengeluaran';
  category: BendaharaKegiatanCategory;
  amount: number;
  date: string; // YYYY-MM-DD
  picName: string;
  status: BendaharaKegiatanStatus;
  notes?: string;
}

export type LpjkDocumentKind = 'drive' | 'sheets' | 'docs' | 'slides' | 'link' | 'pdf';

export interface LpjkDocumentRecord {
  id: string;
  title: string;
  activityTitle: string;
  lpjkNumber?: string;
  date: string; // YYYY-MM-DD
  notes?: string;
  sourceType?: 'link' | 'file';
  docKind?: LpjkDocumentKind;
  externalUrl?: string;
  embedUrl?: string;
  downloadUrl?: string;
  driveFileId?: string;
  fileName: string;
  mimeType?: string;
  fileSize: number;
  hasFile?: boolean;
  uploadedAt: string;
  uploadedBy: string;
}

export type BendaharaUtamaCategory =
  | 'Infaq & Shodaqoh'
  | 'Donatur Tetap'
  | 'Iuran Kas Majlis'
  | 'Dana Sosial & Santunan'
  | 'Operasional & Listrik'
  | 'Perlengkapan & Aset'
  | 'Konsumsi Majlis'
  | 'Lain-lain';

export interface BendaharaUtamaRecord {
  id: string;
  txNumber: string;
  title: string;
  type: 'Pemasukan' | 'Pengeluaran';
  category: BendaharaUtamaCategory;
  amount: number;
  date: string; // YYYY-MM-DD
  sourceOrRecipient?: string;
  paymentMethod?: 'Tunai' | 'Transfer Bank' | 'QRIS';
  picName: string;
  notes?: string;
}

export type SkLegalitasCategory =
  | 'sk_kepala_majlis'
  | 'sk_kepengurusan'
  | 'legalitas_organisasi'
  | 'sk_kepanitiaan'
  | 'berita_acara';

export interface SkKepengurusanRecord {
  id: string;
  category?: SkLegalitasCategory;
  title: string;
  skNumber?: string;
  period?: string;
  notes?: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
  uploadedAt: string;
  uploadedBy: string;
}

export type SkLegalitasMap = Partial<Record<SkLegalitasCategory, SkKepengurusanRecord | null>>;

export type QosidahCategory =
  | 'Sholawat'
  | 'Qosidah'
  | 'Maulid'
  | 'Syair & Nadhom'
  | 'Lainnya';

export interface QosidahRecord {
  id: string;
  title: string;
  category: QosidahCategory;
  artist?: string;
  arabicLyrics?: string;
  latinLyrics?: string;
  translation?: string;
  notes?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  dataUrl?: string;
  published: boolean;
  uploadedAt: string;
  uploadedBy: string;
  ownerUid?: string;
}

export type AuditActionType =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'APPROVE'
  | 'REJECT'
  | 'RESTORE'
  | 'BACKUP'
  | 'AUTH';

export type AuditModuleType =
  | 'Anggota'
  | 'Kegiatan'
  | 'Keuangan & Kas'
  | 'Arisan'
  | 'Pembayaran QRIS'
  | 'Sekretaris'
  | 'Inventaris'
  | 'Tamu Hadir'
  | 'Reset Password'
  | 'Bantuan'
  | 'Sistem & Backup'
  | 'Profil';

export interface AuditLogRecord {
  id: string;
  action: AuditActionType;
  module: AuditModuleType;
  summary: string;
  targetId?: string;
  targetName?: string;
  actorName: string;
  actorRole: string;
  actorEmail?: string;
  timestamp: string; // ISO string
}

export type AccessLogEventType =
  | 'MASUK'
  | 'KELUAR'
  | 'KUNJUNGAN'
  | 'AKTIVITAS'
  | 'KEAMANAN';
export type AccessLogMethod =
  | 'Password'
  | 'Google'
  | 'Sidik Jari'
  | 'Registrasi'
  | 'Sesi Aktif'
  | 'Logout'
  | 'Ganti Email'
  | 'Reset Password'
  | 'Tambah Data'
  | 'Ubah Data'
  | 'Hapus Data'
  | 'Setujui'
  | 'Tolak'
  | 'Upload Dokumen'
  | 'Pengumuman'
  | 'Backup'
  | 'Restore'
  | 'Buka Menu'
  | 'Sistem';
export type AccessLogPlatform = 'Web Browser' | 'PWA Mobile' | 'Android APK';
export type AccessLogAccountType = 'pengurus' | 'anggota';

export interface AccessLogRecord {
  id: string;
  userName: string;
  userEmail: string;
  userRole: string;
  accountType: AccessLogAccountType;
  eventType: AccessLogEventType;
  method: AccessLogMethod;
  platform: AccessLogPlatform;
  deviceLabel: string;
  timestamp: string; // ISO string
  module?: string;
  summary?: string;
  targetName?: string;
}

export interface SismaBackupPayload {
  format: 'sisma-backup-v1';
  appVersion: string;
  exportedAt: string;
  exportedBy: string;
  organizationName: string;
  period: string;
  data: {
    profile: AdminProfile;
    activities: ActivityRecord[];
    members: MemberRecord[];
    assets: AssetRecord[];
    visitors: VisitorRecord[];
    arisan: ArisanState;
    sekretarisDocs: SekretarisRecord[];
    bendaharaUtamaRecords: BendaharaUtamaRecord[];
    bendaharaKegiatanRecords: BendaharaKegiatanRecord[];
    paymentSubmissions: PaymentSubmission[];
    supportTickets: SupportTicket[];
    passwordResetRequests: PasswordResetRequest[];
    qosidahItems?: QosidahRecord[];
    auditLogs?: AuditLogRecord[];
    userAvatars?: Record<string, string>;
  };
}

export interface SismaState {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  assets: AssetRecord[];
  visitors: VisitorRecord[];
  arisan: ArisanState;
  sekretarisDocs?: SekretarisRecord[];
  bendaharaUtamaRecords?: BendaharaUtamaRecord[];
  bendaharaKegiatanRecords?: BendaharaKegiatanRecord[];
  paymentSubmissions?: PaymentSubmission[];
  supportTickets?: SupportTicket[];
  passwordResetRequests?: PasswordResetRequest[];
  qosidahItems?: QosidahRecord[];
  auditLogs?: AuditLogRecord[];
}
