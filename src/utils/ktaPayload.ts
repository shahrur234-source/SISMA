import { MemberRecord } from '../types/sisma';

export interface KtaScanPayload {
  id: string;
  nia: string;
  name: string;
  position: string;
  division: string;
  status: string;
  joinedAt: string;
  email: string;
  phone: string;
  organizationName: string;
  period: string;
}

const FALLBACK_PUBLIC_ORIGIN = 'https://sisma.shahrur234.workers.dev';

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(token: string): string {
  const normalized = token.replace(/-/g, '+').replace(/_/g, '/');
  const padding = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padding);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function getPublicKtaOrigin(): string {
  if (typeof window === 'undefined') return FALLBACK_PUBLIC_ORIGIN;
  const origin = window.location.origin || '';
  const isLocalHost =
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin.startsWith('capacitor://') ||
    origin.startsWith('file://');
  if (!isLocalHost && origin.startsWith('https://')) {
    return origin;
  }
  return FALLBACK_PUBLIC_ORIGIN;
}

export function buildKtaVerifyPayload(
  member: MemberRecord,
  organizationName: string,
  period: string
): KtaScanPayload {
  return {
    id: member.id || '',
    nia: member.nia || '-',
    name: member.name || '-',
    position: member.position || '-',
    division: member.division || '-',
    status: member.status || 'Aktif',
    joinedAt: member.joinedAt || '',
    email: member.email || '-',
    phone: member.phone || '-',
    organizationName: organizationName || 'Majlis Hijratulfata',
    period: period || '-',
  };
}

export function buildKtaVerifyUrl(
  member: MemberRecord,
  organizationName: string,
  period: string
): string {
  const compact = {
    v: 1,
    id: member.id || '',
    nia: member.nia || '-',
    n: member.name || '-',
    p: member.position || '-',
    d: member.division || '-',
    s: member.status || 'Aktif',
    j: member.joinedAt || '',
    e: member.email || '-',
    t: member.phone || '-',
    o: organizationName || 'Majlis Hijratulfata',
    pr: period || '-',
  };
  const encoded = toBase64Url(JSON.stringify(compact));
  return `${getPublicKtaOrigin()}/?kta=${encodeURIComponent(encoded)}`;
}

export function decodeKtaPayload(rawToken: string): KtaScanPayload | null {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('SISMA-KTA|')) {
    const parts = trimmed.split('|');
    if (parts.length >= 4) {
      return {
        nia: parts[1] || '-',
        id: parts[2] || '',
        name: parts[3] || '-',
        division: parts[4] || '-',
        position: '-',
        status: 'Aktif',
        joinedAt: '',
        email: '-',
        phone: '-',
        organizationName: 'Majlis Hijratulfata',
        period: '-',
      };
    }
  }

  try {
    const decodedJson = fromBase64Url(trimmed);
    const parsed = JSON.parse(decodedJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const name = String(parsed.n ?? parsed.name ?? '').trim();
    const nia = String(parsed.nia ?? '').trim();
    if (!name && !nia) return null;
    return {
      id: String(parsed.id ?? ''),
      nia: nia || '-',
      name: name || '-',
      position: String(parsed.p ?? parsed.position ?? '-'),
      division: String(parsed.d ?? parsed.division ?? '-'),
      status: String(parsed.s ?? parsed.status ?? 'Aktif'),
      joinedAt: String(parsed.j ?? parsed.joinedAt ?? ''),
      email: String(parsed.e ?? parsed.email ?? '-'),
      phone: String(parsed.t ?? parsed.phone ?? '-'),
      organizationName: String(
        parsed.o ?? parsed.organizationName ?? 'Majlis Hijratulfata'
      ),
      period: String(parsed.pr ?? parsed.period ?? '-'),
    };
  } catch {
    return null;
  }
}

export function getKtaVerifyFromUrl(): KtaScanPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('kta');
    if (!token) return null;
    return decodeKtaPayload(token);
  } catch {
    return null;
  }
}
