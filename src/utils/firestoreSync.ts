import { User } from 'firebase/auth';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../firebase';
import {
  AccessLogRecord,
  ActivityRecord,
  ArisanExpense,
  ArisanParticipant,
  AssetRecord,
  AuditLogRecord,
  BendaharaKegiatanRecord,
  BendaharaUtamaRecord,
  MemberRecord,
  PasswordResetRequest,
  PaymentSubmission,
  QosidahCategory,
  QosidahRecord,
  SekretarisRecord,
  SismaState,
  SkKepengurusanRecord,
  SkLegalitasCategory,
  SkLegalitasMap,
  SupportTicket,
  VisitorRecord,
} from '../types/sisma';
import { getDirectGasWebAppUrl, sheetsGet, sheetsPost } from './sheetsApi';

/**
 * Adapter sinkronisasi SISMA berbasis **Google Sheets (Google Apps Script Web App)**.
 *
 * Nama fungsi & tipe lama tetap dipertahankan agar seluruh komponen frontend
 * beralih dari Firestore ke Google Sheets tanpa ketergantungan pada SDK `firebase/firestore`.
 */

export type Unsubscribe = () => void;

export interface FirebaseSessionContext {
  authReady: boolean;
  user: User | null;
  isAdmin: boolean;
}

export interface FirestoreOrgMeta {
  organizationName: string;
  period: string;
  adminName: string;
  adminRole: string;
  adminEmail?: string;
  adminAvatarUrl?: string;
  letterLogoDataUrl?: string;
  kopSurat?: {
    line1: string;
    line2: string;
    line3: string;
    line4: string;
    line5: string;
  };
}

export interface FirestoreArisanConfig {
  currentRound: number;
  periodLabel: string;
  contributionAmount: number;
}

export interface RegisteredAccountRecord {
  id: string;
  emailHash: string;
  email: string;
  memberName: string;
  memberId?: string;
  phone?: string;
  position?: string;
  division?: string;
  googleUid?: string;
  registeredBy: 'self_register' | 'admin';
  updatedAt?: string;
}

export function isPlaceholderMemberEmail(email?: string | null): boolean {
  const norm = (email || '').trim().toLowerCase();
  if (!norm || norm === '-') return true;
  if (!norm.includes('@')) return true;
  return norm.endsWith('@hijratulfata.org');
}

