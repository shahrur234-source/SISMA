import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getActiveArisanMonthKey,
  getAllSavedUserAvatars,
  getSavedAdminOrgMeta,
  getSavedSessionKind,
  getSavedUserAvatar,
  isDefaultBundledAvatarUrl,
  isManagerRole,
  mergeSavedUserAvatars,
  normalizeArisanPeriodLabel,
  removeSavedUserAvatar,
  saveAdminOrgMeta,
  SavedAdminProfileMeta,
  saveUserAvatar,
  toLocalIsoDate,
} from '../components/SharedUI';
import {
  isSameKopSurat,
  normalizeKopSurat,
  persistSavedKopSurat,
} from '../components/OfficialLetterhead';
import {
  INITIAL_SISMA_STATE,
  isLegacyDemoActivity,
  isLegacyDemoBendaharaKegiatan,
  isLegacyDemoBendaharaUtama,
} from '../data/initialData';
import {
  AccessLogMethod,
  AccessLogRecord,
  ActivityRecord,
  AdminProfile,
  ArisanExpense,
  ArisanParticipant,
  AssetRecord,
  AuditActionType,
  AuditLogRecord,
  AuditModuleType,
  BendaharaKegiatanRecord,
  BendaharaUtamaRecord,
  KopSuratConfig,
  MemberRecord,
  MemberReminderNotification,
  PasswordResetRequest,
  PaymentSubmission,
  QosidahRecord,
  SekretarisRecord,
  SismaBackupPayload,
  SismaState,
  SkKepengurusanRecord,
  SupportTicket,
  SupportTicketStatus,
  VisitorRecord,
} from '../types/sisma';
import { getClientPlatformHint, readClientVisitToken } from '../utils/nativePushHelper';
import {
  createPasswordResetRequestInFirestore,
  createRemoteFirestoreCache,
  deleteCollectionDocFromFirestore,
  deleteMemberFromFirestore,
  deleteRegisteredAccountFromFirestore,
  FirebaseSessionContext,
  FirestoreSismaPatch,
  isPlaceholderMemberEmail,
  markAllCollectionsHydrated,
  normalizeMemberMatchName,
  recordRegisteredAccountInFirestore,
  RegisteredAccountRecord,
  seedInitialFirestoreForAdmin,
  SismaSyncSection,
  subscribeOrganizationMeta,
  subscribeSismaFirestore,
  syncStateChangesToFirestore,
} from '../utils/firestoreSync';
import {getDirectGasWebAppUrl} from '../utils/sheetsApi';

function getRegisteredAccountTimeMs(acc?: RegisteredAccountRecord): number {
  if (!acc?.updatedAt) return 0;
  const parsed = Date.parse(acc.updatedAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mergeRegisteredAccountsSmart(
  existing: RegisteredAccountRecord[],
  incoming: RegisteredAccountRecord[],
  options?: { replaceStaleForMatched?: boolean }
): { list: RegisteredAccountRecord[]; evictedEmails: string[] } {
  const byEmail = new Map<string, RegisteredAccountRecord>();
  for (const acc of existing) {
    const k = acc.email.trim().toLowerCase();
    if (!k || isPlaceholderMemberEmail(k)) continue;
    byEmail.set(k, { ...acc, email: k });
  }

  const evictedEmails: string[] = [];
  const evictMatchingIdentity = (
    candidate: RegisteredAccountRecord,
    preferIncoming: boolean
  ): boolean => {
    const candId = candidate.memberId?.trim() || '';
    const candNormName = normalizeMemberMatchName(candidate.memberName);
    const candTs = getRegisteredAccountTimeMs(candidate);
    let keepCandidate = true;

    for (const [prevEmail, prevAcc] of Array.from(byEmail.entries())) {
      if (prevEmail === candidate.email) continue;
      const sameId = Boolean(candId && prevAcc.memberId?.trim() === candId);
      const sameName = Boolean(
        candNormName && normalizeMemberMatchName(prevAcc.memberName) === candNormName
      );
      if (!sameId && !sameName) continue;

      const prevTs = getRegisteredAccountTimeMs(prevAcc);
      const candidateWins =
        preferIncoming ||
        candTs > prevTs ||
        (candTs === prevTs && candTs > 0 && !prevAcc.memberId && Boolean(candId));

      if (candidateWins) {
        byEmail.delete(prevEmail);
        if (!evictedEmails.includes(prevEmail)) evictedEmails.push(prevEmail);
      } else {
        keepCandidate = false;
      }
    }
    return keepCandidate;
  };

  for (const rawAcc of incoming) {
    const k = rawAcc.email.trim().toLowerCase();
    if (!k || isPlaceholderMemberEmail(k)) continue;
    const normalizedAcc: RegisteredAccountRecord = {
      ...rawAcc,
      email: k,
    };
    const prevSameEmail = byEmail.get(k);
    const shouldKeep = evictMatchingIdentity(
      normalizedAcc,
      Boolean(options?.replaceStaleForMatched)
    );
    if (!shouldKeep) {
      if (!evictedEmails.includes(k)) evictedEmails.push(k);
      continue;
    }
    byEmail.set(k, {
      ...prevSameEmail,
      ...normalizedAcc,
      email: k,
      memberId: normalizedAcc.memberId || prevSameEmail?.memberId,
      memberName: normalizedAcc.memberName || prevSameEmail?.memberName || '',
      phone: normalizedAcc.phone || prevSameEmail?.phone,
      position: normalizedAcc.position || prevSameEmail?.position,
      division: normalizedAcc.division || prevSameEmail?.division,
      updatedAt: normalizedAcc.updatedAt || prevSameEmail?.updatedAt,
    });
  }

  return { list: Array.from(byEmail.values()), evictedEmails };
}

const STORAGE_KEY = 'sisma_hijratulfata_v1';
const PENDING_SYNC_KEY = 'sisma_pending_sync_v1';
const DELETED_MEMBERS_STORAGE_KEY = 'sisma_deleted_member_ids_v1';
const LEGACY_TICKETS_STORAGE_KEY = 'sisma_hijratulfata_tickets_v1';
const BROADCAST_CHANNEL_NAME = 'sisma_realtime_sync_v1';
const DELETED_MEMBER_TOMBSTONE_TTL_MS = 24 * 60 * 60 * 1000;

function loadPersistedDeletedMemberIds(): Map<string, number> {
  const result = new Map<string, number>();
  try {
    const raw = localStorage.getItem(DELETED_MEMBERS_STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const now = Date.now();
    for (const [id, until] of Object.entries(parsed)) {
      if (id && typeof until === 'number' && until > now) {
        result.set(id, until);
      }
    }
  } catch {
    // ignore storage errors
  }
  return result;
}

function savePersistedDeletedMemberIds(map: Map<string, number>): void {
  try {
    const now = Date.now();
    const out: Record<string, number> = {};
    const entries = Array.from(map.entries())
      .filter(([id, until]) => Boolean(id) && until > now)
      .slice(-150);
    for (const [id, until] of entries) {
      out[id] = until;
    }
    if (Object.keys(out).length === 0) {
      localStorage.removeItem(DELETED_MEMBERS_STORAGE_KEY);
    } else {
      localStorage.setItem(DELETED_MEMBERS_STORAGE_KEY, JSON.stringify(out));
    }
  } catch {
    // ignore storage errors
  }
}

function emitSyncWarning(message: string | null): void {
  try {
    window.dispatchEvent(new CustomEvent<string | null>('sisma:sync-warning', { detail: message }));
  } catch {
    // ignore
  }
}

function setPendingSyncFlag(hasPending: boolean): void {
  try {
    if (hasPending) {
      localStorage.setItem(PENDING_SYNC_KEY, '1');
    } else {
      localStorage.removeItem(PENDING_SYNC_KEY);
    }
  } catch {
    // ignore
  }
}

function hasPendingSyncFlag(): boolean {
  try {
    return localStorage.getItem(PENDING_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

function saveStateToLocalStorageSafe(state: SismaState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return;
  } catch {
    // QuotaExceededError fallback: strip heavy inline base64 receipt images from older submissions
    // so core financial, member, activity, and arisan data ALWAYS stay saved safely.
  }
  try {
    const slimmedSubmissions = (state.paymentSubmissions || []).map((item, idx) => {
      if (idx >= 10 && item.proofDataUrl && item.proofDataUrl.startsWith('data:')) {
        return { ...item, proofDataUrl: '' };
      }
      return item;
    });
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...state, paymentSubmissions: slimmedSubmissions })
    );
    return;
  } catch {
    // Second fallback: strip all inline base64 proof images from local cache copy
  }
  try {
    const strippedSubmissions = (state.paymentSubmissions || []).map((item) =>
      item.proofDataUrl && item.proofDataUrl.startsWith('data:')
        ? { ...item, proofDataUrl: '' }
        : item
    );
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...state, paymentSubmissions: strippedSubmissions })
    );
  } catch {
    // Storage completely unavailable
  }
}

const DEFAULT_SUPPORT_TICKETS: SupportTicket[] = [];

function loadLegacyTicketsFallback(): SupportTicket[] {
  try {
    const raw = localStorage.getItem(LEGACY_TICKETS_STORAGE_KEY);
    if (!raw) return DEFAULT_SUPPORT_TICKETS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SUPPORT_TICKETS;
  } catch {
    return DEFAULT_SUPPORT_TICKETS;
  }
}

type SharedOrganizationMeta = SavedAdminProfileMeta;

interface SharedSismaData {
  activities: ActivityRecord[];
  members: MemberRecord[];
  assets: AssetRecord[];
  visitors: VisitorRecord[];
  arisan: SismaState['arisan'];
  sekretarisDocs?: SekretarisRecord[];
  bendaharaUtamaRecords?: BendaharaUtamaRecord[];
  bendaharaKegiatanRecords?: BendaharaKegiatanRecord[];
  paymentSubmissions?: PaymentSubmission[];
  supportTickets?: SupportTicket[];
  passwordResetRequests?: PasswordResetRequest[];
  qosidahItems?: QosidahRecord[];
  auditLogs?: AuditLogRecord[];
  organization?: SharedOrganizationMeta;
  userAvatars?: Record<string, string>;
}

function hasMeaningfulSharedData(data: SharedSismaData): boolean {
  if (data.members.length > 0) return true;
  if (data.activities.length > 0) return true;
  if (data.assets.length > 0) return true;
  if (data.visitors.length > 0) return true;
  if (Array.isArray(data.arisan?.participants) && data.arisan.participants.length > 0) return true;
  if (Array.isArray(data.arisan?.expenses) && data.arisan.expenses.length > 0) return true;
  if (Array.isArray(data.sekretarisDocs) && data.sekretarisDocs.length > 0) return true;
  if (Array.isArray(data.bendaharaUtamaRecords) && data.bendaharaUtamaRecords.length > 0) {
    return true;
  }
  if (Array.isArray(data.bendaharaKegiatanRecords) && data.bendaharaKegiatanRecords.length > 0) {
    return true;
  }
  if (Array.isArray(data.paymentSubmissions) && data.paymentSubmissions.length > 0) return true;
  if (Array.isArray(data.supportTickets) && data.supportTickets.length > 0) return true;
  if (Array.isArray(data.passwordResetRequests) && data.passwordResetRequests.length > 0) {
    return true;
  }
  if (Array.isArray(data.qosidahItems) && data.qosidahItems.length > 0) return true;
  return false;
}

interface SyncServerMessage {
  type?:
    | 'state:init'
    | 'state:updated'
    | 'pong'
    | 'reminder:created'
    | 'announcement:created'
    | 'sk:updated'
    | 'qosidah:updated'
    | 'access_log:created';
  initialized?: boolean;
  cloudBacked?: boolean;
  unchanged?: boolean;
  version?: number;
  updatedAt?: string | null;
  senderId?: string;
  data?: SharedSismaData | null;
  reminder?: MemberReminderNotification;
  announcement?: {
    id: string;
    title: string;
    body: string;
    url?: string;
    sender?: string;
    createdAt?: string;
  };
  sk?: SkKepengurusanRecord | null;
  category?: string;
  deletedId?: string;
  qosidahAction?: 'upsert' | 'delete';
  qosidahId?: string;
  entry?: AccessLogRecord;
  rejectedSections?: string[];
  persistedToCloud?: boolean;
}

let idSequence = 0;

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cli-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function generateUniqueId(prefix: string, usedIds: Set<string>): string {
  let candidate = '';
  do {
    idSequence += 1;
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    candidate = `${prefix}-${Date.now().toString().slice(-4)}-${idSequence}${rand}`;
  } while (usedIds.has(candidate));
  usedIds.add(candidate);
  return candidate;
}

function ensureUniqueIds<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seen = new Set<string>();
  return items.map((item) => {
    if (item.id && !seen.has(item.id)) {
      seen.add(item.id);
      return item;
    }
    return {
      ...item,
      id: generateUniqueId(prefix, seen),
    };
  });
}

function normalizeMemberNameKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.,]/g, '')
    .toLowerCase();
}

interface AuditEntryInput {
  action: AuditActionType;
  module: AuditModuleType;
  summary: string;
  targetId?: string;
  targetName?: string;
  actorName?: string;
  actorRole?: string;
  actorEmail?: string;
}

function buildAuditEntry(
  profile: AdminProfile,
  params: AuditEntryInput,
  existingLogs: AuditLogRecord[] = []
): AuditLogRecord {
  const usedIds = new Set(existingLogs.map((l) => l.id));
  const id = generateUniqueId('LOG', usedIds);
  const cleanActorName =
    (params.actorName || profile.name || 'Pengurus').trim().slice(0, 120) || 'Pengurus';
  const cleanActorRole =
    (params.actorRole || profile.role || 'Administrator').trim().slice(0, 120) || 'Administrator';
  const cleanActorEmail = (params.actorEmail ?? profile.email ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 160);
  return {
    id,
    action: params.action,
    module: params.module,
    summary: params.summary.trim().slice(0, 400) || 'Aktivitas tercatat',
    ...(params.targetId?.trim() ? { targetId: params.targetId.trim().slice(0, 64) } : {}),
    ...(params.targetName?.trim() ? { targetName: params.targetName.trim().slice(0, 160) } : {}),
    actorName: cleanActorName,
    actorRole: cleanActorRole,
    ...(cleanActorEmail ? { actorEmail: cleanActorEmail } : {}),
    timestamp: new Date().toISOString(),
  };
}

function mergeAuditLogArrays(
  existing: AuditLogRecord[] = [],
  incoming: AuditLogRecord[] = []
): AuditLogRecord[] {
  const byId = new Map<string, AuditLogRecord>();
  for (const item of existing) {
    if (item && typeof item.id === 'string' && item.id) {
      byId.set(item.id, item);
    }
  }
  for (const item of incoming) {
    if (item && typeof item.id === 'string' && item.id) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
    .slice(0, 500);
}

function mapAuditActionToAccessMethod(action: AuditActionType): AccessLogMethod {
  switch (action) {
    case 'CREATE':
      return 'Tambah Data';
    case 'UPDATE':
      return 'Ubah Data';
    case 'DELETE':
      return 'Hapus Data';
    case 'APPROVE':
      return 'Setujui';
    case 'REJECT':
      return 'Tolak';
    case 'BACKUP':
      return 'Backup';
    case 'RESTORE':
      return 'Restore';
    case 'AUTH':
    default:
      return 'Sistem';
  }
}

function withAuditLog(
  prev: SismaState,
  next: SismaState,
  params: AuditEntryInput
): SismaState {
  const prevLogs = Array.isArray(prev.auditLogs) ? prev.auditLogs : [];
  const entry = buildAuditEntry(prev.profile, params, prevLogs);
  return {
    ...next,
    auditLogs: [entry, ...prevLogs].slice(0, 500),
  };
}

function syncArisanWithMembers(
  members: MemberRecord[],
  arisan: SismaState['arisan'],
  renamedMap?: Map<string, string>
): SismaState['arisan'] {
  const existing = Array.isArray(arisan.participants) ? arisan.participants : [];
  const usedParticipantIds = new Set<string>();
  const matchedExistingIds = new Set<string>();

  const findMatch = (member: MemberRecord): ArisanParticipant | undefined => {
    const memberNia = member.nia?.trim().toLowerCase();
    const memberKey = normalizeMemberNameKey(member.name);
    const oldName = renamedMap?.get(member.id);
    const oldKey = oldName ? normalizeMemberNameKey(oldName) : '';

    // 1. Match by deterministic ID (`ARS-${member.id}`)
    const byDetId = existing.find(
      (p) => !matchedExistingIds.has(p.id) && p.id === `ARS-${member.id}`
    );
    if (byDetId) return byDetId;

    // 2. Match by NIA / memberNumber
    if (memberNia) {
      const byNia = existing.find(
        (p) =>
          !matchedExistingIds.has(p.id) &&
          p.memberNumber &&
          p.memberNumber.trim().toLowerCase() === memberNia
      );
      if (byNia) return byNia;
    }

    // 3. Match by previous name if member was just renamed
    if (oldKey) {
      const byOldName = existing.find(
        (p) =>
          !matchedExistingIds.has(p.id) &&
          normalizeMemberNameKey(p.memberName) === oldKey
      );
      if (byOldName) return byOldName;
    }

    // 4. Match by normalized current name
    return existing.find(
      (p) =>
        !matchedExistingIds.has(p.id) &&
        normalizeMemberNameKey(p.memberName) === memberKey
    );
  };

  const syncedParticipants: ArisanParticipant[] = members.map((member) => {
    const prev = findMatch(member);
    if (prev) {
      matchedExistingIds.add(prev.id);
      const id = usedParticipantIds.has(prev.id)
        ? generateUniqueId('ARS', usedParticipantIds)
        : prev.id;
      usedParticipantIds.add(id);
      return {
        ...prev,
        id,
        memberName: member.name,
        division: member.division,
        role: member.position,
        memberNumber: member.nia,
        phone: member.phone,
      };
    }

    const baseId = `ARS-${member.id}`;
    const id = usedParticipantIds.has(baseId)
      ? generateUniqueId('ARS', usedParticipantIds)
      : baseId;
    usedParticipantIds.add(id);
    return {
      id,
      memberName: member.name,
      division: member.division,
      role: member.position,
      memberNumber: member.nia,
      phone: member.phone,
      paid: false,
    };
  });

  return {
    ...arisan,
    participants: syncedParticipants,
    expenses: Array.isArray(arisan.expenses)
      ? ensureUniqueIds(arisan.expenses, 'EXP')
      : [],
  };
}

function normalizeAvatarUrl(url?: string | null): string {
  if (!url) return '';
  if (isDefaultBundledAvatarUrl(url)) {
    return INITIAL_SISMA_STATE.profile.avatarUrl;
  }
  return url;
}

function isGenericAdminEmail(email: string): boolean {
  const norm = email.trim().toLowerCase();
  return !norm || norm === 'admin@hijratulfata.org' || norm === 'admin@gmail.com';
}

function isGenericAdminDisplayName(name?: string | null): boolean {
  const norm = (name || '').trim().toLowerCase();
  return !norm || norm === 'administrator' || norm === 'admin majlis' || norm === 'wais alqorni';
}

function isPrimaryAdminProfileEmail(email: string): boolean {
  const norm = email.trim().toLowerCase();
  if (isGenericAdminEmail(norm)) return true;
  const savedAdminEmail = getSavedAdminOrgMeta()?.adminEmail?.trim().toLowerCase() || '';
  return !savedAdminEmail || norm === savedAdminEmail;
}

function isAdminIdentityProfile(profile: AdminProfile, members: MemberRecord[]): boolean {
  const sessionKind = getSavedSessionKind();
  if (sessionKind === 'admin') return true;
  if (sessionKind === 'member') return false;

  const email = profile.email.trim().toLowerCase();
  if (email === 'admin@hijratulfata.org' || email === 'admin@gmail.com') {
    return true;
  }
  const matchesMember = members.some(
    (m) => Boolean(email) && m.email.trim().toLowerCase() === email
  );
  if (matchesMember) {
    return false;
  }
  const savedAdminEmail = getSavedAdminOrgMeta()?.adminEmail?.trim().toLowerCase();
  if (savedAdminEmail && email === savedAdminEmail) {
    return true;
  }
  return isManagerRole(profile.role);
}

function getNormalizedSavedAvatars(): Record<string, string> {
  const raw = getAllSavedUserAvatars();
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    normalized[k] = normalizeAvatarUrl(v);
  }
  return normalized;
}

function extractSharedData(state: SismaState): SharedSismaData {
  const savedOrg = getSavedAdminOrgMeta();
  const isAdminSession = isAdminIdentityProfile(state.profile, state.members);
  const avatars = getNormalizedSavedAvatars();

  const adminEmailKey = state.profile.email.trim().toLowerCase();
  const isPrimaryOrgOwner = isAdminSession && isPrimaryAdminProfileEmail(adminEmailKey);

  if (isAdminSession) {
    const normalizedAdminAvatar = normalizeAvatarUrl(state.profile.avatarUrl);
    if (adminEmailKey) {
      avatars[adminEmailKey] = normalizedAdminAvatar;
    }
    if (isGenericAdminEmail(adminEmailKey)) {
      avatars['admin@hijratulfata.org'] = normalizedAdminAvatar;
    }
  } else {
    const memberEmailKey = adminEmailKey;
    if (memberEmailKey && state.profile.avatarUrl !== undefined) {
      const existing = avatars[memberEmailKey];
      if (existing === undefined || state.profile.avatarUrl !== '') {
        avatars[memberEmailKey] = normalizeAvatarUrl(state.profile.avatarUrl);
      }
    }
  }

  const organization: SharedOrganizationMeta = isPrimaryOrgOwner
    ? {
        organizationName: state.profile.organizationName,
        period: state.profile.period,
        adminName: state.profile.name,
        adminRole: state.profile.role,
        adminEmail: state.profile.email,
        adminAvatarUrl: normalizeAvatarUrl(state.profile.avatarUrl),
        ...(state.profile.letterLogoDataUrl !== undefined
          ? { letterLogoDataUrl: state.profile.letterLogoDataUrl }
          : savedOrg?.letterLogoDataUrl !== undefined
            ? { letterLogoDataUrl: savedOrg.letterLogoDataUrl }
            : {}),
        ...(state.profile.kopSurat !== undefined
          ? { kopSurat: state.profile.kopSurat }
          : savedOrg?.kopSurat !== undefined
            ? { kopSurat: savedOrg.kopSurat }
            : {}),
      }
    : {
        organizationName: state.profile.organizationName,
        period: state.profile.period,
        ...(savedOrg?.adminName !== undefined ? { adminName: savedOrg.adminName } : {}),
        ...(savedOrg?.adminRole !== undefined ? { adminRole: savedOrg.adminRole } : {}),
        ...(savedOrg?.adminEmail !== undefined ? { adminEmail: savedOrg.adminEmail } : {}),
        ...(savedOrg?.adminAvatarUrl !== undefined
          ? { adminAvatarUrl: normalizeAvatarUrl(savedOrg.adminAvatarUrl) }
          : {}),
        ...(savedOrg?.letterLogoDataUrl !== undefined
          ? { letterLogoDataUrl: savedOrg.letterLogoDataUrl }
          : state.profile.letterLogoDataUrl !== undefined
            ? { letterLogoDataUrl: state.profile.letterLogoDataUrl }
            : {}),
        ...(savedOrg?.kopSurat !== undefined
          ? { kopSurat: savedOrg.kopSurat }
          : state.profile.kopSurat !== undefined
            ? { kopSurat: state.profile.kopSurat }
            : {}),
      };

  return {
    activities: state.activities,
    members: state.members,
    assets: state.assets,
    visitors: state.visitors,
    arisan: state.arisan,
    sekretarisDocs: Array.isArray(state.sekretarisDocs)
      ? state.sekretarisDocs
      : INITIAL_SISMA_STATE.sekretarisDocs ?? [],
    bendaharaUtamaRecords: Array.isArray(state.bendaharaUtamaRecords)
      ? state.bendaharaUtamaRecords
      : INITIAL_SISMA_STATE.bendaharaUtamaRecords ?? [],
    bendaharaKegiatanRecords: Array.isArray(state.bendaharaKegiatanRecords)
      ? state.bendaharaKegiatanRecords
      : INITIAL_SISMA_STATE.bendaharaKegiatanRecords ?? [],
    paymentSubmissions: Array.isArray(state.paymentSubmissions)
      ? state.paymentSubmissions
      : [],
    supportTickets: Array.isArray(state.supportTickets)
      ? state.supportTickets
      : DEFAULT_SUPPORT_TICKETS,
    passwordResetRequests: Array.isArray(state.passwordResetRequests)
      ? state.passwordResetRequests
      : [],
    ...(Array.isArray(state.qosidahItems)
      ? { qosidahItems: state.qosidahItems.slice(0, 500) }
      : {}),
    auditLogs: Array.isArray(state.auditLogs) ? state.auditLogs.slice(0, 500) : [],
    organization,
    ...(Object.keys(avatars).length > 0 ? { userAvatars: avatars } : {}),
  };
}

function normalizeSharedData(raw: SharedSismaData): SharedSismaData {
  const members = Array.isArray(raw.members)
    ? ensureUniqueIds(raw.members, 'AGT').map((m) => ({
        ...m,
        arrearsAmount: typeof m.arrearsAmount === 'number' ? m.arrearsAmount : 0,
        arrearsNote: m.arrearsNote ?? '',
      }))
    : INITIAL_SISMA_STATE.members;

  const activities = Array.isArray(raw.activities)
    ? ensureUniqueIds(raw.activities, 'ACT').filter((a) => !isLegacyDemoActivity(a))
    : INITIAL_SISMA_STATE.activities;

  const assets = Array.isArray(raw.assets)
    ? ensureUniqueIds(raw.assets, 'AST')
    : INITIAL_SISMA_STATE.assets;

  const visitors = Array.isArray(raw.visitors)
    ? ensureUniqueIds(raw.visitors, 'TM')
    : INITIAL_SISMA_STATE.visitors;

  const baseArisan =
    raw.arisan && Array.isArray(raw.arisan.participants)
      ? {
          ...INITIAL_SISMA_STATE.arisan,
          ...raw.arisan,
          periodLabel: normalizeArisanPeriodLabel(raw.arisan.periodLabel),
          participants: ensureUniqueIds(raw.arisan.participants, 'ARS'),
          expenses: Array.isArray(raw.arisan.expenses)
            ? ensureUniqueIds(raw.arisan.expenses, 'EXP')
            : [],
          contributionAmount:
            typeof raw.arisan.contributionAmount === 'number' &&
            raw.arisan.contributionAmount > 0
              ? raw.arisan.contributionAmount
              : INITIAL_SISMA_STATE.arisan.contributionAmount,
        }
      : INITIAL_SISMA_STATE.arisan;

  const arisan = syncArisanWithMembers(members, baseArisan);
  const sekretarisDocs = Array.isArray(raw.sekretarisDocs)
    ? ensureUniqueIds(raw.sekretarisDocs, 'SEK').slice(0, 1000)
    : INITIAL_SISMA_STATE.sekretarisDocs ?? [];
  const bendaharaUtamaRecords = Array.isArray(raw.bendaharaUtamaRecords)
    ? ensureUniqueIds(raw.bendaharaUtamaRecords, 'BU')
        .filter((r) => !isLegacyDemoBendaharaUtama(r))
        .slice(0, 1000)
    : INITIAL_SISMA_STATE.bendaharaUtamaRecords ?? [];
  const bendaharaKegiatanRecords = Array.isArray(raw.bendaharaKegiatanRecords)
    ? ensureUniqueIds(raw.bendaharaKegiatanRecords, 'BK')
        .filter((r) => !isLegacyDemoBendaharaKegiatan(r))
        .slice(0, 1000)
    : INITIAL_SISMA_STATE.bendaharaKegiatanRecords ?? [];
  const paymentSubmissions = Array.isArray(raw.paymentSubmissions)
    ? ensureUniqueIds(raw.paymentSubmissions, 'PAY').slice(0, 150)
    : [];
  const supportTickets = Array.isArray(raw.supportTickets)
    ? ensureUniqueIds(raw.supportTickets, 'ADU').slice(0, 200)
    : DEFAULT_SUPPORT_TICKETS;
  const passwordResetRequests = Array.isArray(raw.passwordResetRequests)
    ? ensureUniqueIds(raw.passwordResetRequests, 'RST').slice(0, 200)
    : [];
  const qosidahItems = Array.isArray(raw.qosidahItems)
    ? ensureUniqueIds(raw.qosidahItems, 'QSD').slice(0, 500)
    : undefined;
  const auditLogs = Array.isArray(raw.auditLogs)
    ? ensureUniqueIds(raw.auditLogs, 'LOG')
        .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
        .slice(0, 500)
    : [];

  let normalizedAvatars: Record<string, string> | undefined;
  if (raw.userAvatars && typeof raw.userAvatars === 'object' && !Array.isArray(raw.userAvatars)) {
    normalizedAvatars = {};
    for (const [k, v] of Object.entries(raw.userAvatars)) {
      const key = k.trim().toLowerCase();
      if (key && typeof v === 'string') {
        normalizedAvatars[key] = normalizeAvatarUrl(v);
      }
    }
  }

  return {
    activities,
    members,
    assets,
    visitors,
    arisan,
    sekretarisDocs,
    bendaharaUtamaRecords,
    bendaharaKegiatanRecords,
    paymentSubmissions,
    supportTickets,
    passwordResetRequests,
    ...(qosidahItems !== undefined ? { qosidahItems } : {}),
    auditLogs,
    organization: raw.organization
      ? {
          organizationName:
            raw.organization.organizationName || INITIAL_SISMA_STATE.profile.organizationName,
          period: raw.organization.period || INITIAL_SISMA_STATE.profile.period,
          ...(typeof raw.organization.adminName === 'string'
            ? {
                adminName:
                  raw.organization.adminName.trim().toLowerCase() === 'wais alqorni'
                    ? 'Administrator'
                    : raw.organization.adminName,
              }
            : {}),
          ...(typeof raw.organization.adminRole === 'string'
            ? { adminRole: raw.organization.adminRole }
            : {}),
          ...(typeof raw.organization.adminEmail === 'string'
            ? { adminEmail: raw.organization.adminEmail }
            : {}),
          ...(typeof raw.organization.adminAvatarUrl === 'string'
            ? { adminAvatarUrl: normalizeAvatarUrl(raw.organization.adminAvatarUrl) }
            : {}),
          ...(typeof raw.organization.letterLogoDataUrl === 'string'
            ? { letterLogoDataUrl: raw.organization.letterLogoDataUrl }
            : {}),
          ...(raw.organization.kopSurat && typeof raw.organization.kopSurat === 'object'
            ? { kopSurat: normalizeKopSurat(raw.organization.kopSurat) }
            : {}),
        }
      : undefined,
    ...(normalizedAvatars ? { userAvatars: normalizedAvatars } : {}),
  };
}

