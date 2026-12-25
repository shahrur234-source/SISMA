import defaultAdminAvatar from '../assets/images/avatar_admin_sisma_1796351719073.jpg';
import { SismaState } from '../types/sisma';

export const ORGANIZATION_DIVISIONS = [
  'Pengurus Inti',
  'Hadrah & Maulid',
  "Dakwah & Ta'lim",
  'Konsumsi & Perlengkapan',
  'Humas & Dokumentasi',
] as const;

export const INITIAL_SISMA_STATE: SismaState = {
  profile: {
    name: 'Administrator',
    role: 'Administrator',
    organizationName: "Majlis Maulid Wat Ta'lim Hijratulfata",
    period: '2026–2027',
    email: 'admin@hijratulfata.org',
    avatarUrl: defaultAdminAvatar,
  },
  activities: [],
  members: [],
  assets: [],
  visitors: [],
  arisan: {
    currentRound: 1,
    periodLabel: 'Januari 2027',
    contributionAmount: 20000,
    participants: [],
    expenses: [],
  },
  sekretarisDocs: [],
  bendaharaUtamaRecords: [],
  bendaharaKegiatanRecords: [],
};

const LEGACY_DEMO_ACTIVITY_TITLES: Record<string, string> = {
  '69276': "Rutinan Pembacaan Maulid Simtudduror & Ta'lim Mingguan",
  '69277': 'Latihan Gabungan Tim Hadrah Hijratulfata',
  '69278': 'Peminjaman Sound System & Karpet Majlis untuk Pengajian Wilayah',
  '69279': 'Penyaluran Infaq Jumat & Santunan Anak Yatim Bulanan',
  '69280': 'Rapat Koordinasi Pengurus & Penjadwalan Safari Maulid',
};

const LEGACY_DEMO_BENDAHARA_UTAMA_TITLES: Record<string, string> = {
  'BU-001': 'Infaq Kotak Amal Rutinan Malam Jumat',
  'BU-002': 'Pembayaran Listrik Sekretariat & Perawatan Sound',
};

const LEGACY_DEMO_BENDAHARA_KEGIATAN_TITLES: Record<string, string> = {
  'BK-001': 'Penerimaan Dana Kas & Infaq Jamaah Rutinan',
  'BK-002': 'Konsumsi Jamaah, Air Mineral & Bukhur Majlis',
  'BK-003': 'Penyaluran Paket Santunan 18 Anak Yatim Binaan',
};

function matchesLegacyDemoEntry(
  map: Record<string, string>,
  item: { id?: string; title?: string } | null | undefined
): boolean {
  if (!item || typeof item.id !== 'string' || typeof item.title !== 'string') return false;
  const expectedTitle = map[item.id.trim()];
  return Boolean(expectedTitle && item.title.trim() === expectedTitle);
}

export function isLegacyDemoActivity(item: { id?: string; title?: string } | null | undefined): boolean {
  return matchesLegacyDemoEntry(LEGACY_DEMO_ACTIVITY_TITLES, item);
}

export function isLegacyDemoBendaharaUtama(
  item: { id?: string; title?: string } | null | undefined
): boolean {
  return matchesLegacyDemoEntry(LEGACY_DEMO_BENDAHARA_UTAMA_TITLES, item);
}

export function isLegacyDemoBendaharaKegiatan(
  item: { id?: string; title?: string } | null | undefined
): boolean {
  return matchesLegacyDemoEntry(LEGACY_DEMO_BENDAHARA_KEGIATAN_TITLES, item);
}

