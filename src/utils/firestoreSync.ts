import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  Query,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  logFirestoreError,
  OperationType,
} from '../firebase';
import {
  AccessLogAccountType,
  AccessLogEventType,
  AccessLogMethod,
  AccessLogRecord,
  ActivityRecord,
  ActivityStatus,
  ActivityType,
  ArisanExpense,
  ArisanParticipant,
  AssetCategory,
  AssetCondition,
  AssetRecord,
  AuditActionType,
  AuditLogRecord,
  AuditModuleType,
  BendaharaKegiatanCategory,
  BendaharaKegiatanRecord,
  BendaharaKegiatanStatus,
  BendaharaUtamaCategory,
  BendaharaUtamaRecord,
  MemberRecord,
  MemberStatus,
  PasswordResetRequest,
  PasswordResetStatus,
  PaymentSubmission,
  PaymentSubmissionStatus,
  QosidahCategory,
  QosidahRecord,
  SekretarisDocCategory,
  SekretarisDocStatus,
  SekretarisRecord,
  SismaState,
  SkKepengurusanRecord,
  SupportTicket,
  SupportTicketStatus,
  VisitorCategory,
  VisitorRecord,
} from '../types/sisma';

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
  adminAvatarUrl?: string;
  letterLogoDataUrl?: string;
}

function sanitizeLetterLogoForFirestore(raw?: string): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 150_000) return undefined;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    /^data:image\/(png|jpeg|webp);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return undefined;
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
    .replace(/^(ust\.?|ustadz|ustadzah|kh\.?|k\.?h\.?|h\.?|hj\.?|bpk\.?|bapak|ibu|sdr\.?|sdri\.?)\s+/i, '')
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