function loadInitialState(): SismaState {
  const defaultSyncedArisan = syncArisanWithMembers(
    INITIAL_SISMA_STATE.members,
    INITIAL_SISMA_STATE.arisan
  );
  const savedOrg = getSavedAdminOrgMeta();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const sanitizedSavedAdminName =
        savedOrg?.adminName &&
        savedOrg.adminName.trim().toLowerCase() !== 'wais alqorni'
          ? savedOrg.adminName
          : INITIAL_SISMA_STATE.profile.name;
      const initialProfile: AdminProfile = {
        ...INITIAL_SISMA_STATE.profile,
        ...(savedOrg
          ? {
              organizationName:
                savedOrg.organizationName || INITIAL_SISMA_STATE.profile.organizationName,
              period: savedOrg.period || INITIAL_SISMA_STATE.profile.period,
              name: sanitizedSavedAdminName,
              role: savedOrg.adminRole || INITIAL_SISMA_STATE.profile.role,
              email: savedOrg.adminEmail || INITIAL_SISMA_STATE.profile.email,
              avatarUrl:
                savedOrg.adminAvatarUrl !== undefined
                  ? normalizeAvatarUrl(savedOrg.adminAvatarUrl)
                  : INITIAL_SISMA_STATE.profile.avatarUrl,
              ...(savedOrg.letterLogoDataUrl !== undefined
                ? { letterLogoDataUrl: savedOrg.letterLogoDataUrl }
                : {}),
              ...(savedOrg.kopSurat !== undefined
                ? { kopSurat: normalizeKopSurat(savedOrg.kopSurat) }
                : {}),
            }
          : {}),
      };
      const savedAvatar =
        getSavedUserAvatar(initialProfile.email) ??
        (isGenericAdminEmail(initialProfile.email)
          ? getSavedUserAvatar('admin@hijratulfata.org')
          : null);
      if (savedAvatar !== null) {
        initialProfile.avatarUrl = normalizeAvatarUrl(savedAvatar);
      }
      return {
        ...INITIAL_SISMA_STATE,
        profile: initialProfile,
        arisan: defaultSyncedArisan,
      };
    }
    const parsed = JSON.parse(raw) as Partial<SismaState>;
    const hydratedMembers = Array.isArray(parsed.members)
      ? ensureUniqueIds(parsed.members, 'AGT').map((m) => {
          if (typeof m.arrearsAmount === 'number') return m;
          const seed = INITIAL_SISMA_STATE.members.find((s) => s.id === m.id);
          return {
            ...m,
            arrearsAmount: seed?.arrearsAmount ?? 0,
            arrearsNote: m.arrearsNote ?? seed?.arrearsNote ?? '',
          };
        })
      : INITIAL_SISMA_STATE.members;
    const baseArisan =
      parsed.arisan && Array.isArray(parsed.arisan.participants)
        ? {
            ...INITIAL_SISMA_STATE.arisan,
            ...parsed.arisan,
            participants: ensureUniqueIds(parsed.arisan.participants, 'ARS'),
            expenses: Array.isArray(parsed.arisan.expenses)
              ? ensureUniqueIds(parsed.arisan.expenses, 'EXP')
              : INITIAL_SISMA_STATE.arisan.expenses ?? [],
            contributionAmount:
              typeof parsed.arisan.contributionAmount === 'number' &&
              parsed.arisan.contributionAmount > 0
                ? parsed.arisan.contributionAmount
                : INITIAL_SISMA_STATE.arisan.contributionAmount,
          }
        : INITIAL_SISMA_STATE.arisan;
    const mergedProfile = { ...INITIAL_SISMA_STATE.profile, ...(parsed.profile ?? {}) };
    mergedProfile.avatarUrl = normalizeAvatarUrl(mergedProfile.avatarUrl);
    const isAdminSession = isAdminIdentityProfile(mergedProfile, hydratedMembers);
    const mergedEmailNorm = mergedProfile.email.trim().toLowerCase();
    const matchedSelfMember = !isGenericAdminEmail(mergedEmailNorm)
      ? hydratedMembers.find((m) => m.email.trim().toLowerCase() === mergedEmailNorm)
      : undefined;
    if (isAdminSession && mergedProfile.name.trim().toLowerCase() === 'wais alqorni') {
      mergedProfile.name = 'Administrator';
    }
    if (
      isAdminSession &&
      matchedSelfMember?.name?.trim() &&
      isGenericAdminDisplayName(mergedProfile.name)
    ) {
      mergedProfile.name = matchedSelfMember.name.trim();
    }
    const savedAvatar =
      getSavedUserAvatar(mergedProfile.email) ??
      (isAdminSession && isGenericAdminEmail(mergedProfile.email)
        ? getSavedUserAvatar('admin@hijratulfata.org')
        : null);
    if (savedAvatar !== null) {
      mergedProfile.avatarUrl = normalizeAvatarUrl(savedAvatar);
    }
    if (isAdminSession && (!savedOrg || savedOrg.adminName?.trim().toLowerCase() === 'wais alqorni')) {
      saveAdminOrgMeta({
        organizationName: mergedProfile.organizationName,
        period: mergedProfile.period,
        adminName: mergedProfile.name,
        adminRole: mergedProfile.role,
        adminEmail: mergedProfile.email,
        adminAvatarUrl: mergedProfile.avatarUrl,
      });
    }
    return {
      profile: mergedProfile,
      activities: Array.isArray(parsed.activities)
        ? ensureUniqueIds(parsed.activities, 'ACT').filter((a) => !isLegacyDemoActivity(a))
        : INITIAL_SISMA_STATE.activities,
      members: hydratedMembers,
      assets: Array.isArray(parsed.assets)
        ? ensureUniqueIds(parsed.assets, 'AST')
        : INITIAL_SISMA_STATE.assets,
      visitors: Array.isArray(parsed.visitors)
        ? ensureUniqueIds(parsed.visitors, 'TM')
        : INITIAL_SISMA_STATE.visitors,
      arisan: syncArisanWithMembers(hydratedMembers, baseArisan),
      sekretarisDocs: Array.isArray(parsed.sekretarisDocs)
        ? ensureUniqueIds(parsed.sekretarisDocs, 'SEK').slice(0, 1000)
        : INITIAL_SISMA_STATE.sekretarisDocs ?? [],
      bendaharaUtamaRecords: Array.isArray(parsed.bendaharaUtamaRecords)
        ? ensureUniqueIds(parsed.bendaharaUtamaRecords, 'BU')
            .filter((r) => !isLegacyDemoBendaharaUtama(r))
            .slice(0, 1000)
        : INITIAL_SISMA_STATE.bendaharaUtamaRecords ?? [],
      bendaharaKegiatanRecords: Array.isArray(parsed.bendaharaKegiatanRecords)
        ? ensureUniqueIds(parsed.bendaharaKegiatanRecords, 'BK')
            .filter((r) => !isLegacyDemoBendaharaKegiatan(r))
            .slice(0, 1000)
        : INITIAL_SISMA_STATE.bendaharaKegiatanRecords ?? [],
      paymentSubmissions: Array.isArray(parsed.paymentSubmissions)
        ? ensureUniqueIds(parsed.paymentSubmissions, 'PAY').slice(0, 150)
        : [],
      supportTickets: Array.isArray(parsed.supportTickets)
        ? ensureUniqueIds(parsed.supportTickets, 'ADU').slice(0, 200)
        : loadLegacyTicketsFallback(),
      passwordResetRequests: Array.isArray(parsed.passwordResetRequests)
        ? ensureUniqueIds(parsed.passwordResetRequests, 'RST').slice(0, 200)
        : [],
      qosidahItems: Array.isArray(parsed.qosidahItems)
        ? ensureUniqueIds(parsed.qosidahItems, 'QSD').slice(0, 500)
        : [],
      auditLogs: Array.isArray(parsed.auditLogs)
        ? ensureUniqueIds(parsed.auditLogs, 'LOG')
            .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
            .slice(0, 300)
        : [],
    };
  } catch {
    return {
      ...INITIAL_SISMA_STATE,
      arisan: defaultSyncedArisan,
      sekretarisDocs: INITIAL_SISMA_STATE.sekretarisDocs ?? [],
      bendaharaUtamaRecords: INITIAL_SISMA_STATE.bendaharaUtamaRecords ?? [],
      bendaharaKegiatanRecords: INITIAL_SISMA_STATE.bendaharaKegiatanRecords ?? [],
      paymentSubmissions: [],
      supportTickets: loadLegacyTicketsFallback(),
      passwordResetRequests: [],
      qosidahItems: [],
      auditLogs: [],
    };
  }
}

