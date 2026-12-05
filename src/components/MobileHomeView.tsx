import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Coins,
  Drum,
  FileSpreadsheet,
  FolderArchive,
  Headphones,
  Landmark,
  LogOut,
  Package,
  Receipt,
  Search,
  Users,
} from 'lucide-react';
import { formatIndonesianDate, formatRupiah, Modal, SismaLogo } from './SharedUI';
import {
  ActivityRecord,
  AdminProfile,
  ArisanState,
  MemberRecord,
  NavSection,
} from '../types/sisma';

interface MobileHomeViewProps {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  arisan: ArisanState;
  onNavigate: (section: NavSection) => void;
  onLogout: () => void;
}

type DayPhase = 'morning' | 'day' | 'afternoon' | 'night';

interface TimePhaseInfo {
  phase: DayPhase;
  greeting: string;
  defaultWeather: string;
  headerGradient: string;
}

interface LiveWeatherInfo {
  tempC: number;
  label: string;
  code: number;
}

function getTimePhaseInfo(date: Date): TimePhaseInfo {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) {
    return {
      phase: 'morning',
      greeting: 'Selamat Pagi,',
      defaultWeather: 'Cerah Pagi',
      headerGradient: 'from-[#367fa9] via-[#3c8dbc] to-[#5aaad6]',
    };
  }
  if (hour >= 11 && hour < 15) {
    return {
      phase: 'day',
      greeting: 'Selamat Siang,',
      defaultWeather: 'Cerah Siang',
      headerGradient: 'from-[#2d76a3] via-[#3c8dbc] to-[#63b3df]',
    };
  }
  if (hour >= 15 && hour < 18) {
    return {
      phase: 'afternoon',
      greeting: 'Selamat Sore,',
      defaultWeather: 'Teduh Sore',
      headerGradient: 'from-[#2c668a] via-[#367fa9] to-[#4a93be]',
    };
  }
  return {
    phase: 'night',
    greeting: 'Selamat Malam,',
    defaultWeather: 'Malam Tenang',
    headerGradient: 'from-[#1b354a] via-[#254d6b] to-[#367fa9]',
  };
}

function describeWmoCode(code: number, phase: DayPhase): string {
  if (code === 0) {
    if (phase === 'night') return 'Malam Cerah';
    if (phase === 'morning') return 'Cerah Pagi';
    if (phase === 'day') return 'Cerah Siang';
    return 'Cerah Sore';
  }
  if (code >= 1 && code <= 3) return 'Cerah Berawan';
  if (code === 45 || code === 48) return 'Berkabut';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'Hujan';
  if (code >= 95) return 'Hujan Petir';
  return 'Berawan';
}

interface PersonalArrearItem {
  id: string;
  title: string;
  category: string;
  period: string;
  amount: number;
  targetSection: NavSection;
}