const VALID_ACTIVITY_TYPES: ActivityType[] = [
  'Program Kerja',
  'Rapat Kerja',
  'Peminjaman Aset',
  'Dana Kegiatan',
];
const VALID_ACTIVITY_STATUSES: ActivityStatus[] = [
  'Terjadwal',
  'Berlangsung',
  'Selesai',
];
const VALID_MEMBER_STATUSES: MemberStatus[] = ['Aktif', 'Cuti', 'Alumni'];
const VALID_ASSET_CATEGORIES: AssetCategory[] = [
  'Inventaris',
  'Dokumen & Arsip',
  'Fasilitas',
];
const VALID_ASSET_CONDITIONS: AssetCondition[] = [
  'Baik',
  'Perlu Perawatan',
  'Dipinjam',
];
const VALID_VISITOR_CATEGORIES: VisitorCategory[] = [
  'Tamu Eksternal',
  'Rapat Anggota',
  'Studi Banding',
];
const VALID_SEKRETARIS_CATEGORIES: SekretarisDocCategory[] = [
  'Surat Masuk',
  'Surat Keluar',
  'Notulen Rapat',
  'Proposal & SK',
];
const VALID_SEKRETARIS_STATUSES: SekretarisDocStatus[] = [
  'Draft',
  'Diproses',
  'Disahkan',
  'Diarsipkan',
];
const VALID_BENDAHARA_KEGIATAN_STATUSES: BendaharaKegiatanStatus[] = [
  'Rencana / RAB',
  'Direalisasikan',
  'LPJ Disahkan',
];
const VALID_PAYMENT_STATUSES: PaymentSubmissionStatus[] = [
  'Menunggu',
  'Disetujui',
  'Ditolak',
];
const VALID_TICKET_STATUSES: SupportTicketStatus[] = [
  'Menunggu Tanggapan',
  'Diproses Pengurus',
  'Selesai',
];
const VALID_RESET_STATUSES: PasswordResetStatus[] = [
  'Menunggu',
  'Disetujui',
  'Selesai',
  'Ditolak',
];
const VALID_AUDIT_ACTIONS: AuditActionType[] = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'APPROVE',
  'REJECT',
  'RESTORE',
  'BACKUP',
  'AUTH',
];

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'DOC'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now().toString(36)}`;
}

// Pure-JS SHA-256 fallback in case SubtleCrypto is unavailable on insecure origins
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
  const l = utf8.length;
  const totalLen = Math.ceil((l + 9) / 64) * 64;
  const buf = new Uint8Array(totalLen);
  buf.set(utf8);
  buf[l] = 0x80;
  const bitLenHi = Math.floor((l * 8) / 0x100000000);
  const bitLenLo = (l * 8) >>> 0;
  const dv = new DataView(buf.buffer);
  dv.setUint32(totalLen - 8, bitLenHi, false);
  dv.setUint32(totalLen - 4, bitLenLo, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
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
  return Array.from(H, (v) => v.toString(16).padStart(8, '0')).join('');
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

function clampReqStr(val: unknown, maxLen: number, fallback: string): string {
  const str = typeof val === 'string' ? val.trim() : '';
  const safe = str.length > 0 ? str : fallback;
  return safe.slice(0, maxLen);
}

function clampOptStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pickEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

function sanitizeAvatarForFirestore(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return '';
  // Avoid pushing giant base64 strings exceeding 2000 chars into Firestore docs
  if (trimmed.length > 2000) return undefined;
  return trimmed;
}

function sanitizeMonthlyChecks(
  raw: Record<string, (string | null)[]> | undefined
): Record<string, (string | null)[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, (string | null)[]> = {};
  const entries = Object.entries(raw).slice(0, 36);
  for (const [k, v] of entries) {
    if (!k || !Array.isArray(v)) continue;
    out[k.slice(0, 16)] = [
      typeof v[0] === 'string' ? v[0].slice(0, 32) : null,
      typeof v[1] === 'string' ? v[1].slice(0, 32) : null,
    ];
  }
  return out;
}

export async function checkFirebaseAdminAccess(user: User): Promise<boolean> {
  if (!user.emailVerified) return false;
  if (user.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (error) {
    logFirestoreError(error, OperationType.GET, `admins/${user.uid}`);
    return false;
  }
}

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

export function subscribeMyFirebaseAdminAccess(
  user: User,
  onChange: (isAdmin: boolean) => void
): Unsubscribe {
  if (!user.emailVerified) {
    onChange(false);
    return () => {};
  }
  if (user.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    onChange(true);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'admins', user.uid),
    (snap) => {
      onChange(snap.exists());
    },
    (error) => {
      logFirestoreError(error, OperationType.GET, `admins/${user.uid}`);
      onChange(false);
    }
  );
}

export function subscribeFirestoreAdmins(
  onUpdate: (items: FirestoreAdminRoleRecord[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'admins'), limit(100)),
    (snap) => {
      const items: FirestoreAdminRoleRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const role = d.role === 'administrator' ? 'administrator' : 'pengurus';
        items.push({
          uid: typeof d.uid === 'string' && d.uid.trim() ? d.uid.trim() : docSnap.id,
          email: typeof d.email === 'string' ? d.email : '',
          role,
          position: typeof d.position === 'string' ? d.position : 'Pengurus',
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        });
      });
      items.sort((a, b) => a.email.localeCompare(b.email));
      onUpdate(items);
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, 'admins');
      onError?.('Tidak dapat memuat daftar Admin Cloud. Pastikan Anda login dengan Google Admin.');
    }
  );
}

export async function listFirestoreUsersForAdmin(): Promise<FirestoreUserDirectoryEntry[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(200)));
    const items: FirestoreUserDirectoryEntry[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (typeof d.email !== 'string' || !d.email.trim()) return;
      items.push({
        uid: typeof d.uid === 'string' && d.uid.trim() ? d.uid.trim() : docSnap.id,
        displayName:
          typeof d.displayName === 'string' && d.displayName.trim()
            ? d.displayName.trim()
            : d.email.split('@')[0],
        email: d.email.trim().toLowerCase(),
        phone: typeof d.phone === 'string' ? d.phone : undefined,
        memberId: typeof d.memberId === 'string' ? d.memberId : undefined,
        avatarUrl: typeof d.avatarUrl === 'string' ? d.avatarUrl : undefined,
      });
    });
    items.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return items;
  } catch (error) {
    logFirestoreError(error, OperationType.LIST, 'users');
    throw error;
  }
}

export async function upsertFirestoreAdminRole(input: {
  uid: string;
  email: string;
  role: 'administrator' | 'pengurus';
  position: string;
}): Promise<void> {
  const uid = input.uid.trim();
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
    throw new Error('UID Firebase tidak valid (hanya huruf, angka, _ atau -).');
  }
  const email = input.email.trim().toLowerCase().slice(0, 160);
  if (email.length < 3 || !email.includes('@')) {
    throw new Error('Alamat email Google tidak valid.');
  }
  const role: 'administrator' | 'pengurus' =
    input.role === 'administrator' ? 'administrator' : 'pengurus';
  const position = clampReqStr(input.position, 120, role === 'administrator' ? 'Administrator' : 'Pengurus');

  const ref = doc(db, 'admins', uid);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        email,
        role,
        position,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid,
        email,
        role,
        position,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `admins/${uid}`);
    throw error;
  }
}

export async function deleteFirestoreAdminRole(uid: string): Promise<void> {
  const cleanUid = uid.trim();
  if (!cleanUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
    throw new Error('UID Firebase tidak valid.');
  }
  try {
    await deleteDoc(doc(db, 'admins', cleanUid));
  } catch (error) {
    logFirestoreError(error, OperationType.DELETE, `admins/${cleanUid}`);
    throw error;
  }
}

export async function ensureUserProfileDoc(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const ref = doc(db, 'users', user.uid);
  const displayName = clampReqStr(
    user.displayName || user.email.split('@')[0],
    120,
    'Anggota Majlis'
  );
  const email = clampReqStr(user.email.toLowerCase(), 160, user.email);
  const avatarUrl = sanitizeAvatarForFirestore(user.photoURL) ?? '';

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        avatarUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (existing?.displayName !== displayName || (avatarUrl && existing?.avatarUrl !== avatarUrl)) {
        await updateDoc(ref, {
          displayName,
          ...(avatarUrl ? { avatarUrl } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

// Track known remote document IDs and last-serialized payloads to prevent echo loops & redundant writes
export interface RemoteFirestoreCache {
  orgExists: boolean;
  arisanConfigExists: boolean;
  collectionIds: Record<string, Set<string>>;
  collectionHashes: Record<string, Map<string, string>>;
  hydratedCollections: Set<string>;
  orgHash: string;
  arisanConfigHash: string;
  maxServerUpdatedAtMs: number;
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
  };
}

function extractDocUpdatedAtMs(d: DocumentData | undefined): number {
  if (!d) return 0;
  const raw = d.updatedAt as
    | { toMillis?: () => number; toDate?: () => Date; seconds?: number }
    | string
    | undefined;
  if (!raw) return 0;
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof raw.toMillis === 'function') {
    const ms = raw.toMillis();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof raw.toDate === 'function') {
    const ms = raw.toDate().getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)) {
    return raw.seconds * 1000;
  }
  return 0;
}

function getIdSet(cache: RemoteFirestoreCache, col: string): Set<string> {
  if (!cache.collectionIds[col]) {
    cache.collectionIds[col] = new Set();
  }
  return cache.collectionIds[col];
}

function getHashMap(cache: RemoteFirestoreCache, col: string): Map<string, string> {
  if (!cache.collectionHashes[col]) {
    cache.collectionHashes[col] = new Map();
  }
  return cache.collectionHashes[col];
}

function stableHash(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) {
    if (k === 'createdAt' || k === 'updatedAt' || k === 'ownerUid' || k === 'updatedBy') continue;
    normalized[k] = obj[k];
  }
  return JSON.stringify(normalized);
}

// ---------------------------------------------------------------------------
// Document Converters (Firestore -> SismaState)
// ---------------------------------------------------------------------------
function fromActivityDoc(id: string, d: DocumentData): ActivityRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    memberName: clampReqStr(d.memberName, 120, 'Pengurus'),
    title: clampReqStr(d.title, 160, 'Kegiatan Majlis'),
    division: clampReqStr(d.division, 100, 'Pengurus Inti'),
    type: pickEnum(d.type, VALID_ACTIVITY_TYPES, 'Program Kerja'),
    date: clampReqStr(d.date, 32, '2026-01-01'),
    budget: clampNum(d.budget, 0, 100000000000, 0),
    status: pickEnum(d.status, VALID_ACTIVITY_STATUSES, 'Terjadwal'),
    notes: clampOptStr(d.notes, 1000),
  };
}

function fromMemberDoc(id: string, d: DocumentData): MemberRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    nia: clampReqStr(d.nia, 40, '-'),
    name: clampReqStr(d.name, 120, 'Anggota'),
    division: clampReqStr(d.division, 100, 'Pengurus Inti'),
    position: clampReqStr(d.position, 100, 'Anggota Majlis'),
    phone: clampOptStr(d.phone, 40),
    email: clampOptStr(d.email, 160),
    joinedAt: clampOptStr(d.joinedAt, 32),
    status: pickEnum(d.status, VALID_MEMBER_STATUSES, 'Aktif'),
    arrearsAmount: typeof d.arrearsAmount === 'number' ? d.arrearsAmount : 0,
    arrearsNote: typeof d.arrearsNote === 'string' ? d.arrearsNote : '',
  };
}

function fromAssetDoc(id: string, d: DocumentData): AssetRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    code: clampReqStr(d.code, 40, '-'),
    name: clampReqStr(d.name, 160, 'Aset Majlis'),
    category: pickEnum(d.category, VALID_ASSET_CATEGORIES, 'Inventaris'),
    division: clampReqStr(d.division, 100, 'Perlengkapan'),
    quantity: clampNum(d.quantity, 0, 1000000, 1),
    condition: pickEnum(d.condition, VALID_ASSET_CONDITIONS, 'Baik'),
    picName: clampReqStr(d.picName, 120, 'Pengurus'),
  };
}

function fromVisitorDoc(id: string, d: DocumentData): VisitorRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    visitorName: clampReqStr(d.visitorName, 120, 'Tamu'),
    origin: clampReqStr(d.origin, 160, '-'),
    purpose: clampReqStr(d.purpose, 300, '-'),
    hostName: clampReqStr(d.hostName, 120, 'Pengurus'),
    visitDate: clampReqStr(d.visitDate, 32, '2026-01-01'),
    checkInTime: clampReqStr(d.checkInTime, 16, '19:30'),
    category: pickEnum(d.category, VALID_VISITOR_CATEGORIES, 'Tamu Eksternal'),
  };
}

function fromArisanParticipantDoc(id: string, d: DocumentData): ArisanParticipant {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    memberName: clampReqStr(d.memberName, 120, 'Anggota'),
    division: clampReqStr(d.division, 100, 'Pengurus Inti'),
    ...(typeof d.role === 'string' ? { role: d.role } : {}),
    ...(typeof d.memberNumber === 'string' ? { memberNumber: d.memberNumber } : {}),
    ...(typeof d.phone === 'string' ? { phone: d.phone } : {}),
    paid: Boolean(d.paid),
    ...(d.paymentMethod === 'Tunai' || d.paymentMethod === 'QRIS' || d.paymentMethod === 'Transfer'
      ? { paymentMethod: d.paymentMethod }
      : {}),
    ...(typeof d.paidDate === 'string' ? { paidDate: d.paidDate } : {}),
    ...(d.monthlyChecks && typeof d.monthlyChecks === 'object'
      ? { monthlyChecks: d.monthlyChecks as Record<string, (string | null)[]> }
      : {}),
  };
}

function fromArisanExpenseDoc(id: string, d: DocumentData): ArisanExpense {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    ...(d.type === 'income' || d.type === 'expense' ? { type: d.type } : {}),
    title: clampReqStr(d.title, 160, 'Transaksi Kas'),
    category: clampReqStr(d.category, 80, 'Lain-lain'),
    amount: clampNum(d.amount, 0, 100000000000, 0),
    date: clampReqStr(d.date, 32, '2026-01-01'),
    picName: clampReqStr(d.picName, 120, 'Bendahara'),
    ...(typeof d.notes === 'string' ? { notes: d.notes } : {}),
  };
}

function fromSekretarisDoc(id: string, d: DocumentData): SekretarisRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    docNumber: clampReqStr(d.docNumber, 80, '-'),
    title: clampReqStr(d.title, 200, 'Dokumen Majlis'),
    category: pickEnum(d.category, VALID_SEKRETARIS_CATEGORIES, 'Surat Keluar'),
    date: clampReqStr(d.date, 32, '2026-01-01'),
    senderOrRecipient: clampReqStr(d.senderOrRecipient, 160, '-'),
    picName: clampReqStr(d.picName, 120, 'Sekretaris'),
    status: pickEnum(d.status, VALID_SEKRETARIS_STATUSES, 'Draft'),
    summary: clampOptStr(d.summary, 2000),
    ...(typeof d.attachmentNote === 'string' ? { attachmentNote: d.attachmentNote } : {}),
  };
}

function fromBendaharaUtamaDoc(id: string, d: DocumentData): BendaharaUtamaRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    txNumber: clampReqStr(d.txNumber, 64, '-'),
    title: clampReqStr(d.title, 200, 'Transaksi'),
    type: d.type === 'Pengeluaran' ? 'Pengeluaran' : 'Pemasukan',
    category: clampReqStr(d.category, 80, 'Lain-lain') as BendaharaUtamaCategory,
    amount: clampNum(d.amount, 0, 100000000000, 0),
    date: clampReqStr(d.date, 32, '2026-01-01'),
    ...(typeof d.sourceOrRecipient === 'string' ? { sourceOrRecipient: d.sourceOrRecipient } : {}),
    ...(d.paymentMethod === 'Tunai' || d.paymentMethod === 'Transfer Bank' || d.paymentMethod === 'QRIS'
      ? { paymentMethod: d.paymentMethod }
      : {}),
    picName: clampReqStr(d.picName, 120, 'Bendahara'),
    ...(typeof d.notes === 'string' ? { notes: d.notes } : {}),
  };
}

function fromBendaharaKegiatanDoc(id: string, d: DocumentData): BendaharaKegiatanRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    txNumber: clampReqStr(d.txNumber, 64, '-'),
    activityTitle: clampReqStr(d.activityTitle, 200, 'Kegiatan Majlis'),
    title: clampReqStr(d.title, 200, 'Pos Anggaran'),
    type: d.type === 'Pengeluaran' ? 'Pengeluaran' : 'Pemasukan',
    category: clampReqStr(d.category, 80, 'Lain-lain') as BendaharaKegiatanCategory,
    amount: clampNum(d.amount, 0, 100000000000, 0),
    date: clampReqStr(d.date, 32, '2026-01-01'),
    picName: clampReqStr(d.picName, 120, 'Bendahara'),
    status: pickEnum(d.status, VALID_BENDAHARA_KEGIATAN_STATUSES, 'Rencana / RAB'),
    ...(typeof d.notes === 'string' ? { notes: d.notes } : {}),
  };
}

function fromPaymentSubmissionDoc(id: string, d: DocumentData): PaymentSubmission {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    ...(typeof d.memberId === 'string' ? { memberId: d.memberId } : {}),
    memberName: clampReqStr(d.memberName, 120, 'Anggota'),
    ...(typeof d.memberEmail === 'string' ? { memberEmail: d.memberEmail } : {}),
    amount: clampNum(d.amount, 1, 1000000000, 1),
    ...(typeof d.note === 'string' ? { note: d.note } : {}),
    status: pickEnum(d.status, VALID_PAYMENT_STATUSES, 'Menunggu'),
    submittedAt: clampReqStr(d.submittedAt, 64, new Date().toISOString()),
    ...(typeof d.reviewedAt === 'string' ? { reviewedAt: d.reviewedAt } : {}),
    ...(typeof d.reviewedBy === 'string' ? { reviewedBy: d.reviewedBy } : {}),
    ...(typeof d.previousArrears === 'number' ? { previousArrears: d.previousArrears } : {}),
    ...(typeof d.remainingArrears === 'number' ? { remainingArrears: d.remainingArrears } : {}),
  };
}

function fromSupportTicketDoc(id: string, d: DocumentData): SupportTicket {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    reporterEmail: clampOptStr(d.reporterEmail, 160),
    reporterName: clampReqStr(d.reporterName, 120, 'Anggota'),
    topic: clampReqStr(d.topic, 80, 'Lainnya'),
    title: clampReqStr(d.title, 200, 'Laporan'),
    description: clampReqStr(d.description, 2000, '-'),
    createdAt: clampReqStr(d.createdDate, 32, '2026-01-01'),
    status: pickEnum(d.status, VALID_TICKET_STATUSES, 'Menunggu Tanggapan'),
    ...(typeof d.adminReply === 'string' ? { adminReply: d.adminReply } : {}),
    ...(typeof d.repliedBy === 'string' ? { repliedBy: d.repliedBy } : {}),
    ...(typeof d.repliedAt === 'string' ? { repliedAt: d.repliedAt } : {}),
  };
}

function fromPasswordResetDoc(id: string, d: DocumentData): PasswordResetRequest {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    ...(typeof d.memberId === 'string' ? { memberId: d.memberId } : {}),
    memberName: clampReqStr(d.memberName, 120, 'Anggota'),
    memberEmail: clampReqStr(d.memberEmail, 160, 'anggota@hijratulfata.org'),
    ...(typeof d.division === 'string' ? { division: d.division } : {}),
    ...(typeof d.note === 'string' ? { note: d.note } : {}),
    status: pickEnum(d.status, VALID_RESET_STATUSES, 'Menunggu'),
    requestedAt: clampReqStr(d.requestedAt, 64, new Date().toISOString()),
    ...(typeof d.reviewedAt === 'string' ? { reviewedAt: d.reviewedAt } : {}),
    ...(typeof d.reviewedBy === 'string' ? { reviewedBy: d.reviewedBy } : {}),
    ...(typeof d.completedAt === 'string' ? { completedAt: d.completedAt } : {}),
  };
}

function fromAuditLogDoc(id: string, d: DocumentData): AuditLogRecord {
  return {
    id: id || (typeof d.id === 'string' && d.id ? d.id : id),
    action: pickEnum(d.action, VALID_AUDIT_ACTIONS, 'UPDATE'),
    module: clampReqStr(d.module, 60, 'Sistem') as AuditModuleType,
    summary: clampReqStr(d.summary, 400, 'Aktivitas tercatat'),
    ...(typeof d.targetId === 'string' && d.targetId ? { targetId: d.targetId } : {}),
    ...(typeof d.targetName === 'string' && d.targetName ? { targetName: d.targetName } : {}),
    actorName: clampReqStr(d.actorName, 120, 'Pengurus'),
    actorRole: clampReqStr(d.actorRole, 120, 'Administrator'),
    ...(typeof d.actorEmail === 'string' && d.actorEmail ? { actorEmail: d.actorEmail } : {}),
    timestamp: clampReqStr(d.timestamp, 64, new Date().toISOString()),
  };
}

// ---------------------------------------------------------------------------
// Document Serializers (SismaState -> Firestore Create / Update Payloads)
// ---------------------------------------------------------------------------
function toActivityMutable(item: ActivityRecord): Record<string, unknown> {
  return {
    memberName: clampReqStr(item.memberName, 120, 'Pengurus'),
    title: clampReqStr(item.title, 160, 'Kegiatan Majlis'),
    division: clampReqStr(item.division, 100, 'Pengurus Inti'),
    type: pickEnum(item.type, VALID_ACTIVITY_TYPES, 'Program Kerja'),
    date: clampReqStr(item.date, 32, '2026-01-01'),
    budget: clampNum(item.budget, 0, 100000000000, 0),
    status: pickEnum(item.status, VALID_ACTIVITY_STATUSES, 'Terjadwal'),
    notes: clampOptStr(item.notes, 1000),
  };
}

function toMemberMutable(item: MemberRecord): Record<string, unknown> {
  return {
    nia: clampReqStr(item.nia, 40, '-'),
    name: clampReqStr(item.name, 120, 'Anggota'),
    division: clampReqStr(item.division, 100, 'Pengurus Inti'),
    position: clampReqStr(item.position, 100, 'Anggota Majlis'),
    phone: clampOptStr(item.phone, 40),
    email: clampOptStr(item.email, 160).toLowerCase(),
    joinedAt: clampOptStr(item.joinedAt, 32),
    status: pickEnum(item.status, VALID_MEMBER_STATUSES, 'Aktif'),
    arrearsAmount: clampNum(item.arrearsAmount ?? 0, 0, 100000000000, 0),
    arrearsNote: clampOptStr(item.arrearsNote, 300),
  };
}

function toAssetMutable(item: AssetRecord): Record<string, unknown> {
  return {
    code: clampReqStr(item.code, 40, '-'),
    name: clampReqStr(item.name, 160, 'Aset Majlis'),
    category: pickEnum(item.category, VALID_ASSET_CATEGORIES, 'Inventaris'),
    division: clampReqStr(item.division, 100, 'Perlengkapan'),
    quantity: clampNum(item.quantity, 0, 1000000, 1),
    condition: pickEnum(item.condition, VALID_ASSET_CONDITIONS, 'Baik'),
    picName: clampReqStr(item.picName, 120, 'Pengurus'),
  };
}

function toVisitorMutable(item: VisitorRecord): Record<string, unknown> {
  return {
    visitorName: clampReqStr(item.visitorName, 120, 'Tamu'),
    origin: clampReqStr(item.origin, 160, '-'),
    purpose: clampReqStr(item.purpose, 300, '-'),
    hostName: clampReqStr(item.hostName, 120, 'Pengurus'),
    visitDate: clampReqStr(item.visitDate, 32, '2026-01-01'),
    checkInTime: clampReqStr(item.checkInTime, 16, '19:30'),
    category: pickEnum(item.category, VALID_VISITOR_CATEGORIES, 'Tamu Eksternal'),
  };
}

function toArisanParticipantMutable(
  item: ArisanParticipant,
  memberEmail?: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    memberName: clampReqStr(item.memberName, 120, 'Anggota'),
    division: clampReqStr(item.division, 100, 'Pengurus Inti'),
    paid: Boolean(item.paid),
  };
  if (item.role) payload.role = clampOptStr(item.role, 100);
  if (item.memberNumber) payload.memberNumber = clampOptStr(item.memberNumber, 40);
  if (item.phone) payload.phone = clampOptStr(item.phone, 40);
  if (memberEmail) payload.memberEmail = clampOptStr(memberEmail.toLowerCase(), 160);
  if (
    item.paymentMethod === 'Tunai' ||
    item.paymentMethod === 'QRIS' ||
    item.paymentMethod === 'Transfer'
  ) {
    payload.paymentMethod = item.paymentMethod;
  }
  if (item.paidDate) payload.paidDate = clampOptStr(item.paidDate, 32);
  const checks = sanitizeMonthlyChecks(item.monthlyChecks);
  if (checks) payload.monthlyChecks = checks;
  return payload;
}

function toArisanExpenseMutable(item: ArisanExpense): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    title: clampReqStr(item.title, 160, 'Transaksi Kas'),
    category: clampReqStr(item.category, 80, 'Lain-lain'),
    amount: clampNum(item.amount, 0, 100000000000, 0),
    date: clampReqStr(item.date, 32, '2026-01-01'),
    picName: clampReqStr(item.picName, 120, 'Bendahara'),
  };
  if (item.type === 'income' || item.type === 'expense') payload.type = item.type;
  if (item.notes) payload.notes = clampOptStr(item.notes, 500);
  return payload;
}

function toSekretarisMutable(item: SekretarisRecord): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    docNumber: clampReqStr(item.docNumber, 80, '-'),
    title: clampReqStr(item.title, 200, 'Dokumen Majlis'),
    category: pickEnum(item.category, VALID_SEKRETARIS_CATEGORIES, 'Surat Keluar'),
    date: clampReqStr(item.date, 32, '2026-01-01'),
    senderOrRecipient: clampReqStr(item.senderOrRecipient, 160, '-'),
    picName: clampReqStr(item.picName, 120, 'Sekretaris'),
    status: pickEnum(item.status, VALID_SEKRETARIS_STATUSES, 'Draft'),
    summary: clampOptStr(item.summary, 2000),
  };
  if (item.attachmentNote) payload.attachmentNote = clampOptStr(item.attachmentNote, 500);
  return payload;
}

function toBendaharaUtamaMutable(item: BendaharaUtamaRecord): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    txNumber: clampReqStr(item.txNumber, 64, '-'),
    title: clampReqStr(item.title, 200, 'Transaksi'),
    type: item.type === 'Pengeluaran' ? 'Pengeluaran' : 'Pemasukan',
    category: clampReqStr(item.category, 80, 'Lain-lain'),
    amount: clampNum(item.amount, 0, 100000000000, 0),
    date: clampReqStr(item.date, 32, '2026-01-01'),
    picName: clampReqStr(item.picName, 120, 'Bendahara'),
  };
  if (item.sourceOrRecipient) {
    payload.sourceOrRecipient = clampOptStr(item.sourceOrRecipient, 160);
  }
  if (
    item.paymentMethod === 'Tunai' ||
    item.paymentMethod === 'Transfer Bank' ||
    item.paymentMethod === 'QRIS'
  ) {
    payload.paymentMethod = item.paymentMethod;
  }
  if (item.notes) payload.notes = clampOptStr(item.notes, 500);
  return payload;
}

function toBendaharaKegiatanMutable(item: BendaharaKegiatanRecord): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    txNumber: clampReqStr(item.txNumber, 64, '-'),
    activityTitle: clampReqStr(item.activityTitle, 200, 'Kegiatan Majlis'),
    title: clampReqStr(item.title, 200, 'Pos Anggaran'),
    type: item.type === 'Pengeluaran' ? 'Pengeluaran' : 'Pemasukan',
    category: clampReqStr(item.category, 80, 'Lain-lain'),
    amount: clampNum(item.amount, 0, 100000000000, 0),
    date: clampReqStr(item.date, 32, '2026-01-01'),
    picName: clampReqStr(item.picName, 120, 'Bendahara'),
    status: pickEnum(item.status, VALID_BENDAHARA_KEGIATAN_STATUSES, 'Rencana / RAB'),
  };
  if (item.notes) payload.notes = clampOptStr(item.notes, 500);
  return payload;
}

function toPaymentSubmissionCreate(
  item: PaymentSubmission,
  docId: string,
  ownerUid: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: docId,
    memberName: clampReqStr(item.memberName, 120, 'Anggota'),
    amount: clampNum(item.amount, 1, 1000000000, 1),
    status: 'Menunggu',
    submittedAt: clampReqStr(item.submittedAt, 64, new Date().toISOString()),
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (item.memberId) payload.memberId = clampOptStr(item.memberId, 64);
  if (item.memberEmail) payload.memberEmail = clampOptStr(item.memberEmail.toLowerCase(), 160);
  if (item.note) payload.note = clampOptStr(item.note, 500);
  return payload;
}

function toPaymentSubmissionAdminUpdate(item: PaymentSubmission): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    status: pickEnum(item.status, VALID_PAYMENT_STATUSES, 'Menunggu'),
    updatedAt: serverTimestamp(),
  };
  if (item.reviewedAt) payload.reviewedAt = clampOptStr(item.reviewedAt, 64);
  if (item.reviewedBy) payload.reviewedBy = clampOptStr(item.reviewedBy, 120);
  if (typeof item.previousArrears === 'number') payload.previousArrears = item.previousArrears;
  if (typeof item.remainingArrears === 'number') payload.remainingArrears = item.remainingArrears;
  if (item.note !== undefined) payload.note = clampOptStr(item.note, 500);
  return payload;
}

function toSupportTicketCreate(
  item: SupportTicket,
  docId: string,
  ownerUid: string
): Record<string, unknown> {
  return {
    id: docId,
    reporterEmail: clampOptStr(item.reporterEmail, 160),
    reporterName: clampReqStr(item.reporterName, 120, 'Anggota'),
    topic: clampReqStr(item.topic, 80, 'Lainnya'),
    title: clampReqStr(item.title, 200, 'Laporan'),
    description: clampReqStr(item.description, 2000, '-'),
    createdDate: clampReqStr(item.createdAt, 32, '2026-01-01'),
    status: 'Menunggu Tanggapan',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function toSupportTicketAdminUpdate(item: SupportTicket): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    status: pickEnum(item.status, VALID_TICKET_STATUSES, 'Menunggu Tanggapan'),
    updatedAt: serverTimestamp(),
  };
  if (item.adminReply !== undefined) payload.adminReply = clampOptStr(item.adminReply, 2000);
  if (item.repliedBy !== undefined) payload.repliedBy = clampOptStr(item.repliedBy, 120);
  if (item.repliedAt !== undefined) payload.repliedAt = clampOptStr(item.repliedAt, 64);
  return payload;
}

function toPasswordResetCreate(
  item: PasswordResetRequest,
  docId: string,
  ownerUid: string
): Record<string, unknown> {
  const rawEmail = item.memberEmail.trim().toLowerCase();
  const safeEmail = rawEmail.length >= 3 ? rawEmail.slice(0, 160) : 'anggota@hijratulfata.org';
  const payload: Record<string, unknown> = {
    id: docId,
    memberName: clampReqStr(item.memberName, 120, 'Anggota'),
    memberEmail: safeEmail,
    status: 'Menunggu',
    requestedAt: clampReqStr(item.requestedAt, 64, new Date().toISOString()),
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (item.memberId && item.memberId.trim()) payload.memberId = clampOptStr(item.memberId, 64);
  if (item.division && item.division.trim()) payload.division = clampOptStr(item.division, 100);
  if (item.note && item.note.trim()) payload.note = clampOptStr(item.note, 500);
  return payload;
}

export async function createPasswordResetRequestInFirestore(
  item: PasswordResetRequest,
  user: User | null,
  cache?: RemoteFirestoreCache
): Promise<boolean> {
  const docId = sanitizeFirestoreId(item.id, 'RST');
  const ownerUid = user && user.emailVerified ? user.uid : 'public_reset';
  const payload = toPasswordResetCreate(item, docId, ownerUid);
  try {
    await setDoc(doc(db, 'password_resets', docId), payload);
    if (cache) {
      getIdSet(cache, 'password_resets').add(docId);
      getHashMap(cache, 'password_resets').set(
        docId,
        stableHash({
          memberEmail: payload.memberEmail,
          status: 'Menunggu',
          reviewedAt: '',
          reviewedBy: '',
          completedAt: '',
        })
      );
    }
    return true;
  } catch (error) {
    logFirestoreError(error, OperationType.CREATE, `password_resets/${docId}`);
    return false;
  }
}

function toPasswordResetAdminUpdate(item: PasswordResetRequest): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    status: pickEnum(item.status, VALID_RESET_STATUSES, 'Menunggu'),
    updatedAt: serverTimestamp(),
  };
  if (item.reviewedAt) payload.reviewedAt = clampOptStr(item.reviewedAt, 64);
  if (item.reviewedBy) payload.reviewedBy = clampOptStr(item.reviewedBy, 120);
  if (item.completedAt) payload.completedAt = clampOptStr(item.completedAt, 64);
  return payload;
}

function toAuditLogCreate(
  item: AuditLogRecord,
  docId: string,
  ownerUid: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: docId,
    action: pickEnum(item.action, VALID_AUDIT_ACTIONS, 'UPDATE'),
    module: clampReqStr(item.module, 60, 'Sistem'),
    summary: clampReqStr(item.summary, 400, 'Aktivitas tercatat'),
    actorName: clampReqStr(item.actorName, 120, 'Pengurus'),
    actorRole: clampReqStr(item.actorRole, 120, 'Administrator'),
    timestamp: clampReqStr(item.timestamp, 64, new Date().toISOString()),
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (item.targetId?.trim()) payload.targetId = clampOptStr(item.targetId, 64);
  if (item.targetName?.trim()) payload.targetName = clampOptStr(item.targetName, 160);
  if (item.actorEmail?.trim()) payload.actorEmail = clampOptStr(item.actorEmail.toLowerCase(), 160);
  return payload;
}

// ---------------------------------------------------------------------------
// Public Non-PII Organization Metadata Listener (usable even before login)
// ---------------------------------------------------------------------------
export function subscribeOrganizationMeta(
  onOrg: (org: FirestoreOrgMeta) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'organization', 'main'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onOrg({
        organizationName: clampReqStr(d.organizationName, 160, 'Majlis Hijratulfata'),
        period: clampReqStr(d.period, 60, '2025 - 2027'),
        adminName: clampReqStr(d.adminName, 120, 'Administrator'),
        adminRole: clampReqStr(d.adminRole, 120, 'Administrator'),
        ...(typeof d.adminAvatarUrl === 'string' ? { adminAvatarUrl: d.adminAvatarUrl } : {}),
        ...(typeof d.letterLogoDataUrl === 'string'
          ? { letterLogoDataUrl: d.letterLogoDataUrl }
          : {}),
      });
    },
    (error) => {
      logFirestoreError(error, OperationType.GET, 'organization/main');
    }
  );
}

// ---------------------------------------------------------------------------
// Authenticated Realtime Subscriptions (Role-Scoped & Quota-Bounded)
// ---------------------------------------------------------------------------
export function subscribeSismaFirestore(options: {
  user: User;
  isAdmin: boolean;
  cache: RemoteFirestoreCache;
  onPatch: (patch: FirestoreSismaPatch) => void;
  onInitialOrgCheck?: (orgExists: boolean) => void;
}): Unsubscribe {
  const { user, isAdmin, cache, onPatch, onInitialOrgCheck } = options;
  const unsubs: Unsubscribe[] = [];
  const userEmail = user.email?.trim().toLowerCase() || '';
  let orgChecked = false;
  // Buffer empty collection emissions that arrive before organization/main resolves,
  // so deleting all records in a collection (e.g. arisan_expenses, bendahara_utama)
  // always overwrites stale local/default seed records once orgExists is confirmed.
  const pendingEmptyEmits = new Map<string, () => void>();

  // 1. Organization metadata
  unsubs.push(
    onSnapshot(
      doc(db, 'organization', 'main'),
      (snap) => {
        cache.orgExists = snap.exists();
        if (!orgChecked) {
          orgChecked = true;
          onInitialOrgCheck?.(snap.exists());
        }
        if (!snap.exists()) return;
        const d = snap.data();
        const orgTs = extractDocUpdatedAtMs(d);
        if (orgTs > cache.maxServerUpdatedAtMs) {
          cache.maxServerUpdatedAtMs = orgTs;
        }
        const org: FirestoreOrgMeta = {
          organizationName: clampReqStr(d.organizationName, 160, 'Majlis Hijratulfata'),
          period: clampReqStr(d.period, 60, '2025 - 2027'),
          adminName: clampReqStr(d.adminName, 120, 'Administrator'),
          adminRole: clampReqStr(d.adminRole, 120, 'Administrator'),
          ...(typeof d.adminAvatarUrl === 'string' ? { adminAvatarUrl: d.adminAvatarUrl } : {}),
          ...(typeof d.letterLogoDataUrl === 'string'
            ? { letterLogoDataUrl: d.letterLogoDataUrl }
            : {}),
        };
        cache.orgHash = stableHash(org as unknown as Record<string, unknown>);
        onPatch({ organization: org });
        if (pendingEmptyEmits.size > 0) {
          const toFlush = Array.from(pendingEmptyEmits.values());
          pendingEmptyEmits.clear();
          for (const fn of toFlush) {
            fn();
          }
        }
      },
      (error) => logFirestoreError(error, OperationType.GET, 'organization/main')
    )
  );

  // 2. Arisan config
  unsubs.push(
    onSnapshot(
      doc(db, 'arisan_config', 'main'),
      (snap) => {
        cache.arisanConfigExists = snap.exists();
        if (!snap.exists()) return;
        const d = snap.data();
        const cfgTs = extractDocUpdatedAtMs(d);
        if (cfgTs > cache.maxServerUpdatedAtMs) {
          cache.maxServerUpdatedAtMs = cfgTs;
        }
        const cfg: FirestoreArisanConfig = {
          currentRound: clampNum(d.currentRound, 1, 1000, 1),
          periodLabel: clampReqStr(d.periodLabel, 80, 'Januari 2027'),
          contributionAmount: clampNum(d.contributionAmount, 0, 100000000, 10000),
        };
        cache.arisanConfigHash = stableHash(cfg as unknown as Record<string, unknown>);
        onPatch({ arisanConfig: cfg });
      },
      (error) => logFirestoreError(error, OperationType.GET, 'arisan_config/main')
    )
  );

  // Helper to subscribe a collection cleanly
  const watchCol = <T extends { id: string }>(
    colName: string,
    qRef: Query<DocumentData>,
    mapper: (id: string, d: DocumentData) => T,
    toHashObj: (item: T) => Record<string, unknown>,
    emit: (items: T[]) => void
  ) => {
    unsubs.push(
      onSnapshot(
        qRef,
        (snapshot) => {
          const ids = getIdSet(cache, colName);
          const hashes = getHashMap(cache, colName);
          ids.clear();
          hashes.clear();
          const list: T[] = [];
          snapshot.forEach((docSnap) => {
            const rawData = docSnap.data();
            const docTs = extractDocUpdatedAtMs(rawData);
            if (docTs > cache.maxServerUpdatedAtMs) {
              cache.maxServerUpdatedAtMs = docTs;
            }
            const item = mapper(docSnap.id, rawData);
            const docId = docSnap.id;
            ids.add(docId);
            hashes.set(docId, stableHash(toHashObj(item)));
            list.push(item);
          });
          // Apply non-empty remote collection immediately OR empty collection once orgExists is true.
          // If empty snapshot arrives before organization/main finishes loading, buffer it to replay
          // immediately when organization/main confirms the database is initialized.
          if (list.length > 0 || cache.orgExists) {
            cache.hydratedCollections.add(colName);
            pendingEmptyEmits.delete(colName);
            emit(list);
          } else {
            pendingEmptyEmits.set(colName, () => {
              cache.hydratedCollections.add(colName);
              emit([]);
            });
          }
        },
        (error) => logFirestoreError(error, OperationType.LIST, colName)
      )
    );
  };

  // 3. Activities (All verified users)
  watchCol(
    'activities',
    isAdmin
      ? query(collection(db, 'activities'), limit(1000))
      : query(
          collection(db, 'activities'),
          where('status', 'in', VALID_ACTIVITY_STATUSES),
          limit(1000)
        ),
    fromActivityDoc,
    toActivityMutable,
    (activities) => onPatch({ activities })
  );

  // 4. Assets (All verified users)
  watchCol(
    'assets',
    isAdmin
      ? query(collection(db, 'assets'), limit(1000))
      : query(
          collection(db, 'assets'),
          where('condition', 'in', VALID_ASSET_CONDITIONS),
          limit(1000)
        ),
    fromAssetDoc,
    toAssetMutable,
    (assets) => onPatch({ assets })
  );

  // 5. Members (Admin: all; Member: own email only)
  if (isAdmin || userEmail) {
    watchCol(
      'members',
      isAdmin
        ? query(collection(db, 'members'), limit(2000))
        : query(collection(db, 'members'), where('email', '==', userEmail), limit(100)),
      fromMemberDoc,
      toMemberMutable,
      (members) => {
        if (isAdmin || members.length > 0) {
          onPatch({ members });
        }
      }
    );
  }

  // 6. Arisan participants (Admin: all; Member: own email only)
  if (isAdmin || userEmail) {
    watchCol(
      'arisan_participants',
      isAdmin
        ? query(collection(db, 'arisan_participants'), limit(2000))
        : query(
            collection(db, 'arisan_participants'),
            where('memberEmail', '==', userEmail),
            limit(100)
          ),
      fromArisanParticipantDoc,
      (item) => toArisanParticipantMutable(item),
      (arisanParticipants) => {
        if (isAdmin || arisanParticipants.length > 0) {
          onPatch({ arisanParticipants });
        }
      }
    );
  }

  // 7. Visitors (Admin: all; Member: own ownerUid only)
  watchCol(
    'visitors',
    isAdmin
      ? query(collection(db, 'visitors'), limit(1000))
      : query(collection(db, 'visitors'), where('ownerUid', '==', user.uid), limit(300)),
    fromVisitorDoc,
    toVisitorMutable,
    (visitors) => {
      if (isAdmin || visitors.length > 0) onPatch({ visitors });
    }
  );

  // 8. Payment submissions
  watchCol(
    'payment_submissions',
    isAdmin
      ? query(collection(db, 'payment_submissions'), limit(1000))
      : query(
          collection(db, 'payment_submissions'),
          where('ownerUid', '==', user.uid),
          limit(300)
        ),
    fromPaymentSubmissionDoc,
    (item) => ({
      memberName: item.memberName,
      amount: item.amount,
      status: item.status,
      note: item.note ?? '',
      reviewedAt: item.reviewedAt ?? '',
      reviewedBy: item.reviewedBy ?? '',
    }),
    (paymentSubmissions) => onPatch({ paymentSubmissions })
  );

  // 9. Support tickets
  watchCol(
    'support_tickets',
    isAdmin
      ? query(collection(db, 'support_tickets'), limit(1000))
      : query(
          collection(db, 'support_tickets'),
          where('ownerUid', '==', user.uid),
          limit(300)
        ),
    fromSupportTicketDoc,
    (item) => ({
      title: item.title,
      description: item.description,
      status: item.status,
      adminReply: item.adminReply ?? '',
      repliedBy: item.repliedBy ?? '',
      repliedAt: item.repliedAt ?? '',
    }),
    (supportTickets) => onPatch({ supportTickets })
  );

  // 10. Password resets
  watchCol(
    'password_resets',
    isAdmin
      ? query(collection(db, 'password_resets'), limit(1000))
      : query(
          collection(db, 'password_resets'),
          where('ownerUid', '==', user.uid),
          limit(300)
        ),
    fromPasswordResetDoc,
    (item) => ({
      memberEmail: item.memberEmail,
      status: item.status,
      reviewedAt: item.reviewedAt ?? '',
      reviewedBy: item.reviewedBy ?? '',
      completedAt: item.completedAt ?? '',
    }),
    (passwordResetRequests) => onPatch({ passwordResetRequests })
  );

  // 11-14. Admin-only sensitive collections
  if (isAdmin) {
    watchCol(
      'arisan_expenses',
      query(collection(db, 'arisan_expenses'), limit(2000)),
      fromArisanExpenseDoc,
      toArisanExpenseMutable,
      (arisanExpenses) => onPatch({ arisanExpenses })
    );

    watchCol(
      'sekretaris_docs',
      query(collection(db, 'sekretaris_docs'), limit(2000)),
      fromSekretarisDoc,
      toSekretarisMutable,
      (sekretarisDocs) => onPatch({ sekretarisDocs })
    );

    watchCol(
      'bendahara_utama',
      query(collection(db, 'bendahara_utama'), limit(2000)),
      fromBendaharaUtamaDoc,
      toBendaharaUtamaMutable,
      (bendaharaUtamaRecords) => onPatch({ bendaharaUtamaRecords })
    );

    watchCol(
      'bendahara_kegiatan',
      query(collection(db, 'bendahara_kegiatan'), limit(2000)),
      fromBendaharaKegiatanDoc,
      toBendaharaKegiatanMutable,
      (bendaharaKegiatanRecords) => onPatch({ bendaharaKegiatanRecords })
    );

    watchCol(
      'audit_logs',
      query(collection(db, 'audit_logs'), limit(1000)),
      fromAuditLogDoc,
      (item) => ({
        action: item.action,
        module: item.module,
        summary: item.summary,
        timestamp: item.timestamp,
      }),
      (auditLogs) => {
        const sorted = [...auditLogs].sort(
          (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
        );
        onPatch({ auditLogs: sorted });
      }
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'registered_accounts'), limit(2000)),
        (snapshot) => {
          const accounts: RegisteredAccountRecord[] = [];
          for (const d of snapshot.docs) {
            const data = d.data();
            const email =
              typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
            if (!email || !email.includes('@')) continue;
            const rawUpdatedAt = data.updatedAt as
              | { toDate?: () => Date; seconds?: number }
              | string
              | undefined;
            const updatedAt =
              typeof rawUpdatedAt === 'string'
                ? rawUpdatedAt
                : rawUpdatedAt && typeof rawUpdatedAt.toDate === 'function'
                  ? rawUpdatedAt.toDate().toISOString()
                  : rawUpdatedAt && typeof rawUpdatedAt.seconds === 'number'
                    ? new Date(rawUpdatedAt.seconds * 1000).toISOString()
                    : undefined;
            accounts.push({
              id: d.id,
              emailHash: typeof data.emailHash === 'string' ? data.emailHash : d.id,
              email,
              memberName:
                typeof data.memberName === 'string' ? data.memberName.trim() : '',
              ...(typeof data.memberId === 'string' && data.memberId.trim()
                ? { memberId: data.memberId.trim() }
                : {}),
              ...(typeof data.phone === 'string' && data.phone.trim()
                ? { phone: data.phone.trim() }
                : {}),
              ...(typeof data.position === 'string' && data.position.trim()
                ? { position: data.position.trim() }
                : {}),
              ...(typeof data.division === 'string' && data.division.trim()
                ? { division: data.division.trim() }
                : {}),
              registeredBy: data.registeredBy === 'admin' ? 'admin' : 'self_register',
              ...(updatedAt ? { updatedAt } : {}),
            });
          }
          onPatch({ registeredAccounts: accounts });
        },
        (error) => {
          logFirestoreError(error, OperationType.LIST, 'registered_accounts');
        }
      )
    );
  }

  return () => {
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // ignore unsubscribe errors
      }
    }
  };
}

// ---------------------------------------------------------------------------
// Chunked Batch Helper (Max 400 operations per Firestore batch)
// ---------------------------------------------------------------------------
interface FirestoreWriteOp {
  type: 'set' | 'update' | 'delete';
  path: [string, string];
  data?: Record<string, unknown>;
  onSuccess?: () => void;
}

async function commitOperationsInBatches(
  ops: FirestoreWriteOp[]
): Promise<{ ok: boolean; failedCount: number; failedPaths: string[] }> {
  if (ops.length === 0) return { ok: true, failedCount: 0, failedPaths: [] };
  const CHUNK_SIZE = 400;
  let failedCount = 0;
  const failedPaths: string[] = [];
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, op.path[0], op.path[1]);
      if (op.type === 'set' && op.data) {
        batch.set(ref, op.data);
      } else if (op.type === 'update' && op.data) {
        batch.update(ref, op.data);
      } else if (op.type === 'delete') {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
      for (const op of chunk) {
        op.onSuccess?.();
      }
    } catch (error) {
      // Fall back to individual writes so one invalid doc never blocks the rest
      for (const op of chunk) {
        const ref = doc(db, op.path[0], op.path[1]);
        try {
          if (op.type === 'set' && op.data) {
            await setDoc(ref, op.data);
          } else if (op.type === 'update' && op.data) {
            await updateDoc(ref, op.data);
          } else if (op.type === 'delete') {
            await deleteDoc(ref);
          }
          op.onSuccess?.();
        } catch (singleErr) {
          failedCount += 1;
          failedPaths.push(`${op.path[0]}/${op.path[1]}`);
          logFirestoreError(
            singleErr,
            op.type === 'delete'
              ? OperationType.DELETE
              : op.type === 'set'
                ? OperationType.CREATE
                : OperationType.UPDATE,
            `${op.path[0]}/${op.path[1]}`
          );
        }
      }
      logFirestoreError(error, OperationType.WRITE, chunk[0]?.path.join('/') ?? null);
    }
  }
  return { ok: failedCount === 0, failedCount, failedPaths };
}

export async function deleteMemberFromFirestore(options: {
  memberId: string;
  arisanParticipantIds?: string[];
  user: User;
  isAdmin: boolean;
  cache: RemoteFirestoreCache;
}): Promise<boolean> {
  const { memberId, arisanParticipantIds = [], user, isAdmin, cache } = options;
  if (!user.emailVerified || !isAdmin || !memberId.trim()) return false;

  const memberDocIds = new Set<string>([sanitizeFirestoreId(memberId, 'AGT')]);
  const rawTrimmed = memberId.trim();
  if (rawTrimmed && !rawTrimmed.includes('/')) {
    memberDocIds.add(rawTrimmed);
  }

  const participantDocIds = new Set<string>();
  for (const pid of arisanParticipantIds) {
    const trimmed = pid.trim();
    if (!trimmed) continue;
    participantDocIds.add(sanitizeFirestoreId(trimmed, 'ARS'));
    if (!trimmed.includes('/')) participantDocIds.add(trimmed);
  }
  participantDocIds.add(sanitizeFirestoreId(`ARS-${memberId}`, 'ARS'));

  const ops: FirestoreWriteOp[] = [];
  const memberIdsCache = getIdSet(cache, 'members');
  const memberHashesCache = getHashMap(cache, 'members');
  for (const docId of memberDocIds) {
    ops.push({
      type: 'delete',
      path: ['members', docId],
      onSuccess: () => {
        memberIdsCache.delete(docId);
        memberHashesCache.delete(docId);
      },
    });
  }

  const arisanIdsCache = getIdSet(cache, 'arisan_participants');
  const arisanHashesCache = getHashMap(cache, 'arisan_participants');
  for (const pid of participantDocIds) {
    ops.push({
      type: 'delete',
      path: ['arisan_participants', pid],
      onSuccess: () => {
        arisanIdsCache.delete(pid);
        arisanHashesCache.delete(pid);
      },
    });
  }

  const result = await commitOperationsInBatches(ops);
  return result.ok;
}

// ---------------------------------------------------------------------------
// Targeted Diff Writer (Admin + Verified Member Scoped Writes)
// ---------------------------------------------------------------------------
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

function findEmailForParticipant(
  participant: ArisanParticipant,
  members: MemberRecord[]
): string | undefined {
  const nia = participant.memberNumber?.trim().toLowerCase();
  const nameKey = participant.memberName.trim().toLowerCase();
  const match =
    members.find((m) => `ARS-${m.id}` === participant.id) ||
    (nia ? members.find((m) => m.nia.trim().toLowerCase() === nia) : undefined) ||
    members.find((m) => m.name.trim().toLowerCase() === nameKey);
  return match?.email?.trim().toLowerCase() || undefined;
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
  const {
    state,
    changedSections,
    user,
    isAdmin,
    cache,
    allowDeletes = false,
    allowDeleteSections,
  } = options;
  if (!user.emailVerified || changedSections.length === 0) {
    return { ok: true, failedCount: 0, failedPaths: [] };
  }

  const shouldDeleteSection = (section: SismaSyncSection): boolean =>
    allowDeletes || Boolean(allowDeleteSections?.has(section));

  const ops: FirestoreWriteOp[] = [];

  const diffAdminCollection = <T extends { id: string }>(
    colName: string,
    items: T[],
    prefix: string,
    toMutable: (item: T) => Record<string, unknown>,
    includeOwnerUid: boolean,
    allowSectionDeletes: boolean
  ) => {
    const existingIds = getIdSet(cache, colName);
    const existingHashes = getHashMap(cache, colName);
    const nextIds = new Set<string>();

    for (const item of items) {
      const docId = sanitizeFirestoreId(item.id, prefix);
      nextIds.add(docId);
      const mutable = toMutable(item);
      const hash = stableHash(mutable);
      if (existingIds.has(docId)) {
        if (existingHashes.get(docId) !== hash) {
          ops.push({
            type: 'update',
            path: [colName, docId],
            data: { ...mutable, updatedAt: serverTimestamp() },
            onSuccess: () => {
              existingHashes.set(docId, hash);
            },
          });
        }
      } else {
        ops.push({
          type: 'set',
          path: [colName, docId],
          data: {
            id: docId,
            ...mutable,
            ...(includeOwnerUid ? { ownerUid: user.uid } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          onSuccess: () => {
            existingIds.add(docId);
            existingHashes.set(docId, hash);
          },
        });
      }
    }

    if (allowSectionDeletes && cache.hydratedCollections.has(colName)) {
      for (const oldId of Array.from(existingIds)) {
        if (!nextIds.has(oldId)) {
          ops.push({
            type: 'delete',
            path: [colName, oldId],
            onSuccess: () => {
              existingIds.delete(oldId);
              existingHashes.delete(oldId);
            },
          });
        }
      }
    }
  };

  for (const section of changedSections) {
    if (section === 'organization' && isAdmin) {
      const orgPayload: Record<string, unknown> = {
        organizationName: clampReqStr(state.profile.organizationName, 160, 'Majlis Hijratulfata'),
        period: clampReqStr(state.profile.period, 60, '2025 - 2027'),
        adminName: clampReqStr(state.profile.name, 120, 'Administrator'),
        adminRole: clampReqStr(state.profile.role, 120, 'Administrator'),
        updatedBy: user.uid,
      };
      const safeAvatar = sanitizeAvatarForFirestore(state.profile.avatarUrl);
      if (safeAvatar !== undefined) {
        orgPayload.adminAvatarUrl = safeAvatar;
      }
      const safeLetterLogo = sanitizeLetterLogoForFirestore(state.profile.letterLogoDataUrl);
      if (safeLetterLogo !== undefined) {
        orgPayload.letterLogoDataUrl = safeLetterLogo;
      }
      const nextHash = stableHash(orgPayload);
      if (cache.orgExists) {
        if (cache.orgHash !== nextHash) {
          ops.push({
            type: 'update',
            path: ['organization', 'main'],
            data: { ...orgPayload, updatedAt: serverTimestamp() },
            onSuccess: () => {
              cache.orgHash = nextHash;
            },
          });
        }
      } else {
        ops.push({
          type: 'set',
          path: ['organization', 'main'],
          data: {
            ...orgPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          onSuccess: () => {
            cache.orgExists = true;
            cache.orgHash = nextHash;
          },
        });
      }
    }

    if (section === 'activities' && isAdmin) {
      diffAdminCollection(
        'activities',
        state.activities,
        'ACT',
        toActivityMutable,
        true,
        shouldDeleteSection('activities')
      );
    }

    if (section === 'members' && isAdmin) {
      diffAdminCollection(
        'members',
        state.members,
        'AGT',
        toMemberMutable,
        false,
        shouldDeleteSection('members')
      );
    }

    if (section === 'assets' && isAdmin) {
      diffAdminCollection(
        'assets',
        state.assets,
        'AST',
        toAssetMutable,
        true,
        shouldDeleteSection('assets')
      );
    }

    if (section === 'visitors' && isAdmin) {
      diffAdminCollection(
        'visitors',
        state.visitors,
        'TM',
        toVisitorMutable,
        true,
        shouldDeleteSection('visitors')
      );
    }

    if (section === 'arisan' && isAdmin) {
      const cfgPayload: Record<string, unknown> = {
        currentRound: clampNum(state.arisan.currentRound, 1, 1000, 1),
        periodLabel: clampReqStr(state.arisan.periodLabel, 80, 'Januari 2027'),
        contributionAmount: clampNum(state.arisan.contributionAmount, 0, 100000000, 10000),
        updatedBy: user.uid,
      };
      const cfgHash = stableHash(cfgPayload);
      if (cache.arisanConfigExists) {
        if (cache.arisanConfigHash !== cfgHash) {
          ops.push({
            type: 'update',
            path: ['arisan_config', 'main'],
            data: { ...cfgPayload, updatedAt: serverTimestamp() },
            onSuccess: () => {
              cache.arisanConfigHash = cfgHash;
            },
          });
        }
      } else {
        ops.push({
          type: 'set',
          path: ['arisan_config', 'main'],
          data: {
            ...cfgPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          onSuccess: () => {
            cache.arisanConfigExists = true;
            cache.arisanConfigHash = cfgHash;
          },
        });
      }

      diffAdminCollection(
        'arisan_participants',
        state.arisan.participants || [],
        'ARS',
        (p) => toArisanParticipantMutable(p, findEmailForParticipant(p, state.members)),
        false,
        shouldDeleteSection('arisan')
      );

      diffAdminCollection(
        'arisan_expenses',
        state.arisan.expenses || [],
        'EXP',
        toArisanExpenseMutable,
        true,
        shouldDeleteSection('arisan')
      );
    }

    if (section === 'sekretarisDocs' && isAdmin) {
      diffAdminCollection(
        'sekretaris_docs',
        state.sekretarisDocs || [],
        'SEK',
        toSekretarisMutable,
        true,
        shouldDeleteSection('sekretarisDocs')
      );
    }

    if (section === 'bendaharaUtamaRecords' && isAdmin) {
      diffAdminCollection(
        'bendahara_utama',
        state.bendaharaUtamaRecords || [],
        'BU',
        toBendaharaUtamaMutable,
        true,
        shouldDeleteSection('bendaharaUtamaRecords')
      );
    }

    if (section === 'bendaharaKegiatanRecords' && isAdmin) {
      diffAdminCollection(
        'bendahara_kegiatan',
        state.bendaharaKegiatanRecords || [],
        'BK',
        toBendaharaKegiatanMutable,
        true,
        shouldDeleteSection('bendaharaKegiatanRecords')
      );
    }

    if (section === 'paymentSubmissions') {
      const colName = 'payment_submissions';
      const existingIds = getIdSet(cache, colName);
      const existingHashes = getHashMap(cache, colName);
      const nextIds = new Set<string>();
      for (const item of state.paymentSubmissions || []) {
        const docId = sanitizeFirestoreId(item.id, 'PAY');
        nextIds.add(docId);
        const hash = stableHash({
          memberName: item.memberName,
          amount: item.amount,
          status: item.status,
          note: item.note ?? '',
          reviewedAt: item.reviewedAt ?? '',
          reviewedBy: item.reviewedBy ?? '',
        });
        if (!existingIds.has(docId)) {
          if (item.status === 'Menunggu') {
            ops.push({
              type: 'set',
              path: [colName, docId],
              data: toPaymentSubmissionCreate(item, docId, user.uid),
              onSuccess: () => {
                existingIds.add(docId);
                existingHashes.set(docId, hash);
              },
            });
          }
        } else if (isAdmin && existingHashes.get(docId) !== hash) {
          ops.push({
            type: 'update',
            path: [colName, docId],
            data: toPaymentSubmissionAdminUpdate(item),
            onSuccess: () => {
              existingHashes.set(docId, hash);
            },
          });
        }
      }
      if (isAdmin && shouldDeleteSection('paymentSubmissions') && cache.hydratedCollections.has(colName)) {
        for (const oldId of Array.from(existingIds)) {
          if (!nextIds.has(oldId)) {
            ops.push({
              type: 'delete',
              path: [colName, oldId],
              onSuccess: () => {
                existingIds.delete(oldId);
                existingHashes.delete(oldId);
              },
            });
          }
        }
      }
    }

    if (section === 'supportTickets') {
      const colName = 'support_tickets';
      const existingIds = getIdSet(cache, colName);
      const existingHashes = getHashMap(cache, colName);
      const nextIds = new Set<string>();
      for (const item of state.supportTickets || []) {
        const docId = sanitizeFirestoreId(item.id, 'ADU');
        nextIds.add(docId);
        const hash = stableHash({
          title: item.title,
          description: item.description,
          status: item.status,
          adminReply: item.adminReply ?? '',
          repliedBy: item.repliedBy ?? '',
          repliedAt: item.repliedAt ?? '',
        });
        if (!existingIds.has(docId)) {
          if (item.status === 'Menunggu Tanggapan') {
            ops.push({
              type: 'set',
              path: [colName, docId],
              data: toSupportTicketCreate(item, docId, user.uid),
              onSuccess: () => {
                existingIds.add(docId);
                existingHashes.set(docId, hash);
              },
            });
          }
        } else if (isAdmin && existingHashes.get(docId) !== hash) {
          ops.push({
            type: 'update',
            path: [colName, docId],
            data: toSupportTicketAdminUpdate(item),
            onSuccess: () => {
              existingHashes.set(docId, hash);
            },
          });
        }
      }
      if (isAdmin && shouldDeleteSection('supportTickets') && cache.hydratedCollections.has(colName)) {
        for (const oldId of Array.from(existingIds)) {
          if (!nextIds.has(oldId)) {
            ops.push({
              type: 'delete',
              path: [colName, oldId],
              onSuccess: () => {
                existingIds.delete(oldId);
                existingHashes.delete(oldId);
              },
            });
          }
        }
      }
    }

    if (section === 'passwordResetRequests') {
      const colName = 'password_resets';
      const existingIds = getIdSet(cache, colName);
      const existingHashes = getHashMap(cache, colName);
      const nextIds = new Set<string>();
      for (const item of state.passwordResetRequests || []) {
        const docId = sanitizeFirestoreId(item.id, 'RST');
        nextIds.add(docId);
        const hash = stableHash({
          memberEmail: item.memberEmail,
          status: item.status,
          reviewedAt: item.reviewedAt ?? '',
          reviewedBy: item.reviewedBy ?? '',
          completedAt: item.completedAt ?? '',
        });
        if (!existingIds.has(docId)) {
          if (item.status === 'Menunggu') {
            ops.push({
              type: 'set',
              path: [colName, docId],
              data: toPasswordResetCreate(item, docId, user.uid),
              onSuccess: () => {
                existingIds.add(docId);
                existingHashes.set(docId, hash);
              },
            });
          }
        } else if (isAdmin && existingHashes.get(docId) !== hash) {
          ops.push({
            type: 'update',
            path: [colName, docId],
            data: toPasswordResetAdminUpdate(item),
            onSuccess: () => {
              existingHashes.set(docId, hash);
            },
          });
        }
      }
      if (isAdmin && shouldDeleteSection('passwordResetRequests') && cache.hydratedCollections.has(colName)) {
        for (const oldId of Array.from(existingIds)) {
          if (!nextIds.has(oldId)) {
            ops.push({
              type: 'delete',
              path: [colName, oldId],
              onSuccess: () => {
                existingIds.delete(oldId);
                existingHashes.delete(oldId);
              },
            });
          }
        }
      }
    }

    if (section === 'auditLogs' && isAdmin) {
      const colName = 'audit_logs';
      const existingIds = getIdSet(cache, colName);
      const existingHashes = getHashMap(cache, colName);
      for (const item of (state.auditLogs || []).slice(0, 1000)) {
        const docId = sanitizeFirestoreId(item.id, 'LOG');
        if (!existingIds.has(docId)) {
          const hash = stableHash({
            action: item.action,
            module: item.module,
            summary: item.summary,
            timestamp: item.timestamp,
          });
          ops.push({
            type: 'set',
            path: [colName, docId],
            data: toAuditLogCreate(item, docId, user.uid),
            onSuccess: () => {
              existingIds.add(docId);
              existingHashes.set(docId, hash);
            },
          });
        }
      }
    }
  }

  return commitOperationsInBatches(ops);
}

// ---------------------------------------------------------------------------
// One-time Initial Seed for Brand-New Empty Firestore (Admin Only)
// ---------------------------------------------------------------------------
export async function seedInitialFirestoreForAdmin(options: {
  state: SismaState;
  user: User;
  cache: RemoteFirestoreCache;
}): Promise<void> {
  const { state, user, cache } = options;
  if (!user.emailVerified) return;

  // Double-check directly on server before seeding so we never overwrite an initialized DB
  try {
    const orgSnap = await getDoc(doc(db, 'organization', 'main'));
    if (orgSnap.exists()) {
      cache.orgExists = true;
      return;
    }
  } catch (error) {
    logFirestoreError(error, OperationType.GET, 'organization/main');
    return;
  }

  await syncStateChangesToFirestore({
    state,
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
      'paymentSubmissions',
      'supportTickets',
      'passwordResetRequests',
    ],
    user,
    isAdmin: true,
    cache,
    allowDeletes: false,
  });
}

// ---------------------------------------------------------------------------
// SK Kepengurusan Document (Singleton: sk_pengurus/main)
// ---------------------------------------------------------------------------
const ALLOWED_SK_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function fromSkPengurusDoc(data: DocumentData): SkKepengurusanRecord | null {
  const dataUrl = typeof data.dataUrl === 'string' ? data.dataUrl : '';
  const title = typeof data.title === 'string' ? data.title : '';
  const fileName = typeof data.fileName === 'string' ? data.fileName : '';
  if (!dataUrl || !title || !fileName) return null;
  const record: SkKepengurusanRecord = {
    id: typeof data.id === 'string' && data.id ? data.id : 'sk-main',
    title,
    fileName,
    mimeType:
      typeof data.mimeType === 'string' && ALLOWED_SK_MIME_TYPES.has(data.mimeType)
        ? data.mimeType
        : 'image/jpeg',
    fileSize:
      typeof data.fileSize === 'number' && Number.isFinite(data.fileSize)
        ? data.fileSize
        : Math.max(1, Math.round((dataUrl.length * 3) / 4)),
    dataUrl,
    uploadedAt:
      typeof data.uploadedAt === 'string' && data.uploadedAt
        ? data.uploadedAt
        : new Date().toISOString(),
    uploadedBy:
      typeof data.uploadedBy === 'string' && data.uploadedBy
        ? data.uploadedBy
        : 'Administrator',
  };
  if (typeof data.skNumber === 'string' && data.skNumber) record.skNumber = data.skNumber;
  if (typeof data.period === 'string' && data.period) record.period = data.period;
  if (typeof data.notes === 'string' && data.notes) record.notes = data.notes;
  return record;
}

export function subscribeSkPengurus(
  onSk: (sk: SkKepengurusanRecord | null, hasDoc: boolean) => void
): Unsubscribe {
  const ref = doc(db, 'sk_pengurus', 'main');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onSk(null, false);
        return;
      }
      onSk(fromSkPengurusDoc(snap.data()), true);
    },
    (error) => {
      logFirestoreError(error, OperationType.GET, 'sk_pengurus/main');
    }
  );
}

export async function saveSkPengurusToFirestore(
  input: {
    id?: string;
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
  user: User
): Promise<SkKepengurusanRecord> {
  const ref = doc(db, 'sk_pengurus', 'main');
  const safeId = sanitizeFirestoreId(input.id || `sk-${Date.now()}`, 'SK');
  const safeMime = ALLOWED_SK_MIME_TYPES.has(input.mimeType)
    ? input.mimeType
    : input.dataUrl.startsWith('data:application/pdf;')
      ? 'application/pdf'
      : 'image/jpeg';
  const uploadedAt = (input.uploadedAt || new Date().toISOString()).slice(0, 64);
  const safeFileSize = Math.min(1_000_000, Math.max(1, Math.round(input.fileSize || 1)));
  const safeTitle = (input.title.trim() || 'SK Kepengurusan').slice(0, 200);
  const safeFileName = (input.fileName.trim() || 'SK-Kepengurusan').slice(0, 200);
  const safeUploadedBy = (input.uploadedBy.trim() || 'Administrator').slice(0, 120);

  if (input.dataUrl.length > 950_000) {
    throw new Error(
      'Ukuran file terlalu besar untuk disimpan di Firebase (maksimal ~650 KB). Kompres file atau gunakan gambar JPG/PNG.'
    );
  }

  const basePayload: Record<string, unknown> = {
    id: safeId,
    title: safeTitle,
    fileName: safeFileName,
    mimeType: safeMime,
    fileSize: safeFileSize,
    dataUrl: input.dataUrl,
    uploadedAt,
    uploadedBy: safeUploadedBy,
    updatedBy: user.uid,
  };
  if (input.skNumber?.trim()) basePayload.skNumber = input.skNumber.trim().slice(0, 100);
  if (input.period?.trim()) basePayload.period = input.period.trim().slice(0, 80);
  if (input.notes?.trim()) basePayload.notes = input.notes.trim().slice(0, 1000);

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        ...basePayload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, 'sk_pengurus/main');
    throw error;
  }

  const result: SkKepengurusanRecord = {
    id: safeId,
    title: safeTitle,
    fileName: safeFileName,
    mimeType: safeMime,
    fileSize: safeFileSize,
    dataUrl: input.dataUrl,
    uploadedAt,
    uploadedBy: safeUploadedBy,
  };
  if (typeof basePayload.skNumber === 'string') result.skNumber = basePayload.skNumber;
  if (typeof basePayload.period === 'string') result.period = basePayload.period;
  if (typeof basePayload.notes === 'string') result.notes = basePayload.notes;
  return result;
}

export async function deleteSkPengurusFromFirestore(): Promise<void> {
  try {
    await deleteDoc(doc(db, 'sk_pengurus', 'main'));
  } catch (error) {
    logFirestoreError(error, OperationType.DELETE, 'sk_pengurus/main');
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Broadcast Announcements (Collection: announcements)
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

function fromAnnouncementDoc(id: string, data: DocumentData): FirestoreAnnouncementRecord {
  return {
    id: typeof data.id === 'string' && data.id ? data.id : id,
    title: typeof data.title === 'string' ? data.title : 'Pengumuman Majlis',
    body: typeof data.body === 'string' ? data.body : '',
    url: typeof data.url === 'string' && data.url ? data.url : '/',
    sender: typeof data.sender === 'string' && data.sender ? data.sender : 'Pengurus Majlis',
    createdAt:
      typeof data.createdDate === 'string' && data.createdDate
        ? data.createdDate
        : new Date().toISOString(),
    pushSent:
      typeof data.pushSent === 'number' && Number.isFinite(data.pushSent) ? data.pushSent : 0,
  };
}

export function subscribeAnnouncementsFromFirestore(options: {
  user: User;
  isAdmin: boolean;
  onAnnouncements: (items: FirestoreAnnouncementRecord[]) => void;
}): Unsubscribe {
  const { user, isAdmin, onAnnouncements } = options;
  if (!user.emailVerified) {
    return () => {};
  }
  const qRef: Query<DocumentData> = isAdmin
    ? query(collection(db, 'announcements'), limit(300))
    : query(collection(db, 'announcements'), where('published', '==', true), limit(300));

  return onSnapshot(
    qRef,
    (snap) => {
      const items = snap.docs
        .map((d) => fromAnnouncementDoc(d.id, d.data()))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      onAnnouncements(items);
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, 'announcements');
    }
  );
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
  user: User
): Promise<FirestoreAnnouncementRecord> {
  const docId = sanitizeFirestoreId(
    payload.id || `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    'ANN'
  );
  const createdDate = new Date().toISOString();
  const safeTitle = payload.title.trim().slice(0, 200) || 'Pengumuman Majlis';
  const safeBody = payload.body.trim().slice(0, 2000) || '-';
  const safeUrl = (payload.url || '/').trim().slice(0, 300) || '/';
  const safeSender = (payload.sender || user.displayName || 'Administrator').trim().slice(0, 120);
  const safePushSent = Math.min(100_000, Math.max(0, Math.round(payload.pushSent ?? 0)));

  try {
    await setDoc(doc(db, 'announcements', docId), {
      id: docId,
      title: safeTitle,
      body: safeBody,
      url: safeUrl,
      sender: safeSender,
      createdDate,
      pushSent: safePushSent,
      published: true,
      ownerUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreError(error, OperationType.CREATE, `announcements/${docId}`);
    throw error;
  }

  return {
    id: docId,
    title: safeTitle,
    body: safeBody,
    url: safeUrl,
    sender: safeSender,
    createdAt: createdDate,
    pushSent: safePushSent,
  };
}

export async function deleteAnnouncementFromFirestore(id: string): Promise<void> {
  const trimmed = id.trim();
  if (!trimmed) return;
  const safeId = sanitizeFirestoreId(trimmed, 'ANN');
  try {
    await deleteDoc(doc(db, 'announcements', safeId));
  } catch (error) {
    logFirestoreError(error, OperationType.DELETE, `announcements/${safeId}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Registered Active Email Registry (Collection: registered_accounts)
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
  const normEmail = input.email.trim().toLowerCase().slice(0, 160);
  if (!normEmail || normEmail.length < 5 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail)) {
    return { ok: false, error: 'Email aktif tidak valid untuk disimpan ke Firebase.' };
  }
  const emailHash = await sha256EmailHashClient(normEmail);
  if (!/^[a-f0-9]{64}$/.test(emailHash)) {
    return { ok: false, error: 'Gagal membentuk identitas email untuk disimpan ke Firebase.' };
  }
  const payload: Record<string, unknown> = {
    emailHash,
    email: normEmail,
    memberName: clampReqStr(input.memberName, 120, 'Anggota Majlis'),
    registeredBy: input.registeredBy === 'admin' ? 'admin' : 'self_register',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.memberId?.trim()) payload.memberId = input.memberId.trim().slice(0, 64);
  if (input.phone?.trim() && input.phone.trim() !== '-') {
    payload.phone = input.phone.trim().slice(0, 40);
  }
  if (input.position?.trim()) payload.position = input.position.trim().slice(0, 100);
  if (input.division?.trim()) payload.division = input.division.trim().slice(0, 100);

  try {
    await setDoc(doc(db, 'registered_accounts', emailHash), payload);
    return { ok: true };
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'already-exists') {
      return { ok: true, alreadyExists: true };
    }
    logFirestoreError(error, OperationType.CREATE, `registered_accounts/${emailHash}`);
    return {
      ok: false,
      alreadyExists: code === 'permission-denied',
      error:
        code === 'permission-denied'
          ? 'Email mungkin sudah tercatat atau ditolak aturan database Firebase.'
          : error instanceof Error
            ? error.message
            : 'Gagal merekam email aktif ke Firebase.',
    };
  }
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
  const isAdm = await checkFirebaseAdminAccess(user);
  if (isAdm) {
    return {
      registered: true,
      isAdmin: true,
      offlineOrError: false,
      memberName: 'Administrator',
      position: 'Administrator',
    };
  }
  const normEmail = user.email.trim().toLowerCase();
  const emailHash = await sha256EmailHashClient(normEmail);
  let offlineOrError = false;
  try {
    const snap = await getDoc(doc(db, 'registered_accounts', emailHash));
    if (snap.exists()) {
      const data = snap.data();
      return {
        registered: true,
        isAdmin: false,
        offlineOrError: false,
        memberName: typeof data.memberName === 'string' ? data.memberName : undefined,
        position: typeof data.position === 'string' ? data.position : undefined,
      };
    }
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code !== 'permission-denied') {
      offlineOrError = true;
      logFirestoreError(error, OperationType.GET, `registered_accounts/${emailHash}`);
    }
  }

  // Fallback: check if this verified email is already recorded on a member in Firestore
  if (!isPlaceholderMemberEmail(normEmail)) {
    try {
      const memberSnap = await getDocs(
        query(collection(db, 'members'), where('email', '==', normEmail), limit(1))
      );
      if (!memberSnap.empty) {
        const mDoc = memberSnap.docs[0];
        const mData = mDoc.data();
        const memberName =
          typeof mData.name === 'string' && mData.name.trim()
            ? mData.name.trim()
            : user.displayName || normEmail;
        const position =
          typeof mData.position === 'string' && mData.position.trim()
            ? mData.position.trim()
            : 'Anggota Majlis';
        void recordRegisteredAccountInFirestore({
          email: normEmail,
          memberName,
          memberId: mDoc.id,
          phone: typeof mData.phone === 'string' ? mData.phone : undefined,
          position,
          division: typeof mData.division === 'string' ? mData.division : undefined,
          registeredBy: 'self_register',
        });
        return {
          registered: true,
          isAdmin: false,
          offlineOrError: false,
          memberName,
          position,
        };
      }
      return { registered: false, isAdmin: false, offlineOrError: false };
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code !== 'permission-denied') {
        offlineOrError = true;
        logFirestoreError(error, OperationType.LIST, 'members');
      }
    }
  }

  return { registered: false, isAdmin: false, offlineOrError };
}

export async function deleteRegisteredAccountFromFirestore(email: string): Promise<boolean> {
  const normEmail = email.trim().toLowerCase();
  if (!normEmail) return false;
  const emailHash = await sha256EmailHashClient(normEmail);
  try {
    await deleteDoc(doc(db, 'registered_accounts', emailHash));
    return true;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') return true;
    logFirestoreError(error, OperationType.DELETE, `registered_accounts/${emailHash}`);
    return false;
  }
}

export async function deleteCollectionDocFromFirestore(options: {
  colName: string;
  docId: string;
  prefix: string;
  user: User;
  isAdmin: boolean;
  cache: RemoteFirestoreCache;
}): Promise<boolean> {
  const { colName, docId, prefix, user, isAdmin, cache } = options;
  if (!user.emailVerified || !isAdmin) return false;
  const safeId = sanitizeFirestoreId(docId, prefix);
  const ids = getIdSet(cache, colName);
  const hashes = getHashMap(cache, colName);
  const candidates = Array.from(new Set([docId, safeId].filter(Boolean)));
  let ok = true;
  for (const targetId of candidates) {
    try {
      await deleteDoc(doc(db, colName, targetId));
      ids.delete(targetId);
      hashes.delete(targetId);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'not-found') {
        ids.delete(targetId);
        hashes.delete(targetId);
      } else {
        logFirestoreError(error, OperationType.DELETE, `${colName}/${targetId}`);
        ok = false;
      }
    }
  }
  return ok;
}

// ---------------------------------------------------------------------------
// Qosidah & Sholawat Lyrics (Collection: qosidah)
// ---------------------------------------------------------------------------
const VALID_QOSIDAH_CATEGORIES: QosidahCategory[] = [
  'Sholawat',
  'Qosidah',
  'Maulid',
  'Syair & Nadhom',
  'Lainnya',
];
const ALLOWED_QOSIDAH_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function fromQosidahDoc(docId: string, data: DocumentData): QosidahRecord | null {
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  if (!title) return null;
  const rawCategory = typeof data.category === 'string' ? data.category : '';
  const category: QosidahCategory = VALID_QOSIDAH_CATEGORIES.includes(
    rawCategory as QosidahCategory
  )
    ? (rawCategory as QosidahCategory)
    : 'Sholawat';
  const rec: QosidahRecord = {
    id: typeof data.id === 'string' && data.id ? data.id : docId,
    title,
    category,
    published: typeof data.published === 'boolean' ? data.published : true,
    uploadedAt:
      typeof data.uploadedAt === 'string' && data.uploadedAt
        ? data.uploadedAt
        : new Date().toISOString(),
    uploadedBy:
      typeof data.uploadedBy === 'string' && data.uploadedBy
        ? data.uploadedBy
        : 'Pengurus Majlis',
  };
  if (typeof data.artist === 'string' && data.artist) rec.artist = data.artist;
  if (typeof data.arabicLyrics === 'string' && data.arabicLyrics)
    rec.arabicLyrics = data.arabicLyrics;
  if (typeof data.latinLyrics === 'string' && data.latinLyrics)
    rec.latinLyrics = data.latinLyrics;
  if (typeof data.translation === 'string' && data.translation)
    rec.translation = data.translation;
  if (typeof data.notes === 'string' && data.notes) rec.notes = data.notes;
  if (typeof data.fileName === 'string' && data.fileName)
    rec.fileName = data.fileName;
  if (
    typeof data.mimeType === 'string' &&
    ALLOWED_QOSIDAH_MIME_TYPES.has(data.mimeType)
  ) {
    rec.mimeType = data.mimeType;
  }
  if (typeof data.fileSize === 'number' && Number.isFinite(data.fileSize)) {
    rec.fileSize = data.fileSize;
  }
  if (typeof data.dataUrl === 'string' && data.dataUrl)
    rec.dataUrl = data.dataUrl;
  if (typeof data.ownerUid === 'string' && data.ownerUid)
    rec.ownerUid = data.ownerUid;
  return rec;
}

export function subscribeQosidahList(
  onItems: (items: QosidahRecord[], hasSnapshot: boolean) => void,
  isAdmin = false
): Unsubscribe {
  const colRef = collection(db, 'qosidah');
  const q = isAdmin
    ? query(colRef, limit(500))
    : query(colRef, where('published', '==', true), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const items: QosidahRecord[] = [];
      snap.forEach((d) => {
        const parsed = fromQosidahDoc(d.id, d.data());
        if (parsed) items.push(parsed);
      });
      items.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
      onItems(items, true);
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, 'qosidah');
      onItems([], false);
    }
  );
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
  user: User
): Promise<QosidahRecord> {
  const safeId = sanitizeFirestoreId(input.id || `QSD-${Date.now()}`, 'QSD');
  const ref = doc(db, 'qosidah', safeId);
  const safeTitle = input.title.trim().slice(0, 160);
  if (!safeTitle) {
    throw new Error('Judul qosidah wajib diisi.');
  }
  const safeCategory: QosidahCategory = VALID_QOSIDAH_CATEGORIES.includes(
    input.category
  )
    ? input.category
    : 'Sholawat';
  const safeArtist = (input.artist || '').trim().slice(0, 120);
  const safeArabic = (input.arabicLyrics || '').trim().slice(0, 20000);
  const safeLatin = (input.latinLyrics || '').trim().slice(0, 20000);
  const safeTranslation = (input.translation || '').trim().slice(0, 20000);
  const safeNotes = (input.notes || '').trim().slice(0, 500);
  const safeDataUrl = (input.dataUrl || '').trim();
  const safeFileName = (input.fileName || '').trim().slice(0, 200);
  const safeUploadedBy = (input.uploadedBy || 'Pengurus Majlis')
    .trim()
    .slice(0, 120);
  const uploadedAt = (input.uploadedAt || new Date().toISOString()).slice(0, 64);
  const published = input.published !== false;

  if (safeDataUrl && safeDataUrl.length > 950_000) {
    throw new Error(
      'Ukuran lampiran terlalu besar untuk disimpan di Firebase (maksimal ~650 KB). Gunakan gambar yang lebih kecil atau PDF ringan.'
    );
  }

  let safeMime = '';
  let safeFileSize = 0;
  if (safeDataUrl) {
    const rawMime = (input.mimeType || '').toLowerCase();
    safeMime = ALLOWED_QOSIDAH_MIME_TYPES.has(rawMime)
      ? rawMime
      : safeDataUrl.startsWith('data:application/pdf;')
        ? 'application/pdf'
        : safeDataUrl.startsWith('data:image/png;')
          ? 'image/png'
          : safeDataUrl.startsWith('data:image/webp;')
            ? 'image/webp'
            : 'image/jpeg';
    safeFileSize = Math.min(
      1_000_000,
      Math.max(1, Math.round(input.fileSize || (safeDataUrl.length * 3) / 4))
    );
  }

  if (!safeArabic && !safeLatin && !safeTranslation && !safeDataUrl) {
    throw new Error(
      'Isi minimal salah satu teks lirik (Arab/Latin/Terjemahan) atau unggah file lirik.'
    );
  }

  const corePayload: Record<string, unknown> = {
    id: safeId,
    title: safeTitle,
    category: safeCategory,
    published,
    uploadedAt,
    uploadedBy: safeUploadedBy,
    ownerUid: user.uid,
  };

  const createPayload: Record<string, unknown> = {
    ...corePayload,
    ...(safeArtist ? { artist: safeArtist } : {}),
    ...(safeArabic ? { arabicLyrics: safeArabic } : {}),
    ...(safeLatin ? { latinLyrics: safeLatin } : {}),
    ...(safeTranslation ? { translation: safeTranslation } : {}),
    ...(safeNotes ? { notes: safeNotes } : {}),
    ...(safeDataUrl
      ? {
          fileName: safeFileName || 'Lirik-Qosidah',
          mimeType: safeMime,
          fileSize: safeFileSize,
          dataUrl: safeDataUrl,
        }
      : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (input.isUpdate) {
      const updatePayload: Record<string, unknown> = {
        title: safeTitle,
        category: safeCategory,
        published,
        uploadedAt,
        uploadedBy: safeUploadedBy,
        artist: safeArtist || deleteField(),
        arabicLyrics: safeArabic || deleteField(),
        latinLyrics: safeLatin || deleteField(),
        translation: safeTranslation || deleteField(),
        notes: safeNotes || deleteField(),
        fileName: safeDataUrl && safeFileName ? safeFileName : deleteField(),
        mimeType: safeDataUrl && safeMime ? safeMime : deleteField(),
        fileSize: safeDataUrl && safeFileSize ? safeFileSize : deleteField(),
        dataUrl: safeDataUrl || deleteField(),
        updatedAt: serverTimestamp(),
      };
      try {
        await updateDoc(ref, updatePayload);
      } catch (updateErr) {
        const code = (updateErr as { code?: string })?.code || '';
        if (code === 'not-found') {
          await setDoc(ref, createPayload);
        } else {
          throw updateErr;
        }
      }
    } else {
      await setDoc(ref, createPayload);
    }
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `qosidah/${safeId}`);
    throw error;
  }

  return {
    id: safeId,
    title: safeTitle,
    category: safeCategory,
    ...(safeArtist ? { artist: safeArtist } : {}),
    ...(safeArabic ? { arabicLyrics: safeArabic } : {}),
    ...(safeLatin ? { latinLyrics: safeLatin } : {}),
    ...(safeTranslation ? { translation: safeTranslation } : {}),
    ...(safeNotes ? { notes: safeNotes } : {}),
    ...(safeDataUrl
      ? {
          fileName: safeFileName || 'Lirik-Qosidah',
          mimeType: safeMime,
          fileSize: safeFileSize,
          dataUrl: safeDataUrl,
        }
      : {}),
    published,
    uploadedAt,
    uploadedBy: safeUploadedBy,
    ownerUid: user.uid,
  };
}

export async function deleteQosidahFromFirestore(qosidahId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(qosidahId, 'QSD');
  try {
    await deleteDoc(doc(db, 'qosidah', safeId));
  } catch (error) {
    logFirestoreError(error, OperationType.DELETE, `qosidah/${safeId}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Immutable Access Logs (access_logs collection — create & read only)
// ---------------------------------------------------------------------------
const VALID_ACCESS_EVENT_TYPES = new Set<AccessLogEventType>([
  'MASUK',
  'KELUAR',
  'KUNJUNGAN',
  'AKTIVITAS',
  'KEAMANAN',
]);

const VALID_ACCESS_PLATFORMS = new Set<AccessLogRecord['platform']>([
  'Web Browser',
  'PWA Mobile',
  'Android APK',
]);

function fromAccessLogDoc(id: string, data: DocumentData): AccessLogRecord | null {
  const timestamp = clampOptStr(data.timestamp, 64);
  if (!timestamp) return null;
  const rawEvent = clampReqStr(data.eventType, 32, 'KUNJUNGAN') as AccessLogEventType;
  const eventType: AccessLogEventType = VALID_ACCESS_EVENT_TYPES.has(rawEvent)
    ? rawEvent
    : 'KUNJUNGAN';
  const rawPlatform = clampReqStr(data.platform, 32, 'Web Browser') as AccessLogRecord['platform'];
  const platform: AccessLogRecord['platform'] = VALID_ACCESS_PLATFORMS.has(rawPlatform)
    ? rawPlatform
    : 'Web Browser';
  const accountType: AccessLogAccountType =
    data.accountType === 'pengurus' ? 'pengurus' : 'anggota';
  const mod = clampOptStr(data.module, 80);
  const summary = clampOptStr(data.summary, 400);
  const targetName = clampOptStr(data.targetName, 160);
  return {
    id: clampReqStr(data.id, 80, id),
    userName: clampReqStr(data.userName, 120, 'Pengguna SISMA'),
    userEmail: clampOptStr(data.userEmail, 160),
    userRole: clampReqStr(data.userRole, 100, 'Anggota'),
    accountType,
    eventType,
    method: clampReqStr(data.method, 48, 'Sesi Aktif') as AccessLogMethod,
    platform,
    deviceLabel: clampReqStr(data.deviceLabel, 64, 'Perangkat'),
    timestamp,
    ...(mod ? { module: mod } : {}),
    ...(summary ? { summary } : {}),
    ...(targetName ? { targetName } : {}),
  };
}

export interface AccessLogPageResult {
  logs: AccessLogRecord[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function fetchAccessLogsFromFirestore(
  maxItems = 1000
): Promise<AccessLogRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'access_logs'), orderBy('timestamp', 'desc'), limit(maxItems))
    );
    const items: AccessLogRecord[] = [];
    for (const d of snap.docs) {
      const parsed = fromAccessLogDoc(d.id, d.data());
      if (parsed) items.push(parsed);
    }
    return items.sort(
      (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
    );
  } catch (error) {
    logFirestoreError(error, OperationType.LIST, 'access_logs');
    return [];
  }
}

export function subscribeToAccessLogsInFirestore(
  onUpdate: (result: AccessLogPageResult) => void,
  maxItems = 1000
): Unsubscribe {
  const q = query(
    collection(db, 'access_logs'),
    orderBy('timestamp', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: AccessLogRecord[] = [];
      for (const d of snap.docs) {
        const parsed = fromAccessLogDoc(d.id, d.data());
        if (parsed) items.push(parsed);
      }
      const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onUpdate({
        logs: items.sort(
          (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
        ),
        lastDoc,
        hasMore: snap.docs.length >= maxItems,
      });
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, 'access_logs');
    }
  );
}

export async function fetchOlderAccessLogsFromFirestore(
  afterDoc: QueryDocumentSnapshot<DocumentData>,
  pageSize = 500
): Promise<AccessLogPageResult> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'access_logs'),
        orderBy('timestamp', 'desc'),
        startAfter(afterDoc),
        limit(pageSize)
      )
    );
    const items: AccessLogRecord[] = [];
    for (const d of snap.docs) {
      const parsed = fromAccessLogDoc(d.id, d.data());
      if (parsed) items.push(parsed);
    }
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      logs: items.sort(
        (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
      ),
      lastDoc,
      hasMore: snap.docs.length >= pageSize,
    };
  } catch (error) {
    logFirestoreError(error, OperationType.LIST, 'access_logs');
    return { logs: [], lastDoc: null, hasMore: false };
  }
}

