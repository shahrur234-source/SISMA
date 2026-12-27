import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Crown,
  Handshake,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';

interface JobPackage {
  id: string;
  name: string;
  price: string;
  priceShort: string;
  favorite?: boolean;
  includes: string[];
}

const JOB_PACKAGES: JobPackage[] = [
  {
    id: 'bronze',
    name: 'Paket Bronze',
    price: 'Rp 300.000',
    priceShort: '300rb',
    includes: ['Tim Hadroh Komplit', 'Sound Kontrol dan Mixer Saja'],
  },
  {
    id: 'silver',
    name: 'Paket Silver',
    price: 'Rp 400.000',
    priceShort: '400rb',
    includes: ['Tim Hadroh Komplit', '1 Sub Sound FOH Lengkap', 'Sound Kontrol'],
  },
  {
    id: 'gold',
    name: 'Paket Gold',
    price: 'Rp 500.000',
    priceShort: '500rb',
    favorite: true,
    includes: ['Tim Hadroh Komplit', '2 Sub Sound FOH Lengkap', 'Sound Kontrol'],
  },
  {
    id: 'platinum',
    name: 'Paket Platinum',
    price: 'Rp 650.000',
    priceShort: '650rb',
    includes: ['Tim Hadroh Komplit', '2 Sub Sound FOH Lengkap', 'Sound Kontrol', 'Penceramah'],
  },
];

const HIGHLIGHT_BANNERS = [
  {
    id: 'harlah-3',
    title: 'Harlah Ke-3 SISMA',
    subtitle: 'Selamat & sukses atas terselenggaranya Harlah Ke-3 SISMA.',
    image: '/assets/aistudio/Gemini_Generated_Image__8__0839378c.jpeg',
  },
  {
    id: 'kenangan-2026',
    title: 'Kenangan Terindah 2026',
    subtitle: 'Kilas balik momen kebersamaan jamaah sebelum tahun 2027.',
    image: '/assets/aistudio/Gemini_Generated_Image__13__0c854594.jpeg',
  },
];

const CONTACT_PHONE = '081336793449';
const CONTACT_WA = '6281336793449';
const CONTACT_NAME = 'Ahmad Habibi';

function buildWhatsAppHref(packageName?: string): string {
  const message = packageName
    ? `Assalamu'alaikum, saya ingin menanyakan info pemesanan ${packageName} Job Majelis Hijratulfata.`
    : "Assalamu'alaikum, saya ingin menanyakan info pemesanan Job Majelis Hijratulfata.";
  return `https://wa.me/${CONTACT_WA}?text=${encodeURIComponent(message)}`;
}

const PriceListPosterCard: React.FC<{ onClick?: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="relative w-[84%] sm:w-[78%] shrink-0 snap-start aspect-[16/9] rounded-2xl border-[3px] border-[#1E75C8] overflow-hidden shadow-sm bg-gradient-to-br from-[#07213e] via-[#0c3560] to-[#082442] text-white text-left active:scale-[0.985] transition-transform cursor-pointer flex flex-col justify-between p-2.5 sm:p-3"
    aria-label="Lihat Price List Job Majelis Hijratulfata"
  >
    {/* Subtle Islamic arch & gold accent glow */}
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -top-8 -right-8 w-28 h-28 rounded-full bg-amber-400/15 blur-xl"
    />
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -bottom-8 -left-8 w-28 h-28 rounded-full bg-sky-400/15 blur-xl"
    />

    {/* Top Header */}
    <div className="relative z-10 text-center">
      <div className="inline-flex items-center gap-1 text-[8px] font-bold tracking-widest uppercase text-amber-200/95">
        <Sparkles className="w-2.5 h-2.5 text-amber-300" />
        <span>MAJELIS HIJRATULFATA</span>
        <Sparkles className="w-2.5 h-2.5 text-amber-300" />
      </div>
      <p className="text-[17px] sm:text-[19px] font-extrabold leading-none tracking-tight text-white drop-shadow-xs mt-0.5">
        PRICE LIST
      </p>
      <div className="mt-1 inline-block px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-amber-300 text-[#0b2a4a] text-[7.5px] sm:text-[8.5px] font-extrabold tracking-wide uppercase shadow-xs">
        Job Majelis Hijratulfata
      </div>
    </div>

    {/* 4 Package Mini Cards */}
    <div className="relative z-10 grid grid-cols-4 gap-1 my-1">
      {JOB_PACKAGES.map((pkg) => (
        <div
          key={pkg.id}
          className={`relative rounded-lg px-1 py-1 text-center ${
            pkg.favorite
              ? 'bg-[#FFF9E6] text-[#0b2a4a] ring-1 ring-amber-300 shadow-xs'
              : 'bg-white/95 text-[#0b2a4a]'
          }`}
        >
          {pkg.favorite && (
            <span className="absolute -top-1.5 right-0.5 px-1 py-[1px] rounded-sm bg-[#dc2626] text-white text-[5.5px] font-extrabold tracking-wider uppercase leading-none">
              Favorit
            </span>
          )}
          <p className="text-[6.5px] font-bold text-[#0c3560] truncate">
            {pkg.name.replace('Paket ', '')}
          </p>
          <p className="text-[8.5px] sm:text-[9.5px] font-extrabold text-[#0c3560] tabular-nums leading-tight mt-0.5">
            {pkg.priceShort}
          </p>
        </div>
      ))}
    </div>

    {/* Footer Contact Bar */}
    <div className="relative z-10 flex items-center justify-between gap-2 text-[7px] sm:text-[8px] font-semibold text-amber-200/95 border-t border-white/15 pt-1">
      <span className="truncate">Dsn. Sonotengah &amp; sekitarnya</span>
      <span className="shrink-0 inline-flex items-center gap-0.5 text-emerald-300 font-bold">
        <MessageCircle className="w-2.5 h-2.5" />
        {CONTACT_PHONE}
      </span>
    </div>
  </button>
);