export const MobileHomeView: React.FC<MobileHomeViewProps> = ({
  profile,
  activities,
  members,
  arisan,
  onNavigate,
  onLogout,
}) => {
  const [featureQuery, setFeatureQuery] = useState('');
  const [arrearsDetailOpen, setArrearsDetailOpen] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [liveWeather, setLiveWeather] = useState<LiveWeatherInfo | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const timeInfo = useMemo(() => getTimePhaseInfo(now), [now]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    let cancelled = false;
    const controller = new AbortController();

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (cancelled) return;
        try {
          const { latitude, longitude } = pos.coords;
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude.toFixed(
            4
          )}&longitude=${longitude.toFixed(
            4
          )}&current=temperature_2m,weather_code&timezone=auto`;
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) return;
          const json = (await res.json()) as {
            current?: { temperature_2m?: number; weather_code?: number };
          };
          if (
            !cancelled &&
            typeof json.current?.temperature_2m === 'number' &&
            typeof json.current?.weather_code === 'number'
          ) {
            setLiveWeather({
              tempC: Math.round(json.current.temperature_2m),
              code: json.current.weather_code,
              label: describeWmoCode(json.current.weather_code, timeInfo.phase),
            });
          }
        } catch {
          // Silently keep time-of-day sky status
        }
      },
      () => {
        // Geolocation declined or unavailable; keep time-of-day sky status
      },
      { timeout: 4000, maximumAge: 600000 }
    );

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [timeInfo.phase]);

  const currentMember = useMemo(() => {
    const emailLower = profile.email.trim().toLowerCase();
    const byEmail = members.find(
      (m) => m.email.trim().toLowerCase() === emailLower
    );
    if (byEmail) return byEmail;
    const nameLower = profile.name.trim().toLowerCase();
    return members.find((m) => m.name.trim().toLowerCase() === nameLower) ?? null;
  }, [members, profile.email, profile.name]);

  const myArrears = useMemo<PersonalArrearItem[]>(() => {
    if (!currentMember) return [];
    const items: PersonalArrearItem[] = [];
    const memberArrears = currentMember.arrearsAmount ?? 0;
    if (memberArrears > 0) {
      items.push({
        id: 'iuran-majlis',
        title: currentMember.arrearsNote?.trim() || 'Tunggakan Iuran Kas Majlis',
        category: 'Iuran Majlis',
        period: `NIA ${currentMember.nia}`,
        amount: memberArrears,
        targetSection: NavSection.ANGGOTA,
      });
    }
    const unpaidArisan = arisan.participants.find(
      (p) =>
        p.memberName.trim().toLowerCase() === currentMember.name.trim().toLowerCase() &&
        !p.paid
    );
    if (unpaidArisan) {
      items.push({
        id: 'arisan-majlis',
        title: `Setoran Arisan Putaran #${arisan.currentRound}`,
        category: 'Arisan Majlis',
        period: arisan.periodLabel,
        amount: arisan.contributionAmount,
        targetSection: NavSection.ARISAN,
      });
    }
    return items;
  }, [currentMember, arisan]);

  const totalMyArrears = useMemo(
    () => myArrears.reduce((sum, item) => sum + item.amount, 0),
    [myArrears]
  );

  const featureTiles = useMemo(
    () => [
      {
        id: 'rutinan',
        label: 'Rutinan Maulid',
        icon: CalendarCheck,
        tint: 'bg-sky-50 text-[#367fa9]',
        section: NavSection.KEGIATAN,
      },
      {
        id: 'hadrah',
        label: 'Tim Hadrah',
        icon: Drum,
        tint: 'bg-emerald-50 text-[#008d4c]',
        section: NavSection.ANGGOTA,
      },
      {
        id: 'arisan',
        label: 'Setor Arisan',
        icon: Coins,
        tint: 'bg-emerald-50 text-[#00a65a]',
        section: NavSection.ARISAN,
      },
      {
        id: 'profil-majlis',
        label: 'Profil Majlis',
        icon: Landmark,
        tint: 'bg-pink-50 text-[#ec4899]',
        section: NavSection.PROFIL_MAJLIS,
      },
      {
        id: 'laporan',
        label: 'Laporan Majlis',
        icon: FileSpreadsheet,
        tint: 'bg-sky-50 text-[#367fa9]',
        section: NavSection.LAPORAN,
      },
      {
        id: 'inventaris',
        label: 'Inventaris',
        icon: Package,
        tint: 'bg-amber-50 text-[#f39c12]',
        section: NavSection.DIVISI_ASET,
      },
      {
        id: 'anggota',
        label: 'Data Anggota',
        icon: Users,
        tint: 'bg-indigo-50 text-[#6366f1]',
        section: NavSection.ANGGOTA,
      },
      {
        id: 'bantuan',
        label: 'Pusat Bantuan',
        icon: Headphones,
        tint: 'bg-cyan-50 text-[#00c0ef]',
        section: NavSection.BANTUAN,
      },
    ],
    []
  );

  const filteredTiles = useMemo(() => {
    const q = featureQuery.trim().toLowerCase();
    if (!q) return featureTiles;
    return featureTiles.filter((t) => t.label.toLowerCase().includes(q));
  }, [featureTiles, featureQuery]);

  const matchingRecords = useMemo(() => {
    const q = featureQuery.trim().toLowerCase();
    if (!q) return [];
    const actMatches = activities
      .filter(
        (a) =>
          a.title.toLowerCase().includes(q) || a.memberName.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .map((a) => ({
        id: `act-${a.id}`,
        title: a.title,
        subtitle: `Kegiatan · ${a.memberName} · ${formatIndonesianDate(a.date)}`,
        section: NavSection.KEGIATAN,
      }));
    const memberMatches = members
      .filter((m) => m.name.toLowerCase().includes(q) || m.division.toLowerCase().includes(q))
      .slice(0, 3)
      .map((m) => ({
        id: `mem-${m.id}`,
        title: m.name,
        subtitle: `Anggota · ${m.position} · ${m.division}`,
        section: NavSection.ANGGOTA,
      }));
    return [...actMatches, ...memberMatches];
  }, [featureQuery, activities, members]);

  const renderWeatherIcon = () => {
    const isRain =
      liveWeather &&
      ((liveWeather.code >= 51 && liveWeather.code <= 67) || liveWeather.code >= 80);
    const isCloudy =
      liveWeather && liveWeather.code >= 1 && liveWeather.code <= 48;

    if (isRain) {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <path
            d="M7 15h9.5a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 7.2 7.2 4 4 0 0 0 7 15Z"
            fill="#ffffff"
          />
          <path
            d="M8.5 17.5 7.5 20M12.5 17.5 11.5 20M16.5 17.5 15.5 20"
            stroke="#bae6fd"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (isCloudy) {
      return timeInfo.phase === 'night' ? (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <path
            d="M15.5 4.5a5.5 5.5 0 1 0 5 7.8 4.4 4.4 0 1 1-5-7.8Z"
            fill="#fef08a"
          />
          <path
            d="M6.5 19h10a3 3 0 0 0 .3-5.98 4.3 4.3 0 0 0-8.3-.7A3.4 3.4 0 0 0 6.5 19Z"
            fill="#ffffff"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <circle cx="15" cy="8.5" r="4" fill="#fde047" />
          <path
            d="M6.5 19h10a3 3 0 0 0 .3-5.98 4.3 4.3 0 0 0-8.3-.7A3.4 3.4 0 0 0 6.5 19Z"
            fill="#ffffff"
          />
        </svg>
      );
    }

    if (timeInfo.phase === 'morning') {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <path
            d="M12 3.5v2M6.2 6l1.4 1.4M17.8 6l-1.4 1.4"
            stroke="#fde047"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path d="M7 14a5 5 0 0 1 10 0Z" fill="#fde047" />
          <path
            d="M4.5 17.5h15M7 20h10"
            stroke="#ffffff"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (timeInfo.phase === 'day') {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <circle cx="12" cy="12" r="4.8" fill="#fde047" />
          <path
            d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"
            stroke="#fef08a"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (timeInfo.phase === 'afternoon') {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <circle cx="15" cy="8.5" r="4.2" fill="#fbbf24" />
          <path
            d="M6.2 19h10.3a3 3 0 0 0 .3-5.98 4.3 4.3 0 0 0-8.3-.7A3.4 3.4 0 0 0 6.2 19Z"
            fill="#ffffff"
          />
        </svg>
      );
    }

    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
        <path
          d="M14.5 4.2a6.8 6.8 0 1 0 5.3 11.1 5.4 5.4 0 1 1-5.3-11.1Z"
          fill="#fef08a"
        />
        <path
          d="M17.5 5l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5.5-1.3Z"
          fill="#ffffff"
        />
      </svg>
    );
  };

  const weatherText = liveWeather
    ? `${liveWeather.tempC}°C · ${liveWeather.label}`
    : timeInfo.defaultWeather;

  return (
    <div className="min-h-screen bg-[#f0f4f8] pb-24">
      {/* Time-of-Day Aware SISMA Blue Header with Mosque Silhouette */}
      <div
        className={`relative overflow-hidden bg-gradient-to-b ${timeInfo.headerGradient} text-white pt-safe-hero pb-28 px-4 transition-colors duration-500`}
      >
        {/* Clear Celestial Sky Graphic (Sun & Clouds / Moon & Stars) */}
        {timeInfo.phase === 'night' ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 220 90"
            className="absolute top-[var(--safe-top)] right-16 w-44 h-20 opacity-65 pointer-events-none select-none"
          >
            <path
              d="M142 16a14 14 0 1 0 12 21 11 11 0 1 1-12-21Z"
              fill="#fef08a"
            />
            <path
              d="M92 18l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3ZM178 30l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5Z"
              fill="#ffffff"
            />
            <circle cx="66" cy="34" r="1.5" fill="#ffffff" opacity="0.85" />
            <circle cx="116" cy="12" r="1.3" fill="#ffffff" opacity="0.85" />
            <circle cx="196" cy="16" r="1.5" fill="#ffffff" opacity="0.85" />
          </svg>
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 220 90"
            className="absolute top-[var(--safe-top)] right-16 w-48 h-20 opacity-70 pointer-events-none select-none"
          >
            <circle
              cx="144"
              cy={timeInfo.phase === 'day' ? '26' : '34'}
              r="11"
              fill="#fde047"
            />
            <circle
              cx="144"
              cy={timeInfo.phase === 'day' ? '26' : '34'}
              r="17"
              fill="#fef08a"
              opacity="0.28"
            />
            <path
              d="M74 44h36a7 7 0 0 0 .8-13.9A10 10 0 0 0 91.5 27a8 8 0 0 0-17.5 17Z"
              fill="#ffffff"
              opacity="0.45"
            />
            <path
              d="M148 50h28a5.5 5.5 0 0 0 .5-10.9 7.8 7.8 0 0 0-15.2-2A6.2 6.2 0 0 0 148 50Z"
              fill="#ffffff"
              opacity="0.5"
            />
          </svg>
        )}

        <svg
          aria-hidden="true"
          viewBox="0 0 400 110"
          className="absolute bottom-0 left-0 right-0 w-full h-24 opacity-25 pointer-events-none select-none"
          preserveAspectRatio="none"
        >
          <path
            d="M0,110 L0,82 L24,82 L24,52 L30,36 L36,52 L36,82 L58,82 L58,64 C58,44 82,30 100,24 C118,30 142,44 142,64 L142,82 L175,82 L175,46 L181,22 L187,46 L187,82 L222,82 L222,68 C222,52 242,40 258,35 C274,40 294,52 294,68 L294,82 L334,82 L334,48 L340,28 L346,48 L346,82 L400,82 L400,110 Z"
            fill="#143247"
          />
        </svg>

        <div className="relative z-10 max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SismaLogo sizeClass="w-10 h-10" />
            <div className="min-w-0">
              <p className="text-[11px] text-white/95 leading-tight">{timeInfo.greeting}</p>
              <p className="text-sm font-semibold text-white truncate">{profile.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(NavSection.BANTUAN)}
              aria-label="Pusat Bantuan"
              title="Pusat Bantuan"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/30 transition-colors"
            >
              <Headphones className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Logout dari akun"
              title="Logout"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/30 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative z-10 mt-3 max-w-xl mx-auto flex items-center justify-between gap-3 text-xs text-white">
          <p className="font-medium truncate drop-shadow-2xs">{profile.organizationName}</p>
          <div
            className="inline-flex items-center shrink-0"
            title={weatherText}
            aria-label={weatherText}
          >
            {renderWeatherIcon()}
          </div>
        </div>
      </div>

      {/* Overlapping Main Card: Laporan Tunggakan Anggota (Akun Pribadi) + Quick Actions */}
      <div className="relative z-20 -mt-18 px-4 max-w-xl mx-auto space-y-4">
        <div className="bg-white rounded-2xl shadow-md border border-slate-200/80 overflow-hidden">
          {/* Kartu Laporan Tunggakan Anggota (Khusus Anggota yang Login) */}
          <div className="m-2.5 p-4 rounded-xl bg-gradient-to-br from-[#367fa9] to-[#265f82] text-white">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/95">
                <Receipt className="w-3.5 h-3.5 shrink-0" />
                <span>Laporan Tunggakan Anggota</span>
              </span>

              {myArrears.length > 0 ? (
                <span className="font-mono text-[11px] text-white/85 tabular-nums">
                  {myArrears.length} Item
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Lunas</span>
                </span>
              )}
            </div>

            <div className="mt-2.5 space-y-1">
              <p className="text-xs font-medium text-white/90 truncate">
                {currentMember ? currentMember.name : profile.name}
                {currentMember ? ` · ${currentMember.nia}` : ''}
              </p>
              <p className="text-xl font-bold tracking-tight text-white font-mono tabular-nums">
                {formatRupiah(totalMyArrears)}
              </p>

              {totalMyArrears === 0 && (
                <p className="text-xs text-white/90 leading-relaxed pt-0.5">
                  Tidak ada tunggakan atas nama akun Anda saat ini. Seluruh kewajiban iuran telah lunas.
                </p>
              )}
            </div>

            <div className="mt-3 pt-2.5 border-t border-white/15">
              <button
                type="button"
                onClick={() => setArrearsDetailOpen(true)}
                className="w-full flex items-center justify-between text-xs font-medium text-white/95 hover:text-white transition-colors"
              >
                <span>Lihat Laporan Tunggakan Saya</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 3 Quick Action Tiles */}
          <div className="grid grid-cols-3 gap-2 px-3 pt-1 pb-3.5">
            <button
              type="button"
              onClick={() => onNavigate(NavSection.KEGIATAN)}
              className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all"
            >
              <span className="w-11 h-11 rounded-xl bg-sky-50 text-[#367fa9] flex items-center justify-center">
                <CalendarCheck className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-slate-700 leading-tight text-center">
                Kegiatan
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate(NavSection.ANGGOTA)}
              className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all"
            >
              <span className="w-11 h-11 rounded-xl bg-emerald-50 text-[#00a65a] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-slate-700 leading-tight text-center">
                Anggota
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate(NavSection.ARISAN)}
              className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all"
            >
              <span className="w-11 h-11 rounded-xl bg-sky-50 text-[#3c8dbc] flex items-center justify-center">
                <Coins className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-slate-700 leading-tight text-center">
                Arisan
              </span>
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="bg-white rounded-xl border border-slate-200/90 px-3.5 min-h-[44px] flex items-center gap-2.5 shadow-2xs focus-within:border-[#3c8dbc]">
          <Search className="w-4 h-4 text-[#3c8dbc] shrink-0" />
          <input
            type="text"
            value={featureQuery}
            onChange={(e) => setFeatureQuery(e.target.value)}
            placeholder="Cari menu, kegiatan, atau jamaah..."
            aria-label="Cari fitur atau data majlis"
            className="w-full py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent"
          />
        </div>

        {/* Quick Search Results */}
        {matchingRecords.length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {matchingRecords.map((res) => (
              <button
                key={res.id}
                type="button"
                onClick={() => onNavigate(res.section)}
                className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 truncate">{res.title}</p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{res.subtitle}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Feature Grid */}
        <section aria-label="Menu Layanan Majlis">
          <div className="grid grid-cols-4 gap-x-2 gap-y-4 pt-1">
            {filteredTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => onNavigate(tile.section)}
                  className="flex flex-col items-center gap-1.5 py-1 rounded-xl hover:bg-white/70 active:scale-[0.97] transition-all"
                >
                  <span
                    className={`w-12 h-12 rounded-2xl ${tile.tint} flex items-center justify-center shadow-2xs border border-black/5`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-medium text-slate-700 text-center leading-tight px-0.5">
                    {tile.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Compact Recent Activity Feed */}
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-[#222d32]">
              Agenda Terdekat Majlis
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {activities.slice(0, 3).map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => onNavigate(NavSection.KEGIATAN)}
                className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-sky-50 text-[#3c8dbc] flex items-center justify-center shrink-0">
                    <FolderArchive className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 truncate">
                      {act.title}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {act.memberName} · {act.division}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-[11px] text-slate-700 tabular-nums">
                    {formatIndonesianDate(act.date)}
                  </p>
                  <p className="text-[11px] font-medium text-[#3c8dbc] mt-0.5">
                    {act.status}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Personal Member Arrears Report Modal (Only Logged-In Member Data) */}
      <Modal
        isOpen={arrearsDetailOpen}
        onClose={() => setArrearsDetailOpen(false)}
        title="Laporan Tunggakan Anggota"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="p-3.5 bg-sky-50 border border-sky-200/80 rounded-sm space-y-1">
            <p className="text-xs text-slate-500">Data Akun Anggota Login</p>
            <p className="text-sm font-bold text-[#222d32]">
              {currentMember ? currentMember.name : profile.name}
            </p>
            <p className="text-xs text-slate-600">
              {currentMember
                ? `${currentMember.nia} · ${currentMember.division} · ${currentMember.email}`
                : profile.email}
            </p>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-sm flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">Total Tunggakan Anda</p>
              <p className="text-lg font-bold text-[#222d32] font-mono tabular-nums mt-0.5">
                {formatRupiah(totalMyArrears)}
              </p>
            </div>
            <span
              className={`text-xs font-semibold ${
                totalMyArrears > 0 ? 'text-[#dd4b39]' : 'text-[#008d4c]'
              }`}
            >
              {totalMyArrears > 0 ? `${myArrears.length} Item Belum Lunas` : 'Lunas'}
            </span>
          </div>

          {myArrears.length > 0 ? (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-sm">
              {myArrears.map((item) => (
                <div
                  key={item.id}
                  className="p-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#222d32]">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                      {item.category} · {item.period}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#dd4b39] font-mono tabular-nums shrink-0">
                    {formatRupiah(item.amount)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 text-center bg-emerald-50 border border-emerald-200 rounded-sm">
              <CheckCircle2 className="w-7 h-7 text-[#00a65a] mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-[#008d4c]">
                Tidak ada tunggakan atas nama Anda.
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Terima kasih telah menunaikan iuran dan setoran majlis tepat waktu.
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            {myArrears.some((item) => item.id === 'arisan-majlis') && (
              <button
                type="button"
                onClick={() => {
                  setArrearsDetailOpen(false);
                  onNavigate(NavSection.ARISAN);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm whitespace-nowrap"
              >
                Cek Menu Arisan
              </button>
            )}
            <button
              type="button"
              onClick={() => setArrearsDetailOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm whitespace-nowrap"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