export function useSismaStore(
  authToken?: string | null,
  firebaseSession?: FirebaseSessionContext
) {
  const [state, setState] = useState<SismaState>(loadInitialState);
  const [registeredAccounts, setRegisteredAccounts] = useState<RegisteredAccountRecord[]>([]);
  const registeredAccountsRef = useRef<RegisteredAccountRecord[]>([]);
  const scheduleFirestorePushRef = useRef<
    ((
      keys?: (keyof SharedSismaData)[],
      options?: { allowDeletesForSections?: SismaSyncSection[] }
    ) => void) | null
  >(null);

  const clientIdRef = useRef<string>(generateClientId());
  const authTokenRef = useRef<string | null>(authToken ?? null);
  authTokenRef.current = authToken ?? null;
  const firebaseSessionRef = useRef<FirebaseSessionContext | undefined>(firebaseSession);
  firebaseSessionRef.current = firebaseSession;
  const firestoreCacheRef = useRef(createRemoteFirestoreCache());
  const firestoreDirtySectionsRef = useRef<Set<SismaSyncSection>>(new Set());
  const firestoreDeleteSectionsRef = useRef<Set<SismaSyncSection>>(new Set());
  const firestoreInFlightSectionsRef = useRef<Map<SismaSyncSection, number>>(new Map());
  const firestoreWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const firestoreSyncTimerRef = useRef<number | null>(null);
  const firestoreRetryTimerRef = useRef<number | null>(null);
  const firestoreSeededRef = useRef<boolean>(false);
  const purgedLegacyDemoKeysRef = useRef<Set<string>>(new Set());
  const pendingFullReplaceRef = useRef<boolean>(false);
  const pendingServerInitMembersRef = useRef<MemberRecord[] | null>(null);
  const pendingServerInitUpdatedAtRef = useRef<string | null>(null);
  const pendingServerInitVersionRef = useRef<number>(0);
  const pendingServerInitSnapshotRef = useRef<{
    data: SharedSismaData;
    version: number;
    updatedAt: string | null;
  } | null>(null);
  const hasAuthoritativeServerStateRef = useRef<boolean>(false);
  const serverCloudBackedRef = useRef<boolean>(false);
  const pendingDeletedIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const pendingReplaceAllRef = useRef<boolean>(false);
  const deferredFetchRetryTimerRef = useRef<number | null>(null);
  const deletedMemberIdsRef = useRef<Map<string, number>>(loadPersistedDeletedMemberIds());
  const deletedArisanParticipantIdsRef = useRef<Map<string, number>>(new Map());
  const deletedCollectionIdsRef = useRef<Map<string, Map<string, number>>>(new Map());
  const stateRef = useRef<SismaState>(state);
  stateRef.current = state;

  const serverVersionRef = useRef<number>(0);
  const serverUpdatedAtRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const dirtyKeysRef = useRef<Set<keyof SharedSismaData>>(new Set());
  const pendingPushRef = useRef<SharedSismaData | null>(null);
  const isPushingRef = useRef<boolean>(false);
  const pushRetryTimerRef = useRef<number | null>(null);
  const isFetchingSnapshotRef = useRef<boolean>(false);
  const fetchSeqRef = useRef<number>(0);
  const seededAttemptedRef = useRef<boolean>(false);
  const warnedNoCloudPersistenceRef = useRef<boolean>(false);
  const lastForcedSyncKeyRef = useRef<string>('');
  const submittedResetIdsRef = useRef<Set<string>>(new Set());
  const importedServerResetIdsRef = useRef<Set<string>>(new Set());
  const protectedResetUntilRef = useRef<Map<string, number>>(new Map());

  const recordPendingDeletedId = useCallback((sectionKey: string, id: string) => {
    if (!sectionKey || !id) return;
    let set = pendingDeletedIdsRef.current.get(sectionKey);
    if (!set) {
      set = new Set<string>();
      pendingDeletedIdsRef.current.set(sectionKey, set);
    }
    set.add(id);
  }, []);

  const pruneExpiredTombstones = useCallback(() => {
    const now = Date.now();
    let membersChanged = false;
    for (const [id, until] of deletedMemberIdsRef.current.entries()) {
      if (until <= now) {
        deletedMemberIdsRef.current.delete(id);
        membersChanged = true;
      }
    }
    if (membersChanged) {
      savePersistedDeletedMemberIds(deletedMemberIdsRef.current);
    }
    for (const [id, until] of deletedArisanParticipantIdsRef.current.entries()) {
      if (until <= now) deletedArisanParticipantIdsRef.current.delete(id);
    }
    for (const [col, map] of deletedCollectionIdsRef.current.entries()) {
      for (const [id, until] of map.entries()) {
        if (until <= now) map.delete(id);
      }
      if (map.size === 0) deletedCollectionIdsRef.current.delete(col);
    }
  }, []);

  const markCollectionItemDeleted = useCallback((colKey: string, id: string, ttlMs = 60_000) => {
    if (!id) return;
    let map = deletedCollectionIdsRef.current.get(colKey);
    if (!map) {
      map = new Map<string, number>();
      deletedCollectionIdsRef.current.set(colKey, map);
    }
    map.set(id, Date.now() + ttlMs);
  }, []);

  const filterOutDeletedCollectionItems = useCallback(
    <T extends { id: string }>(colKey: string, items: T[]): T[] => {
      pruneExpiredTombstones();
      const map = deletedCollectionIdsRef.current.get(colKey);
      if (!map || map.size === 0) return items;
      return items.filter((item) => !map.has(item.id));
    },
    [pruneExpiredTombstones]
  );

  const filterOutDeletedMembers = useCallback(
    (members: MemberRecord[]): MemberRecord[] => {
      pruneExpiredTombstones();
      if (deletedMemberIdsRef.current.size === 0) return members;
      return members.filter((m) => !deletedMemberIdsRef.current.has(m.id));
    },
    [pruneExpiredTombstones]
  );

  const filterOutDeletedArisanParticipants = useCallback(
    (participants: ArisanParticipant[]): ArisanParticipant[] => {
      pruneExpiredTombstones();
      if (
        deletedArisanParticipantIdsRef.current.size === 0 &&
        deletedMemberIdsRef.current.size === 0
      ) {
        return participants;
      }
      return participants.filter((p) => {
        if (deletedArisanParticipantIdsRef.current.has(p.id)) return false;
        if (p.id.startsWith('ARS-') && deletedMemberIdsRef.current.has(p.id.slice(4))) {
          return false;
        }
        return true;
      });
    },
    [pruneExpiredTombstones]
  );

  const acquireInFlightSections = useCallback((sections: SismaSyncSection[]) => {
    for (const s of sections) {
      const cur = firestoreInFlightSectionsRef.current.get(s) ?? 0;
      firestoreInFlightSectionsRef.current.set(s, cur + 1);
    }
  }, []);

  const releaseInFlightSections = useCallback((sections: SismaSyncSection[]) => {
    for (const s of sections) {
      const cur = firestoreInFlightSectionsRef.current.get(s) ?? 0;
      if (cur <= 1) {
        firestoreInFlightSectionsRef.current.delete(s);
      } else {
        firestoreInFlightSectionsRef.current.set(s, cur - 1);
      }
    }
  }, []);

  useEffect(() => {
    setPendingSyncFlag(false);
  }, []);

  // Persist local cache safely with automatic quota fallback
  useEffect(() => {
    saveStateToLocalStorageSafe(state);
  }, [state]);

  const applyFirestorePatch = useCallback(
    (patch: FirestoreSismaPatch) => {
      const isSectionLocked = (section: SismaSyncSection): boolean =>
        firestoreDirtySectionsRef.current.has(section) ||
        (firestoreInFlightSectionsRef.current.get(section) ?? 0) > 0;

      const isGasDirectMode = Boolean(getDirectGasWebAppUrl());
      const fsMaxTs = firestoreCacheRef.current.maxServerUpdatedAtMs;
      const serverTs = serverUpdatedAtRef.current;
      const isFirestoreStrictlyNewer = fsMaxTs > 0 && (serverTs === 0 || fsMaxTs > serverTs);
      const suppressStaleNonAdminFirestore =
        !isGasDirectMode &&
        !firebaseSessionRef.current?.isAdmin &&
        serverCloudBackedRef.current &&
        hasAuthoritativeServerStateRef.current &&
        !isFirestoreStrictlyNewer;

      const allowOrg =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.organization) &&
        !isSectionLocked('organization');
      const allowActivities =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.activities) &&
        !isSectionLocked('activities');
      const allowMembers =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.members) &&
        !isSectionLocked('members');
      const allowAssets =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.assets) &&
        !isSectionLocked('assets');
      const allowVisitors =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.visitors) &&
        !isSectionLocked('visitors');
      const allowArisan =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.arisanConfig || patch.arisanParticipants || patch.arisanExpenses) &&
        !isSectionLocked('arisan');
      const allowSekretaris =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.sekretarisDocs) &&
        !isSectionLocked('sekretarisDocs');
      const allowBendaharaUtama =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.bendaharaUtamaRecords) &&
        !isSectionLocked('bendaharaUtamaRecords');
      const allowBendaharaKegiatan =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.bendaharaKegiatanRecords) &&
        !isSectionLocked('bendaharaKegiatanRecords');
      const allowPayments =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.paymentSubmissions) &&
        !isSectionLocked('paymentSubmissions');
      const allowTickets =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.supportTickets) &&
        !isSectionLocked('supportTickets');
      const allowResets =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.passwordResetRequests) &&
        !isSectionLocked('passwordResetRequests');
      const allowAuditLogs =
        !suppressStaleNonAdminFirestore &&
        Boolean(patch.auditLogs) &&
        !isSectionLocked('auditLogs');

      if (allowOrg && patch.organization) {
        const existingSavedOrg = getSavedAdminOrgMeta();
        saveAdminOrgMeta({
          organizationName: patch.organization.organizationName,
          period: patch.organization.period,
          adminName: patch.organization.adminName,
          adminRole: patch.organization.adminRole,
          ...(patch.organization.adminEmail !== undefined
            ? { adminEmail: patch.organization.adminEmail }
            : existingSavedOrg?.adminEmail !== undefined
              ? { adminEmail: existingSavedOrg.adminEmail }
              : {}),
          ...(patch.organization.adminAvatarUrl !== undefined
            ? { adminAvatarUrl: normalizeAvatarUrl(patch.organization.adminAvatarUrl) }
            : {}),
          ...(patch.organization.letterLogoDataUrl !== undefined
            ? { letterLogoDataUrl: patch.organization.letterLogoDataUrl }
            : {}),
          ...(patch.organization.kopSurat !== undefined
            ? { kopSurat: normalizeKopSurat(patch.organization.kopSurat) }
            : {}),
        });
      }

      if (patch.registeredAccounts !== undefined) {
        // Deduplicate Firestore registered_accounts by memberId/name keeping newest updatedAt
        const incomingDeduped = mergeRegisteredAccountsSmart([], patch.registeredAccounts);
        const merged = mergeRegisteredAccountsSmart(
          registeredAccountsRef.current,
          incomingDeduped.list
        );
        registeredAccountsRef.current = merged.list;
        setRegisteredAccounts(merged.list);

        if (firebaseSessionRef.current?.isAdmin && incomingDeduped.evictedEmails.length > 0) {
          for (const staleEmail of incomingDeduped.evictedEmails) {
            void deleteRegisteredAccountFromFirestore(staleEmail);
          }
        }
      }

      setState((prev) => {
        let nextProfile = prev.profile;
        if (allowOrg && patch.organization) {
          const isAdminSession =
            Boolean(firebaseSessionRef.current?.isAdmin) ||
            isAdminIdentityProfile(prev.profile, patch.members ?? prev.members);
          const org = patch.organization;
          const prevEmailKey = prev.profile.email.trim().toLowerCase();
          const orgEmailKey = (org.adminEmail || '').trim().toLowerCase();
          const isPersonalEmail =
            Boolean(prevEmailKey) &&
            prevEmailKey.includes('@') &&
            !isGenericAdminEmail(prevEmailKey);
          const isGenericOrgAccount = isGenericAdminEmail(orgEmailKey);
          const currentMembersList = patch.members ?? prev.members;
          const matchedSelfMember = isPersonalEmail
            ? currentMembersList.find((m) => m.email.trim().toLowerCase() === prevEmailKey)
            : undefined;
          const matchesOrgAdmin = isPersonalEmail
            ? Boolean(orgEmailKey) && prevEmailKey === orgEmailKey
            : !orgEmailKey || isGenericOrgAccount;

          let nextAdminName = prev.profile.name;
          let nextAdminRole = prev.profile.role;
          let nextAdminAvatar = prev.profile.avatarUrl;

          if (isAdminSession) {
            if (isPersonalEmail) {
              if (matchedSelfMember?.name?.trim()) {
                nextAdminName = matchedSelfMember.name.trim();
              } else if (matchesOrgAdmin && !isGenericAdminDisplayName(org.adminName)) {
                nextAdminName = org.adminName;
              } else if (prev.profile.name.trim().toLowerCase() === 'wais alqorni') {
                nextAdminName = 'Administrator';
              }
              if (matchesOrgAdmin && org.adminRole) {
                nextAdminRole = org.adminRole;
              }
              if (matchesOrgAdmin && org.adminAvatarUrl !== undefined) {
                nextAdminAvatar = normalizeAvatarUrl(org.adminAvatarUrl);
              }
            } else {
              if (matchesOrgAdmin && org.adminName) {
                nextAdminName =
                  org.adminName.trim().toLowerCase() === 'wais alqorni'
                    ? 'Administrator'
                    : org.adminName;
              } else if (!isGenericOrgAccount && !isGenericAdminDisplayName(prev.profile.name)) {
                nextAdminName = 'Administrator';
              }
              if (matchesOrgAdmin && org.adminRole) {
                nextAdminRole = org.adminRole;
              }
              if (matchesOrgAdmin && org.adminAvatarUrl !== undefined) {
                nextAdminAvatar = normalizeAvatarUrl(org.adminAvatarUrl);
              }
            }
          }

          nextProfile = {
            ...prev.profile,
            organizationName: org.organizationName || prev.profile.organizationName,
            period: org.period || prev.profile.period,
            ...(org.letterLogoDataUrl !== undefined
              ? { letterLogoDataUrl: org.letterLogoDataUrl }
              : {}),
            ...(org.kopSurat !== undefined
              ? { kopSurat: normalizeKopSurat(org.kopSurat) }
              : {}),
            ...(isAdminSession
              ? {
                  name: nextAdminName,
                  role: nextAdminRole,
                  avatarUrl: nextAdminAvatar,
                }
              : {}),
          };
        }

        const isFbAdmin = Boolean(firebaseSessionRef.current?.isAdmin);
        const replaceFromAuthoritativePatch = isFbAdmin || isGasDirectMode;

        const upsertById = <T extends { id: string }>(
          existing: T[],
          incoming: T[],
          prependNew = false
        ): T[] => {
          if (incoming.length === 0) return existing;
          const incomingMap = new Map(incoming.map((item) => [item.id, item]));
          const nextList = existing.map((item) => incomingMap.get(item.id) ?? item);
          const existingIds = new Set(existing.map((item) => item.id));
          const newItems = incoming.filter((item) => !existingIds.has(item.id));
          if (newItems.length === 0) return nextList;
          return prependNew ? [...newItems, ...nextList] : [...nextList, ...newItems];
        };

        const reconcileMembersEmails = (
          list: MemberRecord[],
          accounts: RegisteredAccountRecord[]
        ): { members: MemberRecord[]; changed: boolean } => {
          const byId = new Map<string, RegisteredAccountRecord>();
          const byEmail = new Map<string, RegisteredAccountRecord>();
          const byName = new Map<string, RegisteredAccountRecord>();
          for (const acc of accounts) {
            const cleanEmail = acc.email.trim().toLowerCase();
            if (!cleanEmail || isPlaceholderMemberEmail(cleanEmail)) continue;
            const accTs = getRegisteredAccountTimeMs(acc);
            if (acc.memberId?.trim()) {
              const prevAcc = byId.get(acc.memberId.trim());
              if (!prevAcc || accTs >= getRegisteredAccountTimeMs(prevAcc)) {
                byId.set(acc.memberId.trim(), acc);
              }
            }
            byEmail.set(cleanEmail, acc);
            const normName = normalizeMemberMatchName(acc.memberName);
            if (normName) {
              const prevNameAcc = byName.get(normName);
              if (!prevNameAcc || accTs >= getRegisteredAccountTimeMs(prevNameAcc)) {
                byName.set(normName, acc);
              }
            }
          }

          let changed = false;
          const next = list.map((m) => {
            const currEmail = (m.email || '').trim().toLowerCase();
            const normName = normalizeMemberMatchName(m.name);
            const matched =
              byId.get(m.id.trim()) ??
              (!isPlaceholderMemberEmail(currEmail) ? byEmail.get(currEmail) : undefined) ??
              (normName ? byName.get(normName) : undefined);

            if (matched) {
              const targetEmail = matched.email.trim().toLowerCase();
              if (currEmail !== targetEmail) {
                const currIsEmptyOrPlaceholder = !currEmail || isPlaceholderMemberEmail(currEmail);
                const matchedTs = getRegisteredAccountTimeMs(matched);
                const serverTs = serverUpdatedAtRef.current;
                const matchedIsStrictlyNewer =
                  matchedTs > 0 && (serverTs === 0 || matchedTs >= serverTs);
                if (currIsEmptyOrPlaceholder || matchedIsStrictlyNewer) {
                  changed = true;
                  return { ...m, email: targetEmail };
                }
                // Preserve newer non-placeholder email already recorded on member & clean up stale Firestore doc
                if (isFbAdmin && patch.registeredAccounts !== undefined) {
                  void deleteRegisteredAccountFromFirestore(targetEmail);
                  void recordRegisteredAccountInFirestore({
                    email: currEmail,
                    memberName: m.name,
                    memberId: m.id,
                    ...(m.phone && m.phone !== '-' ? { phone: m.phone } : {}),
                    position: m.position,
                    division: m.division,
                    registeredBy: 'self_register',
                  });
                }
                return m;
              }
              return m;
            }
            if (currEmail && isPlaceholderMemberEmail(currEmail)) {
              changed = true;
              return { ...m, email: '' };
            }
            return m;
          });
          return { members: next, changed };
        };

        const sanitizedIncomingMembers =
          allowMembers && patch.members
            ? filterOutDeletedMembers(ensureUniqueIds(patch.members, 'AGT'))
            : null;

        const baseMembers = sanitizedIncomingMembers
          ? replaceFromAuthoritativePatch
            ? sanitizedIncomingMembers
            : upsertById(prev.members, sanitizedIncomingMembers)
          : prev.members;

        const shouldReconcileRegistered =
          Boolean(sanitizedIncomingMembers) || patch.registeredAccounts !== undefined;
        const reconciled = shouldReconcileRegistered
          ? reconcileMembersEmails(baseMembers, registeredAccountsRef.current)
          : { members: baseMembers, changed: false };
        const nextMembers = reconciled.members;

        // Keep registeredAccountsRef aligned with authoritative non-placeholder member emails
        const memberSyncCandidates: RegisteredAccountRecord[] = [];
        for (const m of nextMembers) {
          const mEmail = (m.email || '').trim().toLowerCase();
          if (!mEmail || isPlaceholderMemberEmail(mEmail)) continue;
          memberSyncCandidates.push({
            id: mEmail,
            emailHash: mEmail,
            email: mEmail,
            memberName: m.name,
            memberId: m.id,
            ...(m.phone && m.phone !== '-' ? { phone: m.phone } : {}),
            position: m.position,
            division: m.division,
            registeredBy: 'self_register',
          });
        }
        if (memberSyncCandidates.length > 0 && !reconciled.changed) {
          const aligned = mergeRegisteredAccountsSmart(
            registeredAccountsRef.current,
            memberSyncCandidates,
            { replaceStaleForMatched: true }
          );
          if (aligned.evictedEmails.length > 0) {
            registeredAccountsRef.current = aligned.list;
            window.setTimeout(() => setRegisteredAccounts(aligned.list), 0);
          }
        }

        if (reconciled.changed && isFbAdmin) {
          window.setTimeout(() => {
            scheduleFirestorePushRef.current?.(['members']);
          }, 0);
        }

        let nextArisan = prev.arisan;
        if (allowArisan) {
          const sanitizedIncomingParticipants = patch.arisanParticipants
            ? filterOutDeletedArisanParticipants(ensureUniqueIds(patch.arisanParticipants, 'ARS'))
            : null;
          const nextParticipants = sanitizedIncomingParticipants
            ? replaceFromAuthoritativePatch
              ? sanitizedIncomingParticipants
              : upsertById(prev.arisan.participants, sanitizedIncomingParticipants)
            : prev.arisan.participants;
          const mergedArisan = {
            ...prev.arisan,
            ...(patch.arisanConfig
              ? {
                  currentRound: patch.arisanConfig.currentRound,
                  periodLabel: normalizeArisanPeriodLabel(patch.arisanConfig.periodLabel),
                  contributionAmount: patch.arisanConfig.contributionAmount,
                }
              : {}),
            participants: nextParticipants,
            ...(patch.arisanExpenses
              ? {
                  expenses: filterOutDeletedCollectionItems(
                    'arisan_expenses',
                    ensureUniqueIds(patch.arisanExpenses, 'EXP')
                  ),
                }
              : {}),
          };
          nextArisan = sanitizedIncomingMembers
            ? syncArisanWithMembers(nextMembers, mergedArisan)
            : mergedArisan;
        } else if (sanitizedIncomingMembers && !isSectionLocked('arisan')) {
          nextArisan = syncArisanWithMembers(nextMembers, prev.arisan);
        }

        return {
          ...prev,
          profile: nextProfile,
          ...(allowActivities && patch.activities
            ? {
                activities: filterOutDeletedCollectionItems(
                  'activities',
                  ensureUniqueIds(patch.activities, 'ACT').filter((a) => !isLegacyDemoActivity(a))
                ),
              }
            : {}),
          ...(sanitizedIncomingMembers || reconciled.changed ? { members: nextMembers } : {}),
          ...(allowAssets && patch.assets
            ? {
                assets: filterOutDeletedCollectionItems(
                  'assets',
                  ensureUniqueIds(patch.assets, 'AST')
                ),
              }
            : {}),
          ...(allowVisitors && patch.visitors
            ? {
                visitors: replaceFromAuthoritativePatch
                  ? filterOutDeletedCollectionItems(
                      'visitors',
                      ensureUniqueIds(patch.visitors, 'TM')
                    )
                  : upsertById(
                      prev.visitors,
                      filterOutDeletedCollectionItems(
                        'visitors',
                        ensureUniqueIds(patch.visitors, 'TM')
                      ),
                      true
                    ),
              }
            : {}),
          arisan: nextArisan,
          ...(allowSekretaris && patch.sekretarisDocs
            ? {
                sekretarisDocs: filterOutDeletedCollectionItems(
                  'sekretaris_docs',
                  ensureUniqueIds(patch.sekretarisDocs, 'SEK')
                ),
              }
            : {}),
          ...(allowBendaharaUtama && patch.bendaharaUtamaRecords
            ? {
                bendaharaUtamaRecords: filterOutDeletedCollectionItems(
                  'bendahara_utama',
                  ensureUniqueIds(patch.bendaharaUtamaRecords, 'BU').filter(
                    (r) => !isLegacyDemoBendaharaUtama(r)
                  )
                ),
              }
            : {}),
          ...(allowBendaharaKegiatan && patch.bendaharaKegiatanRecords
            ? {
                bendaharaKegiatanRecords: filterOutDeletedCollectionItems(
                  'bendahara_kegiatan',
                  ensureUniqueIds(patch.bendaharaKegiatanRecords, 'BK').filter(
                    (r) => !isLegacyDemoBendaharaKegiatan(r)
                  )
                ),
              }
            : {}),
          ...(allowPayments && patch.paymentSubmissions
            ? {
                paymentSubmissions: replaceFromAuthoritativePatch
                  ? filterOutDeletedCollectionItems(
                      'payment_submissions',
                      ensureUniqueIds(patch.paymentSubmissions, 'PAY')
                    )
                  : upsertById(
                      prev.paymentSubmissions || [],
                      filterOutDeletedCollectionItems(
                        'payment_submissions',
                        ensureUniqueIds(patch.paymentSubmissions, 'PAY')
                      ),
                      true
                    ).slice(0, 150),
              }
            : {}),
          ...(allowTickets && patch.supportTickets
            ? {
                supportTickets: replaceFromAuthoritativePatch
                  ? filterOutDeletedCollectionItems(
                      'support_tickets',
                      ensureUniqueIds(patch.supportTickets, 'ADU')
                    )
                  : upsertById(
                      prev.supportTickets || [],
                      filterOutDeletedCollectionItems(
                        'support_tickets',
                        ensureUniqueIds(patch.supportTickets, 'ADU')
                      ),
                      true
                    ).slice(0, 200),
              }
            : {}),
          ...(allowResets && patch.passwordResetRequests
            ? {
                passwordResetRequests: (() => {
                  const incoming = filterOutDeletedCollectionItems(
                    'password_resets',
                    ensureUniqueIds(patch.passwordResetRequests, 'RST')
                  );
                  if (!replaceFromAuthoritativePatch) {
                    return upsertById(prev.passwordResetRequests || [], incoming, true).slice(
                      0,
                      200
                    );
                  }
                  const incomingIds = new Set(incoming.map((r) => r.id));
                  const nowMs = Date.now();
                  const preservedPending = (prev.passwordResetRequests || []).filter((r) => {
                    if (r.status !== 'Menunggu' || incomingIds.has(r.id)) return false;
                    const until = protectedResetUntilRef.current.get(r.id) ?? 0;
                    if (until > nowMs) return true;
                    protectedResetUntilRef.current.delete(r.id);
                    return false;
                  });
                  return [...preservedPending, ...incoming].slice(0, 200);
                })(),
              }
            : {}),
          ...(allowAuditLogs && patch.auditLogs
            ? {
                auditLogs: ensureUniqueIds(patch.auditLogs, 'LOG')
                  .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
                  .slice(0, 300),
              }
            : {}),
        };
      });

      // Purge legacy demo records from Firestore permanently when an admin session observes them
      const activeSessForPurge = firebaseSessionRef.current;
      if (activeSessForPurge?.authReady && activeSessForPurge.user && activeSessForPurge.isAdmin) {
        const purgeTargets: Array<{
          colName: string;
          prefix: string;
          section: SismaSyncSection;
          docId: string;
        }> = [];
        for (const a of patch.activities || []) {
          if (isLegacyDemoActivity(a) && a.id) {
            purgeTargets.push({
              colName: 'activities',
              prefix: 'ACT',
              section: 'activities',
              docId: a.id,
            });
          }
        }
        for (const r of patch.bendaharaUtamaRecords || []) {
          if (isLegacyDemoBendaharaUtama(r) && r.id) {
            purgeTargets.push({
              colName: 'bendahara_utama',
              prefix: 'BU',
              section: 'bendaharaUtamaRecords',
              docId: r.id,
            });
          }
        }
        for (const r of patch.bendaharaKegiatanRecords || []) {
          if (isLegacyDemoBendaharaKegiatan(r) && r.id) {
            purgeTargets.push({
              colName: 'bendahara_kegiatan',
              prefix: 'BK',
              section: 'bendaharaKegiatanRecords',
              docId: r.id,
            });
          }
        }
        for (const target of purgeTargets) {
          const purgeKey = `${target.colName}:${target.docId}`;
          if (purgedLegacyDemoKeysRef.current.has(purgeKey)) continue;
          purgedLegacyDemoKeysRef.current.add(purgeKey);
          markCollectionItemDeleted(target.colName, target.docId);
          recordPendingDeletedId(target.section, target.docId);
          const task = async () => {
            const latest = firebaseSessionRef.current;
            if (!latest?.authReady || !latest.user || !latest.isAdmin) return;
            await deleteCollectionDocFromFirestore({
              colName: target.colName,
              docId: target.docId,
              prefix: target.prefix,
              user: latest.user,
              isAdmin: latest.isAdmin,
              cache: firestoreCacheRef.current,
            });
          };
          firestoreWriteQueueRef.current = firestoreWriteQueueRef.current.then(task, task);
        }
      }
    },
    [
      filterOutDeletedArisanParticipants,
      filterOutDeletedCollectionItems,
      filterOutDeletedMembers,
    ]
  );

  // Always listen to public non-PII organization display profile from Firebase
  useEffect(() => {
    const unsub = subscribeOrganizationMeta((org) => {
      applyFirestorePatch({ organization: org });
    });
    return () => unsub();
  }, [applyFirestorePatch]);

  // Attach authenticated Firebase Firestore realtime listeners once auth is ready
  const fbAuthReady = Boolean(firebaseSession?.authReady);
  const fbUser = firebaseSession?.user ?? null;
  const fbIsAdmin = Boolean(firebaseSession?.isAdmin);

  useEffect(() => {
    if (!fbAuthReady || !fbUser) return;
    firestoreCacheRef.current = createRemoteFirestoreCache();
    firestoreSeededRef.current = false;

    const unsub = subscribeSismaFirestore({
      user: fbUser,
      isAdmin: fbIsAdmin,
      cache: firestoreCacheRef.current,
      onPatch: applyFirestorePatch,
      onInitialOrgCheck: (orgExists) => {
        if (!orgExists && fbIsAdmin && !firestoreSeededRef.current) {
          const snapshot = extractSharedData(stateRef.current);
          if (!hasMeaningfulSharedData(snapshot)) return;
          firestoreSeededRef.current = true;
          void seedInitialFirestoreForAdmin({
            state: stateRef.current,
            user: fbUser,
            cache: firestoreCacheRef.current,
          });
        }
      },
    });

    return () => {
      unsub();
      if (firestoreSyncTimerRef.current !== null) {
        window.clearTimeout(firestoreSyncTimerRef.current);
        firestoreSyncTimerRef.current = null;
      }
      if (firestoreRetryTimerRef.current !== null) {
        window.clearTimeout(firestoreRetryTimerRef.current);
        firestoreRetryTimerRef.current = null;
      }
    };
  }, [fbAuthReady, fbUser, fbIsAdmin, applyFirestorePatch]);

  const scheduleFirestorePush = useCallback(
    (
      changedKeys?: (keyof SharedSismaData)[],
      options?: { allowDeletesForSections?: SismaSyncSection[] }
    ) => {
      // Di mode Google Sheets GAS, semua penulisan disatukan melalui pushSharedDataToServer
      // agar tidak mengirim 2 request sync/save ganda yang bertabrakan di LockService GAS.
      if (getDirectGasWebAppUrl()) return;
      const sess = firebaseSessionRef.current;
      if (!sess?.authReady || !sess.user) return;
      const validSections: SismaSyncSection[] = [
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
        'auditLogs',
      ];
      if (Array.isArray(changedKeys) && changedKeys.length > 0) {
        for (const k of changedKeys) {
          if ((validSections as string[]).includes(k)) {
            firestoreDirtySectionsRef.current.add(k as SismaSyncSection);
          }
        }
      } else {
        for (const s of validSections) {
          firestoreDirtySectionsRef.current.add(s);
        }
      }
      if (Array.isArray(options?.allowDeletesForSections)) {
        for (const sec of options.allowDeletesForSections) {
          if ((validSections as string[]).includes(sec)) {
            firestoreDeleteSectionsRef.current.add(sec);
          }
        }
      }

      if (firestoreSyncTimerRef.current !== null) {
        window.clearTimeout(firestoreSyncTimerRef.current);
      }
      firestoreSyncTimerRef.current = window.setTimeout(() => {
        firestoreSyncTimerRef.current = null;
        const latestSess = firebaseSessionRef.current;
        if (!latestSess?.authReady || !latestSess.user) return;
        const sections = Array.from(firestoreDirtySectionsRef.current);
        firestoreDirtySectionsRef.current.clear();
        const allowDeleteSectionsForThisWrite = new Set<SismaSyncSection>(
          firestoreDeleteSectionsRef.current
        );
        firestoreDeleteSectionsRef.current.clear();
        if (sections.length === 0) return;

        acquireInFlightSections(sections);

        const runTask = async () => {
          try {
            const activeSess = firebaseSessionRef.current;
            if (!activeSess?.authReady || !activeSess.user) return;
            const allowDeletesForThisWrite = pendingFullReplaceRef.current;
            if (allowDeletesForThisWrite) {
              pendingFullReplaceRef.current = false;
            }
            const result = await syncStateChangesToFirestore({
              state: stateRef.current,
              changedSections: sections,
              user: activeSess.user,
              isAdmin: activeSess.isAdmin,
              cache: firestoreCacheRef.current,
              allowDeletes: allowDeletesForThisWrite,
              ...(allowDeleteSectionsForThisWrite.size > 0
                ? { allowDeleteSections: allowDeleteSectionsForThisWrite }
                : {}),
            });
            if (!result.ok) {
              emitSyncWarning(
                !getDirectGasWebAppUrl()
                  ? 'VITE_GAS_WEBAPP_URL belum dikonfigurasi pada build frontend—data belum tersinkron ke Google Sheets.'
                  : `Sebagian data (${result.failedCount}) gagal tersimpan ke database cloud. Periksa koneksi internet atau login ulang dengan akun Google Admin—jangan tutup aplikasi sebelum tersinkron.`
              );
              for (const s of sections) {
                firestoreDirtySectionsRef.current.add(s);
                if (allowDeleteSectionsForThisWrite.has(s)) {
                  firestoreDeleteSectionsRef.current.add(s);
                }
              }
              if (firestoreRetryTimerRef.current === null) {
                firestoreRetryTimerRef.current = window.setTimeout(() => {
                  firestoreRetryTimerRef.current = null;
                  const retrySections = Array.from(firestoreDirtySectionsRef.current);
                  if (retrySections.length > 0) {
                    scheduleFirestorePush(retrySections as (keyof SharedSismaData)[]);
                  }
                }, 2500);
              }
            } else if (firestoreDirtySectionsRef.current.size === 0) {
              emitSyncWarning(null);
            }
          } finally {
            releaseInFlightSections(sections);
          }
        };

        firestoreWriteQueueRef.current = firestoreWriteQueueRef.current.then(runTask, runTask);
      }, 50);
    },
    [acquireInFlightSections, releaseInFlightSections]
  );

  scheduleFirestorePushRef.current = scheduleFirestorePush;

  const applyRegisteredAccounts = useCallback(
    (
      incoming: RegisteredAccountRecord[],
      options?: { replaceStaleForMatched?: boolean }
    ) => {
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      const merged = mergeRegisteredAccountsSmart(registeredAccountsRef.current, incoming, {
        replaceStaleForMatched: Boolean(options?.replaceStaleForMatched),
      });
      registeredAccountsRef.current = merged.list;
      setRegisteredAccounts(merged.list);

      if (firebaseSessionRef.current?.isAdmin && merged.evictedEmails.length > 0) {
        for (const staleEmail of merged.evictedEmails) {
          void deleteRegisteredAccountFromFirestore(staleEmail);
        }
      }

      const byId = new Map<string, RegisteredAccountRecord>();
      const byEmail = new Map<string, RegisteredAccountRecord>();
      const byName = new Map<string, RegisteredAccountRecord>();
      for (const acc of merged.list) {
        if (acc.memberId?.trim()) byId.set(acc.memberId.trim(), acc);
        byEmail.set(acc.email, acc);
        const normName = normalizeMemberMatchName(acc.memberName);
        if (normName && !byName.has(normName)) byName.set(normName, acc);
      }

      let changedAny = false;
      setState((prev) => {
        const nextMembers = prev.members.map((m) => {
          const currEmail = (m.email || '').trim().toLowerCase();
          const normName = normalizeMemberMatchName(m.name);
          const matched =
            byId.get(m.id.trim()) ??
            (!isPlaceholderMemberEmail(currEmail) ? byEmail.get(currEmail) : undefined) ??
            (normName ? byName.get(normName) : undefined);
          if (matched && currEmail !== matched.email) {
            changedAny = true;
            return { ...m, email: matched.email };
          }
          if (!matched && currEmail && isPlaceholderMemberEmail(currEmail)) {
            changedAny = true;
            return { ...m, email: '' };
          }
          return m;
        });
        if (!changedAny) return prev;
        return { ...prev, members: nextMembers };
      });

      if (changedAny && firebaseSessionRef.current?.isAdmin) {
        window.setTimeout(() => {
          scheduleFirestorePushRef.current?.(['members']);
        }, 0);
      }
    },
    []
  );

  const removeRegisteredAccountLocal = useCallback((email: string) => {
    const clean = (email || '').trim().toLowerCase();
    if (!clean) return;
    const nextList = registeredAccountsRef.current.filter(
      (acc) => acc.email.trim().toLowerCase() !== clean
    );
    if (nextList.length !== registeredAccountsRef.current.length) {
      registeredAccountsRef.current = nextList;
      setRegisteredAccounts(nextList);
    }
  }, []);

  const applyRemoteSharedData = useCallback(
    (incoming: SharedSismaData, version: number, updatedAt?: string | null) => {
      const normalized = normalizeSharedData(incoming);
      const filteredMembers = filterOutDeletedMembers(normalized.members);
      const filteredParticipants = filterOutDeletedArisanParticipants(
        normalized.arisan.participants
      );
      const filteredExpenses = filterOutDeletedCollectionItems(
        'arisan_expenses',
        normalized.arisan.expenses || []
      );
      const filteredActivities = filterOutDeletedCollectionItems(
        'activities',
        normalized.activities
      );
      const filteredAssets = filterOutDeletedCollectionItems('assets', normalized.assets);
      const filteredVisitors = filterOutDeletedCollectionItems('visitors', normalized.visitors);
      const filteredSekretaris = filterOutDeletedCollectionItems(
        'sekretaris_docs',
        normalized.sekretarisDocs ?? []
      );
      const filteredBendaharaUtama = filterOutDeletedCollectionItems(
        'bendahara_utama',
        normalized.bendaharaUtamaRecords ?? []
      );
      const filteredBendaharaKegiatan = filterOutDeletedCollectionItems(
        'bendahara_kegiatan',
        normalized.bendaharaKegiatanRecords ?? []
      );
      const filteredPayments = filterOutDeletedCollectionItems(
        'payment_submissions',
        normalized.paymentSubmissions ?? []
      );
      const filteredTickets = filterOutDeletedCollectionItems(
        'support_tickets',
        normalized.supportTickets ?? []
      );
      const filteredResets = filterOutDeletedCollectionItems(
        'password_resets',
        normalized.passwordResetRequests ?? []
      );
      const filteredQosidah =
        normalized.qosidahItems !== undefined
          ? filterOutDeletedCollectionItems('qosidah', normalized.qosidahItems)
          : undefined;
      const sanitizedNormalized: SharedSismaData = {
        ...normalized,
        activities: filteredActivities,
        members: filteredMembers,
        assets: filteredAssets,
        visitors: filteredVisitors,
        arisan:
          filteredMembers.length !== normalized.members.length ||
          filteredParticipants.length !== normalized.arisan.participants.length
            ? syncArisanWithMembers(filteredMembers, {
                ...normalized.arisan,
                participants: filteredParticipants,
                expenses: filteredExpenses,
              })
            : {
                ...normalized.arisan,
                expenses: filteredExpenses,
              },
        sekretarisDocs: filteredSekretaris,
        bendaharaUtamaRecords: filteredBendaharaUtama,
        bendaharaKegiatanRecords: filteredBendaharaKegiatan,
        paymentSubmissions: filteredPayments,
        supportTickets: filteredTickets,
        passwordResetRequests: filteredResets,
        ...(filteredQosidah !== undefined ? { qosidahItems: filteredQosidah } : {}),
      };

      if (version >= 1) {
        hasAuthoritativeServerStateRef.current = true;
      }
      if (version > serverVersionRef.current) {
        serverVersionRef.current = version;
      }
      if (typeof updatedAt === 'string') {
        const ts = Date.parse(updatedAt);
        if (Number.isFinite(ts) && ts > serverUpdatedAtRef.current) {
          serverUpdatedAtRef.current = ts;
        }
      }
      if (sanitizedNormalized.userAvatars) {
        mergeSavedUserAvatars(sanitizedNormalized.userAvatars, normalizeAvatarUrl);
      }
      if (sanitizedNormalized.organization) {
        saveAdminOrgMeta(sanitizedNormalized.organization);
      }

      // Synchronize registeredAccountsRef immediately with updated member emails from server shared state
      // so stale old emails never shadow newly updated emails in Data Anggota (MembersView).
      const incomingAccountUpdates: RegisteredAccountRecord[] = [];
      const syncTs =
        typeof updatedAt === 'string' && updatedAt.trim()
          ? updatedAt
          : new Date().toISOString();
      for (const m of sanitizedNormalized.members) {
        const mEmail = (m.email || '').trim().toLowerCase();
        if (!mEmail || isPlaceholderMemberEmail(mEmail)) continue;
        incomingAccountUpdates.push({
          id: mEmail,
          emailHash: mEmail,
          email: mEmail,
          memberName: m.name,
          memberId: m.id,
          ...(m.phone && m.phone !== '-' ? { phone: m.phone } : {}),
          position: m.position,
          division: m.division,
          registeredBy: 'self_register',
          updatedAt: syncTs,
        });
      }
      if (incomingAccountUpdates.length > 0) {
        const mergedReg = mergeRegisteredAccountsSmart(
          registeredAccountsRef.current,
          incomingAccountUpdates,
          { replaceStaleForMatched: true }
        );
        registeredAccountsRef.current = mergedReg.list;
        setRegisteredAccounts(mergedReg.list);
        if (firebaseSessionRef.current?.isAdmin && mergedReg.evictedEmails.length > 0) {
          for (const staleEmail of mergedReg.evictedEmails) {
            void deleteRegisteredAccountFromFirestore(staleEmail);
          }
          for (const acc of incomingAccountUpdates) {
            if (mergedReg.evictedEmails.length > 0) {
              void recordRegisteredAccountInFirestore({
                email: acc.email,
                memberName: acc.memberName,
                memberId: acc.memberId,
                phone: acc.phone,
                position: acc.position,
                division: acc.division,
                registeredBy: acc.registeredBy,
              });
            }
          }
        }
      }

      setState((prev) => {
        const org = sanitizedNormalized.organization;
        const isAdminSession = isAdminIdentityProfile(prev.profile, sanitizedNormalized.members);

      let nextName = prev.profile.name;
      let nextRole = prev.profile.role;
      let nextEmail = prev.profile.email;
      let nextAvatar = prev.profile.avatarUrl;

        if (isAdminSession) {
          const prevEmailKey = prev.profile.email.trim().toLowerCase();
          const orgEmailKey = (org?.adminEmail || '').trim().toLowerCase();
          const isPersonalEmail =
            Boolean(prevEmailKey) &&
            prevEmailKey.includes('@') &&
            !isGenericAdminEmail(prevEmailKey);
          const isGenericOrgAccount = isGenericAdminEmail(orgEmailKey);
          const matchedSelfMember = isPersonalEmail
            ? sanitizedNormalized.members.find(
                (m) => m.email.trim().toLowerCase() === prevEmailKey
              )
            : undefined;
          const matchesOrgAdmin = isPersonalEmail
            ? Boolean(orgEmailKey) && prevEmailKey === orgEmailKey
            : !orgEmailKey || isGenericOrgAccount;

          if (matchesOrgAdmin) {
            if (isPersonalEmail) {
              if (matchedSelfMember?.name?.trim()) {
                nextName = matchedSelfMember.name.trim();
              } else if (org?.adminName && !isGenericAdminDisplayName(org.adminName)) {
                nextName = org.adminName;
              } else if (nextName.trim().toLowerCase() === 'wais alqorni') {
                nextName = 'Administrator';
              }
            } else {
              if (org?.adminName) {
                nextName =
                  org.adminName.trim().toLowerCase() === 'wais alqorni'
                    ? 'Administrator'
                    : org.adminName;
              } else if (nextName.trim().toLowerCase() === 'wais alqorni') {
                nextName = 'Administrator';
              }
            }
            if (org?.adminRole) nextRole = org.adminRole;
            if (!isPersonalEmail && org?.adminEmail) nextEmail = org.adminEmail;
            if (org?.adminAvatarUrl !== undefined) {
              nextAvatar = normalizeAvatarUrl(org.adminAvatarUrl);
            }
            const adminAvatarKey = nextEmail.trim().toLowerCase();
            const remoteAdminAvatar =
              sanitizedNormalized.userAvatars?.[adminAvatarKey] ??
              (isGenericAdminEmail(adminAvatarKey)
                ? sanitizedNormalized.userAvatars?.['admin@hijratulfata.org']
                : undefined);
            if (remoteAdminAvatar !== undefined) {
              nextAvatar = normalizeAvatarUrl(remoteAdminAvatar);
            }
          } else {
            // Akun Administrator lain: jangan timpa email/nama/foto dengan admin lain di ProfilMajlis
            const ownRemoteAvatar = sanitizedNormalized.userAvatars?.[prevEmailKey];
            if (ownRemoteAvatar !== undefined) {
              nextAvatar = normalizeAvatarUrl(ownRemoteAvatar);
            }
            if (matchedSelfMember?.name?.trim()) {
              nextName = matchedSelfMember.name.trim();
            } else if (!isPersonalEmail && isGenericAdminDisplayName(org?.adminName) === false) {
              nextName = 'Administrator';
            }
          }
        } else {
          const emailKey = prev.profile.email.trim().toLowerCase();
          const remoteMemberAvatar = sanitizedNormalized.userAvatars?.[emailKey];
          if (remoteMemberAvatar !== undefined) {
            nextAvatar = normalizeAvatarUrl(remoteMemberAvatar);
          }
          if (emailKey && emailKey !== 'admin@hijratulfata.org' && emailKey !== 'admin@gmail.com') {
            const matchedMember = sanitizedNormalized.members.find(
              (m) => m.email.trim().toLowerCase() === emailKey
            );
            if (matchedMember) {
              if (matchedMember.name.trim()) nextName = matchedMember.name.trim();
              if (matchedMember.position.trim()) nextRole = matchedMember.position.trim();
            }
          }
        }

        const nextOrgName = org?.organizationName || prev.profile.organizationName;
        const nextPeriod = org?.period || prev.profile.period;
        const nextLetterLogo =
          org?.letterLogoDataUrl !== undefined
            ? org.letterLogoDataUrl
            : prev.profile.letterLogoDataUrl;
        const nextKopSurat =
          org?.kopSurat !== undefined
            ? normalizeKopSurat(org.kopSurat)
            : prev.profile.kopSurat;

        const profileUnchanged =
          prev.profile.name === nextName &&
          prev.profile.role === nextRole &&
          prev.profile.email === nextEmail &&
          prev.profile.avatarUrl === nextAvatar &&
          prev.profile.organizationName === nextOrgName &&
          prev.profile.period === nextPeriod &&
          prev.profile.letterLogoDataUrl === nextLetterLogo &&
          isSameKopSurat(prev.profile.kopSurat, nextKopSurat);

        return {
          ...prev,
          profile: profileUnchanged
            ? prev.profile
            : {
                name: nextName,
                role: nextRole,
                email: nextEmail,
                avatarUrl: nextAvatar,
                organizationName: nextOrgName,
                period: nextPeriod,
                ...(nextLetterLogo !== undefined ? { letterLogoDataUrl: nextLetterLogo } : {}),
                ...(nextKopSurat !== undefined ? { kopSurat: nextKopSurat } : {}),
              },
          activities: sanitizedNormalized.activities,
          members: sanitizedNormalized.members,
          assets: sanitizedNormalized.assets,
          visitors: sanitizedNormalized.visitors,
          arisan: sanitizedNormalized.arisan,
          sekretarisDocs:
            sanitizedNormalized.sekretarisDocs ??
            prev.sekretarisDocs ??
            INITIAL_SISMA_STATE.sekretarisDocs ??
            [],
          bendaharaUtamaRecords:
            sanitizedNormalized.bendaharaUtamaRecords ??
            prev.bendaharaUtamaRecords ??
            INITIAL_SISMA_STATE.bendaharaUtamaRecords ??
            [],
          bendaharaKegiatanRecords:
            sanitizedNormalized.bendaharaKegiatanRecords ??
            prev.bendaharaKegiatanRecords ??
            INITIAL_SISMA_STATE.bendaharaKegiatanRecords ??
            [],
          paymentSubmissions: sanitizedNormalized.paymentSubmissions ?? [],
          supportTickets:
            sanitizedNormalized.supportTickets ?? prev.supportTickets ?? DEFAULT_SUPPORT_TICKETS,
          passwordResetRequests:
            sanitizedNormalized.passwordResetRequests ?? prev.passwordResetRequests ?? [],
          qosidahItems: sanitizedNormalized.qosidahItems ?? prev.qosidahItems ?? [],
          auditLogs: mergeAuditLogArrays(
            prev.auditLogs || [],
            sanitizedNormalized.auditLogs || []
          ),
        };
      });
    },
    [
      filterOutDeletedArisanParticipants,
      filterOutDeletedCollectionItems,
      filterOutDeletedMembers,
    ]
  );

  const getActiveSyncToken = useCallback(async (): Promise<string | null> => {
    const fbSess = firebaseSessionRef.current;
    if (fbSess?.authReady && fbSess.user) {
      try {
        const freshIdToken = await fbSess.user.getIdToken();
        if (freshIdToken) return freshIdToken;
      } catch {
        // fallback to authTokenRef
      }
    }
    return authTokenRef.current;
  }, []);

  const emittedAccessActivityIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const logs = Array.isArray(state.auditLogs) ? state.auditLogs : [];
    if (emittedAccessActivityIdsRef.current === null) {
      emittedAccessActivityIdsRef.current = new Set(logs.map((item) => item.id));
      return;
    }

    const nowMs = Date.now();
    const freshEntries = logs.filter((entry) => {
      if (!entry?.id || emittedAccessActivityIdsRef.current?.has(entry.id)) return false;
      emittedAccessActivityIdsRef.current?.add(entry.id);
      const ts = Date.parse(entry.timestamp);
      return Number.isFinite(ts) && Math.abs(nowMs - ts) <= 5 * 60_000;
    });
    if (freshEntries.length === 0) return;

    const visitToken = readClientVisitToken();
    const platform = getClientPlatformHint();

    void (async () => {
      const token = await getActiveSyncToken();
      if (!token && !visitToken) return;
      for (const entry of freshEntries) {
        try {
          const res = await fetch('/api/access-logs/activity', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              ...(visitToken ? { 'X-Sisma-Visit-Token': visitToken } : {}),
            },
            body: JSON.stringify({
              id: `ACT-${entry.id}`,
              eventType: 'AKTIVITAS',
              method: mapAuditActionToAccessMethod(entry.action),
              module: entry.module,
              summary: entry.summary,
              ...(entry.targetName ? { targetName: entry.targetName } : {}),
              platform,
              ...(visitToken ? { visitToken } : {}),
            }),
          });
          if (res.ok) {
            const payload = (await res.json().catch(() => null)) as {
              entry?: AccessLogRecord;
            } | null;
            if (payload?.entry?.id) {
              window.dispatchEvent(
                new CustomEvent<AccessLogRecord>('sisma:access-log-created', {
                  detail: payload.entry,
                })
              );
            }
          }
        } catch {
          // non-fatal activity log dispatch failure
        }
      }
    })();
  }, [state.auditLogs, getActiveSyncToken]);

  const computeChangedSharedSections = useCallback(
    (cur: SismaState, incRaw: SharedSismaData): (keyof SharedSismaData)[] => {
      const inc = normalizeSharedData(incRaw);
      const changed: (keyof SharedSismaData)[] = [];
      const eq = (a: unknown, b: unknown) => {
        try {
          return JSON.stringify(a) === JSON.stringify(b);
        } catch {
          return false;
        }
      };
      if (!eq(cur.activities, inc.activities)) changed.push('activities');
      if (!eq(cur.members, inc.members)) changed.push('members');
      if (!eq(cur.assets, inc.assets)) changed.push('assets');
      if (!eq(cur.visitors, inc.visitors)) changed.push('visitors');
      if (!eq(cur.arisan, inc.arisan)) changed.push('arisan');
      if (!eq(cur.sekretarisDocs || [], inc.sekretarisDocs || [])) {
        changed.push('sekretarisDocs');
      }
      if (!eq(cur.bendaharaUtamaRecords || [], inc.bendaharaUtamaRecords || [])) {
        changed.push('bendaharaUtamaRecords');
      }
      if (!eq(cur.bendaharaKegiatanRecords || [], inc.bendaharaKegiatanRecords || [])) {
        changed.push('bendaharaKegiatanRecords');
      }
      if (!eq(cur.paymentSubmissions || [], inc.paymentSubmissions || [])) {
        changed.push('paymentSubmissions');
      }
      if (!eq(cur.supportTickets || [], inc.supportTickets || [])) {
        changed.push('supportTickets');
      }
      if (!eq(cur.passwordResetRequests || [], inc.passwordResetRequests || [])) {
        changed.push('passwordResetRequests');
      }
      if (!eq(cur.qosidahItems || [], inc.qosidahItems || [])) {
        changed.push('qosidahItems');
      }
      if (!eq(cur.auditLogs || [], inc.auditLogs || [])) {
        changed.push('auditLogs');
      }
      if (inc.organization) {
        const curOrg = {
          organizationName: cur.profile.organizationName,
          period: cur.profile.period,
          adminName: cur.profile.name,
          adminRole: cur.profile.role,
          adminAvatarUrl: cur.profile.avatarUrl,
          letterLogoDataUrl: cur.profile.letterLogoDataUrl ?? '',
          kopSurat: cur.profile.kopSurat ?? null,
        };
        const incOrg = {
          organizationName: inc.organization.organizationName,
          period: inc.organization.period,
          adminName: inc.organization.adminName ?? cur.profile.name,
          adminRole: inc.organization.adminRole ?? cur.profile.role,
          adminAvatarUrl: inc.organization.adminAvatarUrl ?? cur.profile.avatarUrl,
          letterLogoDataUrl: inc.organization.letterLogoDataUrl ?? cur.profile.letterLogoDataUrl ?? '',
          kopSurat: inc.organization.kopSurat ?? cur.profile.kopSurat ?? null,
        };
        if (!eq(curOrg, incOrg)) changed.push('organization');
      }
      return changed;
    },
    []
  );

  const applyServerUpdateForFirebaseAdmin = useCallback(
    (
      incomingData: SharedSismaData,
      version: number,
      updatedAt?: string | null,
      options?: { allowDeletes?: boolean }
    ) => {
      const changedSections = computeChangedSharedSections(stateRef.current, incomingData);
      applyRemoteSharedData(incomingData, version, updatedAt);
      const validFirestoreSections = changedSections.filter(
        (s): s is SismaSyncSection => s !== 'qosidahItems' && s !== 'userAvatars'
      );
      if (validFirestoreSections.length > 0) {
        scheduleFirestorePush(
          validFirestoreSections as (keyof SharedSismaData)[],
          options?.allowDeletes
            ? { allowDeletesForSections: validFirestoreSections }
            : undefined
        );
      }
    },
    [applyRemoteSharedData, computeChangedSharedSections, scheduleFirestorePush]
  );

  const pushSharedDataToServer = useCallback(
    async (data: SharedSismaData, seedOnly = false, isBackgroundMirror = false) => {
      if (seedOnly && !hasMeaningfulSharedData(data)) {
        return;
      }
      if (
        !seedOnly &&
        !isBackgroundMirror &&
        !hasAuthoritativeServerStateRef.current &&
        serverVersionRef.current === 0 &&
        !hasMeaningfulSharedData(data) &&
        pendingDeletedIdsRef.current.size === 0 &&
        !pendingReplaceAllRef.current
      ) {
        return;
      }
      const activeAuthToken = await getActiveSyncToken();
      const changedKeys = Array.from(dirtyKeysRef.current);
      const baseVersion = serverVersionRef.current;
      const sentDeletedIds = new Map<string, string[]>();
      const deletedIdsObj: Record<string, string[]> = {};
      if (!seedOnly && !isBackgroundMirror) {
        for (const [sec, set] of pendingDeletedIdsRef.current.entries()) {
          if (set.size > 0) {
            const arr = Array.from(set);
            sentDeletedIds.set(sec, arr);
            deletedIdsObj[sec] = arr;
          }
        }
      }
      const sentReplaceAll = !seedOnly && !isBackgroundMirror && pendingReplaceAllRef.current;

      isPushingRef.current = true;
      let handedOff = false;
      try {
        const res = await fetch('/api/sync/state', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(activeAuthToken ? { Authorization: `Bearer ${activeAuthToken}` } : {}),
          },
          body: JSON.stringify({
            clientId: clientIdRef.current,
            seedOnly,
            baseVersion,
            ...(changedKeys.length > 0 ? { changedKeys } : {}),
            ...(Object.keys(deletedIdsObj).length > 0 ? { deletedIds: deletedIdsObj } : {}),
            ...(sentReplaceAll ? { replaceAll: true } : {}),
            data,
          }),
        });
        if (!res.ok) {
          let errMsg = '';
          let rejected: string[] | undefined;
          try {
            const errJson = (await res.json()) as {
              error?: unknown;
              rejectedSections?: unknown;
            };
            if (typeof errJson.error === 'string') {
              errMsg = errJson.error.trim();
            }
            if (Array.isArray(errJson.rejectedSections)) {
              rejected = errJson.rejectedSections.filter(
                (s): s is string => typeof s === 'string' && s.trim().length > 0
              );
            }
          } catch {
            // ignore non-JSON error body
          }
          if (res.status === 401 || res.status === 403) {
            if (!seedOnly) {
              setPendingSyncFlag(true);
              emitSyncWarning(
                errMsg ||
                  'Sesi login Anda berakhir atau tidak memiliki izin menyimpan perubahan ke server. Silakan login ulang.'
              );
              window.dispatchEvent(
                new CustomEvent<string[]>('sisma:sync-auth-required', {
                  detail:
                    rejected && rejected.length > 0
                      ? rejected
                      : changedKeys.length > 0
                        ? changedKeys
                        : ['*'],
                })
              );
            }
            return;
          }
          if (!seedOnly) {
            setPendingSyncFlag(true);
            emitSyncWarning(
              errMsg
                ? `Gagal menyimpan perubahan ke server (${errMsg}). Data ditahan di perangkat ini dan akan dicoba ulang otomatis.`
                : 'Gagal menyimpan perubahan ke server. Data ditahan di perangkat ini dan akan dicoba ulang otomatis.'
            );
            if (pushRetryTimerRef.current === null && pendingPushRef.current) {
              pushRetryTimerRef.current = window.setTimeout(() => {
                pushRetryTimerRef.current = null;
                if (pendingPushRef.current && !isPushingRef.current) {
                  void pushSharedDataToServer(pendingPushRef.current, false);
                }
              }, 3000);
            }
          }
          return;
        }
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) return;
        const json = (await res.json()) as {
          ok?: boolean;
          applied?: boolean;
          persistedToCloud?: boolean;
          version?: number;
          updatedAt?: string | null;
          rejectedSections?: string[];
          data?: SharedSismaData;
        };
        if (json.ok === false) {
          if (!seedOnly) {
            setPendingSyncFlag(true);
            emitSyncWarning(
              'Penyimpanan cloud sedang sibuk. Perubahan ditahan lokal dan akan dicoba ulang otomatis.'
            );
          }
          return;
        }
        for (const [sec, sentIds] of sentDeletedIds.entries()) {
          const curSet = pendingDeletedIdsRef.current.get(sec);
          if (!curSet) continue;
          for (const sid of sentIds) curSet.delete(sid);
          if (curSet.size === 0) pendingDeletedIdsRef.current.delete(sec);
        }
        if (sentReplaceAll) {
          pendingReplaceAllRef.current = false;
        }
        if (typeof json.persistedToCloud === 'boolean') {
          serverCloudBackedRef.current = json.persistedToCloud;
        }
        const isFirebaseAdminActive = Boolean(
          firebaseSessionRef.current?.authReady &&
            firebaseSessionRef.current.user &&
            firebaseSessionRef.current.isAdmin
        );
        if (
          json.persistedToCloud === false &&
          !seedOnly &&
          !isBackgroundMirror &&
          !isFirebaseAdminActive
        ) {
          emitSyncWarning(
            'Perubahan tersimpan di server saat ini, tetapi cadangan cloud belum aktif. Masuk dengan akun Google Admin/Pengurus (atur di Pengaturan → Admin Cloud) agar data tersinkron permanen ke semua perangkat.'
          );
          if (!warnedNoCloudPersistenceRef.current) {
            warnedNoCloudPersistenceRef.current = true;
            console.warn(
              '[SISMA] Server belum mengonfigurasi backup cloud (FIREBASE_SERVICE_ACCOUNT_JSON). Data mungkin tidak bertahan setelah deploy ulang atau reinstall.'
            );
          }
        } else if (Array.isArray(json.rejectedSections) && json.rejectedSections.length > 0) {
          emitSyncWarning(
            'Sesi Anda tidak memiliki izin untuk menyimpan perubahan ini ke server. Silakan login ulang sebagai Admin/Pengurus.'
          );
          window.dispatchEvent(
            new CustomEvent<string[]>('sisma:sync-auth-required', {
              detail: json.rejectedSections,
            })
          );
        } else if (!seedOnly && !isBackgroundMirror) {
          emitSyncWarning(null);
        }
        if (typeof json.version === 'number' && json.version > serverVersionRef.current) {
          serverVersionRef.current = json.version;
          if (json.version >= 1) {
            hasAuthoritativeServerStateRef.current = true;
          }
        }
        if (typeof json.updatedAt === 'string') {
          const ts = Date.parse(json.updatedAt);
          if (Number.isFinite(ts) && ts > serverUpdatedAtRef.current) {
            serverUpdatedAtRef.current = ts;
          }
        }
        if (seedOnly && json.applied === false && json.data) {
          if (isFirebaseAdminActive) {
            applyServerUpdateForFirebaseAdmin(
              json.data,
              json.version ?? serverVersionRef.current,
              json.updatedAt,
              { allowDeletes: true }
            );
          } else {
            applyRemoteSharedData(
              json.data,
              json.version ?? serverVersionRef.current,
              json.updatedAt
            );
          }
        }
        if (!seedOnly) {
          if (isBackgroundMirror) {
            for (const k of changedKeys) {
              dirtyKeysRef.current.delete(k);
            }
          }
          if (isBackgroundMirror && json.data) {
            if (isFirebaseAdminActive) {
              applyServerUpdateForFirebaseAdmin(
                json.data,
                json.version ?? serverVersionRef.current,
                json.updatedAt,
                { allowDeletes: false }
              );
            } else {
              applyRemoteSharedData(
                json.data,
                json.version ?? serverVersionRef.current,
                json.updatedAt
              );
            }
          }
          // Only clear buffer if no newer edit arrived while this POST was in flight
          if (pendingPushRef.current === data) {
            pendingPushRef.current = null;
            dirtyKeysRef.current.clear();
            setPendingSyncFlag(false);
            if (json.data) {
              if (isFirebaseAdminActive) {
                applyServerUpdateForFirebaseAdmin(
                  json.data,
                  json.version ?? serverVersionRef.current,
                  json.updatedAt,
                  { allowDeletes: !isBackgroundMirror }
                );
              } else {
                applyRemoteSharedData(
                  json.data,
                  json.version ?? serverVersionRef.current,
                  json.updatedAt
                );
              }
            }
          } else if (pendingPushRef.current !== null) {
            const latest = pendingPushRef.current;
            handedOff = true;
            isPushingRef.current = false;
            void pushSharedDataToServer(latest, false);
            return;
          }
        }
      } catch {
        // Keep pendingPushRef buffered so it flushes when back online
        if (!seedOnly) {
          if (pendingPushRef.current === null) {
            pendingPushRef.current = data;
          }
          setPendingSyncFlag(true);
          emitSyncWarning(
            'Koneksi ke server terputus. Perubahan ditahan di perangkat ini—jangan tutup aplikasi sebelum tersinkron.'
          );
          if (pushRetryTimerRef.current === null && pendingPushRef.current) {
            pushRetryTimerRef.current = window.setTimeout(() => {
              pushRetryTimerRef.current = null;
              if (pendingPushRef.current && !isPushingRef.current) {
                void pushSharedDataToServer(pendingPushRef.current, false);
              }
            }, 3000);
          }
        }
      } finally {
        if (!handedOff) {
          isPushingRef.current = false;
        }
      }
    },
    [
      applyRemoteSharedData,
      applyServerUpdateForFirebaseAdmin,
      getActiveSyncToken,
    ]
  );

  const scheduleSharedPush = useCallback(
    (nextShared: SharedSismaData, changedKeys?: (keyof SharedSismaData)[]) => {
      const isGasDirectMode = Boolean(getDirectGasWebAppUrl());
      if (!isGasDirectMode) {
        // Sync directly to Firebase Firestore when signed in with Firebase Auth
        scheduleFirestorePush(changedKeys);
      }

      if (Array.isArray(changedKeys)) {
        for (const k of changedKeys) {
          dirtyKeysRef.current.add(k);
        }
      }
      pendingPushRef.current = nextShared;
      setPendingSyncFlag(true);

      // Instant same-browser multi-tab sync
      try {
        channelRef.current?.postMessage({
          senderId: clientIdRef.current,
          version: serverVersionRef.current,
          data: nextShared,
        });
      } catch {
        // Ignore closed channel
      }

      // Debounce rapid consecutive edits (e.g., bulk arisan import) into one broadcast
      // Note: Firebase users also push to /api/sync/state so Password/Biometric users stay synced in real time.
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null;
        const payload = pendingPushRef.current;
        if (payload && !isPushingRef.current) {
          void pushSharedDataToServer(payload, false);
        }
      }, isGasDirectMode ? 120 : 10);
    },
    [pushSharedDataToServer, scheduleFirestorePush]
  );

  const reconcileServerOnlyMembers = useCallback(
    (
      incomingMembers: MemberRecord[] | null | undefined,
      incomingUpdatedAt?: string | null,
      incomingVersion?: number
    ): boolean => {
      if (!Array.isArray(incomingMembers) || incomingMembers.length === 0) return false;
      if (!firestoreCacheRef.current.hydratedCollections.has('members')) return false;
      pruneExpiredTombstones();

      const isColdStartSeedSnapshot = false;
      const demoMemberIds = new Set(INITIAL_SISMA_STATE.members.map((m) => m.id));

      const currentMembers = stateRef.current.members;
      const existingIds = new Set(currentMembers.map((m) => m.id));
      const existingKeys = new Set(
        currentMembers.map(
          (m) => `${m.nia.trim().toLowerCase()}||${normalizeMemberMatchName(m.name)}`
        )
      );
      const missingMembers = incomingMembers.filter((m) => {
        if (!m || typeof m.id !== 'string' || !m.id.trim()) return false;
        if (isColdStartSeedSnapshot && demoMemberIds.has(m.id)) return false;
        if (deletedMemberIdsRef.current.has(m.id)) return false;
        if (existingIds.has(m.id)) return false;
        const key = `${(m.nia || '').trim().toLowerCase()}||${normalizeMemberMatchName(m.name)}`;
        if (existingKeys.has(key)) return false;
        return true;
      });

      // Also reconcile email updates made on server (/api/auth/register or /api/auth/change-email)
      // onto existing Firestore members whose email is empty/placeholder or outdated.
      const incomingById = new Map<string, MemberRecord>();
      const incomingByKey = new Map<string, MemberRecord>();
      for (const m of incomingMembers) {
        if (!m || typeof m.id !== 'string' || !m.id.trim()) continue;
        if (deletedMemberIdsRef.current.has(m.id)) continue;
        incomingById.set(m.id.trim(), m);
        const key = `${(m.nia || '').trim().toLowerCase()}||${normalizeMemberMatchName(m.name)}`;
        if (key !== '||') incomingByKey.set(key, m);
      }

      const incomingTs =
        typeof incomingUpdatedAt === 'string' ? Date.parse(incomingUpdatedAt) : Number.NaN;
      const updatedAccountRecords: RegisteredAccountRecord[] = [];
      const evictedOldEmails: string[] = [];

      let anyExistingEmailUpdated = false;
      const refreshedExistingMembers = currentMembers.map((m) => {
        const key = `${(m.nia || '').trim().toLowerCase()}||${normalizeMemberMatchName(m.name)}`;
        const inc = incomingById.get(m.id.trim()) ?? incomingByKey.get(key);
        if (!inc) return m;
        const incEmail = (inc.email || '').trim().toLowerCase();
        const curEmail = (m.email || '').trim().toLowerCase();
        if (!incEmail || isPlaceholderMemberEmail(incEmail) || incEmail === curEmail) {
          return m;
        }
        const curEmpty = !curEmail || isPlaceholderMemberEmail(curEmail);
        const registeredMatchesIncoming = registeredAccountsRef.current.some(
          (acc) =>
            acc.email.trim().toLowerCase() === incEmail &&
            (acc.memberId?.trim() === m.id.trim() ||
              normalizeMemberMatchName(acc.memberName) === normalizeMemberMatchName(m.name))
        );
        if (
          curEmpty ||
          registeredMatchesIncoming ||
          (!isColdStartSeedSnapshot && Number.isFinite(incomingTs))
        ) {
          anyExistingEmailUpdated = true;
          if (curEmail && !isPlaceholderMemberEmail(curEmail)) {
            evictedOldEmails.push(curEmail);
          }
          updatedAccountRecords.push({
            id: incEmail,
            emailHash: incEmail,
            email: incEmail,
            memberName: inc.name || m.name,
            memberId: m.id,
            phone: inc.phone || m.phone,
            position: inc.position || m.position,
            division: inc.division || m.division,
            registeredBy: 'self_register',
            updatedAt:
              typeof incomingUpdatedAt === 'string' && incomingUpdatedAt.trim()
                ? incomingUpdatedAt
                : new Date().toISOString(),
          });
          return { ...m, email: incEmail };
        }
        return m;
      });

      if (missingMembers.length === 0 && !anyExistingEmailUpdated) return false;

      const mergedMembers = ensureUniqueIds(
        [...missingMembers, ...refreshedExistingMembers],
        'AGT'
      );
      const nextState: SismaState = {
        ...stateRef.current,
        members: mergedMembers,
        arisan: syncArisanWithMembers(mergedMembers, stateRef.current.arisan),
      };
      stateRef.current = nextState;

      if (updatedAccountRecords.length > 0) {
        const mergedReg = mergeRegisteredAccountsSmart(
          registeredAccountsRef.current,
          updatedAccountRecords,
          { replaceStaleForMatched: true }
        );
        registeredAccountsRef.current = mergedReg.list;
        setRegisteredAccounts(mergedReg.list);
        if (firebaseSessionRef.current?.isAdmin) {
          for (const oldEm of [...evictedOldEmails, ...mergedReg.evictedEmails]) {
            void deleteRegisteredAccountFromFirestore(oldEm);
          }
          for (const acc of updatedAccountRecords) {
            void recordRegisteredAccountInFirestore({
              email: acc.email,
              memberName: acc.memberName,
              memberId: acc.memberId,
              phone: acc.phone,
              position: acc.position,
              division: acc.division,
              registeredBy: 'self_register',
            });
          }
        }
      }

      setState((prev) => {
        const prevIds = new Set(prev.members.map((m) => m.id));
        const toAdd = missingMembers.filter((m) => !prevIds.has(m.id));
        const emailById = new Map(updatedAccountRecords.map((a) => [a.memberId!, a.email]));
        const nextExisting = prev.members.map((m) => {
          const updatedEmail = emailById.get(m.id);
          return updatedEmail && updatedEmail !== m.email ? { ...m, email: updatedEmail } : m;
        });
        if (toAdd.length === 0 && emailById.size === 0) return prev;
        const nextMembers = ensureUniqueIds([...toAdd, ...nextExisting], 'AGT');
        return {
          ...prev,
          members: nextMembers,
          arisan: syncArisanWithMembers(nextMembers, prev.arisan),
        };
      });
      // Push recovered/updated members up to permanent Firestore /members (allowDeletes stays false)
      scheduleFirestorePush(['members', 'arisan']);
      return true;
    },
    [pruneExpiredTombstones, scheduleFirestorePush]
  );

  // Losslessly merge records present in /api/sync/state (including version=1 seeds from
  // password-login sessions) into Firestore without deleting or clobbering newer Firestore records.
  const mergeServerSnapshotAdditivelyForAdmin = useCallback(
    (incomingRaw: SharedSismaData): boolean => {
      pruneExpiredTombstones();
      const incoming = normalizeSharedData(incomingRaw);
      const cur = stateRef.current;

      const appendMissingById = <T extends { id: string }>(
        currentList: T[],
        serverList: T[],
        tombstoneKey?: string
      ): { list: T[]; added: boolean } => {
        const existingIds = new Set(currentList.map((item) => item.id));
        const deletedMap = tombstoneKey ? deletedCollectionIdsRef.current.get(tombstoneKey) : undefined;
        const missing = serverList.filter((item) => {
          if (!item || typeof item.id !== 'string' || !item.id.trim()) return false;
          if (existingIds.has(item.id)) return false;
          if (deletedMap?.has(item.id)) return false;
          return true;
        });
        if (missing.length === 0) return { list: currentList, added: false };
        return { list: [...missing, ...currentList], added: true };
      };

      const changedSections: SismaSyncSection[] = [];

      const memberMerge = appendMissingById(
        cur.members,
        incoming.members.filter((m) => !deletedMemberIdsRef.current.has(m.id))
      );
      if (memberMerge.added) changedSections.push('members');

      const actMerge = appendMissingById(cur.activities, incoming.activities, 'activities');
      if (actMerge.added) changedSections.push('activities');

      const assetMerge = appendMissingById(cur.assets, incoming.assets, 'assets');
      if (assetMerge.added) changedSections.push('assets');

      const visitorMerge = appendMissingById(cur.visitors, incoming.visitors, 'visitors');
      if (visitorMerge.added) changedSections.push('visitors');

      const participantMerge = appendMissingById(
        cur.arisan.participants,
        incoming.arisan.participants.filter(
          (p) =>
            !deletedArisanParticipantIdsRef.current.has(p.id) &&
            !(p.id.startsWith('ARS-') && deletedMemberIdsRef.current.has(p.id.slice(4)))
        )
      );
      const expenseMerge = appendMissingById(
        cur.arisan.expenses || [],
        incoming.arisan.expenses || [],
        'arisan_expenses'
      );
      if (participantMerge.added || expenseMerge.added || memberMerge.added) {
        changedSections.push('arisan');
      }

      const sekMerge = appendMissingById(
        cur.sekretarisDocs || [],
        incoming.sekretarisDocs || [],
        'sekretaris_docs'
      );
      if (sekMerge.added) changedSections.push('sekretarisDocs');

      const buMerge = appendMissingById(
        cur.bendaharaUtamaRecords || [],
        incoming.bendaharaUtamaRecords || [],
        'bendahara_utama'
      );
      if (buMerge.added) changedSections.push('bendaharaUtamaRecords');

      const bkMerge = appendMissingById(
        cur.bendaharaKegiatanRecords || [],
        incoming.bendaharaKegiatanRecords || [],
        'bendahara_kegiatan'
      );
      if (bkMerge.added) changedSections.push('bendaharaKegiatanRecords');

      const payMerge = appendMissingById(
        cur.paymentSubmissions || [],
        incoming.paymentSubmissions || [],
        'payment_submissions'
      );
      if (payMerge.added) changedSections.push('paymentSubmissions');

      const ticketMerge = appendMissingById(
        cur.supportTickets || [],
        incoming.supportTickets || [],
        'support_tickets'
      );
      if (ticketMerge.added) changedSections.push('supportTickets');

      const resetMerge = appendMissingById(
        cur.passwordResetRequests || [],
        incoming.passwordResetRequests || [],
        'password_resets'
      );
      if (resetMerge.added) changedSections.push('passwordResetRequests');

      const mergedAudit = mergeAuditLogArrays(cur.auditLogs || [], incoming.auditLogs || []);
      if (mergedAudit.length > (cur.auditLogs || []).length) {
        changedSections.push('auditLogs');
      }

      if (changedSections.length === 0) return false;

      const nextArisan =
        memberMerge.added || participantMerge.added || expenseMerge.added
          ? syncArisanWithMembers(memberMerge.list, {
              ...cur.arisan,
              participants: participantMerge.list,
              expenses: expenseMerge.list,
            })
          : cur.arisan;

      const nextState: SismaState = {
        ...cur,
        members: ensureUniqueIds(memberMerge.list, 'AGT'),
        activities: ensureUniqueIds(actMerge.list, 'ACT'),
        assets: ensureUniqueIds(assetMerge.list, 'AST'),
        visitors: ensureUniqueIds(visitorMerge.list, 'TM'),
        arisan: nextArisan,
        sekretarisDocs: ensureUniqueIds(sekMerge.list, 'SEK'),
        bendaharaUtamaRecords: ensureUniqueIds(buMerge.list, 'BU'),
        bendaharaKegiatanRecords: ensureUniqueIds(bkMerge.list, 'BK'),
        paymentSubmissions: ensureUniqueIds(payMerge.list, 'PAY').slice(0, 150),
        supportTickets: ensureUniqueIds(ticketMerge.list, 'ADU').slice(0, 200),
        passwordResetRequests: ensureUniqueIds(resetMerge.list, 'RST').slice(0, 200),
        auditLogs: mergedAudit,
      };
      stateRef.current = nextState;
      setState(nextState);
      scheduleFirestorePush(changedSections as (keyof SharedSismaData)[]);
      return true;
    },
    [pruneExpiredTombstones, scheduleFirestorePush]
  );

  // Once Firebase Admin finishes hydrating authoritative Firestore collections (including members),
  // reconcile any server-only records saved by password-login sessions BEFORE mirroring to /api/sync/state
  // so opening the app as Google Admin never wipes out records saved from password-login sessions.
  const firestoreMirroredForUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (getDirectGasWebAppUrl()) return;
    if (!fbAuthReady || !fbUser || !fbIsAdmin) return;
    if (firestoreMirroredForUidRef.current === fbUser.uid) return;
    let cancelled = false;
    let attempts = 0;
    let timerId: number | null = null;

    const tryMirror = () => {
      if (cancelled) return;
      attempts += 1;
      const cache = firestoreCacheRef.current;
      const requiredAdminCols = [
        'activities',
        'members',
        'assets',
        'visitors',
        'arisan_participants',
        'arisan_expenses',
        'sekretaris_docs',
        'bendahara_utama',
        'bendahara_kegiatan',
      ];
      const allCoreHydrated = requiredAdminCols.every((col) =>
        cache.hydratedCollections.has(col)
      );
      const ready =
        cache.orgExists &&
        cache.hydratedCollections.has('members') &&
        (allCoreHydrated || attempts >= 6) &&
        Boolean(authTokenRef.current || fbUser) &&
        !isPushingRef.current &&
        firestoreDirtySectionsRef.current.size === 0 &&
        firestoreInFlightSectionsRef.current.size === 0;
      if (!ready) {
        if (attempts < 10) {
          timerId = window.setTimeout(tryMirror, 1500);
        }
        return;
      }

      const serverInit = pendingServerInitSnapshotRef.current;
      const serverInitTs = serverInit?.updatedAt ? Date.parse(serverInit.updatedAt) : Number.NaN;
      const fsMaxTs = cache.maxServerUpdatedAtMs;
      const isServerStrictlyNewerThanFirestore = Boolean(
        serverInit &&
          serverInit.version > 1 &&
          hasMeaningfulSharedData(serverInit.data) &&
          (fsMaxTs === 0 || (Number.isFinite(serverInitTs) && serverInitTs > fsMaxTs + 500))
      );

      if (isServerStrictlyNewerThanFirestore && serverInit) {
        pendingServerInitMembersRef.current = null;
        pendingServerInitUpdatedAtRef.current = null;
        pendingServerInitVersionRef.current = 0;
        pendingServerInitSnapshotRef.current = null;
        firestoreMirroredForUidRef.current = fbUser.uid;
        applyServerUpdateForFirebaseAdmin(
          serverInit.data,
          serverInit.version,
          serverInit.updatedAt,
          { allowDeletes: true }
        );
        return;
      }

      let recoveredAny = false;
      if (pendingServerInitMembersRef.current) {
        recoveredAny =
          reconcileServerOnlyMembers(
            pendingServerInitMembersRef.current,
            pendingServerInitUpdatedAtRef.current,
            pendingServerInitVersionRef.current
          ) || recoveredAny;
        pendingServerInitMembersRef.current = null;
        pendingServerInitUpdatedAtRef.current = null;
        pendingServerInitVersionRef.current = 0;
      }

      if (serverInit && serverInit.version >= 1) {
        recoveredAny = mergeServerSnapshotAdditivelyForAdmin(serverInit.data) || recoveredAny;
      }

      if (recoveredAny) {
        pendingServerInitSnapshotRef.current = null;
        // Wait for recovered records to finish pushing to Firestore before mirroring back to server
        if (attempts < 10) {
          timerId = window.setTimeout(tryMirror, 1800);
        }
        return;
      }

      pendingServerInitSnapshotRef.current = null;
      firestoreMirroredForUidRef.current = fbUser.uid;

      const currentSnapshot = extractSharedData(stateRef.current);
      if (!serverInit && !hasMeaningfulSharedData(currentSnapshot)) {
        return;
      }

      if (serverInit && serverInit.version >= 1) {
        const diffSections = computeChangedSharedSections(stateRef.current, serverInit.data);
        if (diffSections.length === 0) {
          return;
        }
        for (const sec of diffSections) {
          dirtyKeysRef.current.add(sec);
        }
      }
      void pushSharedDataToServer(currentSnapshot, false, true);
    };

    timerId = window.setTimeout(tryMirror, 2200);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    fbAuthReady,
    fbUser,
    fbIsAdmin,
    authToken,
    applyServerUpdateForFirebaseAdmin,
    computeChangedSharedSections,
    mergeServerSnapshotAdditivelyForAdmin,
    pushSharedDataToServer,
    reconcileServerOnlyMembers,
  ]);

  const handleServerSyncMessage = useCallback(
    (msg: SyncServerMessage) => {
      if (msg.type === 'pong') return;

      if (msg.type === 'reminder:created' && msg.reminder) {
        window.dispatchEvent(
          new CustomEvent<MemberReminderNotification>('sisma:member-reminder', {
            detail: msg.reminder,
          })
        );
        return;
      }

      if (msg.type === 'announcement:created' && msg.announcement) {
        window.dispatchEvent(
          new CustomEvent('sisma:announcement', {
            detail: msg.announcement,
          })
        );
        return;
      }

      if (msg.type === 'sk:updated') {
        window.dispatchEvent(
          new CustomEvent('sisma:sk-updated', {
            detail: {
              sk: msg.sk ?? null,
              category: msg.category || msg.sk?.category || 'sk_kepengurusan',
              deletedId: msg.deletedId,
            },
          })
        );
        return;
      }

      if (msg.type === 'qosidah:updated') {
        window.dispatchEvent(
          new CustomEvent('sisma:qosidah-updated', {
            detail: { action: msg.qosidahAction, id: msg.qosidahId },
          })
        );
        return;
      }

      if (msg.type === 'access_log:created' && msg.entry) {
        window.dispatchEvent(
          new CustomEvent<AccessLogRecord>('sisma:access-log-created', {
            detail: msg.entry,
          })
        );
        return;
      }

      if (typeof msg.cloudBacked === 'boolean') {
        serverCloudBackedRef.current = msg.cloudBacked;
      }

      if (msg.initialized === false) {
        // Server has not been seeded yet — only seed if this device actually has real data.
        // If Google Admin is signed in, re-seed immediately even after a server restart.
        const isFbAdminReady = Boolean(
          firebaseSessionRef.current?.authReady &&
            firebaseSessionRef.current.user &&
            firebaseSessionRef.current.isAdmin
        );
        if ((!seededAttemptedRef.current || isFbAdminReady) && !isPushingRef.current) {
          const localSnapshot = extractSharedData(stateRef.current);
          if (hasMeaningfulSharedData(localSnapshot)) {
            seededAttemptedRef.current = true;
            void pushSharedDataToServer(localSnapshot, true, isFbAdminReady);
          }
        }
        return;
      }

      if (Array.isArray(msg.rejectedSections) && msg.rejectedSections.length > 0) {
        emitSyncWarning(
          'Sesi Anda tidak memiliki izin untuk menyimpan perubahan ini ke server. Silakan login ulang sebagai Admin/Pengurus.'
        );
        window.dispatchEvent(
          new CustomEvent<string[]>('sisma:sync-auth-required', {
            detail: msg.rejectedSections,
          })
        );
      }

      if (msg.unchanged) {
        if (typeof msg.version === 'number' && msg.version > serverVersionRef.current) {
          serverVersionRef.current = msg.version;
        }
        // Jangan memajukan serverUpdatedAtRef pada respons unchanged agar update dari perangkat lain tidak tertolak
        return;
      }

      if (!msg.data || typeof msg.version !== 'number') return;

      const isGasDirectMode = Boolean(getDirectGasWebAppUrl());
      if (msg.version >= 1) {
        hasAuthoritativeServerStateRef.current = true;
      }

      const msgUpdatedAtMs =
        typeof msg.updatedAt === 'string' ? Date.parse(msg.updatedAt) : Number.NaN;

      // Ignore own echo once acknowledged
      if (msg.senderId === clientIdRef.current) {
        if (msg.version > serverVersionRef.current) {
          serverVersionRef.current = msg.version;
        }
        if (Number.isFinite(msgUpdatedAtMs) && msgUpdatedAtMs > serverUpdatedAtRef.current) {
          serverUpdatedAtRef.current = msgUpdatedAtMs;
        }
        return;
      }

      const isNewerSameVersion =
        msg.version === serverVersionRef.current &&
        serverVersionRef.current > 0 &&
        Number.isFinite(msgUpdatedAtMs) &&
        serverUpdatedAtRef.current > 0 &&
        msgUpdatedAtMs > serverUpdatedAtRef.current + 500;

      // Reject stale snapshots from lagging/cold serverless instances so deleted items never reappear
      if (msg.type === 'state:updated') {
        if (msg.version < serverVersionRef.current) return;
        if (msg.version === serverVersionRef.current && !isNewerSameVersion) return;
      } else if (!isGasDirectMode) {
        if (msg.version === serverVersionRef.current && serverVersionRef.current > 0) {
          if (!isNewerSameVersion) {
            return;
          }
        }
        if (
          Number.isFinite(msgUpdatedAtMs) &&
          serverUpdatedAtRef.current > 0 &&
          msgUpdatedAtMs < serverUpdatedAtRef.current
        ) {
          return;
        }
        if (serverVersionRef.current > 0 && msg.version < serverVersionRef.current) {
          const isStrictlyNewerServerReset =
            Number.isFinite(msgUpdatedAtMs) &&
            serverUpdatedAtRef.current > 0 &&
            msgUpdatedAtMs > serverUpdatedAtRef.current + 5000;
          if (!isStrictlyNewerServerReset) {
            return;
          }
        }
      } else if (serverVersionRef.current > 0 && msg.version < serverVersionRef.current) {
        // Di mode GAS, hanya tolak jika versinya benar-benar lebih lama dari server
        return;
      }

      // Don't clobber an active or in-flight unsent local edit (server or Firestore),
      // and schedule a short retry so incoming updates aren't permanently missed.
      if (
        pendingPushRef.current !== null ||
        isPushingRef.current ||
        firestoreDirtySectionsRef.current.size > 0 ||
        firestoreInFlightSectionsRef.current.size > 0
      ) {
        if (deferredFetchRetryTimerRef.current === null) {
          deferredFetchRetryTimerRef.current = window.setTimeout(() => {
            deferredFetchRetryTimerRef.current = null;
            window.dispatchEvent(new CustomEvent('sisma:retry-sync-fetch'));
          }, 150);
        }
        return;
      }

      // Di mode Google Sheets GAS, Google Sheets adalah satu-satunya sumber data otoritatif
      // untuk semua jenis login (Google Admin, Google Anggota, Password, Biometrik).
      if (isGasDirectMode) {
        if (msg.version === 0 && !hasMeaningfulSharedData(msg.data)) {
          if (!seededAttemptedRef.current && !isPushingRef.current) {
            const localSnapshot = extractSharedData(stateRef.current);
            if (hasMeaningfulSharedData(localSnapshot)) {
              seededAttemptedRef.current = true;
              void pushSharedDataToServer(localSnapshot, true, Boolean(firebaseSessionRef.current?.isAdmin));
            }
          }
          return;
        }
        firestoreCacheRef.current.orgExists = Boolean(msg.data.organization?.organizationName);
        firestoreCacheRef.current.arisanConfigExists = Boolean(msg.data.arisan);
        markAllCollectionsHydrated(firestoreCacheRef.current);
        if (firebaseSessionRef.current?.user?.uid) {
          firestoreMirroredForUidRef.current = firebaseSessionRef.current.user.uid;
        }
        applyRemoteSharedData(msg.data, msg.version, msg.updatedAt);
        return;
      }

      // When Admin uses Firebase Firestore realtime sync:
      // - On live 'state:updated' (or post-boot newer snapshots) from another user,
      //   apply the updated shared state and forward the changed sections into Firestore (including deletes).
      // - On initial 'state:init', save pendingServerInitSnapshotRef for timestamp reconciliation in tryMirror.
      if (
        firebaseSessionRef.current?.authReady &&
        firebaseSessionRef.current.user &&
        firebaseSessionRef.current.isAdmin
      ) {
        const isPostBootAdmin =
          firestoreMirroredForUidRef.current === firebaseSessionRef.current.user.uid;
        if (
          msg.type === 'state:updated' ||
          (isPostBootAdmin && (msg.version > serverVersionRef.current || isNewerSameVersion))
        ) {
          applyServerUpdateForFirebaseAdmin(msg.data, msg.version, msg.updatedAt, {
            allowDeletes: true,
          });
          return;
        }

        if (msg.version >= 1) {
          pendingServerInitSnapshotRef.current = {
            data: msg.data,
            version: msg.version,
            updatedAt: msg.updatedAt ?? null,
          };
        }

        // Keep any server-only members or updated member emails so Google Admin never wipes them out.
        if (Array.isArray(msg.data.members) && msg.data.members.length > 0) {
          if (firestoreCacheRef.current.hydratedCollections.has('members')) {
            reconcileServerOnlyMembers(msg.data.members, msg.updatedAt, msg.version);
          } else {
            pendingServerInitMembersRef.current = msg.data.members;
            pendingServerInitUpdatedAtRef.current = msg.updatedAt ?? null;
            pendingServerInitVersionRef.current = msg.version;
          }
        }

        const incomingResets = Array.isArray(msg.data.passwordResetRequests)
          ? msg.data.passwordResetRequests
          : [];
        const pendingToMerge = incomingResets.filter(
          (r) =>
            r &&
            typeof r.id === 'string' &&
            r.status === 'Menunggu' &&
            !importedServerResetIdsRef.current.has(r.id) &&
            !(stateRef.current.passwordResetRequests || []).some((cur) => cur.id === r.id)
        );
        if (pendingToMerge.length > 0) {
          const protectUntil = Date.now() + 20_000;
          for (const r of pendingToMerge) {
            importedServerResetIdsRef.current.add(r.id);
            protectedResetUntilRef.current.set(r.id, protectUntil);
            void createPasswordResetRequestInFirestore(
              r,
              firebaseSessionRef.current.user,
              firestoreCacheRef.current
            );
          }
          setState((prev) => {
            const existingIds = new Set(
              (prev.passwordResetRequests || []).map((cur) => cur.id)
            );
            const fresh = pendingToMerge.filter((r) => !existingIds.has(r.id));
            if (fresh.length === 0) return prev;
            return {
              ...prev,
              passwordResetRequests: [...fresh, ...(prev.passwordResetRequests || [])].slice(
                0,
                200
              ),
            };
          });
        }

        const incomingPayments = Array.isArray(msg.data.paymentSubmissions)
          ? msg.data.paymentSubmissions.filter(
              (p) =>
                p &&
                typeof p.id === 'string' &&
                p.status === 'Menunggu' &&
                !(stateRef.current.paymentSubmissions || []).some((cur) => cur.id === p.id)
            )
          : [];
        const incomingTickets = Array.isArray(msg.data.supportTickets)
          ? msg.data.supportTickets.filter(
              (t) =>
                t &&
                typeof t.id === 'string' &&
                t.status !== 'Selesai' &&
                !(stateRef.current.supportTickets || []).some((cur) => cur.id === t.id)
            )
          : [];
        if (incomingPayments.length > 0 || incomingTickets.length > 0) {
          setState((prev) => {
            const curPayIds = new Set((prev.paymentSubmissions || []).map((p) => p.id));
            const curTicketIds = new Set((prev.supportTickets || []).map((t) => t.id));
            const freshPay = incomingPayments.filter((p) => !curPayIds.has(p.id));
            const freshTickets = incomingTickets.filter((t) => !curTicketIds.has(t.id));
            if (freshPay.length === 0 && freshTickets.length === 0) return prev;
            return {
              ...prev,
              ...(freshPay.length > 0
                ? {
                    paymentSubmissions: [...freshPay, ...(prev.paymentSubmissions || [])].slice(
                      0,
                      150
                    ),
                  }
                : {}),
              ...(freshTickets.length > 0
                ? {
                    supportTickets: [...freshTickets, ...(prev.supportTickets || [])].slice(
                      0,
                      200
                    ),
                  }
                : {}),
            };
          });
          const syncSections: (keyof SharedSismaData)[] = [];
          if (incomingPayments.length > 0) syncSections.push('paymentSubmissions');
          if (incomingTickets.length > 0) syncSections.push('supportTickets');
          scheduleFirestorePush(syncSections);
        }

        if (msg.version > serverVersionRef.current) {
          serverVersionRef.current = msg.version;
        }
        if (Number.isFinite(msgUpdatedAtMs) && msgUpdatedAtMs > serverUpdatedAtRef.current) {
          serverUpdatedAtRef.current = msgUpdatedAtMs;
        }
        return;
      }

      applyRemoteSharedData(msg.data, msg.version, msg.updatedAt);
    },
    [
      applyRemoteSharedData,
      applyServerUpdateForFirebaseAdmin,
      pushSharedDataToServer,
      reconcileServerOnlyMembers,
      scheduleFirestorePush,
    ]
  );

  const fetchLatestSnapshot = useCallback(async (forceFull = false) => {
    if (pendingPushRef.current !== null && !isPushingRef.current) {
      await pushSharedDataToServer(pendingPushRef.current, false);
      return;
    }
    if (!forceFull && isFetchingSnapshotRef.current) return;
    const seq = ++fetchSeqRef.current;
    isFetchingSnapshotRef.current = true;
    try {
      const wasIncrementalPoll = !forceFull && serverVersionRef.current > 0;
      const sinceParam = wasIncrementalPoll
        ? `?sinceVersion=${encodeURIComponent(String(serverVersionRef.current))}`
        : '';
      const activeAuthToken = await getActiveSyncToken();
      const res = await fetch(`/api/sync/state${sinceParam}`, {
        cache: 'no-store',
        credentials: 'include',
        headers: activeAuthToken ? { Authorization: `Bearer ${activeAuthToken}` } : {},
      });
      if (!res.ok || seq !== fetchSeqRef.current) return;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return;
      const json = (await res.json()) as SyncServerMessage;
      if (seq !== fetchSeqRef.current) return;
      const jsonUpdatedAtMs =
        typeof json.updatedAt === 'string' ? Date.parse(json.updatedAt) : Number.NaN;
      const isNewerSnapshot =
        !json.unchanged &&
        typeof json.version === 'number' &&
        (json.version > serverVersionRef.current ||
          (json.version === serverVersionRef.current &&
            serverVersionRef.current > 0 &&
            Number.isFinite(jsonUpdatedAtMs) &&
            serverUpdatedAtRef.current > 0 &&
            jsonUpdatedAtMs > serverUpdatedAtRef.current + 500));
      const eventType: SyncServerMessage['type'] =
        wasIncrementalPoll && isNewerSnapshot ? 'state:updated' : 'state:init';
      handleServerSyncMessage({ ...json, type: eventType });
    } catch {
      // Offline or transient network error; local cache remains active
    } finally {
      if (seq === fetchSeqRef.current) {
        isFetchingSnapshotRef.current = false;
      }
    }
  }, [getActiveSyncToken, handleServerSyncMessage, pushSharedDataToServer]);

  // Force a full authoritative pull whenever a user logs in (fresh install / session switch)
  useEffect(() => {
    const syncKey = `${authToken || ''}|${fbUser?.uid || ''}`;
    if (!authToken && !fbUser?.uid) {
      lastForcedSyncKeyRef.current = '';
      return;
    }
    if (lastForcedSyncKeyRef.current === syncKey) return;
    lastForcedSyncKeyRef.current = syncKey;
    void fetchLatestSnapshot(true);
  }, [authToken, fbUser?.uid, fetchLatestSnapshot]);

  // Connect WebSocket (/ws/sync), SSE fallback (/api/sync/stream), HTTP polling fallback (Vercel), and BroadcastChannel
  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let wsWatchdogTimer: number | null = null;
    let wsPongTimeoutTimer: number | null = null;
    let retryAttempt = 0;
    let everOpenedWs = false;
    let wsDisabled = false;
    let sseDisabled = false;

    const isGasDirectMode = Boolean(getDirectGasWebAppUrl());
    const isServerlessHost =
      isGasDirectMode ||
      (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app'));
    let lastAutoSyncFetchAt = Date.now();
    const MIN_AUTO_SYNC_INTERVAL_MS = 1_500;
    const POLL_TICK_INTERVAL_MS = 2_500;
    const GAS_REALTIME_POLL_INTERVAL_MS = 3_000; // 3 detik (?sinceVersion= sangat ringan tanpa LockService)
    const SERVER_SESSION_POLL_INTERVAL_MS = 4_000; // 4 detik (?sinceVersion=) saat WS/SSE mati (Vercel/jaringan seluler)
    const FIREBASE_FALLBACK_POLL_INTERVAL_MS = 12_000; // 12 detik (listener Firestore tetap realtime)
    const SSE_SAFETY_POLL_INTERVAL_MS = 60_000; // 1 menit jaga-jaga saat SSE aktif
    const LOGGED_OUT_POLL_INTERVAL_MS = 15_000; // 15 detik sebelum login

    const startPollingFallback = () => {
      if (disposed || pollTimer !== null) return;
      pollTimer = window.setInterval(() => {
        if (disposed) return;
        if (document.visibilityState !== 'visible') return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        const wsOpen = Boolean(wsRef.current && wsRef.current.readyState === WebSocket.OPEN);
        if (wsOpen) return;
        const sseOpen = Boolean(
          sseRef.current &&
            typeof EventSource !== 'undefined' &&
            sseRef.current.readyState === EventSource.OPEN
        );
        const hasFirebaseRealtime = Boolean(
          firebaseSessionRef.current?.authReady && firebaseSessionRef.current.user
        );
        const hasServerSession = Boolean(authTokenRef.current);
        const isLoggedInAny = hasFirebaseRealtime || hasServerSession;
        const targetInterval = sseOpen
          ? SSE_SAFETY_POLL_INTERVAL_MS
          : isGasDirectMode
            ? isLoggedInAny
              ? GAS_REALTIME_POLL_INTERVAL_MS
              : LOGGED_OUT_POLL_INTERVAL_MS
            : hasFirebaseRealtime
              ? FIREBASE_FALLBACK_POLL_INTERVAL_MS
              : hasServerSession
                ? SERVER_SESSION_POLL_INTERVAL_MS
                : LOGGED_OUT_POLL_INTERVAL_MS;
        const now = Date.now();
        if (now - lastAutoSyncFetchAt < targetInterval - 300) return;
        lastAutoSyncFetchAt = now;
        void fetchLatestSnapshot(false);
      }, POLL_TICK_INTERVAL_MS);
    };

    const stopPollingFallback = () => {
      // Keep safety polling loop active; it skips ticks automatically when WS is open or tab is hidden
    };

    // 1. Same-browser multi-tab instant sync
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        bc.onmessage = (event: MessageEvent) => {
          const payload = event.data as {
            senderId?: string;
            version?: number;
            data?: SharedSismaData;
            type?: string;
            reminder?: MemberReminderNotification;
          };
          if (payload?.type === 'reminder:created' && payload.reminder) {
            window.dispatchEvent(
              new CustomEvent<MemberReminderNotification>('sisma:member-reminder', {
                detail: payload.reminder,
              })
            );
            return;
          }
          if (!payload || payload.senderId === clientIdRef.current || !payload.data) return;
          if (
            pendingPushRef.current !== null ||
            isPushingRef.current ||
            firestoreDirtySectionsRef.current.size > 0 ||
            firestoreInFlightSectionsRef.current.size > 0
          ) {
            return;
          }
          applyRemoteSharedData(payload.data, payload.version ?? serverVersionRef.current);
        };
        channelRef.current = bc;
      } catch {
        channelRef.current = null;
      }
    }

    // 2. Initial authoritative HTTP fetch
    void fetchLatestSnapshot();

    const closeSse = () => {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };

    const startSseFallback = () => {
      if (disposed || sseDisabled || sseRef.current || typeof EventSource === 'undefined') {
        startPollingFallback();
        return;
      }
      try {
        const es = new EventSource('/api/sync/stream');
        let sseOpened = false;
        const onEvent = (evt: MessageEvent) => {
          sseOpened = true;
          try {
            const parsed = JSON.parse(evt.data as string) as SyncServerMessage;
            handleServerSyncMessage(parsed);
          } catch {
            // Ignore malformed SSE payload
          }
        };
        es.onopen = () => {
          sseOpened = true;
        };
        es.onerror = () => {
          // On serverless hosts (e.g. Vercel returning 501), disable SSE immediately and rely on HTTP polling
          if (!sseOpened) {
            sseDisabled = true;
            closeSse();
            startPollingFallback();
          }
        };
        es.addEventListener('state:init', onEvent);
        es.addEventListener('state:updated', onEvent);
        es.addEventListener('reminder:created', onEvent);
        es.addEventListener('announcement:created', onEvent);
        es.addEventListener('sk:updated', onEvent);
        es.addEventListener('qosidah:updated', onEvent);
        es.addEventListener('access_log:created', onEvent);
        sseRef.current = es;
      } catch {
        sseDisabled = true;
        startPollingFallback();
      }
    };

    const clearWsWatchdog = () => {
      if (wsWatchdogTimer !== null) {
        window.clearInterval(wsWatchdogTimer);
        wsWatchdogTimer = null;
      }
      if (wsPongTimeoutTimer !== null) {
        window.clearTimeout(wsPongTimeoutTimer);
        wsPongTimeoutTimer = null;
      }
    };

    let sseFallbackTimer: number | null = null;
    const connectWebSocket = () => {
      if (disposed || wsDisabled || isServerlessHost || typeof window === 'undefined') return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/sync`;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        // If WebSocket handshake stalls behind a mobile carrier/proxy, bring up SSE immediately in parallel
        if (sseFallbackTimer !== null) window.clearTimeout(sseFallbackTimer);
        sseFallbackTimer = window.setTimeout(() => {
          sseFallbackTimer = null;
          if (!disposed && (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN)) {
            startSseFallback();
          }
        }, 1_200);

        ws.onopen = () => {
          everOpenedWs = true;
          retryAttempt = 0;
          if (sseFallbackTimer !== null) {
            window.clearTimeout(sseFallbackTimer);
            sseFallbackTimer = null;
          }
          closeSse();
          startPollingFallback();
          clearWsWatchdog();
          wsWatchdogTimer = window.setInterval(() => {
            if (ws.readyState !== WebSocket.OPEN) return;
            try {
              ws.send(JSON.stringify({ type: 'ping' }));
              if (wsPongTimeoutTimer !== null) window.clearTimeout(wsPongTimeoutTimer);
              wsPongTimeoutTimer = window.setTimeout(() => {
                if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.close();
                  } catch {
                    // ignore
                  }
                  void fetchLatestSnapshot(false);
                }
              }, 6000);
            } catch {
              // ignore send error
            }
          }, 15_000);
          if (pendingPushRef.current && !isPushingRef.current) {
            void pushSharedDataToServer(pendingPushRef.current, false);
          }
        };

        ws.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data as string) as SyncServerMessage;
            if (parsed.type === 'pong' && wsPongTimeoutTimer !== null) {
              window.clearTimeout(wsPongTimeoutTimer);
              wsPongTimeoutTimer = null;
            }
            handleServerSyncMessage(parsed);
          } catch {
            // Ignore malformed WS message
          }
        };

        ws.onclose = () => {
          clearWsWatchdog();
          if (sseFallbackTimer !== null) {
            window.clearTimeout(sseFallbackTimer);
            sseFallbackTimer = null;
          }
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (disposed) return;

          // Keep SSE + safe polling active while automatically retrying WebSocket with backoff
          startSseFallback();
          startPollingFallback();
          const maxBackoff = everOpenedWs ? 10_000 : 15_000;
          const delayMs = Math.min(800 * 2 ** retryAttempt, maxBackoff);
          retryAttempt = Math.min(retryAttempt + 1, 6);
          reconnectTimer = window.setTimeout(connectWebSocket, delayMs);
        };

        ws.onerror = () => {
          // onclose handles fallback and backoff
        };
      } catch {
        wsDisabled = true;
        startSseFallback();
        startPollingFallback();
      }
    };

    if (isServerlessHost) {
      wsDisabled = true;
      sseDisabled = true;
    }
    startPollingFallback();
    if (!isServerlessHost) {
      connectWebSocket();
    }

    const handleOnline = () => {
      lastAutoSyncFetchAt = Date.now();
      void fetchLatestSnapshot();
      if (!wsDisabled && !isServerlessHost && (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED)) {
        retryAttempt = 0;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        connectWebSocket();
      }
    };

    const flushPendingWithKeepalive = () => {
      const payload = pendingPushRef.current;
      if (!payload) return;
      saveStateToLocalStorageSafe(stateRef.current);
      try {
        const changedKeys = Array.from(dirtyKeysRef.current);
        const body = JSON.stringify({
          clientId: clientIdRef.current,
          seedOnly: false,
          baseVersion: serverVersionRef.current,
          ...(changedKeys.length > 0 ? { changedKeys } : {}),
          data: payload,
        });
        if (body.length < 60_000) {
          const activeAuthToken = authTokenRef.current;
          void fetch('/api/sync/state', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(activeAuthToken ? { Authorization: `Bearer ${activeAuthToken}` } : {}),
            },
            body,
            keepalive: true,
          });
        } else {
          void pushSharedDataToServer(payload, false);
        }
      } catch {
        // Pending flag stays set for automatic retry on next open
      }
    };

    const maybeAutoFetchOnReturn = () => {
      const now = Date.now();
      if (now - lastAutoSyncFetchAt < MIN_AUTO_SYNC_INTERVAL_MS) return;
      lastAutoSyncFetchAt = now;
      void fetchLatestSnapshot(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        maybeAutoFetchOnReturn();
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ type: 'state:request' }));
          } catch {
            // ignore
          }
        }
      } else if (document.visibilityState === 'hidden') {
        flushPendingWithKeepalive();
      }
    };

    const handleWindowFocus = () => {
      maybeAutoFetchOnReturn();
    };

    const handleRetrySyncFetch = (evt: Event) => {
      const forceFull = Boolean((evt as CustomEvent<{ forceFull?: boolean }> | undefined)?.detail?.forceFull);
      lastAutoSyncFetchAt = Date.now();
      void fetchLatestSnapshot(forceFull);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pagehide', flushPendingWithKeepalive);
    window.addEventListener('sisma:retry-sync-fetch', handleRetrySyncFetch);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pagehide', flushPendingWithKeepalive);
      window.removeEventListener('sisma:retry-sync-fetch', handleRetrySyncFetch);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (sseFallbackTimer !== null) {
        window.clearTimeout(sseFallbackTimer);
        sseFallbackTimer = null;
      }
      if (deferredFetchRetryTimerRef.current !== null) {
        window.clearTimeout(deferredFetchRetryTimerRef.current);
        deferredFetchRetryTimerRef.current = null;
      }
      clearWsWatchdog();
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      stopPollingFallback();
      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
      if (pushRetryTimerRef.current !== null) {
        window.clearTimeout(pushRetryTimerRef.current);
        pushRetryTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      closeSse();
      if (channelRef.current) {
        channelRef.current.close();
        channelRef.current = null;
      }
    };
  }, [applyRemoteSharedData, fetchLatestSnapshot, handleServerSyncMessage, pushSharedDataToServer]);

  // Helper that applies optimistic local mutation and broadcasts shared data
  const commitSharedMutation = useCallback(
    (updater: (prev: SismaState) => SismaState) => {
      setState((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        const changedKeys: (keyof SharedSismaData)[] = [];
        if (next.activities !== prev.activities) changedKeys.push('activities');
        if (next.members !== prev.members) changedKeys.push('members');
        if (next.assets !== prev.assets) changedKeys.push('assets');
        if (next.visitors !== prev.visitors) changedKeys.push('visitors');
        if (next.arisan !== prev.arisan) changedKeys.push('arisan');
        if (next.sekretarisDocs !== prev.sekretarisDocs) changedKeys.push('sekretarisDocs');
        if (next.bendaharaUtamaRecords !== prev.bendaharaUtamaRecords) {
          changedKeys.push('bendaharaUtamaRecords');
        }
        if (next.bendaharaKegiatanRecords !== prev.bendaharaKegiatanRecords) {
          changedKeys.push('bendaharaKegiatanRecords');
        }
        if (next.paymentSubmissions !== prev.paymentSubmissions) changedKeys.push('paymentSubmissions');
        if (next.supportTickets !== prev.supportTickets) changedKeys.push('supportTickets');
        if (next.passwordResetRequests !== prev.passwordResetRequests) {
          changedKeys.push('passwordResetRequests');
        }
        if (next.qosidahItems !== prev.qosidahItems) {
          changedKeys.push('qosidahItems');
        }
        if (next.auditLogs !== prev.auditLogs) {
          changedKeys.push('auditLogs');
        }
        scheduleSharedPush(extractSharedData(next), changedKeys);
        return next;
      });
    },
    [scheduleSharedPush]
  );

  // Persist profile data, avatars, and organization metadata across updates and devices
  const updateProfile = (
    profile: AdminProfile,
    options?: { skipRemoteSync?: boolean }
  ) => {
    const skipRemoteSync = Boolean(options?.skipRemoteSync);
    setState((prev) => {
      const normalizedProfile: AdminProfile = {
        ...profile,
        avatarUrl: normalizeAvatarUrl(profile.avatarUrl),
      };
      const isAdminSession = isAdminIdentityProfile(normalizedProfile, prev.members);
      const emailKey = normalizedProfile.email.trim().toLowerCase();
      const prevEmailKey = prev.profile.email.trim().toLowerCase();

      const isPrimaryAdminOwner =
        isAdminSession && isPrimaryAdminProfileEmail(emailKey);

      if (
        normalizedProfile.avatarUrl !== prev.profile.avatarUrl ||
        emailKey !== prevEmailKey
      ) {
        if (normalizedProfile.avatarUrl) {
          if (emailKey) {
            saveUserAvatar(emailKey, normalizedProfile.avatarUrl);
          }
          if (isAdminSession && isGenericAdminEmail(emailKey)) {
            saveUserAvatar('admin@hijratulfata.org', normalizedProfile.avatarUrl);
          }
        } else {
          if (emailKey) {
            removeSavedUserAvatar(emailKey);
          }
          if (isAdminSession && isGenericAdminEmail(emailKey)) {
            removeSavedUserAvatar('admin@hijratulfata.org');
          }
        }
      }

      if (isPrimaryAdminOwner) {
        saveAdminOrgMeta({
          organizationName: normalizedProfile.organizationName,
          period: normalizedProfile.period,
          adminName: normalizedProfile.name,
          adminRole: normalizedProfile.role,
          adminEmail: normalizedProfile.email,
          adminAvatarUrl: normalizedProfile.avatarUrl,
          ...(normalizedProfile.letterLogoDataUrl !== undefined
            ? { letterLogoDataUrl: normalizedProfile.letterLogoDataUrl }
            : prev.profile.letterLogoDataUrl !== undefined
              ? { letterLogoDataUrl: prev.profile.letterLogoDataUrl }
              : {}),
          ...(normalizedProfile.kopSurat !== undefined
            ? { kopSurat: normalizedProfile.kopSurat }
            : prev.profile.kopSurat !== undefined
              ? { kopSurat: prev.profile.kopSurat }
              : {}),
        });
      }

      let nextMembers = prev.members;
      let memberNameSynced = false;
      if (!skipRemoteSync && !isAdminSession && prev.profile.name !== normalizedProfile.name && emailKey) {
        const idx = prev.members.findIndex((m) => m.email.trim().toLowerCase() === emailKey);
        if (idx >= 0 && prev.members[idx].name !== normalizedProfile.name.trim()) {
          nextMembers = prev.members.map((m, i) =>
            i === idx ? { ...m, name: normalizedProfile.name.trim() } : m
          );
          memberNameSynced = true;
        }
      }

      const preservedLogo =
        normalizedProfile.letterLogoDataUrl !== undefined
          ? normalizedProfile.letterLogoDataUrl
          : prev.profile.letterLogoDataUrl;
      const preservedKopSurat =
        normalizedProfile.kopSurat !== undefined
          ? normalizeKopSurat(normalizedProfile.kopSurat)
          : prev.profile.kopSurat;
      const mergedNormalizedProfile: AdminProfile = {
        ...normalizedProfile,
        ...(preservedLogo !== undefined ? { letterLogoDataUrl: preservedLogo } : {}),
        ...(preservedKopSurat !== undefined ? { kopSurat: preservedKopSurat } : {}),
      };

      const orgOrIdentityChanged =
        prev.profile.organizationName !== mergedNormalizedProfile.organizationName ||
        prev.profile.period !== mergedNormalizedProfile.period ||
        prev.profile.avatarUrl !== mergedNormalizedProfile.avatarUrl ||
        prev.profile.letterLogoDataUrl !== mergedNormalizedProfile.letterLogoDataUrl ||
        !isSameKopSurat(prev.profile.kopSurat, mergedNormalizedProfile.kopSurat) ||
        prev.profile.name !== mergedNormalizedProfile.name ||
        prev.profile.role !== mergedNormalizedProfile.role ||
        prev.profile.email !== mergedNormalizedProfile.email ||
        memberNameSynced;

      const nextBase: SismaState = {
        ...prev,
        profile: mergedNormalizedProfile,
        members: nextMembers,
      };
      const next =
        !skipRemoteSync && orgOrIdentityChanged && isAdminSession
          ? withAuditLog(prev, nextBase, {
              action: 'UPDATE',
              module: 'Profil',
              summary: `Memperbarui profil & identitas (${mergedNormalizedProfile.organizationName} • ${mergedNormalizedProfile.period})`,
              targetName: mergedNormalizedProfile.name,
            })
          : nextBase;
      if (!skipRemoteSync && orgOrIdentityChanged) {
        const keys: (keyof SharedSismaData)[] = isAdminSession
          ? next.auditLogs !== prev.auditLogs
            ? ['organization', 'userAvatars', 'auditLogs']
            : ['organization', 'userAvatars']
          : memberNameSynced
            ? ['userAvatars', 'members']
            : ['userAvatars'];
        scheduleSharedPush(extractSharedData(next), keys);
      }
      return next;
    });
  };

  const updateLetterLogo = useCallback((logoDataUrl: string) => {
    const clean = logoDataUrl.trim();
    if (clean.length > 150_000) return;
    setState((prev) => {
      if ((prev.profile.letterLogoDataUrl ?? '') === clean) return prev;
      const nextProfile: AdminProfile = {
        ...prev.profile,
        letterLogoDataUrl: clean,
      };
      const savedOrg = getSavedAdminOrgMeta();
      saveAdminOrgMeta({
        organizationName: savedOrg?.organizationName || nextProfile.organizationName,
        period: savedOrg?.period || nextProfile.period,
        adminName: savedOrg?.adminName || nextProfile.name,
        adminRole: savedOrg?.adminRole || nextProfile.role,
        ...(savedOrg?.adminEmail !== undefined ? { adminEmail: savedOrg.adminEmail } : {}),
        ...(savedOrg?.adminAvatarUrl !== undefined
          ? { adminAvatarUrl: savedOrg.adminAvatarUrl }
          : {}),
        letterLogoDataUrl: clean,
        ...(savedOrg?.kopSurat !== undefined
          ? { kopSurat: savedOrg.kopSurat }
          : nextProfile.kopSurat !== undefined
            ? { kopSurat: nextProfile.kopSurat }
            : {}),
      });
      const next: SismaState = {
        ...prev,
        profile: nextProfile,
      };
      scheduleSharedPush(extractSharedData(next), ['organization']);
      return next;
    });
  }, []);

  const updateKopSurat = useCallback((kopSurat: KopSuratConfig) => {
    const normalized = normalizeKopSurat(kopSurat);
    persistSavedKopSurat(normalized);
    setState((prev) => {
      if (isSameKopSurat(prev.profile.kopSurat, normalized)) return prev;
      const nextProfile: AdminProfile = {
        ...prev.profile,
        kopSurat: normalized,
      };
      const savedOrg = getSavedAdminOrgMeta();
      saveAdminOrgMeta({
        organizationName: savedOrg?.organizationName || nextProfile.organizationName,
        period: savedOrg?.period || nextProfile.period,
        adminName: savedOrg?.adminName || nextProfile.name,
        adminRole: savedOrg?.adminRole || nextProfile.role,
        ...(savedOrg?.adminEmail !== undefined ? { adminEmail: savedOrg.adminEmail } : {}),
        ...(savedOrg?.adminAvatarUrl !== undefined
          ? { adminAvatarUrl: savedOrg.adminAvatarUrl }
          : {}),
        ...(savedOrg?.letterLogoDataUrl !== undefined
          ? { letterLogoDataUrl: savedOrg.letterLogoDataUrl }
          : nextProfile.letterLogoDataUrl !== undefined
            ? { letterLogoDataUrl: nextProfile.letterLogoDataUrl }
            : {}),
        kopSurat: normalized,
      });
      const next: SismaState = {
        ...prev,
        profile: nextProfile,
      };
      scheduleSharedPush(extractSharedData(next), ['organization']);
      return next;
    });
  }, []);

  const applyProfileEmailChange = useCallback(
    (payload: {
      oldEmail: string;
      newEmail: string;
      memberId?: string;
      memberName?: string;
      position?: string;
      division?: string;
      phone?: string;
      phoneChanged?: boolean;
      isAdmin?: boolean;
      serverVersion?: number;
    }) => {
      const oldEmailKey = payload.oldEmail.trim().toLowerCase();
      const newEmailKey = payload.newEmail.trim().toLowerCase();
      if (!newEmailKey) return;

      if (
        typeof payload.serverVersion === 'number' &&
        Number.isFinite(payload.serverVersion) &&
        payload.serverVersion > serverVersionRef.current
      ) {
        serverVersionRef.current = payload.serverVersion;
      }

      if (oldEmailKey && oldEmailKey !== newEmailKey) {
        removeRegisteredAccountLocal(oldEmailKey);
      }
      if (!payload.isAdmin) {
        applyRegisteredAccounts([
          {
            id: newEmailKey,
            emailHash: newEmailKey,
            email: newEmailKey,
            memberName: payload.memberName?.trim() || stateRef.current.profile.name,
            ...(payload.memberId ? { memberId: payload.memberId } : {}),
            ...(payload.phone && payload.phone !== '-' ? { phone: payload.phone } : {}),
            position: payload.position || stateRef.current.profile.role,
            ...(payload.division ? { division: payload.division } : {}),
            registeredBy: 'self_register',
          },
        ]);
      }

      const cleanNextPhone =
        payload.phone && payload.phone.trim() && payload.phone.trim() !== '-'
          ? payload.phone.trim()
          : '';
      const emailActuallyChanged = Boolean(oldEmailKey && oldEmailKey !== newEmailKey);

      setState((prev) => {
        const nextName = payload.memberName?.trim() || prev.profile.name;
        const avatarVal = prev.profile.avatarUrl
          ? normalizeAvatarUrl(prev.profile.avatarUrl)
          : '';
        if (avatarVal) {
          saveUserAvatar(newEmailKey, avatarVal);
          if (oldEmailKey && oldEmailKey !== newEmailKey && oldEmailKey !== 'admin@hijratulfata.org') {
            removeSavedUserAvatar(oldEmailKey);
          }
          if (payload.isAdmin && isGenericAdminEmail(newEmailKey)) {
            saveUserAvatar('admin@hijratulfata.org', avatarVal);
          }
        }

        if (payload.isAdmin && emailActuallyChanged && isPrimaryAdminProfileEmail(oldEmailKey)) {
          saveAdminOrgMeta({
            organizationName: prev.profile.organizationName,
            period: prev.profile.period,
            adminName: nextName,
            adminRole: prev.profile.role,
            adminEmail: newEmailKey,
            adminAvatarUrl: avatarVal,
          });
        }

        const prevNameNorm = prev.profile.name.trim().toLowerCase();
        const nextMembers = prev.members.map((m) => {
          const mEmail = (m.email || '').trim().toLowerCase();
          const mNameNorm = (m.name || '').trim().toLowerCase();
          const matches =
            (payload.memberId && m.id === payload.memberId) ||
            (oldEmailKey && mEmail === oldEmailKey) ||
            mEmail === newEmailKey ||
            (payload.isAdmin &&
              payload.phoneChanged &&
              prevNameNorm &&
              mNameNorm === prevNameNorm);
          if (!matches) return m;
          if (payload.isAdmin) {
            if (!payload.phoneChanged || !cleanNextPhone) return m;
            return {
              ...m,
              phone: cleanNextPhone,
            };
          }
          return {
            ...m,
            email: newEmailKey,
            ...(payload.memberName?.trim() ? { name: nextName } : {}),
            ...(payload.phoneChanged && cleanNextPhone ? { phone: cleanNextPhone } : {}),
          };
        });

        const nextParticipants = prev.arisan.participants.map((p) => {
          const pNameNorm = (p.memberName || '').trim().toLowerCase();
          const matches =
            (payload.memberId && p.id === `ARS-${payload.memberId}`) ||
            (prevNameNorm && pNameNorm === prevNameNorm);
          if (!matches) return p;
          if (!payload.isAdmin && payload.memberName?.trim()) {
            return {
              ...p,
              memberName: nextName,
            };
          }
          return p;
        });

        return {
          ...prev,
          profile: {
            ...prev.profile,
            email: newEmailKey,
            name: nextName,
          },
          members: nextMembers,
          arisan: {
            ...prev.arisan,
            participants: nextParticipants,
          },
        };
      });

      if (firebaseSessionRef.current?.authReady && firebaseSessionRef.current?.user && firebaseSessionRef.current?.isAdmin) {
        window.setTimeout(() => {
          if (payload.isAdmin) {
            scheduleFirestorePushRef.current?.(
              payload.phoneChanged ? ['organization', 'members'] : ['organization']
            );
          } else {
            scheduleFirestorePushRef.current?.(['members', 'arisan']);
          }
        }, 0);
      }
    },
    [applyRegisteredAccounts, removeRegisteredAccountLocal]
  );

  // Activities CRUD
  const addActivity = (item: Omit<ActivityRecord, 'id'>) => {
    commitSharedMutation((prev) => {
      const normalizedPrev = ensureUniqueIds(prev.activities, 'ACT');
      const usedIds = new Set(normalizedPrev.map((a) => a.id));
      const id = generateUniqueId('ACT', usedIds);
      const nextState: SismaState = {
        ...prev,
        activities: [{ ...item, id }, ...normalizedPrev],
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Kegiatan',
        summary: `Menambahkan kegiatan "${item.title}" (${item.division})`,
        targetId: id,
        targetName: item.title,
      });
    });
  };

  const updateActivity = (updated: ActivityRecord) => {
    commitSharedMutation((prev) => {
      const targetIndex = prev.activities.findIndex((a) => a.id === updated.id);
      if (targetIndex === -1) return prev;
      const nextState: SismaState = {
        ...prev,
        activities: ensureUniqueIds(
          prev.activities.map((a, idx) => (idx === targetIndex ? updated : a)),
          'ACT'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Kegiatan',
        summary: `Memperbarui kegiatan "${updated.title}" (${updated.status})`,
        targetId: updated.id,
        targetName: updated.title,
      });
    });
  };

  const enqueueDirectCollectionFirestoreDelete = (
    colName: string,
    docId: string,
    prefix: string,
    section: SismaSyncSection
  ) => {
    const sess = firebaseSessionRef.current;
    if (!sess?.authReady || !sess.user || !sess.isAdmin) return;
    const lockedSections: SismaSyncSection[] = [section];
    acquireInFlightSections(lockedSections);
    const task = async () => {
      try {
        const latestSess = firebaseSessionRef.current;
        if (!latestSess?.authReady || !latestSess.user || !latestSess.isAdmin) return;
        await deleteCollectionDocFromFirestore({
          colName,
          docId,
          prefix,
          user: latestSess.user,
          isAdmin: latestSess.isAdmin,
          cache: firestoreCacheRef.current,
        });
      } finally {
        releaseInFlightSections(lockedSections);
      }
    };
    firestoreWriteQueueRef.current = firestoreWriteQueueRef.current.then(task, task);
  };

  const deleteActivity = (id: string) => {
    markCollectionItemDeleted('activities', id);
    recordPendingDeletedId('activities', id);
    enqueueDirectCollectionFirestoreDelete('activities', id, 'ACT', 'activities');
    commitSharedMutation((prev) => {
      const targetIndex = prev.activities.findIndex((a) => a.id === id);
      if (targetIndex === -1) return prev;
      const target = prev.activities[targetIndex];
      const nextState: SismaState = {
        ...prev,
        activities: ensureUniqueIds(
          prev.activities.filter((_, idx) => idx !== targetIndex),
          'ACT'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Kegiatan',
        summary: `Menghapus kegiatan "${target.title}"`,
        targetId: id,
        targetName: target.title,
      });
    });
  };

  // Members CRUD (automatically synced to Arisan participant list)
  const addMember = (item: Omit<MemberRecord, 'id'>) => {
    commitSharedMutation((prev) => {
      const normalizedPrev = ensureUniqueIds(prev.members, 'AGT');
      const usedIds = new Set(normalizedPrev.map((m) => m.id));
      const id = generateUniqueId('AGT', usedIds);
      const nextMembers = [{ ...item, id }, ...normalizedPrev];
      const nextState: SismaState = {
        ...prev,
        members: nextMembers,
        arisan: syncArisanWithMembers(nextMembers, prev.arisan),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Anggota',
        summary: `Menambahkan anggota "${item.name}" (${item.nia} • ${item.division})`,
        targetId: id,
        targetName: item.name,
      });
    });
  };

  const upsertMemberLocal = (member: MemberRecord) => {
    deletedMemberIdsRef.current.delete(member.id);
    savePersistedDeletedMemberIds(deletedMemberIdsRef.current);
    deletedArisanParticipantIdsRef.current.delete(`ARS-${member.id}`);
    setState((prev) => {
      const normEmail = member.email.trim().toLowerCase();
      const alreadyExists = prev.members.some(
        (m) =>
          m.id === member.id ||
          (normEmail && m.email.trim().toLowerCase() === normEmail)
      );
      const nextRaw = alreadyExists
        ? prev.members.map((m) =>
            m.id === member.id ||
            (normEmail && m.email.trim().toLowerCase() === normEmail)
              ? { ...m, ...member }
              : m
          )
        : [member, ...prev.members];
      const nextMembers = ensureUniqueIds(nextRaw, 'AGT');
      return {
        ...prev,
        members: nextMembers,
        arisan: syncArisanWithMembers(nextMembers, prev.arisan),
      };
    });
  };

  const addMembersBatch = (items: Omit<MemberRecord, 'id'>[]) => {
    if (items.length === 0) return;
    commitSharedMutation((prev) => {
      const normalizedPrev = ensureUniqueIds(prev.members, 'AGT');
      const usedIds = new Set(normalizedPrev.map((m) => m.id));
      const created: MemberRecord[] = items.map((item) => ({
        ...item,
        id: generateUniqueId('AGT', usedIds),
      }));
      const nextMembers = [...created.reverse(), ...normalizedPrev];
      const nextState: SismaState = {
        ...prev,
        members: nextMembers,
        arisan: syncArisanWithMembers(nextMembers, prev.arisan),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Anggota',
        summary: `Mengimpor ${created.length} data anggota secara massal`,
      });
    });
  };

  const updateMember = (updated: MemberRecord) => {
    commitSharedMutation((prev) => {
      const targetIndex = prev.members.findIndex((m) => m.id === updated.id);
      if (targetIndex === -1) return prev;
      const existing = prev.members[targetIndex];
      const renamedMap = new Map<string, string>();
      if (existing && existing.name !== updated.name) {
        renamedMap.set(updated.id, existing.name);
      }
      const nextRaw = prev.members.map((m, idx) => (idx === targetIndex ? updated : m));
      const nextMembers = ensureUniqueIds(nextRaw, 'AGT');
      const nextState: SismaState = {
        ...prev,
        members: nextMembers,
        arisan: syncArisanWithMembers(nextMembers, prev.arisan, renamedMap),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Anggota',
        summary: `Memperbarui profil anggota "${updated.name}" (${updated.position} • ${updated.status})`,
        targetId: updated.id,
        targetName: updated.name,
      });
    });
  };

  const enqueueDirectMemberFirestoreDelete = (
    memberId: string,
    matchedParticipantIds: string[]
  ) => {
    const sess = firebaseSessionRef.current;
    if (!sess?.authReady || !sess.user || !sess.isAdmin) return;
    const lockedSections: SismaSyncSection[] = ['members', 'arisan'];
    acquireInFlightSections(lockedSections);
    const task = async () => {
      try {
        const latestSess = firebaseSessionRef.current;
        if (!latestSess?.authReady || !latestSess.user || !latestSess.isAdmin) return;
        await deleteMemberFromFirestore({
          memberId,
          arisanParticipantIds: matchedParticipantIds,
          user: latestSess.user,
          isAdmin: latestSess.isAdmin,
          cache: firestoreCacheRef.current,
        });
      } finally {
        releaseInFlightSections(lockedSections);
      }
    };
    firestoreWriteQueueRef.current = firestoreWriteQueueRef.current.then(task, task);
  };

  const deleteMember = (id: string) => {
    const currentSnapshot = stateRef.current;
    const targetMember = currentSnapshot.members.find((m) => m.id === id);
    if (!targetMember) return;

    const tombstoneUntil = Date.now() + DELETED_MEMBER_TOMBSTONE_TTL_MS;
    deletedMemberIdsRef.current.set(id, tombstoneUntil);
    savePersistedDeletedMemberIds(deletedMemberIdsRef.current);

    const targetNameKey = normalizeMemberNameKey(targetMember.name);
    const targetNiaKey = targetMember.nia.trim().toLowerCase();
    const matchedParticipantIds: string[] = [`ARS-${id}`];
    for (const p of currentSnapshot.arisan.participants) {
      const pNia = (p.memberNumber || '').trim().toLowerCase();
      if (
        p.id === `ARS-${id}` ||
        (targetNiaKey && pNia && pNia === targetNiaKey) ||
        normalizeMemberNameKey(p.memberName) === targetNameKey
      ) {
        if (!matchedParticipantIds.includes(p.id)) {
          matchedParticipantIds.push(p.id);
        }
      }
    }
    for (const pid of matchedParticipantIds) {
      deletedArisanParticipantIdsRef.current.set(pid, tombstoneUntil);
      recordPendingDeletedId('arisanParticipants', pid);
    }
    recordPendingDeletedId('members', id);

    enqueueDirectMemberFirestoreDelete(id, matchedParticipantIds);

    commitSharedMutation((prev) => {
      const targetIndex = prev.members.findIndex((m) => m.id === id);
      if (targetIndex === -1) return prev;
      const target = prev.members[targetIndex];
      const nextMembers = ensureUniqueIds(
        prev.members.filter((_, idx) => idx !== targetIndex),
        'AGT'
      );
      const nextState: SismaState = {
        ...prev,
        members: nextMembers,
        arisan: syncArisanWithMembers(nextMembers, prev.arisan),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Anggota',
        summary: `Menghapus data anggota "${target.name}" (${target.nia})`,
        targetId: id,
        targetName: target.name,
      });
    });
  };

  const deduplicateMembers = () => {
    const currentSnapshot = stateRef.current;
    const seenKeysPre = new Set<string>();
    const removedIds: string[] = [];
    for (const m of currentSnapshot.members) {
      const key = `${m.nia.trim().toLowerCase()}||${normalizeMemberNameKey(m.name)}`;
      if (seenKeysPre.has(key)) {
        removedIds.push(m.id);
      } else {
        seenKeysPre.add(key);
      }
    }
    if (removedIds.length === 0) return;

    const tombstoneUntil = Date.now() + DELETED_MEMBER_TOMBSTONE_TTL_MS;
    for (const rid of removedIds) {
      deletedMemberIdsRef.current.set(rid, tombstoneUntil);
      deletedArisanParticipantIdsRef.current.set(`ARS-${rid}`, tombstoneUntil);
      recordPendingDeletedId('members', rid);
      recordPendingDeletedId('arisanParticipants', `ARS-${rid}`);
      enqueueDirectMemberFirestoreDelete(rid, [`ARS-${rid}`]);
    }
    savePersistedDeletedMemberIds(deletedMemberIdsRef.current);

    commitSharedMutation((prev) => {
      const seenKeys = new Set<string>();
      const uniqueMembers: MemberRecord[] = [];
      let removedCount = 0;
      for (const m of prev.members) {
        const key = `${m.nia.trim().toLowerCase()}||${normalizeMemberNameKey(m.name)}`;
        if (seenKeys.has(key)) {
          removedCount += 1;
          continue;
        }
        seenKeys.add(key);
        uniqueMembers.push(m);
      }
      const nextMembers = ensureUniqueIds(uniqueMembers, 'AGT');
      const nextState: SismaState = {
        ...prev,
        members: nextMembers,
        arisan: syncArisanWithMembers(nextMembers, prev.arisan),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Anggota',
        summary: `Membersihkan ${removedCount} entri anggota duplikat`,
      });
    });
  };

  // Assets CRUD
  const addAsset = (item: Omit<AssetRecord, 'id'>) => {
    commitSharedMutation((prev) => {
      const usedIds = new Set(prev.assets.map((a) => a.id));
      const id = generateUniqueId('AST', usedIds);
      const nextState: SismaState = {
        ...prev,
        assets: [{ ...item, id }, ...prev.assets],
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Inventaris',
        summary: `Menambahkan inventaris "${item.name}" (${item.quantity} unit)`,
        targetId: id,
        targetName: item.name,
      });
    });
  };

  const updateAsset = (updated: AssetRecord) => {
    commitSharedMutation((prev) => {
      const targetIndex = prev.assets.findIndex((a) => a.id === updated.id);
      if (targetIndex === -1) return prev;
      const nextState: SismaState = {
        ...prev,
        assets: ensureUniqueIds(
          prev.assets.map((a, idx) => (idx === targetIndex ? updated : a)),
          'AST'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Inventaris',
        summary: `Memperbarui aset "${updated.name}" (${updated.condition})`,
        targetId: updated.id,
        targetName: updated.name,
      });
    });
  };

  const deleteAsset = (id: string) => {
    markCollectionItemDeleted('assets', id);
    recordPendingDeletedId('assets', id);
    enqueueDirectCollectionFirestoreDelete('assets', id, 'AST', 'assets');
    commitSharedMutation((prev) => {
      const targetIndex = prev.assets.findIndex((a) => a.id === id);
      if (targetIndex === -1) return prev;
      const target = prev.assets[targetIndex];
      const nextState: SismaState = {
        ...prev,
        assets: ensureUniqueIds(
          prev.assets.filter((_, idx) => idx !== targetIndex),
          'AST'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Inventaris',
        summary: `Menghapus inventaris "${target.name}" (${target.code})`,
        targetId: id,
        targetName: target.name,
      });
    });
  };

  // Visitors CRUD
  const addVisitor = (item: Omit<VisitorRecord, 'id'>) => {
    commitSharedMutation((prev) => {
      const normalizedPrev = ensureUniqueIds(prev.visitors, 'TM');
      const usedIds = new Set(normalizedPrev.map((v) => v.id));
      const id = generateUniqueId('TM', usedIds);
      const nextState: SismaState = {
        ...prev,
        visitors: [{ ...item, id }, ...normalizedPrev],
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Tamu Hadir',
        summary: `Mencatat kunjungan "${item.visitorName}" (${item.origin})`,
        targetId: id,
        targetName: item.visitorName,
      });
    });
  };

  const updateVisitor = (updated: VisitorRecord) => {
    commitSharedMutation((prev) => {
      const targetIndex = prev.visitors.findIndex((v) => v.id === updated.id);
      if (targetIndex === -1) return prev;
      const nextState: SismaState = {
        ...prev,
        visitors: ensureUniqueIds(
          prev.visitors.map((v, idx) => (idx === targetIndex ? updated : v)),
          'TM'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Tamu Hadir',
        summary: `Memperbarui catatan tamu "${updated.visitorName}"`,
        targetId: updated.id,
        targetName: updated.visitorName,
      });
    });
  };

  const deleteVisitor = (id: string) => {
    markCollectionItemDeleted('visitors', id);
    recordPendingDeletedId('visitors', id);
    enqueueDirectCollectionFirestoreDelete('visitors', id, 'TM', 'visitors');
    commitSharedMutation((prev) => {
      const targetIndex = prev.visitors.findIndex((v) => v.id === id);
      if (targetIndex === -1) return prev;
      const target = prev.visitors[targetIndex];
      const nextState: SismaState = {
        ...prev,
        visitors: ensureUniqueIds(
          prev.visitors.filter((_, idx) => idx !== targetIndex),
          'TM'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Tamu Hadir',
        summary: `Menghapus catatan tamu "${target.visitorName}"`,
        targetId: id,
        targetName: target.visitorName,
      });
    });
  };

  // Sekretaris Administration CRUD (Sekretaris role only)
  const addSekretarisDoc = (item: Omit<SekretarisRecord, 'id'>) => {
    commitSharedMutation((prev) => {
      const existing = ensureUniqueIds(prev.sekretarisDocs || [], 'SEK');
      const usedIds = new Set(existing.map((d) => d.id));
      const id = generateUniqueId('SEK', usedIds);
      const nextState: SismaState = {
        ...prev,
        sekretarisDocs: [{ ...item, id }, ...existing].slice(0, 1000),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Sekretaris',
        summary: `Menambahkan arsip "${item.title}" (${item.docNumber} • ${item.category})`,
        targetId: id,
        targetName: item.title,
      });
    });
  };

  const updateSekretarisDoc = (updated: SekretarisRecord) => {
    commitSharedMutation((prev) => {
      const existing = prev.sekretarisDocs || [];
      const targetIndex = existing.findIndex((d) => d.id === updated.id);
      if (targetIndex === -1) return prev;
      const nextState: SismaState = {
        ...prev,
        sekretarisDocs: ensureUniqueIds(
          existing.map((d, idx) => (idx === targetIndex ? updated : d)),
          'SEK'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Sekretaris',
        summary: `Memperbarui arsip "${updated.title}" (${updated.status})`,
        targetId: updated.id,
        targetName: updated.title,
      });
    });
  };

  const deleteSekretarisDoc = (id: string) => {
    markCollectionItemDeleted('sekretaris_docs', id);
    recordPendingDeletedId('sekretarisDocs', id);
    enqueueDirectCollectionFirestoreDelete('sekretaris_docs', id, 'SEK', 'sekretarisDocs');
    commitSharedMutation((prev) => {
      const existing = prev.sekretarisDocs || [];
      const targetIndex = existing.findIndex((d) => d.id === id);
      if (targetIndex === -1) return prev;
      const target = existing[targetIndex];
      const nextState: SismaState = {
        ...prev,
        sekretarisDocs: ensureUniqueIds(
          existing.filter((_, idx) => idx !== targetIndex),
          'SEK'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Sekretaris',
        summary: `Menghapus arsip "${target.title}" (${target.docNumber})`,
        targetId: id,
        targetName: target.title,
      });
    });
  };

  const upsertQosidahItem = useCallback(
    (item: QosidahRecord) => {
      commitSharedMutation((prev) => {
        const existing = ensureUniqueIds(prev.qosidahItems || [], 'QSD');
        const nextList = [item, ...existing.filter((x) => x.id !== item.id)].slice(0, 500);
        return {
          ...prev,
          qosidahItems: nextList,
        };
      });
    },
    [commitSharedMutation]
  );

  const deleteQosidahItem = useCallback(
    (id: string) => {
      markCollectionItemDeleted('qosidah', id);
      recordPendingDeletedId('qosidahItems', id);
      commitSharedMutation((prev) => {
        const existing = prev.qosidahItems || [];
        if (!existing.some((x) => x.id === id)) return prev;
        return {
          ...prev,
          qosidahItems: existing.filter((x) => x.id !== id),
        };
      });
    },
    [commitSharedMutation, markCollectionItemDeleted, recordPendingDeletedId]
  );

  // Bendahara Utama CRUD (Bendahara / Administrator)
  const addBendaharaUtamaRecord = (item: Omit<BendaharaUtamaRecord, 'id'>) => {
    commitSharedMutation((prev) => {
      const existing = ensureUniqueIds(prev.bendaharaUtamaRecords || [], 'BU');
      const usedIds = new Set(existing.map((r) => r.id));
      const id = generateUniqueId('BU', usedIds);
      const nextState: SismaState = {
        ...prev,
        bendaharaUtamaRecords: [{ ...item, id }, ...existing].slice(0, 1000),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Keuangan & Kas',
        summary: `Mencatat ${item.type.toLowerCase()} kas "${item.title}" (Rp${item.amount.toLocaleString('id-ID')})`,
        targetId: id,
        targetName: item.title,
      });
    });
  };

  const updateBendaharaUtamaRecord = (updated: BendaharaUtamaRecord) => {
    commitSharedMutation((prev) => {
      const existing = prev.bendaharaUtamaRecords || [];
      const targetIndex = existing.findIndex((r) => r.id === updated.id);
      if (targetIndex === -1) return prev;
      const nextState: SismaState = {
        ...prev,
        bendaharaUtamaRecords: ensureUniqueIds(
          existing.map((r, idx) => (idx === targetIndex ? updated : r)),
          'BU'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Keuangan & Kas',
        summary: `Memperbarui transaksi kas "${updated.title}" (Rp${updated.amount.toLocaleString('id-ID')})`,
        targetId: updated.id,
        targetName: updated.title,
      });
    });
  };

  const deleteBendaharaUtamaRecord = (id: string) => {
    markCollectionItemDeleted('bendahara_utama', id);
    recordPendingDeletedId('bendaharaUtamaRecords', id);
    enqueueDirectCollectionFirestoreDelete('bendahara_utama', id, 'BU', 'bendaharaUtamaRecords');
    commitSharedMutation((prev) => {
      const existing = prev.bendaharaUtamaRecords || [];
      const targetIndex = existing.findIndex((r) => r.id === id);
      if (targetIndex === -1) return prev;
      const target = existing[targetIndex];
      const nextState: SismaState = {
        ...prev,
        bendaharaUtamaRecords: ensureUniqueIds(
          existing.filter((_, idx) => idx !== targetIndex),
          'BU'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Keuangan & Kas',
        summary: `Menghapus transaksi kas "${target.title}"`,
        targetId: id,
        targetName: target.title,
      });
    });
  };

  // Bendahara Kegiatan CRUD (Bendahara / Administrator)
  const addBendaharaKegiatanRecord = (item: Omit<BendaharaKegiatanRecord, 'id'>) => {
    commitSharedMutation((prev) => {
      const existing = ensureUniqueIds(prev.bendaharaKegiatanRecords || [], 'BK');
      const usedIds = new Set(existing.map((r) => r.id));
      const id = generateUniqueId('BK', usedIds);
      const nextState: SismaState = {
        ...prev,
        bendaharaKegiatanRecords: [{ ...item, id }, ...existing].slice(0, 1000),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Keuangan & Kas',
        summary: `Menambahkan pos kegiatan "${item.title}" (${item.activityTitle} • Rp${item.amount.toLocaleString('id-ID')})`,
        targetId: id,
        targetName: item.title,
      });
    });
  };

  const updateBendaharaKegiatanRecord = (updated: BendaharaKegiatanRecord) => {
    commitSharedMutation((prev) => {
      const existing = prev.bendaharaKegiatanRecords || [];
      const targetIndex = existing.findIndex((r) => r.id === updated.id);
      if (targetIndex === -1) return prev;
      const nextState: SismaState = {
        ...prev,
        bendaharaKegiatanRecords: ensureUniqueIds(
          existing.map((r, idx) => (idx === targetIndex ? updated : r)),
          'BK'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Keuangan & Kas',
        summary: `Memperbarui pos "${updated.title}" (${updated.status})`,
        targetId: updated.id,
        targetName: updated.title,
      });
    });
  };

  const deleteBendaharaKegiatanRecord = (id: string) => {
    markCollectionItemDeleted('bendahara_kegiatan', id);
    recordPendingDeletedId('bendaharaKegiatanRecords', id);
    enqueueDirectCollectionFirestoreDelete(
      'bendahara_kegiatan',
      id,
      'BK',
      'bendaharaKegiatanRecords'
    );
    commitSharedMutation((prev) => {
      const existing = prev.bendaharaKegiatanRecords || [];
      const targetIndex = existing.findIndex((r) => r.id === id);
      if (targetIndex === -1) return prev;
      const target = existing[targetIndex];
      const nextState: SismaState = {
        ...prev,
        bendaharaKegiatanRecords: ensureUniqueIds(
          existing.filter((_, idx) => idx !== targetIndex),
          'BK'
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Keuangan & Kas',
        summary: `Menghapus pos kegiatan "${target.title}"`,
        targetId: id,
        targetName: target.title,
      });
    });
  };

  // Arisan CRUD & Payment
  const addArisanParticipant = (item: Omit<ArisanParticipant, 'id'>) => {
    commitSharedMutation((prev) => {
      const usedIds = new Set(prev.arisan.participants.map((p) => p.id));
      const id = generateUniqueId('ARS', usedIds);
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          participants: [...prev.arisan.participants, { ...item, id }],
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Arisan',
        summary: `Menambahkan peserta arisan "${item.memberName}"`,
        targetId: id,
        targetName: item.memberName,
      });
    });
  };

  const toggleArisanPaid = (
    id: string,
    method?: 'Tunai' | 'QRIS' | 'Transfer',
    date?: string
  ) => {
    commitSharedMutation((prev) => {
      const activeMonthKey = getActiveArisanMonthKey(prev.arisan.periodLabel);
      const target = prev.arisan.participants.find((p) => p.id === id);
      if (!target) return prev;
      const existingTargetChecks = target.monthlyChecks?.[activeMonthKey];
      const wasPaid = Array.isArray(existingTargetChecks)
        ? existingTargetChecks.filter(Boolean).length === 2
        : Boolean(target.paid);
      const nextPaidTarget = !wasPaid;

      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          participants: prev.arisan.participants.map((p) => {
            if (p.id !== id) return p;
            const existingChecks = p.monthlyChecks?.[activeMonthKey];
            const isCurrentlyPaid = Array.isArray(existingChecks)
              ? existingChecks.filter(Boolean).length === 2
              : Boolean(p.paid);
            const nextPaid = !isCurrentlyPaid;
            const resolvedDate = date || p.paidDate || toLocalIsoDate();
            const nextMonthRow: (string | null)[] = nextPaid
              ? [existingChecks?.[0] || resolvedDate, existingChecks?.[1] || resolvedDate]
              : [null, null];
            return {
              ...p,
              paid: nextPaid,
              paymentMethod: nextPaid ? (method ?? p.paymentMethod ?? 'Tunai') : undefined,
              paidDate: nextPaid ? resolvedDate : undefined,
              monthlyChecks: {
                ...(p.monthlyChecks || {}),
                [activeMonthKey]: nextMonthRow,
              },
            };
          }),
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Arisan',
        summary: `${nextPaidTarget ? 'Menandai lunas' : 'Membatalkan status lunas'} arisan "${target.memberName}" (${prev.arisan.periodLabel})`,
        targetId: id,
        targetName: target.memberName,
      });
    });
  };

  const toggleArisanMonthlyCheck = (
    id: string,
    monthKey: string,
    slotIndex: number,
    date?: string,
    isActiveMonth = true
  ) => {
    if (slotIndex < 0 || slotIndex > 1) return;
    commitSharedMutation((prev) => {
      const target = prev.arisan.participants.find((p) => p.id === id);
      if (!target) return prev;
      const wasSlotChecked = Boolean(target.monthlyChecks?.[monthKey]?.[slotIndex]);
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          participants: prev.arisan.participants.map((p) => {
            if (p.id !== id) return p;
            const prevChecks = p.monthlyChecks?.[monthKey];
            const nextRow: (string | null)[] = [0, 1].map((i) =>
              prevChecks && prevChecks[i] ? prevChecks[i] : null
            );
            const isCurrentlyChecked = Boolean(nextRow[slotIndex]);
            const fallbackDate = date || toLocalIsoDate();
            nextRow[slotIndex] = isCurrentlyChecked ? null : fallbackDate;

            const nextMonthlyChecks: Record<string, (string | null)[]> = {
              ...(p.monthlyChecks || {}),
              [monthKey]: nextRow,
            };

            const filledDates = nextRow.filter((v): v is string => Boolean(v));
            const latestDate =
              filledDates.length > 0
                ? [...filledDates].sort()[filledDates.length - 1]
                : undefined;

            return {
              ...p,
              monthlyChecks: nextMonthlyChecks,
              ...(isActiveMonth
                ? {
                    paid: filledDates.length === 2,
                    paymentMethod:
                      filledDates.length > 0 ? (p.paymentMethod ?? 'Tunai') : undefined,
                    paidDate: latestDate,
                  }
                : {}),
            };
          }),
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Arisan',
        summary: `${wasSlotChecked ? 'Membatalkan' : 'Mencatat'} setoran #${slotIndex + 1} (${monthKey}) untuk "${target.memberName}"`,
        targetId: id,
        targetName: target.memberName,
      });
    });
  };

  const deleteArisanParticipant = (id: string) => {
    deletedArisanParticipantIdsRef.current.set(id, Date.now() + 60_000);
    recordPendingDeletedId('arisanParticipants', id);
    enqueueDirectCollectionFirestoreDelete('arisan_participants', id, 'ARS', 'arisan');
    commitSharedMutation((prev) => {
      const targetIndex = prev.arisan.participants.findIndex((p) => p.id === id);
      if (targetIndex === -1) return prev;
      const target = prev.arisan.participants[targetIndex];
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          participants: ensureUniqueIds(
            prev.arisan.participants.filter((_, idx) => idx !== targetIndex),
            'ARS'
          ),
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Arisan',
        summary: `Menghapus peserta arisan "${target.memberName}"`,
        targetId: id,
        targetName: target.memberName,
      });
    });
  };

  const addArisanExpense = (item: Omit<ArisanExpense, 'id'>) => {
    commitSharedMutation((prev) => {
      const existing = ensureUniqueIds(prev.arisan.expenses || [], 'EXP');
      const usedIds = new Set(existing.map((e) => e.id));
      const id = generateUniqueId('EXP', usedIds);
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          expenses: [{ ...item, id }, ...existing],
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Arisan',
        summary: `Mencatat ${item.type === 'income' ? 'pemasukan' : 'pengeluaran'} arisan "${item.title}" (Rp${item.amount.toLocaleString('id-ID')})`,
        targetId: id,
        targetName: item.title,
      });
    });
  };

  const deleteArisanExpense = (id: string) => {
    markCollectionItemDeleted('arisan_expenses', id);
    recordPendingDeletedId('arisanExpenses', id);
    enqueueDirectCollectionFirestoreDelete('arisan_expenses', id, 'EXP', 'arisan');
    commitSharedMutation((prev) => {
      const existing = prev.arisan.expenses || [];
      const targetIndex = existing.findIndex((e) => e.id === id);
      if (targetIndex === -1) return prev;
      const target = existing[targetIndex];
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          expenses: ensureUniqueIds(
            existing.filter((_, idx) => idx !== targetIndex),
            'EXP'
          ),
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Arisan',
        summary: `Menghapus catatan kas arisan "${target.title}"`,
        targetId: id,
        targetName: target.title,
      });
    });
  };

  const updateArisanConfig = (contributionAmount: number, periodLabel: string) => {
    commitSharedMutation((prev) => {
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          contributionAmount,
          periodLabel,
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Arisan',
        summary: `Mengubah pengaturan iuran menjadi Rp${contributionAmount.toLocaleString('id-ID')} (${periodLabel})`,
      });
    });
  };

  const startNextArisanRound = (nextPeriodLabel: string) => {
    commitSharedMutation((prev) => {
      const nextMonthKey = getActiveArisanMonthKey(nextPeriodLabel);
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          currentRound: prev.arisan.currentRound + 1,
          periodLabel: nextPeriodLabel,
          participants: prev.arisan.participants.map((p) => ({
            ...p,
            paid: false,
            paymentMethod: undefined,
            paidDate: undefined,
            monthlyChecks: {
              ...(p.monthlyChecks || {}),
              [nextMonthKey]: [null, null],
            },
          })),
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Arisan',
        summary: `Memulai periode arisan #${prev.arisan.currentRound + 1} (${nextPeriodLabel})`,
      });
    });
  };

  const resetArisanCycle = (newPeriodLabel: string) => {
    commitSharedMutation((prev) => {
      const nextState: SismaState = {
        ...prev,
        arisan: {
          ...prev.arisan,
          currentRound: 1,
          periodLabel: newPeriodLabel,
          participants: prev.arisan.participants.map((p) => ({
            ...p,
            paid: false,
            paymentMethod: undefined,
            paidDate: undefined,
            monthlyChecks: undefined,
          })),
        },
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Arisan',
        summary: `Mereset siklus arisan ke #1 (${newPeriodLabel})`,
      });
    });
  };

  // QRIS Payment Confirmation & Admin Verification (reduces member arrearsAmount upon approval)
  const submitQrisPayment = (payload: {
    memberId?: string;
    memberName: string;
    memberEmail?: string;
    amount: number;
    note?: string;
    proofDataUrl?: string;
  }) => {
    const cleanAmount = Math.max(0, Math.round(Number(payload.amount) || 0));
    if (cleanAmount <= 0 || !payload.memberName.trim()) return;

    commitSharedMutation((prev) => {
      const existing = Array.isArray(prev.paymentSubmissions)
        ? prev.paymentSubmissions
        : [];
      const usedIds = new Set(existing.map((p) => p.id));
      const newSubmission: PaymentSubmission = {
        id: generateUniqueId('PAY', usedIds),
        memberId: payload.memberId,
        memberName: payload.memberName.trim().slice(0, 100),
        memberEmail: payload.memberEmail?.trim().toLowerCase().slice(0, 120),
        amount: cleanAmount,
        note: payload.note?.trim().slice(0, 200) || undefined,
        proofDataUrl: payload.proofDataUrl || undefined,
        status: 'Menunggu',
        submittedAt: new Date().toISOString(),
      };
      const nextState: SismaState = {
        ...prev,
        paymentSubmissions: [newSubmission, ...existing].slice(0, 150),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Pembayaran QRIS',
        summary: `Mengirim konfirmasi pembayaran QRIS sebesar Rp${cleanAmount.toLocaleString('id-ID')}`,
        targetId: newSubmission.id,
        targetName: newSubmission.memberName,
        actorName: newSubmission.memberName,
        actorRole: prev.profile.role || 'Anggota',
        actorEmail: newSubmission.memberEmail,
      });
    });
  };

  const approveQrisPayment = (submissionId: string, reviewerName: string) => {
    commitSharedMutation((prev) => {
      const list = Array.isArray(prev.paymentSubmissions) ? prev.paymentSubmissions : [];
      const target = list.find((p) => p.id === submissionId);
      if (!target || target.status !== 'Menunggu') return prev;

      const targetEmail = target.memberEmail?.trim().toLowerCase() || '';
      const targetNameKey = normalizeMemberNameKey(target.memberName);

      const matchedMember =
        prev.members.find((m) => target.memberId && m.id === target.memberId) ||
        (targetEmail
          ? prev.members.find((m) => m.email.trim().toLowerCase() === targetEmail)
          : undefined) ||
        prev.members.find((m) => normalizeMemberNameKey(m.name) === targetNameKey);

      const previousArrears = Math.max(0, matchedMember?.arrearsAmount ?? 0);
      const remainingArrears = Math.max(0, previousArrears - target.amount);
      const nowIso = new Date().toISOString();

      const nextMembers = matchedMember
        ? prev.members.map((m) =>
            m.id === matchedMember.id
              ? {
                  ...m,
                  arrearsAmount: remainingArrears,
                  arrearsNote: remainingArrears === 0 ? '' : m.arrearsNote,
                }
              : m
          )
        : prev.members;

      const nextSubmissions: PaymentSubmission[] = list.map((p) =>
        p.id === submissionId
          ? {
              ...p,
              memberId: matchedMember?.id ?? p.memberId,
              status: 'Disetujui',
              reviewedAt: nowIso,
              reviewedBy: reviewerName.trim() || 'Admin',
              previousArrears,
              remainingArrears,
            }
          : p
      );

      const nextState: SismaState = {
        ...prev,
        members: nextMembers,
        paymentSubmissions: nextSubmissions,
      };
      return withAuditLog(prev, nextState, {
        action: 'APPROVE',
        module: 'Pembayaran QRIS',
        summary: `Menyetujui konfirmasi QRIS "${target.memberName}" sebesar Rp${target.amount.toLocaleString('id-ID')}`,
        targetId: submissionId,
        targetName: target.memberName,
        actorName: reviewerName.trim() || prev.profile.name,
      });
    });
  };

  const rejectQrisPayment = (submissionId: string, reviewerName: string) => {
    commitSharedMutation((prev) => {
      const list = Array.isArray(prev.paymentSubmissions) ? prev.paymentSubmissions : [];
      const target = list.find((p) => p.id === submissionId);
      if (!target || target.status !== 'Menunggu') return prev;
      const nowIso = new Date().toISOString();
      const nextState: SismaState = {
        ...prev,
        paymentSubmissions: list.map((p) =>
          p.id === submissionId
            ? {
                ...p,
                status: 'Ditolak',
                reviewedAt: nowIso,
                reviewedBy: reviewerName.trim() || 'Admin',
              }
            : p
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'REJECT',
        module: 'Pembayaran QRIS',
        summary: `Menolak konfirmasi QRIS "${target.memberName}" sebesar Rp${target.amount.toLocaleString('id-ID')}`,
        targetId: submissionId,
        targetName: target.memberName,
        actorName: reviewerName.trim() || prev.profile.name,
      });
    });
  };

  const deleteQrisPayment = (submissionId: string) => {
    markCollectionItemDeleted('payment_submissions', submissionId);
    recordPendingDeletedId('paymentSubmissions', submissionId);
    enqueueDirectCollectionFirestoreDelete(
      'payment_submissions',
      submissionId,
      'PAY',
      'paymentSubmissions'
    );
    commitSharedMutation((prev) => {
      const list = Array.isArray(prev.paymentSubmissions) ? prev.paymentSubmissions : [];
      const target = list.find((p) => p.id === submissionId);
      const nextSubmissions = list.filter((p) => p.id !== submissionId);

      const applyAudit = (next: SismaState) =>
        target
          ? withAuditLog(prev, next, {
              action: 'DELETE',
              module: 'Pembayaran QRIS',
              summary: `Menghapus riwayat QRIS "${target.memberName}"`,
              targetId: submissionId,
              targetName: target.memberName,
            })
          : next;

      if (!target || target.status !== 'Disetujui') {
        return applyAudit({
          ...prev,
          paymentSubmissions: nextSubmissions,
        });
      }

      const restoredDelta =
        typeof target.previousArrears === 'number' &&
        typeof target.remainingArrears === 'number'
          ? Math.max(0, target.previousArrears - target.remainingArrears)
          : 0;

      if (restoredDelta <= 0) {
        return applyAudit({
          ...prev,
          paymentSubmissions: nextSubmissions,
        });
      }

      const targetEmail = target.memberEmail?.trim().toLowerCase() || '';
      const targetNameKey = normalizeMemberNameKey(target.memberName);
      const matchedMember =
        prev.members.find((m) => target.memberId && m.id === target.memberId) ||
        (targetEmail
          ? prev.members.find((m) => m.email.trim().toLowerCase() === targetEmail)
          : undefined) ||
        prev.members.find((m) => normalizeMemberNameKey(m.name) === targetNameKey);

      const nextMembers = matchedMember
        ? prev.members.map((m) =>
            m.id === matchedMember.id
              ? {
                  ...m,
                  arrearsAmount: Math.max(0, (m.arrearsAmount ?? 0) + restoredDelta),
                }
              : m
          )
        : prev.members;

      return applyAudit({
        ...prev,
        members: nextMembers,
        paymentSubmissions: nextSubmissions,
      });
    });
  };

  const addSupportTicket = (payload: {
    reporterEmail: string;
    reporterName: string;
    topic: string;
    title: string;
    description: string;
  }) => {
    const today = toLocalIsoDate();
    commitSharedMutation((prev) => {
      const existing = Array.isArray(prev.supportTickets)
        ? prev.supportTickets
        : DEFAULT_SUPPORT_TICKETS;
      const newTicket: SupportTicket = {
        id: `ADU-${Math.floor(103 + Math.random() * 890)}-${Date.now().toString(36).slice(-3).toUpperCase()}`,
        reporterEmail: payload.reporterEmail.trim(),
        reporterName: payload.reporterName.trim() || 'Anggota Majlis',
        topic: payload.topic.trim() || 'Lainnya',
        title: payload.title.trim().slice(0, 140),
        description: payload.description.trim().slice(0, 1000),
        createdAt: today,
        status: 'Menunggu Tanggapan',
      };
      const nextState: SismaState = {
        ...prev,
        supportTickets: [newTicket, ...existing].slice(0, 200),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Bantuan',
        summary: `Mengirim laporan bantuan "${newTicket.title}" (${newTicket.topic})`,
        targetId: newTicket.id,
        targetName: newTicket.title,
        actorName: newTicket.reporterName,
        actorRole: prev.profile.role || 'Anggota',
        actorEmail: newTicket.reporterEmail,
      });
    });
  };

  const updateSupportTicket = (
    ticketId: string,
    updates: {
      status?: SupportTicketStatus;
      adminReply?: string;
      repliedBy?: string;
    }
  ) => {
    const nowIso = new Date().toISOString();
    commitSharedMutation((prev) => {
      const list = prev.supportTickets || [];
      const target = list.find((t) => t.id === ticketId);
      if (!target) return prev;
      const nextState: SismaState = {
        ...prev,
        supportTickets: list.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                ...(updates.status ? { status: updates.status } : {}),
                ...(updates.adminReply !== undefined
                  ? {
                      adminReply: updates.adminReply.trim().slice(0, 600),
                      repliedBy: updates.repliedBy?.trim() || 'Pengurus',
                      repliedAt: nowIso,
                    }
                  : {}),
              }
            : t
        ),
      };
      return withAuditLog(prev, nextState, {
        action: 'UPDATE',
        module: 'Bantuan',
        summary: `Menanggapi laporan "${target.title}" (${updates.status || target.status})`,
        targetId: ticketId,
        targetName: target.title,
        actorName: updates.repliedBy?.trim() || prev.profile.name,
      });
    });
  };

  const deleteSupportTicket = (ticketId: string) => {
    markCollectionItemDeleted('support_tickets', ticketId);
    recordPendingDeletedId('supportTickets', ticketId);
    enqueueDirectCollectionFirestoreDelete(
      'support_tickets',
      ticketId,
      'ADU',
      'supportTickets'
    );
    commitSharedMutation((prev) => {
      const list = prev.supportTickets || [];
      const target = list.find((t) => t.id === ticketId);
      const nextState: SismaState = {
        ...prev,
        supportTickets: list.filter((t) => t.id !== ticketId),
      };
      return target
        ? withAuditLog(prev, nextState, {
            action: 'DELETE',
            module: 'Bantuan',
            summary: `Menghapus tiket bantuan "${target.title}"`,
            targetId: ticketId,
            targetName: target.title,
          })
        : nextState;
    });
  };

  const submitPasswordResetRequest = (payload: {
    memberId?: string;
    memberName: string;
    memberEmail: string;
    division?: string;
    note?: string;
  }) => {
    const cleanEmail = payload.memberEmail.trim().toLowerCase();
    const cleanName = payload.memberName.trim() || payload.memberEmail.trim();
    const nowIso = new Date().toISOString();
    const fbUser = firebaseSessionRef.current?.authReady ? firebaseSessionRef.current.user : null;
    const canReuseSignedIn = Boolean(fbUser && fbUser.emailVerified);
    const currentList = Array.isArray(stateRef.current.passwordResetRequests)
      ? stateRef.current.passwordResetRequests
      : [];
    const existingPending = currentList.find(
      (r) =>
        r.status === 'Menunggu' &&
        (r.memberEmail.trim().toLowerCase() === cleanEmail ||
          r.memberName.trim().toLowerCase() === cleanName.toLowerCase())
    );
    const shouldCreateFresh =
      !existingPending ||
      (!canReuseSignedIn && !submittedResetIdsRef.current.has(existingPending.id));

    const nextReq: PasswordResetRequest | null = shouldCreateFresh
      ? {
          id: `RST-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`,
          ...(payload.memberId ? { memberId: payload.memberId } : {}),
          memberName: cleanName.slice(0, 120),
          memberEmail: (cleanEmail.length >= 3 ? cleanEmail : 'anggota@hijratulfata.org').slice(
            0,
            160
          ),
          ...(payload.division ? { division: payload.division } : {}),
          note: payload.note?.trim().slice(0, 300) || undefined,
          status: 'Menunggu',
          requestedAt: nowIso,
        }
      : null;

    if (nextReq) {
      submittedResetIdsRef.current.add(nextReq.id);
      importedServerResetIdsRef.current.add(nextReq.id);
      protectedResetUntilRef.current.set(nextReq.id, Date.now() + 20_000);
    }

    commitSharedMutation((prev) => {
      const existing = Array.isArray(prev.passwordResetRequests)
        ? prev.passwordResetRequests
        : [];
      const alreadyPending = existing.find(
        (r) =>
          r.status === 'Menunggu' &&
          (r.memberEmail.trim().toLowerCase() === cleanEmail ||
            r.memberName.trim().toLowerCase() === cleanName.toLowerCase())
      );
      if (alreadyPending && !nextReq) {
        return {
          ...prev,
          passwordResetRequests: existing.map((r) =>
            r.id === alreadyPending.id
              ? {
                  ...r,
                  note: payload.note?.trim() || r.note,
                  requestedAt: nowIso,
                }
              : r
          ),
        };
      }
      const fallbackReq: PasswordResetRequest = nextReq ?? {
        id: `RST-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`,
        ...(payload.memberId ? { memberId: payload.memberId } : {}),
        memberName: cleanName.slice(0, 120),
        memberEmail: (cleanEmail.length >= 3 ? cleanEmail : 'anggota@hijratulfata.org').slice(
          0,
          160
        ),
        ...(payload.division ? { division: payload.division } : {}),
        note: payload.note?.trim().slice(0, 300) || undefined,
        status: 'Menunggu',
        requestedAt: nowIso,
      };
      const filtered = alreadyPending
        ? existing.filter((r) => r.id !== alreadyPending.id)
        : existing;
      const nextState: SismaState = {
        ...prev,
        passwordResetRequests: [fallbackReq, ...filtered].slice(0, 200),
      };
      return withAuditLog(prev, nextState, {
        action: 'CREATE',
        module: 'Reset Password',
        summary: `Mengajukan permintaan reset kata sandi untuk "${fallbackReq.memberName}"`,
        targetId: fallbackReq.id,
        targetName: fallbackReq.memberName,
        actorName: fallbackReq.memberName,
        actorRole: 'Anggota',
        actorEmail: fallbackReq.memberEmail,
      });
    });

    if (nextReq) {
      void createPasswordResetRequestInFirestore(
        nextReq,
        fbUser,
        canReuseSignedIn ? firestoreCacheRef.current : undefined
      );
    }
  };

  const approvePasswordReset = (requestId: string, reviewerName: string) => {
    importedServerResetIdsRef.current.add(requestId);
    protectedResetUntilRef.current.delete(requestId);
    const nowIso = new Date().toISOString();
    commitSharedMutation((prev) => {
      const target = (prev.passwordResetRequests || []).find((r) => r.id === requestId);
      const nextState: SismaState = {
        ...prev,
        passwordResetRequests: (prev.passwordResetRequests || []).map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: 'Disetujui',
                reviewedAt: nowIso,
                reviewedBy: reviewerName.trim() || 'Pengurus',
              }
            : r
        ),
      };
      return target
        ? withAuditLog(prev, nextState, {
            action: 'APPROVE',
            module: 'Reset Password',
            summary: `Menyetujui reset kata sandi untuk "${target.memberName}"`,
            targetId: requestId,
            targetName: target.memberName,
            actorName: reviewerName.trim() || prev.profile.name,
          })
        : nextState;
    });
  };

  const rejectPasswordReset = (requestId: string, reviewerName: string) => {
    importedServerResetIdsRef.current.add(requestId);
    protectedResetUntilRef.current.delete(requestId);
    const nowIso = new Date().toISOString();
    commitSharedMutation((prev) => {
      const target = (prev.passwordResetRequests || []).find((r) => r.id === requestId);
      const nextState: SismaState = {
        ...prev,
        passwordResetRequests: (prev.passwordResetRequests || []).map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: 'Ditolak',
                reviewedAt: nowIso,
                reviewedBy: reviewerName.trim() || 'Pengurus',
              }
            : r
        ),
      };
      return target
        ? withAuditLog(prev, nextState, {
            action: 'REJECT',
            module: 'Reset Password',
            summary: `Menolak reset kata sandi untuk "${target.memberName}"`,
            targetId: requestId,
            targetName: target.memberName,
            actorName: reviewerName.trim() || prev.profile.name,
          })
        : nextState;
    });
  };

  const completePasswordResetForMember = (email: string, name: string) => {
    const normEmail = email.trim().toLowerCase();
    const normName = name.trim().replace(/\s+/g, ' ').toLowerCase();
    const nowIso = new Date().toISOString();
    commitSharedMutation((prev) => {
      const list = prev.passwordResetRequests || [];
      const hasMatching = list.some(
        (r) =>
          (r.status === 'Disetujui' || r.status === 'Menunggu') &&
          (r.memberEmail.trim().toLowerCase() === normEmail ||
            r.memberName.trim().replace(/\s+/g, ' ').toLowerCase() === normName)
      );
      if (!hasMatching) return prev;
      return {
        ...prev,
        passwordResetRequests: list.map((r) =>
          (r.status === 'Disetujui' || r.status === 'Menunggu') &&
          (r.memberEmail.trim().toLowerCase() === normEmail ||
            r.memberName.trim().replace(/\s+/g, ' ').toLowerCase() === normName)
            ? {
                ...r,
                status: 'Selesai',
                completedAt: nowIso,
              }
            : r
        ),
      };
    });
  };

  const deletePasswordReset = (requestId: string) => {
    importedServerResetIdsRef.current.add(requestId);
    protectedResetUntilRef.current.delete(requestId);
    markCollectionItemDeleted('password_resets', requestId);
    recordPendingDeletedId('passwordResetRequests', requestId);
    enqueueDirectCollectionFirestoreDelete(
      'password_resets',
      requestId,
      'RST',
      'passwordResetRequests'
    );
    commitSharedMutation((prev) => {
      const list = prev.passwordResetRequests || [];
      const target = list.find((r) => r.id === requestId);
      const nextState: SismaState = {
        ...prev,
        passwordResetRequests: list.filter((r) => r.id !== requestId),
      };
      return target
        ? withAuditLog(prev, nextState, {
            action: 'DELETE',
            module: 'Reset Password',
            summary: `Menghapus pengajuan reset kata sandi "${target.memberName}"`,
            targetId: requestId,
            targetName: target.memberName,
          })
        : nextState;
    });
  };

  const addAuditLog = (params: AuditEntryInput) => {
    commitSharedMutation((prev) => withAuditLog(prev, prev, params));
  };

  const exportBackupPayload = (actorName?: string): SismaBackupPayload => {
    const current = stateRef.current;
    const shared = extractSharedData(current);
    const entry = buildAuditEntry(
      current.profile,
      {
        action: 'BACKUP',
        module: 'Sistem & Backup',
        summary: `Mengunduh cadangan lengkap (${current.members.length} anggota, ${current.activities.length} kegiatan, ${(current.bendaharaUtamaRecords || []).length} transaksi kas)`,
        actorName: actorName?.trim() || current.profile.name,
      },
      current.auditLogs || []
    );
    const nextLogs = [entry, ...(current.auditLogs || [])].slice(0, 500);

    commitSharedMutation((prev) => ({
      ...prev,
      auditLogs: [entry, ...(prev.auditLogs || [])].slice(0, 500),
    }));

    return {
      format: 'sisma-backup-v1',
      appVersion: '2.42.0.27',
      exportedAt: new Date().toISOString(),
      exportedBy: actorName?.trim() || current.profile.name || 'Administrator',
      organizationName: current.profile.organizationName,
      period: current.profile.period,
      data: {
        profile: current.profile,
        activities: shared.activities,
        members: shared.members,
        assets: shared.assets,
        visitors: shared.visitors,
        arisan: shared.arisan,
        sekretarisDocs: shared.sekretarisDocs || [],
        bendaharaUtamaRecords: shared.bendaharaUtamaRecords || [],
        bendaharaKegiatanRecords: shared.bendaharaKegiatanRecords || [],
        paymentSubmissions: shared.paymentSubmissions || [],
        supportTickets: shared.supportTickets || [],
        passwordResetRequests: shared.passwordResetRequests || [],
        ...(Array.isArray(shared.qosidahItems) && shared.qosidahItems.length > 0
          ? { qosidahItems: shared.qosidahItems }
          : {}),
        auditLogs: nextLogs,
        ...(shared.userAvatars ? { userAvatars: shared.userAvatars } : {}),
      },
    };
  };

  const restoreBackupPayload = (
    backup: SismaBackupPayload,
    actorName?: string
  ): { ok: boolean; error?: string } => {
    if (
      !backup ||
      backup.format !== 'sisma-backup-v1' ||
      !backup.data ||
      typeof backup.data !== 'object'
    ) {
      return { ok: false, error: 'Format file backup tidak valid.' };
    }
    try {
      deletedMemberIdsRef.current.clear();
      savePersistedDeletedMemberIds(deletedMemberIdsRef.current);
      deletedArisanParticipantIdsRef.current.clear();
      deletedCollectionIdsRef.current.clear();
      pendingDeletedIdsRef.current.clear();
      pendingReplaceAllRef.current = true;
      const activeFb = firebaseSessionRef.current;
      pendingFullReplaceRef.current = Boolean(activeFb?.authReady && activeFb?.user && activeFb?.isAdmin);

      if (backup.data.userAvatars && typeof backup.data.userAvatars === 'object') {
        mergeSavedUserAvatars(backup.data.userAvatars, normalizeAvatarUrl);
      }

      const curProfile = stateRef.current.profile;
      const incomingOrgName =
        backup.data.profile?.organizationName ||
        backup.organizationName ||
        curProfile.organizationName;
      const incomingPeriod =
        backup.data.profile?.period || backup.period || curProfile.period;

      const incomingShared: SharedSismaData = {
        activities: Array.isArray(backup.data.activities) ? backup.data.activities : [],
        members: Array.isArray(backup.data.members) ? backup.data.members : [],
        assets: Array.isArray(backup.data.assets) ? backup.data.assets : [],
        visitors: Array.isArray(backup.data.visitors) ? backup.data.visitors : [],
        arisan: backup.data.arisan,
        sekretarisDocs: Array.isArray(backup.data.sekretarisDocs)
          ? backup.data.sekretarisDocs
          : [],
        bendaharaUtamaRecords: Array.isArray(backup.data.bendaharaUtamaRecords)
          ? backup.data.bendaharaUtamaRecords
          : [],
        bendaharaKegiatanRecords: Array.isArray(backup.data.bendaharaKegiatanRecords)
          ? backup.data.bendaharaKegiatanRecords
          : [],
        paymentSubmissions: Array.isArray(backup.data.paymentSubmissions)
          ? backup.data.paymentSubmissions
          : [],
        supportTickets: Array.isArray(backup.data.supportTickets)
          ? backup.data.supportTickets
          : [],
        passwordResetRequests: Array.isArray(backup.data.passwordResetRequests)
          ? backup.data.passwordResetRequests
          : [],
        qosidahItems: Array.isArray(backup.data.qosidahItems)
          ? backup.data.qosidahItems
          : [],
        auditLogs: Array.isArray(backup.data.auditLogs) ? backup.data.auditLogs : [],
        organization: {
          organizationName: incomingOrgName,
          period: incomingPeriod,
          adminName: backup.data.profile?.name || curProfile.name,
          adminRole: backup.data.profile?.role || curProfile.role,
          adminEmail: backup.data.profile?.email || curProfile.email,
          adminAvatarUrl: backup.data.profile?.avatarUrl || curProfile.avatarUrl,
        },
        ...(backup.data.userAvatars ? { userAvatars: backup.data.userAvatars } : {}),
      };

      const normalized = normalizeSharedData(incomingShared);
      const orgMeta = normalized.organization;
      const nextProfile: AdminProfile = {
        ...curProfile,
        organizationName: orgMeta?.organizationName || incomingOrgName,
        period: orgMeta?.period || incomingPeriod,
      };
      saveAdminOrgMeta({
        organizationName: nextProfile.organizationName,
        period: nextProfile.period,
        adminName: nextProfile.name,
        adminRole: nextProfile.role,
        adminEmail: nextProfile.email,
        adminAvatarUrl: nextProfile.avatarUrl,
      });

      const preservedExistingLogs = Array.isArray(stateRef.current.auditLogs)
        ? stateRef.current.auditLogs
        : [];
      const mergedAuditBase = mergeAuditLogArrays(
        preservedExistingLogs,
        normalized.auditLogs || []
      );
      const restoreAuditEntry = buildAuditEntry(
        nextProfile,
        {
          action: 'RESTORE',
          module: 'Sistem & Backup',
          summary: `Memulihkan backup data lengkap (${normalized.members.length} anggota, ${normalized.activities.length} kegiatan, ${(normalized.bendaharaUtamaRecords || []).length} transaksi kas)`,
          actorName: actorName?.trim() || nextProfile.name,
        },
        mergedAuditBase
      );

      const restoredState: SismaState = {
        profile: nextProfile,
        activities: normalized.activities,
        members: normalized.members,
        assets: normalized.assets,
        visitors: normalized.visitors,
        arisan: normalized.arisan,
        sekretarisDocs: normalized.sekretarisDocs ?? [],
        bendaharaUtamaRecords: normalized.bendaharaUtamaRecords ?? [],
        bendaharaKegiatanRecords: normalized.bendaharaKegiatanRecords ?? [],
        paymentSubmissions: normalized.paymentSubmissions ?? [],
        supportTickets: normalized.supportTickets ?? [],
        passwordResetRequests: normalized.passwordResetRequests ?? [],
        qosidahItems: Array.isArray(backup.data.qosidahItems)
          ? ensureUniqueIds(backup.data.qosidahItems, 'QSD').slice(0, 500)
          : normalized.qosidahItems ?? [],
        auditLogs: [restoreAuditEntry, ...mergedAuditBase].slice(0, 500),
      };

      setState(restoredState);
      saveStateToLocalStorageSafe(restoredState);
      scheduleSharedPush(extractSharedData(restoredState), [
        'organization',
        'userAvatars',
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
        'qosidahItems',
        'auditLogs',
      ]);

      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal memproses file backup.' };
    }
  };

  const resetAllData = () => {
    deletedMemberIdsRef.current.clear();
    savePersistedDeletedMemberIds(deletedMemberIdsRef.current);
    pendingDeletedIdsRef.current.clear();
    pendingReplaceAllRef.current = true;
    const activeFb = firebaseSessionRef.current;
    pendingFullReplaceRef.current = Boolean(activeFb?.authReady && activeFb?.user && activeFb?.isAdmin);
    commitSharedMutation((prev) => {
      const nextState: SismaState = {
        ...INITIAL_SISMA_STATE,
        arisan: syncArisanWithMembers(
          INITIAL_SISMA_STATE.members,
          INITIAL_SISMA_STATE.arisan
        ),
        paymentSubmissions: [],
        supportTickets: DEFAULT_SUPPORT_TICKETS,
        passwordResetRequests: [],
        qosidahItems: [],
        auditLogs: prev.auditLogs || [],
      };
      return withAuditLog(prev, nextState, {
        action: 'DELETE',
        module: 'Sistem & Backup',
        summary: 'Mereset seluruh data sistem ke setelan awal',
      });
    });
  };

  return {
    state,
    registeredAccounts,
    applyRegisteredAccounts,
    removeRegisteredAccountLocal,
    updateProfile,
    applyProfileEmailChange,
    addActivity,
    updateActivity,
    deleteActivity,
    addMember,
    upsertMemberLocal,
    addMembersBatch,
    updateMember,
    deleteMember,
    deduplicateMembers,
    addAsset,
    updateAsset,
    deleteAsset,
    addVisitor,
    updateVisitor,
    deleteVisitor,
    addSekretarisDoc,
    updateSekretarisDoc,
    deleteSekretarisDoc,
    upsertQosidahItem,
    deleteQosidahItem,
    addBendaharaUtamaRecord,
    updateBendaharaUtamaRecord,
    deleteBendaharaUtamaRecord,
    addBendaharaKegiatanRecord,
    updateBendaharaKegiatanRecord,
    deleteBendaharaKegiatanRecord,
    addArisanParticipant,
    toggleArisanPaid,
    toggleArisanMonthlyCheck,
    deleteArisanParticipant,
    addArisanExpense,
    deleteArisanExpense,
    updateArisanConfig,
    startNextArisanRound,
    resetArisanCycle,
    submitQrisPayment,
    approveQrisPayment,
    rejectQrisPayment,
    deleteQrisPayment,
    addSupportTicket,
    updateSupportTicket,
    deleteSupportTicket,
    submitPasswordResetRequest,
    approvePasswordReset,
    rejectPasswordReset,
    completePasswordResetForMember,
    deletePasswordReset,
    addAuditLog,
    updateLetterLogo,
    updateKopSurat,
    exportBackupPayload,
    restoreBackupPayload,
    resetAllData,
  };
}