export const SpecialForYouSection: React.FC = () => {
  const [detailOpen, setDetailOpen] = useState(false);
  const [closingDetail, setClosingDetail] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const openDetail = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosingDetail(false);
    setDetailOpen(true);
  };

  const closeDetail = () => {
    if (!detailOpen || closingDetail) return;
    setClosingDetail(true);
    closeTimerRef.current = window.setTimeout(() => {
      setDetailOpen(false);
      setClosingDetail(false);
      closeTimerRef.current = null;
    }, 220);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!detailOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [detailOpen]);

  return (
    <>
      <section aria-label="Spesial Untukmu" className="pt-1">
        <div className="px-0.5 mb-3">
          <h2 className="text-[17px] font-extrabold tracking-tight text-[#1F2937] leading-snug">
            Spesial Untuk<span className="text-[#38A3E8]">mu</span>
          </h2>
          <p className="text-[12px] text-slate-500 leading-snug mt-0.5">
            Beragam info, layanan, dan paket acara spesial dari Majlis Hijratulfata
          </p>
        </div>

        <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden -mx-4 px-4 pb-1">
          <PriceListPosterCard onClick={openDetail} />

          {HIGHLIGHT_BANNERS.map((banner) => (
            <button
              key={banner.id}
              type="button"
              onClick={openDetail}
              className="relative w-[84%] sm:w-[78%] shrink-0 snap-start aspect-[16/9] rounded-2xl border-[3px] border-[#1E75C8] overflow-hidden shadow-sm bg-[#1277C9] active:scale-[0.985] transition-transform cursor-pointer"
              aria-label={banner.title}
            >
              <img
                src={banner.image}
                alt={banner.title}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </button>
          ))}
        </div>

        <div className="mt-2.5 flex justify-end px-0.5">
          <button
            type="button"
            onClick={openDetail}
            className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#1277C9] hover:text-[#0e62a8] active:opacity-80 transition-colors cursor-pointer"
          >
            <span>Lihat Semua</span>
            <ArrowRight className="w-3.5 h-3.5 stroke-[2.4]" />
          </button>
        </div>
      </section>

      {/* Full-Screen Subpage: Spesial Untukmu (matches Akun & Atur Fitur subpage layout) */}
      {detailOpen && (
        <div
          role="region"
          aria-label="Halaman Spesial Untukmu"
          className={`fixed inset-0 z-50 bg-[#f1f5f9] flex flex-col overflow-hidden ${
            closingDetail
              ? 'animate-sisma-slide-out-right pointer-events-none'
              : 'animate-sisma-slide-in'
          }`}
        >
          <header className="bg-[#1277c9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
            <div className="h-[52px] px-2 flex items-center justify-between max-w-2xl mx-auto">
              <button
                type="button"
                onClick={closeDetail}
                aria-label="Kembali ke Beranda"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-[16px] font-bold tracking-tight truncate px-2">
                Spesial Untukmu
              </h1>
              <span className="min-h-[44px] min-w-[44px]" aria-hidden="true" />
            </div>
          </header>

          <div className="flex-1 overflow-y-auto pb-[calc(var(--safe-bottom)+2rem)]">
            <div className="max-w-2xl mx-auto px-4 py-5 space-y-5">
              {/* Price List Job Majelis Hijratulfata Card */}
              <div className="rounded-2xl overflow-hidden shadow-sm border border-slate-200/80 bg-[#082442] text-white">
                <div className="p-4 text-center bg-gradient-to-br from-[#07213e] via-[#0e3f73] to-[#082442] border-b border-amber-300/25">
                  <p className="text-[11px] font-bold tracking-widest uppercase text-amber-300">
                    Majelis Hijratulfata
                  </p>
                  <p className="text-[11px] italic text-white/85 mt-1 leading-relaxed max-w-sm mx-auto">
                    &ldquo;Bersama Hijratulfata, mewujudkan generasi muda yang tangguh, berdaya, dan berdampak positif di era milenial.&rdquo;
                  </p>
                  <h2 className="text-2xl font-extrabold tracking-tight text-white mt-2">
                    PRICE LIST
                  </h2>
                  <span className="mt-1 inline-block px-4 py-1 rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-amber-300 text-[#0b2a4a] text-[11px] font-extrabold tracking-wide uppercase">
                    Job Majelis Hijratulfata
                  </span>
                  <p className="text-[11px] text-amber-200/95 font-medium mt-2">
                    Khusus wilayah Dsn. Sonotengah dan sekitarnya
                  </p>
                </div>

                <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#0c3560]/60">
                  {JOB_PACKAGES.map((pkg) => (
                    <div
                      key={pkg.id}
                      className={`relative rounded-xl bg-[#FFFBF0] text-[#0b2a4a] p-3.5 flex flex-col justify-between shadow-xs ${
                        pkg.favorite ? 'ring-2 ring-amber-400' : 'border border-amber-200/70'
                      }`}
                    >
                      {pkg.favorite && (
                        <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#dc2626] text-white text-[9.5px] font-extrabold tracking-wider uppercase shadow-xs">
                          <Crown className="w-2.5 h-2.5" />
                          Favorit
                        </span>
                      )}
                      <div>
                        <div className="inline-block px-2.5 py-0.5 rounded-full bg-[#0e3f73] text-white text-[11px] font-bold">
                          {pkg.name}
                        </div>
                        <p className="mt-2 inline-block px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-300 to-amber-400 text-[#0b2a4a] text-base font-extrabold tabular-nums">
                          {pkg.price}
                        </p>
                        <p className="mt-2.5 text-[10.5px] font-bold uppercase tracking-wide text-[#0e3f73]">
                          Include:
                        </p>
                        <ul className="mt-1 space-y-1">
                          {pkg.includes.map((inc) => (
                            <li
                              key={inc}
                              className="flex items-start gap-1.5 text-[11.5px] font-medium text-slate-700 leading-snug"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#0e3f73] shrink-0 mt-0.5" />
                              <span>{inc}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <a
                        href={buildWhatsAppHref(pkg.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 h-9 rounded-lg bg-[#0e3f73] hover:bg-[#125294] text-white text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Pesan {pkg.name.replace('Paket ', '')}</span>
                      </a>
                    </div>
                  ))}
                </div>

                <div className="px-4 py-3 bg-[#07213e] border-t border-amber-300/20 space-y-3">
                  <p className="text-[11px] text-amber-200 text-center leading-snug">
                    <strong>NB:</strong> Paket Bronze, Silver, Gold tidak termasuk genset. Dan listrik ditanggung tuan rumah.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="flex flex-col items-center gap-1 text-[10px] text-white/90">
                      <ShieldCheck className="w-4 h-4 text-amber-300" />
                      <span>Profesional &amp; Berpengalaman</span>
                    </div>
                    <div className="flex flex-col items-center gap-1 text-[10px] text-white/90">
                      <Handshake className="w-4 h-4 text-amber-300" />
                      <span>Pelayanan Terbaik</span>
                    </div>
                    <div className="flex flex-col items-center gap-1 text-[10px] text-white/90">
                      <Volume2 className="w-4 h-4 text-amber-300" />
                      <span>Sound Berkualitas</span>
                    </div>
                    <div className="flex flex-col items-center gap-1 text-[10px] text-white/90">
                      <Award className="w-4 h-4 text-amber-300" />
                      <span>Harga Bersahabat</span>
                    </div>
                  </div>
                  <a
                    href={buildWhatsAppHref()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[12.5px] font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Hubungi: {CONTACT_PHONE} - {CONTACT_NAME}</span>
                  </a>
                </div>
              </div>

              {/* Other SISMA Highlight Banners */}
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-[#1F2937] px-0.5">
                  Sorotan &amp; Info Lainnya
                </h2>
                {HIGHLIGHT_BANNERS.map((banner) => (
                  <div
                    key={banner.id}
                    className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs"
                  >
                    <img
                      src={banner.image}
                      alt={banner.title}
                      loading="lazy"
                      className="w-full aspect-[16/9] object-cover"
                    />
                    <div className="p-3.5">
                      <p className="text-[13.5px] font-bold text-[#1F2937]">
                        {banner.title}
                      </p>
                      <p className="text-[12px] text-slate-500 mt-0.5 leading-snug">
                        {banner.subtitle}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
