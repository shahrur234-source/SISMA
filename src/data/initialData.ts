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