export async function mirrorAccessLogsToFirestore(
  logs: AccessLogRecord[],
  user: User,
  knownExistingIds?: Set<string>
): Promise<void> {
  if (!user || !user.emailVerified || !Array.isArray(logs) || logs.length === 0) return;

  let existingIds = knownExistingIds;
  if (!existingIds) {
    existingIds = new Set<string>();
    try {
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
      const PAGE_SIZE = 1000;
      const MAX_SCAN_PAGES = 3;
      for (let page = 0; page < MAX_SCAN_PAGES; page += 1) {
        const pageQuery = cursor
          ? query(
              collection(db, 'access_logs'),
              orderBy('timestamp', 'desc'),
              startAfter(cursor),
              limit(PAGE_SIZE)
            )
          : query(collection(db, 'access_logs'), orderBy('timestamp', 'desc'), limit(PAGE_SIZE));
        const pageSnap: Awaited<ReturnType<typeof getDocs<DocumentData, DocumentData>>> =
          await getDocs(pageQuery);
        for (const d of pageSnap.docs) {
          existingIds.add(d.id);
        }
        if (pageSnap.docs.length < PAGE_SIZE) break;
        cursor = pageSnap.docs[pageSnap.docs.length - 1];
      }
    } catch (error) {
      logFirestoreError(error, OperationType.LIST, 'access_logs');
      return;
    }
  }

  const ops: FirestoreWriteOp[] = [];
  for (const item of logs) {
    const docId = sanitizeFirestoreId(item.id, 'ACC').slice(0, 80);
    if (!docId || existingIds.has(docId)) continue;
    const eventType: AccessLogEventType = VALID_ACCESS_EVENT_TYPES.has(item.eventType)
      ? item.eventType
      : 'KUNJUNGAN';
    const platform: AccessLogRecord['platform'] = VALID_ACCESS_PLATFORMS.has(item.platform)
      ? item.platform
      : 'Web Browser';
    const mod = (item.module || '').trim().slice(0, 80);
    const summary = (item.summary || '').trim().slice(0, 400);
    const targetName = (item.targetName || '').trim().slice(0, 160);
    const timestamp = (item.timestamp || new Date().toISOString()).trim().slice(0, 64);
    const safeTimestamp = timestamp.length >= 4 ? timestamp : new Date().toISOString();

    ops.push({
      type: 'set',
      path: ['access_logs', docId],
      data: {
        id: docId,
        userName: (item.userName || 'Pengguna SISMA').trim().slice(0, 120) || 'Pengguna SISMA',
        userEmail: (item.userEmail || '').trim().toLowerCase().slice(0, 160),
        userRole: (item.userRole || 'Anggota').trim().slice(0, 100) || 'Anggota',
        accountType: item.accountType === 'pengurus' ? 'pengurus' : 'anggota',
        eventType,
        method: (item.method || 'Sesi Aktif').trim().slice(0, 48) || 'Sesi Aktif',
        platform,
        deviceLabel: (item.deviceLabel || 'Perangkat').trim().slice(0, 64) || 'Perangkat',
        timestamp: safeTimestamp,
        ...(mod ? { module: mod } : {}),
        ...(summary ? { summary } : {}),
        ...(targetName ? { targetName } : {}),
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      onSuccess: () => {
        existingIds?.add(docId);
      },
    });
  }

  if (ops.length > 0) {
    await commitOperationsInBatches(ops);
  }
}