export function normalizeMemberMatchName(name?: string | null): string {
  return (name || '')
    .trim()
    .toLowerCase()
    .replace(
      /^(ust\.?|ustadz|ustadzah|kh\.?|k\.?h\.?|h\.?|hj\.?|bpk\.?|bapak|ibu|sdr\.?|sdri\.?)\s+/i,
      ''
    )
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface FirestoreSismaPatch {
  organization?: FirestoreOrgMeta;
  activities?: ActivityRecord[];
  members?: MemberRecord[];
  assets?: AssetRecord[];
  visitors?: VisitorRecord[];
  arisanConfig?: FirestoreArisanConfig;
  arisanParticipants?: ArisanParticipant[];
  arisanExpenses?: ArisanExpense[];
  sekretarisDocs?: SekretarisRecord[];
  bendaharaUtamaRecords?: BendaharaUtamaRecord[];
  bendaharaKegiatanRecords?: BendaharaKegiatanRecord[];
  paymentSubmissions?: PaymentSubmission[];
  supportTickets?: SupportTicket[];
  passwordResetRequests?: PasswordResetRequest[];
  auditLogs?: AuditLogRecord[];
  registeredAccounts?: RegisteredAccountRecord[];
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'DOC'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now().toString(36)}`;
}

// Pure-JS SHA-256 fallback bila SubtleCrypto tidak tersedia
function sha256HexFallback(ascii: string): string {
  const utf8 = new TextEncoder().encode(ascii);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  const w = new Uint32Array(64);
  const ror = (v: number, n: number) => (v >>> n) | (v << (32 - n));
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = ror(w[t - 15], 7) ^ ror(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = ror(w[t - 2], 17) ^ ror(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

export async function sha256EmailHashClient(email: string): Promise<string> {
  const norm = email.trim().toLowerCase();
  try {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const digest = await window.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(norm)
      );
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // fallback below
  }
  return sha256HexFallback(norm);
}

/**
 * Helper polling adaptif: otomatis jeda saat tab tidak aktif (hemat kuota GAS),
 * langsung jalan ulang saat tab kembali aktif atau internet tersambung kembali.
 */
function createAdaptivePoller(task: () => void | Promise<void>, intervalMs: number): Unsubscribe {
  let stopped = false;
  let timerId: number | null = null;

  const schedule = (delay = intervalMs) => {
    if (stopped || typeof window === 'undefined') return;
    if (timerId !== null) window.clearTimeout(timerId);
    timerId = window.setTimeout(run, delay);
  };

  const run = async () => {
    if (stopped) return;
    if (typeof document === 'undefined' || !document.hidden) {
      try {
        await task();
      } catch {
        // non-fatal; retry next interval
      }
    }
    schedule(intervalMs);
  };

  const onVis = () => {
    if (!stopped && typeof document !== 'undefined' && !document.hidden) {
      void run();
    }
  };
  const onOnline = () => {
    if (!stopped) void run();
  };

  void run();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVis);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
  }

  return () => {
    stopped = true;
    if (timerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timerId);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVis);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onOnline);
    }
  };
}

// ---------------------------------------------------------------------------
// Manajemen Admin Cloud (Tab Google Sheets: AdminCloud)
// ---------------------------------------------------------------------------

export interface FirestoreAdminRoleRecord {
  uid: string;
  email: string;
  role: 'administrator' | 'pengurus';
  position: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FirestoreUserDirectoryEntry {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  memberId?: string;
  avatarUrl?: string;
}

export async function checkFirebaseAdminAccess(user: User): Promise<boolean> {
  if (!user.emailVerified || !user.email) return false;
  const email = user.email.trim().toLowerCase();
  if (email === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  try {
    const res = await sheetsPost<{ admins?: FirestoreAdminRoleRecord[] }>('admins/list', {});
    if (!res.ok || !Array.isArray(res.admins)) return false;
    return res.admins.some(
      (a) =>
        String(a.email || '').trim().toLowerCase() === email ||
        String(a.uid || '').trim() === user.uid
    );
  } catch {
    return false;
  }
}

export function subscribeMyFirebaseAdminAccess(
  user: User,
  onChange: (isAdmin: boolean) => void
): Unsubscribe {
  if (!user.emailVerified || !user.email) {
    onChange(false);
    return () => {};
  }
  if (user.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    onChange(true);
    return () => {};
  }
  return createAdaptivePoller(async () => {
    const ok = await checkFirebaseAdminAccess(user);
    onChange(ok);
  }, 45_000);
}

export function subscribeFirestoreAdmins(
  onUpdate: (items: FirestoreAdminRoleRecord[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  return createAdaptivePoller(async () => {
    const res = await sheetsPost<{ admins?: FirestoreAdminRoleRecord[] }>('admins/list', {});
    if (!res.ok) {
      onError?.(res.error || 'Gagal membaca tab AdminCloud dari Google Sheets.');
      return;
    }
    const items = (Array.isArray(res.admins) ? res.admins : []).map((d) => ({
      uid: String(d.uid || ''),
      email: String(d.email || '').trim().toLowerCase(),
      role: (d.role === 'administrator' ? 'administrator' : 'pengurus') as
        | 'administrator'
        | 'pengurus',
      position: String(d.position || 'Pengurus'),
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    }));
    items.sort((a, b) => a.email.localeCompare(b.email));
    onUpdate(items);
  }, 30_000);
}

export async function listFirestoreUsersForAdmin(): Promise<FirestoreUserDirectoryEntry[]> {
  const res = await sheetsPost<{ users?: FirestoreUserDirectoryEntry[] }>('users-dir/list', {});
  if (!res.ok || !Array.isArray(res.users)) return [];
  return res.users
    .filter((u) => typeof u.email === 'string' && u.email.trim().includes('@'))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function upsertFirestoreAdminRole(input: {
  uid: string;
  email: string;
  role: 'administrator' | 'pengurus';
  position: string;
}): Promise<void> {
  const res = await sheetsPost('admins/upsert', {
    uid: input.uid.trim(),
    email: input.email.trim().toLowerCase(),
    role: input.role === 'administrator' ? 'administrator' : 'pengurus',
    position: input.position.trim() || 'Pengurus',
  });
  if (!res.ok) {
    throw new Error(res.error || 'Gagal menyimpan hak akses pengurus di Google Sheets.');
  }
}

export async function deleteFirestoreAdminRole(uid: string): Promise<void> {
  const res = await sheetsPost('admins/delete', { uid: uid.trim() });
  if (!res.ok) {
    throw new Error(res.error || 'Gagal menghapus hak akses pengurus di Google Sheets.');
  }
}

export async function ensureUserProfileDoc(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  // Di mode Google Sheets GAS, auth/google & auth/mobile-google/complete sudah menyinkronkan profil.
  if (getDirectGasWebAppUrl()) return;
  try {
    await sheetsPost('auth/check-google-eligible', { email: user.email.toLowerCase() }, { skipAuthToken: true });
  } catch {
    // non-fatal
  }
}

// ---------------------------------------------------------------------------
// Cache & Sinkronisasi State Utama SISMA (Google Sheets)
// ---------------------------------------------------------------------------

export interface RemoteFirestoreCache {
  orgExists: boolean;
  arisanConfigExists: boolean;
  collectionIds: Record<string, Set<string>>;
  collectionHashes: Record<string, Map<string, string>>;
  hydratedCollections: Set<string>;
  orgHash: string;
  arisanConfigHash: string;
  maxServerUpdatedAtMs: number;
  lastSyncVersion?: string;
}

export function createRemoteFirestoreCache(): RemoteFirestoreCache {
  return {
    orgExists: false,
    arisanConfigExists: false,
    collectionIds: {},
    collectionHashes: {},
    hydratedCollections: new Set(),
    orgHash: '',
    arisanConfigHash: '',
    maxServerUpdatedAtMs: 0,
    lastSyncVersion: '',
  };
}

export type SismaSyncSection =
  | 'organization'
  | 'activities'
  | 'members'
  | 'assets'
  | 'visitors'
  | 'arisan'
  | 'sekretarisDocs'
  | 'bendaharaUtamaRecords'
  | 'bendaharaKegiatanRecords'
  | 'paymentSubmissions'
  | 'supportTickets'
  | 'passwordResetRequests'
  | 'auditLogs';

const SECTION_TO_SHEET_TAB: Partial<Record<string, string>> = {
  activities: 'Kegiatan',
  members: 'Anggota',
  assets: 'Aset',
  visitors: 'TamuHadir',
  arisan_participants: 'ArisanPeserta',
  arisan_expenses: 'ArisanKeuangan',
  sekretaris_docs: 'Sekretaris',
  bendahara_utama: 'BendaharaUtama',
  bendahara_kegiatan: 'BendaharaKegiatan',
  payment_submissions: 'PembayaranQRIS',
  support_tickets: 'TiketBantuan',
  password_resets: 'ResetPassword',
  qosidah: 'Qosidah',
  audit_logs: 'AuditLog',
};

function stateToPatch(state: SismaState): FirestoreSismaPatch {
  return {
    organization: state.profile
      ? {
          organizationName: state.profile.organizationName,
          period: state.profile.period,
          adminName: state.profile.name,
          adminRole: state.profile.role,
          adminEmail: state.profile.email,
          adminAvatarUrl: state.profile.avatarUrl,
          letterLogoDataUrl: state.profile.letterLogoDataUrl,
          ...(state.profile.kopSurat ? { kopSurat: state.profile.kopSurat } : {}),
        }
      : undefined,
    activities: state.activities || [],
    members: state.members || [],
    assets: state.assets || [],
    visitors: state.visitors || [],
    arisanConfig: state.arisan
      ? {
          currentRound: state.arisan.currentRound,
          periodLabel: state.arisan.periodLabel,
          contributionAmount: state.arisan.contributionAmount,
        }
      : undefined,
    arisanParticipants: state.arisan?.participants || [],
    arisanExpenses: state.arisan?.expenses || [],
    sekretarisDocs: state.sekretarisDocs || [],
    bendaharaUtamaRecords: state.bendaharaUtamaRecords || [],
    bendaharaKegiatanRecords: state.bendaharaKegiatanRecords || [],
    paymentSubmissions: state.paymentSubmissions || [],
    supportTickets: state.supportTickets || [],
    passwordResetRequests: state.passwordResetRequests || [],
    auditLogs: state.auditLogs || [],
  };
}

const CORE_HYDRATED_COLLECTIONS = [
  'activities',
  'members',
  'assets',
  'visitors',
  'arisan_participants',
  'arisan_expenses',
  'sekretaris_docs',
  'bendahara_utama',
  'bendahara_kegiatan',
  'payment_submissions',
  'support_tickets',
  'password_resets',
  'audit_logs',
];

export function markAllCollectionsHydrated(cache: RemoteFirestoreCache): void {
  for (const col of CORE_HYDRATED_COLLECTIONS) {
    cache.hydratedCollections.add(col);
  }
}

export function subscribeOrganizationMeta(
  onOrg: (org: FirestoreOrgMeta) => void
): Unsubscribe {
  let lastVersion = '';
  return createAdaptivePoller(async () => {
    const res = await sheetsGet<{
      unchanged?: boolean;
      syncVersion?: string;
      state?: SismaState;
    }>('state', { since: lastVersion || undefined });
    if (!res.ok) return;
    if (res.syncVersion !== undefined && res.syncVersion !== null) {
      lastVersion = String(res.syncVersion);
    }
    if (res.unchanged || !res.state?.profile) return;
    const p = res.state.profile;
    onOrg({
      organizationName: p.organizationName || 'Majlis Hijratulfata',
      period: p.period || '2026 - 2027',
      adminName: p.name || 'Administrator',
      adminRole: p.role || 'Administrator',
      ...(p.email ? { adminEmail: p.email } : {}),
      adminAvatarUrl: p.avatarUrl,
      letterLogoDataUrl: p.letterLogoDataUrl,
      ...(p.kopSurat ? { kopSurat: p.kopSurat } : {}),
    });
  }, 30_000);
}

export function subscribeSismaFirestore(options: {
  user: User;
  isAdmin: boolean;
  cache: RemoteFirestoreCache;
  onPatch: (patch: FirestoreSismaPatch) => void;
  onInitialOrgCheck?: (orgExists: boolean) => void;
}): Unsubscribe {
  const { cache, onPatch, onInitialOrgCheck } = options;
  // Di mode Google Sheets GAS, polling terpusat dijalankan oleh useSismaStore (fetchLatestSnapshot)
  // agar tidak terjadi 2 poller paralel yang saling bertabrakan di Google Apps Script.
  if (getDirectGasWebAppUrl()) {
    return () => {};
  }
  let initialCheckSent = false;

  return createAdaptivePoller(async () => {
    const res = await sheetsGet<{
      unchanged?: boolean;
      syncVersion?: string;
      updatedAt?: string;
      state?: SismaState;
    }>('state', {
      since: cache.lastSyncVersion || undefined,
    });
    if (!res.ok) return;
    if (res.syncVersion !== undefined && res.syncVersion !== null) {
      cache.lastSyncVersion = String(res.syncVersion);
      const parsed =
        typeof res.updatedAt === 'string' ? Date.parse(res.updatedAt) : Number.NaN;
      if (Number.isFinite(parsed) && parsed > cache.maxServerUpdatedAtMs) {
        cache.maxServerUpdatedAtMs = parsed;
      }
    }
    if (res.unchanged) {
      if (!initialCheckSent) {
        initialCheckSent = true;
        onInitialOrgCheck?.(cache.orgExists);
      }
      return;
    }
    if (res.state) {
      cache.orgExists = Boolean(res.state.profile?.organizationName);
      cache.arisanConfigExists = Boolean(res.state.arisan);
      markAllCollectionsHydrated(cache);
      if (!initialCheckSent) {
        initialCheckSent = true;
        onInitialOrgCheck?.(cache.orgExists);
      }
      onPatch(stateToPatch(res.state));
    }
  }, 12_000);
}

export async function createPasswordResetRequestInFirestore(
  item: PasswordResetRequest,
  _user: User | null,
  _cache?: RemoteFirestoreCache
): Promise<boolean> {
  const res = await sheetsPost('password-reset/create', { ...item }, { skipAuthToken: true });
  return Boolean(res.ok);
}

export async function deleteMemberFromFirestore(options: {
  memberId: string;
  arisanParticipantIds?: string[];
  user: User;
  isAdmin: boolean;
  cache: RemoteFirestoreCache;
}): Promise<boolean> {
  if (!options.isAdmin || !options.memberId.trim()) return false;
  const res = await sheetsPost('sync/delete', {
    tabName: 'Anggota',
    keyField: 'id',
    keyValue: options.memberId.trim(),
  });
  for (const pid of options.arisanParticipantIds || []) {
    await sheetsPost('sync/delete', {
      tabName: 'ArisanPeserta',
      keyField: 'id',
      keyValue: pid,
    });
  }
  return Boolean(res.ok);
}

export async function syncStateChangesToFirestore(options: {
  state: SismaState;
  changedSections: SismaSyncSection[];
  user: User;
  isAdmin: boolean;
  cache: RemoteFirestoreCache;
  allowDeletes?: boolean;
  allowDeleteSections?: Set<SismaSyncSection>;
}): Promise<{ ok: boolean; failedCount: number; failedPaths: string[] }> {
  if (!options.changedSections.length) {
    return { ok: true, failedCount: 0, failedPaths: [] };
  }
  try {
    const res = await sheetsPost<{ syncVersion?: string }>('sync/save', {
      changedSections: options.changedSections,
      state: options.state,
    });
    if (res.ok) {
      if (res.syncVersion) {
        options.cache.lastSyncVersion = String(res.syncVersion);
      }
      return { ok: true, failedCount: 0, failedPaths: [] };
    }
    return { ok: false, failedCount: options.changedSections.length, failedPaths: options.changedSections };
  } catch {
    return { ok: false, failedCount: options.changedSections.length, failedPaths: options.changedSections };
  }
}

export async function seedInitialFirestoreForAdmin(options: {
  state: SismaState;
  user: User;
  cache: RemoteFirestoreCache;
}): Promise<void> {
  await syncStateChangesToFirestore({
    state: options.state,
    changedSections: [
      'organization',
      'activities',
      'members',
      'assets',
      'visitors',
      'arisan',
      'sekretarisDocs',
      'bendaharaUtamaRecords',
      'bendaharaKegiatanRecords',
    ],
    user: options.user,
    isAdmin: true,
    cache: options.cache,
  });
}

// ---------------------------------------------------------------------------
// SK Pengurus (Tab: SKPengurus)
// ---------------------------------------------------------------------------

export function subscribeSkPengurus(
  onSk: (
    sk: SkKepengurusanRecord | null,
    hasDoc: boolean,
    items?: SkLegalitasMap,
    beritaAcaraItems?: SkKepengurusanRecord[]
  ) => void
): Unsubscribe {
  return createAdaptivePoller(async () => {
    const res = await sheetsGet<{
      sk?: SkKepengurusanRecord | null;
      items?: SkLegalitasMap;
      beritaAcaraItems?: SkKepengurusanRecord[];
    }>('sk');
    if (!res.ok) return;
    const normalizedItems: SkLegalitasMap =
      res.items && typeof res.items === 'object'
        ? res.items
        : { sk_kepengurusan: res.sk || null };
    const baList = Array.isArray(res.beritaAcaraItems) ? res.beritaAcaraItems : [];
    const mainSk = normalizedItems.sk_kepengurusan ?? res.sk ?? null;
    onSk(
      mainSk,
      Boolean(mainSk || Object.values(normalizedItems).some(Boolean) || baList.length > 0),
      normalizedItems,
      baList
    );
  }, 45_000);
}

export async function fetchBeritaAcaraFile(
  id: string
): Promise<SkKepengurusanRecord | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;
  const res = await sheetsGet<{ sk?: SkKepengurusanRecord | null }>('sk', {
    category: 'berita_acara',
    id: cleanId,
  });
  if (!res.ok || !res.sk) return null;
  return res.sk;
}

export async function saveSkPengurusToFirestore(
  input: {
    id?: string;
    category?: SkLegalitasCategory;
    title: string;
    skNumber?: string;
    period?: string;
    notes?: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    dataUrl: string;
    uploadedAt?: string;
    uploadedBy: string;
  },
  _user: User
): Promise<SkKepengurusanRecord> {
  const res = await sheetsPost<{ sk?: SkKepengurusanRecord }>('sk/save', input);
  if (!res.ok || !res.sk) {
    throw new Error(res.error || 'Gagal menyimpan dokumen SK di Google Sheets.');
  }
  return res.sk;
}

export async function deleteSkPengurusFromFirestore(
  category: SkLegalitasCategory = 'sk_kepengurusan',
  id?: string
): Promise<void> {
  const res = await sheetsPost('sk/delete', id ? { category, id } : { category });
  if (!res.ok) {
    throw new Error(res.error || 'Gagal menghapus dokumen SK di Google Sheets.');
  }
}

// ---------------------------------------------------------------------------
// Pengumuman Broadcast (Tab: Pengumuman)
// ---------------------------------------------------------------------------

export interface FirestoreAnnouncementRecord {
  id: string;
  title: string;
  body: string;
  url: string;
  sender: string;
  createdAt: string;
  pushSent: number;
}

export function subscribeAnnouncementsFromFirestore(options: {
  user: User;
  isAdmin: boolean;
  onAnnouncements: (items: FirestoreAnnouncementRecord[]) => void;
}): Unsubscribe {
  return createAdaptivePoller(async () => {
    const res = await sheetsGet<{ announcements?: FirestoreAnnouncementRecord[] }>('announcements');
    if (!res.ok) return;
    options.onAnnouncements(Array.isArray(res.announcements) ? res.announcements : []);
  }, 20_000);
}

export async function createAnnouncementInFirestore(
  payload: {
    id?: string;
    title: string;
    body: string;
    url?: string;
    sender: string;
    pushSent?: number;
  },
  _user: User
): Promise<FirestoreAnnouncementRecord> {
  const res = await sheetsPost<{ announcement?: FirestoreAnnouncementRecord }>('push/broadcast', payload);
  if (!res.ok || !res.announcement) {
    throw new Error(res.error || 'Gagal membuat pengumuman di Google Sheets.');
  }
  return res.announcement;
}

export async function deleteAnnouncementFromFirestore(id: string): Promise<void> {
  const res = await sheetsPost('push/announcement-delete', { id: id.trim() });
  if (!res.ok) {
    throw new Error(res.error || 'Gagal menghapus pengumuman di Google Sheets.');
  }
}

// ---------------------------------------------------------------------------
// Registrasi Akun (Tab: AkunTerdaftar)
// ---------------------------------------------------------------------------

export interface RecordRegisteredAccountInput {
  email: string;
  memberName: string;
  memberId?: string;
  phone?: string;
  position?: string;
  division?: string;
  registeredBy?: 'self_register' | 'admin';
}

export async function recordRegisteredAccountInFirestore(
  input: RecordRegisteredAccountInput
): Promise<{ ok: boolean; alreadyExists?: boolean; error?: string }> {
  const res = await sheetsPost<{ alreadyExists?: boolean }>(
    'auth/register',
    { ...input },
    { skipAuthToken: true }
  );
  return {
    ok: Boolean(res.ok),
    alreadyExists: Boolean(res.alreadyExists),
    error: res.error,
  };
}

export interface VerifyRegisteredGoogleAccountResult {
  registered: boolean;
  isAdmin: boolean;
  offlineOrError: boolean;
  memberName?: string;
  position?: string;
}

export async function verifyRegisteredGoogleAccountInFirestore(
  user: User
): Promise<VerifyRegisteredGoogleAccountResult> {
  if (!user.emailVerified || !user.email) {
    return { registered: false, isAdmin: false, offlineOrError: false };
  }
  try {
    const res = await sheetsPost<{
      eligible?: boolean;
      isAdmin?: boolean;
      memberName?: string;
    }>('auth/check-google-eligible', { email: user.email.trim().toLowerCase() }, { skipAuthToken: true });
    if (!res.ok) {
      return { registered: false, isAdmin: false, offlineOrError: true };
    }
    return {
      registered: Boolean(res.eligible || res.isAdmin),
      isAdmin: Boolean(res.isAdmin),
      offlineOrError: false,
      memberName: res.memberName || undefined,
    };
  } catch {
    return { registered: false, isAdmin: false, offlineOrError: true };
  }
}

export async function deleteRegisteredAccountFromFirestore(email: string): Promise<boolean> {
  const res = await sheetsPost('registered-accounts/delete', { email: email.trim().toLowerCase() });
  return Boolean(res.ok);
}

export async function deleteCollectionDocFromFirestore(options: {
  colName: string;
  docId: string;
  prefix: string;
  user: User;
  isAdmin: boolean;
  cache: RemoteFirestoreCache;
}): Promise<boolean> {
  if (!options.isAdmin) return false;
  const tabName = SECTION_TO_SHEET_TAB[options.colName];
  if (!tabName) return false;
  const res = await sheetsPost('sync/delete', {
    tabName,
    keyField: 'id',
    keyValue: options.docId,
  });
  return Boolean(res.ok);
}

// ---------------------------------------------------------------------------
// Qosidah (Tab: Qosidah)
// ---------------------------------------------------------------------------

export function subscribeQosidahList(
  onItems: (items: QosidahRecord[], hasSnapshot: boolean) => void,
  isAdmin = false
): Unsubscribe {
  return createAdaptivePoller(async () => {
    const res = await sheetsGet<{ items?: QosidahRecord[] }>('qosidah');
    if (!res.ok) return;
    const raw = Array.isArray(res.items) ? res.items : [];
    const filtered = isAdmin ? raw : raw.filter((item) => item.published !== false);
    onItems(filtered, true);
  }, 30_000);
}

export async function saveQosidahToFirestore(
  input: {
    id?: string;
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
    published?: boolean;
    uploadedAt?: string;
    uploadedBy: string;
    isUpdate?: boolean;
  },
  _user: User
): Promise<QosidahRecord> {
  const res = await sheetsPost<{ item?: QosidahRecord }>('qosidah/save', input);
  if (!res.ok || !res.item) {
    throw new Error(res.error || 'Gagal menyimpan qosidah ke Google Sheets.');
  }
  return res.item;
}

export async function deleteQosidahFromFirestore(qosidahId: string): Promise<void> {
  const res = await sheetsPost('qosidah/delete', { id: qosidahId });
  if (!res.ok) {
    throw new Error(res.error || 'Gagal menghapus qosidah dari Google Sheets.');
  }
}

// ---------------------------------------------------------------------------
// Access Logs (Tab: AccessLog — append only)
// ---------------------------------------------------------------------------

export interface AccessLogPageResult {
  logs: AccessLogRecord[];
  lastDoc: string | null;
  hasMore: boolean;
}

export async function fetchAccessLogsFromFirestore(
  maxItems = 1000
): Promise<AccessLogRecord[]> {
  const res = await sheetsPost<{ logs?: AccessLogRecord[] }>('access-logs/list', {
    limit: maxItems,
    offset: 0,
  });
  return res.ok && Array.isArray(res.logs) ? res.logs : [];
}

export function subscribeToAccessLogsInFirestore(
  onUpdate: (result: AccessLogPageResult) => void,
  maxItems = 1000
): Unsubscribe {
  return createAdaptivePoller(async () => {
    const res = await sheetsPost<{
      logs?: AccessLogRecord[];
      hasMore?: boolean;
      nextOffset?: string | null;
    }>('access-logs/list', {
      limit: maxItems,
      offset: 0,
    });
    if (!res.ok) return;
    onUpdate({
      logs: Array.isArray(res.logs) ? res.logs : [],
      lastDoc: res.nextOffset ?? null,
      hasMore: Boolean(res.hasMore),
    });
  }, 45_000);
}

export async function fetchOlderAccessLogsFromFirestore(
  afterCursor: string,
  pageSize = 500
): Promise<AccessLogPageResult> {
  const res = await sheetsPost<{
    logs?: AccessLogRecord[];
    hasMore?: boolean;
    nextOffset?: string | null;
  }>('access-logs/list', {
    limit: pageSize,
    offset: Number(afterCursor) || 0,
  });
  if (!res.ok) {
    return { logs: [], lastDoc: null, hasMore: false };
  }
  return {
    logs: Array.isArray(res.logs) ? res.logs : [],
    lastDoc: res.nextOffset ?? null,
    hasMore: Boolean(res.hasMore),
  };
}

export async function mirrorAccessLogsToFirestore(
  logs: AccessLogRecord[],
  _user: User,
  knownExistingIds?: Set<string>
): Promise<void> {
  const pending = logs.filter((l) => l.id && !knownExistingIds?.has(l.id));
  if (pending.length === 0) return;
  const res = await sheetsPost('access-logs/append', { logs: pending }, { skipAuthToken: true });
  if (res.ok && knownExistingIds) {
    for (const l of pending) {
      if (l.id) knownExistingIds.add(l.id);
    }
  }
}
