import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Headphones,
  HelpCircle,
  Mail,
  MessageSquarePlus,
  MoreHorizontal,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import kontakKamiIllustration from '../assets/images/kontak_kami_illustration_1798087005575.jpg';
import { AdminProfile, NavSection, SupportTicket } from '../types/sisma';
import { formatIndonesianDate, SismaLogo, useIsLaptopLayout } from './SharedUI';

interface HelpCenterViewProps {
  profile: AdminProfile;
  tickets: SupportTicket[];
  onSubmitTicket: (payload: {
    reporterEmail: string;
    reporterName: string;
    topic: string;
    title: string;
    description: string;
  }) => void;
  onNavigate: (section: NavSection) => void;
}

export const HelpCenterView: React.FC<HelpCenterViewProps> = ({
  profile,
  tickets,
  onSubmitTicket,
  onNavigate,
}) => {
  type HelpSubpage = 'none' | 'my-tickets' | 'submit' | 'about' | 'services' | 'contact';
  const [activeSubpage, setActiveSubpage] = useState<HelpSubpage>('none');
  const [closingSubpage, setClosingSubpage] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const isLaptop = useIsLaptopLayout();

  // Form state for new complaint/feedback
  const [topic, setTopic] = useState('Jadwal & Agenda');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState(false);

  const openSubpage = useCallback((page: Exclude<HelpSubpage, 'none'>) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosingSubpage(false);
    setActiveSubpage(page);
  }, []);

  const closeSubpage = useCallback(() => {
    if (activeSubpage === 'none' || closingSubpage) return;
    setClosingSubpage(true);
    closeTimerRef.current = window.setTimeout(() => {
      setActiveSubpage('none');
      setClosingSubpage(false);
      closeTimerRef.current = null;
    }, 200);
  }, [activeSubpage, closingSubpage]);

  useEffect(() => {
    if (activeSubpage === 'none') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activeSubpage]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (activeSubpage === 'none') return;
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      closeSubpage();
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [activeSubpage, closeSubpage]);

  const myTickets = tickets.filter((t) => {
    const emailLower = profile.email.trim().toLowerCase();
    const nameLower = profile.name.trim().toLowerCase();
    if (emailLower === 'admin@hijratulfata.org' || emailLower === 'admin@gmail.com') {
      return t.reporterName.trim().toLowerCase() === nameLower;
    }
    return (
      t.reporterEmail.trim().toLowerCase() === emailLower ||
      t.reporterName.trim().toLowerCase() === nameLower
    );
  });

  const handleSubmitTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;
    onSubmitTicket({
      reporterEmail: profile.email,
      reporterName: profile.name,
      topic,
      title: title.trim(),
      description: description.trim(),
    });
    setTitle('');
    setDescription('');
    setSubmittedNotice(true);
    window.setTimeout(() => {
      setSubmittedNotice(false);
      setActiveSubpage('my-tickets');
    }, 900);
  };

  return (
    <div
      className={
        isLaptop
          ? 'rounded-sm overflow-hidden pb-8'
          : '-mx-3.5 -mt-4 pb-8'
      }
    >
      {/* Blue Hero Banner with Curved Bottom & Helpdesk Illustration */}
      <div className="relative bg-gradient-to-b from-[#1277c9] via-[#2d7eb0] to-[#1f6a9b] text-white pt-4 pb-12 px-4 overflow-hidden">
        <svg
          viewBox="0 0 340 165"
          className="w-full max-w-[330px] h-auto mx-auto select-none"
          aria-hidden="true"
        >
          {/* Floating stars & clouds */}
          <circle cx="48" cy="28" r="2.2" fill="#ffffff" opacity="0.7" />
          <circle cx="290" cy="36" r="2.2" fill="#ffffff" opacity="0.7" />
          <path
            d="M115 16l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5 1.5-3.5Z"
            fill="#fde047"
          />
          <path
            d="M28 54h28a5 5 0 0 0 .5-9.9 7 7 0 0 0-13.6-1.8A5.5 5.5 0 0 0 28 54Z"
            fill="#f59e0b"
            opacity="0.85"
          />
          <path
            d="M230 140h34a5 5 0 0 0 .5-9.9 7 7 0 0 0-13.6-1.8A5.5 5.5 0 0 0 230 140Z"
            fill="#f59e0b"
            opacity="0.85"
          />

          {/* Orbit rings on the right */}
          <ellipse
            cx="236"
            cy="82"
            rx="68"
            ry="34"
            transform="rotate(-12 236 82)"
            fill="none"
            stroke="#7dd3fc"
            strokeWidth="1.3"
            strokeDasharray="4 4"
            opacity="0.75"
          />
          <ellipse
            cx="236"
            cy="82"
            rx="46"
            ry="22"
            transform="rotate(14 236 82)"
            fill="none"
            stroke="#bae6fd"
            strokeWidth="1.3"
            opacity="0.7"
          />

          {/* Center Phone/Help Orbit Badge */}
          <circle cx="236" cy="82" r="19" fill="#0ea5e9" opacity="0.35" />
          <path
            d="M226 76c2-2 5-2 7 0l3 3c1 1 1 3 0 4l-2 2c2 3 5 6 8 8l2-2c1-1 3-1 4 0l3 3c2 2 2 5 0 7-3 3-8 3-13 0-6-3-11-8-14-14-3-5-3-10 0-13Z"
            fill="#ef4444"
          />
          <rect x="242" y="60" width="18" height="14" rx="4" fill="#ffffff" />
          <text
            x="251"
            y="70"
            textAnchor="middle"
            fill="#0e6cb6"
            fontSize="9"
            fontWeight="800"
          >
            ?
          </text>

          {/* Floating mini app cards around orbit */}
          <g transform="translate(178 46)">
            <rect width="26" height="26" rx="6" fill="#ffffff" />
            <rect x="5" y="6" width="16" height="10" rx="2" fill="#1277c9" />
            <path d="M7 19h12" stroke="#cbd5e1" strokeWidth="2" strokeLinecap="round" />
          </g>
          <g transform="translate(268 42)">
            <rect width="24" height="24" rx="6" fill="#ffffff" />
            <circle cx="12" cy="12" r="6" fill="#fef3c7" />
            <circle cx="12" cy="12" r="3" fill="#f59e0b" />
          </g>
          <g transform="translate(278 96)">
            <rect width="24" height="24" rx="6" fill="#ffffff" />
            <path
              d="M7 10h10M7 14h6"
              stroke="#00a65a"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>
          <g transform="translate(184 108)">
            <rect width="26" height="22" rx="5" fill="#ffffff" />
            <circle cx="9" cy="11" r="1.5" fill="#1277c9" />
            <circle cx="13" cy="11" r="1.5" fill="#1277c9" />
            <circle cx="17" cy="11" r="1.5" fill="#1277c9" />
          </g>

          {/* White organic backdrop behind operator */}
          <path
            d="M42 148c-12-26 6-52 30-56 12-18 38-18 46 2 14 8 18 32 6 54H42Z"
            fill="#ffffff"
            opacity="0.96"
          />

          {/* Helpdesk Officer wearing Headset */}
          <g>
            {/* Torso */}
            <path
              d="M52 148c3-24 14-35 30-35s27 11 30 35H52Z"
              fill="#0284c7"
            />
            <path d="M73 113l9 15 9-15H73Z" fill="#ffffff" />
            {/* Head */}
            <circle cx="82" cy="84" r="14" fill="#f8cbb2" />
            {/* Hair */}
            <path
              d="M68 82c0-10 6-16 14-16s14 6 14 16c-3-4-7-6-14-6s-11 2-14 6Z"
              fill="#1e293b"
            />
            {/* Headset band & orange earcups */}
            <path
              d="M67 84a15 15 0 0 1 30 0"
              fill="none"
              stroke="#f97316"
              strokeWidth="3"
            />
            <rect x="64" y="79" width="6" height="11" rx="3" fill="#f97316" />
            <rect x="94" y="79" width="6" height="11" rx="3" fill="#f97316" />
            <path
              d="M68 89c2 6 7 8 13 8"
              fill="none"
              stroke="#334155"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            {/* Face */}
            <circle cx="77" cy="84" r="1.4" fill="#1e293b" />
            <circle cx="87" cy="84" r="1.4" fill="#1e293b" />
            <path
              d="M79 90c2 2 5 2 7 0"
              stroke="#c2593f"
              strokeWidth="1.5"
              fill="none"
              strokeLinecap="round"
            />
          </g>

          {/* Speech Bubble "SISma" */}
          <g transform="translate(114 64)">
            <rect width="40" height="28" rx="6" fill="#ffffff" />
            <path d="M6 28l-6 7 12-7Z" fill="#ffffff" />
            <text
              x="20"
              y="15"
              textAnchor="middle"
              fill="#0e6cb6"
              fontSize="10"
              fontWeight="800"
            >
              SIS
            </text>
            <text
              x="20"
              y="24"
              textAnchor="middle"
              fill="#f97316"
              fontSize="8.5"
              fontWeight="800"
            >
              ma
            </text>
          </g>
        </svg>

        {/* White Curved Divider */}
        <svg
          aria-hidden="true"
          viewBox="0 0 400 28"
          className="absolute bottom-0 left-0 right-0 w-full h-6 pointer-events-none"
          preserveAspectRatio="none"
        >
          <path d="M0,10 Q200,32 400,10 L400,28 L0,28 Z" fill="#ecf0f5" />
        </svg>
      </div>

      {/* Content Sections */}
      <div className="px-4 pt-3 space-y-5">

        {/* Pengaduan Section */}
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#0e6cb6]">Pengaduan</h2>
          <button
            type="button"
            onClick={() => openSubpage('my-tickets')}
            className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all cursor-pointer"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-10 h-10 rounded-full bg-sky-50 text-[#0e62a8] flex items-center justify-center shrink-0">
                <ClipboardList className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#222d32]">Pengaduan Saya</p>
                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                  Lihat semua status pengaduan atau pertanyaan Anda di sini.
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[#1277c9] shrink-0" />
          </button>
        </section>

        {/* Semua Topik Section */}
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#0e6cb6]">Semua Topik</h2>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setSubmittedNotice(false);
                openSubpage('submit');
              }}
              className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-sky-50 text-[#1277c9] flex items-center justify-center shrink-0">
                  <MessageSquarePlus className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#222d32]">
                    Ajukan Pengaduan
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                    Ajukan kendala terkait jadwal kegiatan, iuran, arisan, atau data anggota di sini.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-[#1277c9] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => openSubpage('about')}
              className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-cyan-50 text-[#1277c9] flex items-center justify-center shrink-0">
                  <Search className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#222d32]">
                    Tentang SISMA
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                    Dapatkan informasi dan pertanyaan yang sering diajukan terkait aplikasi Majlis Hijratulfata.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-[#1277c9] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => openSubpage('services')}
              className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-slate-100 text-[#0e62a8] flex items-center justify-center shrink-0">
                  <MoreHorizontal className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#222d32]">
                    Program Majlis Lainnya
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                    Cari tahu lebih lanjut agenda Rutinan Maulid, Arisan, &amp; Infaq Majlis.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-[#1277c9] shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => openSubpage('contact')}
              className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-emerald-50 text-[#00a65a] flex items-center justify-center shrink-0">
                  <Headphones className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#222d32]">
                    Kontak Kami
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                    Hubungi kami melalui Email, WhatsApp, Instagram, atau TikTok resmi majlis.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-[#1277c9] shrink-0" />
            </button>
          </div>
        </section>
      </div>

      {/* Full-Screen Subpage Overlay for Pusat Bantuan menus */}
      {activeSubpage !== 'none' && (
        <div
          role="region"
          data-sisma-subpage="true"
          aria-label={
            activeSubpage === 'my-tickets'
              ? 'Pengaduan Saya'
              : activeSubpage === 'submit'
                ? 'Ajukan Pengaduan'
                : activeSubpage === 'about'
                  ? 'Tentang SISMA Hijratulfata'
                  : activeSubpage === 'contact'
                    ? 'Kontak Kami'
                    : 'Program & Layanan Majlis'
          }
          className={`fixed inset-0 z-50 bg-[#F2F6FA] flex flex-col overflow-hidden ${
            closingSubpage
              ? 'animate-sisma-slide-out-right pointer-events-none'
              : 'animate-sisma-slide-in'
          }`}
        >
          <header className="bg-[#1277C9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
            <div className="h-[54px] px-2 flex items-center justify-between max-w-2xl mx-auto">
              <button
                type="button"
                onClick={closeSubpage}
                aria-label="Kembali ke Pusat Bantuan"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
              </button>
              <h1 className="text-[16.5px] font-bold tracking-tight truncate px-2">
                {activeSubpage === 'my-tickets'
                  ? 'Pengaduan Saya'
                  : activeSubpage === 'submit'
                    ? 'Ajukan Pengaduan'
                    : activeSubpage === 'about'
                      ? 'Tentang SISMA Hijratulfata'
                      : activeSubpage === 'contact'
                        ? 'Kontak Kami'
                        : 'Program & Layanan Majlis'}
              </h1>
              <span className="min-h-[44px] min-w-[44px]" aria-hidden="true" />
            </div>
          </header>

          {/* Subpage: Pengaduan Saya */}
          {activeSubpage === 'my-tickets' && (
            <>
              <div className="flex-1 overflow-y-auto pb-[calc(var(--safe-bottom)+1.5rem)]">
                <div className="max-w-2xl mx-auto px-4 py-5 space-y-3.5">
                  <p className="text-xs text-slate-600 px-0.5">
                    Menampilkan pengaduan atas akun{' '}
                    <strong className="text-[#1F2937]">{profile.name}</strong>
                  </p>

                  {myTickets.length === 0 ? (
                    <div className="p-8 text-center bg-white border border-slate-200/80 rounded-2xl shadow-2xs space-y-2">
                      <span className="w-12 h-12 rounded-2xl bg-[#EEF6FD] text-[#1277C9] flex items-center justify-center mx-auto">
                        <HelpCircle className="w-6 h-6" />
                      </span>
                      <p className="text-[13.5px] font-bold text-[#1F2937]">
                        Belum ada pengaduan yang dikirimkan
                      </p>
                      <p className="text-xs text-slate-500">
                        Ajukan pertanyaan atau kendala Anda kapan saja melalui tombol di bawah.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {myTickets.map((ticket) => (
                        <div
                          key={ticket.id}
                          className="p-4 bg-white border border-slate-200/80 rounded-2xl shadow-2xs space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono text-slate-500 tabular-nums">
                              {ticket.id} · {formatIndonesianDate(ticket.createdAt)}
                            </span>
                            <span
                              className={`font-semibold px-2 py-0.5 rounded-full ${
                                ticket.status === 'Selesai'
                                  ? 'bg-emerald-50 text-[#008d4c]'
                                  : ticket.status === 'Diproses Pengurus'
                                    ? 'bg-sky-50 text-[#1277c9]'
                                    : 'bg-amber-50 text-[#d97706]'
                              }`}
                            >
                              {ticket.status}
                            </span>
                          </div>
                          <p className="text-[13.5px] font-bold text-[#1F2937]">
                            {ticket.title}
                          </p>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {ticket.description}
                          </p>
                          {ticket.adminReply && (
                            <div className="mt-2 p-3 rounded-xl bg-[#EEF6FD] border border-[#CBE4FA] text-xs text-[#0d4d82]">
                              <p className="font-semibold text-[11px]">
                                Tanggapan {ticket.repliedBy || 'Pengurus'}:
                              </p>
                              <p className="mt-0.5 leading-relaxed">{ticket.adminReply}</p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="shrink-0 bg-white border-t border-slate-200 px-4 py-3 pb-[calc(var(--safe-bottom)+0.75rem)]">
                <div className="max-w-2xl mx-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedNotice(false);
                      setActiveSubpage('submit');
                    }}
                    className="w-full h-11 rounded-xl bg-[#1277C9] hover:bg-[#0e62a8] text-white text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    Buat Pengaduan Baru
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Subpage: Ajukan Pengaduan */}
          {activeSubpage === 'submit' && (
            <form onSubmit={handleSubmitTicket} className="flex-1 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto pb-6">
                <div className="max-w-2xl mx-auto px-4 py-5 space-y-4">
                  {submittedNotice && (
                    <div className="p-3 flex items-center gap-2 text-xs font-medium text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-xl">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Pengaduan Anda berhasil dikirim ke pengurus majlis.</span>
                    </div>
                  )}

                  <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Topik Pengaduan
                      </label>
                      <select
                        value={topic}
                        onChange={(e) => setTopic(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#1277c9]"
                      >
                        <option value="Jadwal & Agenda">Jadwal &amp; Agenda</option>
                        <option value="Iuran & Arisan">Iuran &amp; Arisan</option>
                        <option value="Data Anggota">Data Anggota</option>
                        <option value="Inventaris Majlis">Inventaris Majlis</option>
                        <option value="Lainnya">Lainnya</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Judul Singkat
                      </label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Contoh: Perbaikan catatan iuran bulanan"
                        className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1277c9]"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Keterangan Detail
                      </label>
                      <textarea
                        rows={5}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Tuliskan pertanyaan, kendala, atau masukan Anda untuk pengurus majlis..."
                        className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1277c9]"
                        required
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="shrink-0 bg-white border-t border-slate-200 px-4 py-3 pb-[calc(var(--safe-bottom)+0.75rem)]">
                <div className="max-w-2xl mx-auto flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={closeSubpage}
                    className="flex-1 h-11 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="flex-1 h-11 rounded-xl bg-[#1277C9] hover:bg-[#0e62a8] text-white text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    Kirim Pengaduan
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Subpage: Tentang SISMA Hijratulfata */}
          {activeSubpage === 'about' && (
            <>
              <div className="flex-1 overflow-y-auto pb-6">
                <div className="max-w-2xl mx-auto px-4 py-5 space-y-5">
                  <div className="bg-gradient-to-br from-[#EEF6FD] to-[#E2F0FC] border border-[#CBE4FA] rounded-2xl p-5 shadow-2xs flex items-start gap-3.5">
                    <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1277C9] to-[#0B528C] shadow-xs flex items-center justify-center shrink-0 p-1.5 overflow-hidden">
                      <SismaLogo sizeClass="w-full h-full" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold text-[#1F2937] leading-snug">
                        {profile.organizationName}
                      </p>
                      <p className="text-[12.5px] text-slate-600 leading-relaxed mt-1.5">
                        SISMA (Sistem Informasi Majlis) memudahkan anggota dan pengurus dalam memantau agenda maulid, iuran, arisan, dan data inventaris majlis.
                      </p>
                    </div>
                  </div>

                  <section className="space-y-3">
                    <h2 className="text-[14px] font-bold text-[#1F2937] px-0.5">
                      Pertanyaan yang Sering Diajukan
                    </h2>

                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 space-y-1.5">
                      <p className="text-[13.5px] font-bold text-[#1F2937]">
                        Mengapa akun saya hanya bisa melihat data?
                      </p>
                      <p className="text-[12.5px] text-slate-600 leading-relaxed">
                        Pada tampilan HP dan tablet, akun anggota diatur dalam mode lihat saja demi keamanan data. Hanya akun pengurus yang dapat mengubah data.
                      </p>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 space-y-1.5">
                      <p className="text-[13.5px] font-bold text-[#1F2937]">
                        Bagaimana cara cek tunggakan pribadi?
                      </p>
                      <p className="text-[12.5px] text-slate-600 leading-relaxed">
                        Tunggakan pribadi tampil otomatis di kartu biru beranda sesuai akun anggota yang digunakan saat login.
                      </p>
                    </div>
                  </section>
                </div>
              </div>

              <div className="shrink-0 bg-white border-t border-slate-200 px-4 py-3 pb-[calc(var(--safe-bottom)+0.75rem)]">
                <div className="max-w-2xl mx-auto">
                  <button
                    type="button"
                    onClick={closeSubpage}
                    className="w-full h-11 rounded-xl bg-[#1277C9] hover:bg-[#0e62a8] text-white text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    Mengerti
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Subpage: Program Majlis Lainnya */}
          {activeSubpage === 'services' && (
            <div className="flex-1 overflow-y-auto pb-[calc(var(--safe-bottom)+1.5rem)]">
              <div className="max-w-2xl mx-auto px-4 py-5 space-y-3">
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs divide-y divide-slate-100 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubpage('none');
                      onNavigate(NavSection.KEGIATAN);
                    }}
                    className="w-full p-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50 active:bg-slate-100/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-[#EAF3FC] text-[#1277C9] flex items-center justify-center shrink-0">
                        <CalendarCheck className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-bold text-[#1F2937]">
                          Rutinan Pembacaan Maulid &amp; Ta&apos;lim
                        </p>
                        <p className="text-[12px] text-slate-500 mt-0.5 leading-relaxed">
                          Lihat agenda kegiatan mingguan dan lokasi pelaksanaan
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-[#1277C9] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubpage('none');
                      onNavigate(NavSection.ARISAN);
                    }}
                    className="w-full p-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50 active:bg-slate-100/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-emerald-50 text-[#008d4c] flex items-center justify-center shrink-0">
                        <Wallet className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-bold text-[#1F2937]">
                          Arisan &amp; Kas Kebersamaan Majlis
                        </p>
                        <p className="text-[12px] text-slate-500 mt-0.5 leading-relaxed">
                          Pantau status setoran dan riwayat pemenang putaran arisan
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-[#1277C9] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubpage('none');
                      onNavigate(NavSection.ANGGOTA);
                    }}
                    className="w-full p-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50 active:bg-slate-100/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-indigo-50 text-[#6366f1] flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-bold text-[#1F2937]">
                          Pengurus Divisi &amp; Anggota Majlis
                        </p>
                        <p className="text-[12px] text-slate-500 mt-0.5 leading-relaxed">
                          Daftar pengurus inti dan anggota aktif Majlis Hijratulfata
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-[#1277C9] shrink-0" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Subpage: Kontak Kami */}
          {activeSubpage === 'contact' && (
            <div className="flex-1 overflow-y-auto bg-white">
              <div className="px-6 pt-6 pb-[calc(var(--safe-bottom)+1.5rem)] max-w-md w-full mx-auto">
                <div className="flex flex-col items-center text-center">
                  <img
                    src={kontakKamiIllustration}
                    alt="Ilustrasi Kontak Kami"
                    draggable={false}
                    className="w-52 h-52 object-contain select-none"
                  />
                  <h2 className="mt-2 text-[19px] font-bold text-[#2f3b4c]">
                    Hubungi Kami
                  </h2>
                  <p className="mt-1.5 text-[12.5px] text-slate-400 leading-relaxed max-w-[275px]">
                    Kami siap membantu kapan pun dan dimana pun. Silakan hubungi kami kapan pun melalui:
                  </p>
                </div>

                <div className="mt-8 divide-y divide-slate-100">
                  {/* Email */}
                  <a
                    href="mailto:majlishijratulfata@gmail.com"
                    className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
                  >
                    <span className="w-10 h-10 rounded-xl bg-[#1277c9]/10 flex items-center justify-center shrink-0">
                      <Mail className="w-5 h-5 text-[#1277c9] stroke-[2]" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Email
                      </span>
                      <span className="block text-[14px] font-semibold text-slate-700 truncate">
                        majlishijratulfata@gmail.com
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </a>

                  {/* WhatsApp */}
                  <a
                    href="https://wa.me/6282230085818"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
                  >
                    <span className="w-10 h-10 rounded-xl bg-[#25D366]/12 flex items-center justify-center shrink-0">
                      <svg className="w-6 h-6" viewBox="0 0 32 32" aria-hidden="true">
                        <path
                          fill="#25D366"
                          d="M16.04 3C8.84 3 3 8.82 3 16c0 2.3.6 4.54 1.75 6.52L3 29l6.68-1.74A13.02 13.02 0 0 0 16.04 29C23.22 29 29 23.18 29 16S23.22 3 16.04 3z"
                        />
                        <path
                          fill="#FFFFFF"
                          d="M23.26 19.6c-.3-.15-1.78-.88-2.06-.98-.28-.1-.48-.15-.68.15-.2.3-.78.98-.95 1.18-.18.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.8-1.49-1.77-1.66-2.07-.18-.3-.02-.46.13-.6.14-.14.3-.35.45-.53.15-.18.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.68-1.63-.93-2.23-.24-.58-.49-.5-.68-.51h-.58c-.2 0-.52.08-.8.38-.27.3-1.05 1.02-1.05 2.49s1.08 2.89 1.23 3.09c.15.2 2.12 3.24 5.13 4.54.72.31 1.28.5 1.72.64.72.23 1.38.2 1.9.12.58-.09 1.78-.73 2.03-1.43.25-.7.25-1.3.18-1.43-.08-.13-.28-.2-.58-.35z"
                        />
                      </svg>
                    </span>
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        WhatsApp
                      </span>
                      <span className="block text-[14px] font-semibold text-slate-700 truncate">
                        082230085818 - TIM IT
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </a>

                  {/* Instagram */}
                  <a
                    href="https://www.instagram.com/majlishijratulfata"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
                  >
                    <span className="w-10 h-10 rounded-xl bg-pink-50 flex items-center justify-center shrink-0">
                      <svg className="w-6 h-6" viewBox="0 0 32 32" aria-hidden="true">
                        <defs>
                          <radialGradient id="helpIgGrad" cx="30%" cy="107%" r="150%">
                            <stop offset="0%" stopColor="#fdf497" />
                            <stop offset="5%" stopColor="#fdf497" />
                            <stop offset="45%" stopColor="#fd5949" />
                            <stop offset="60%" stopColor="#d6249f" />
                            <stop offset="90%" stopColor="#285AEB" />
                          </radialGradient>
                        </defs>
                        <rect
                          x="3"
                          y="3"
                          width="26"
                          height="26"
                          rx="7"
                          fill="url(#helpIgGrad)"
                        />
                        <rect
                          x="8.2"
                          y="8.2"
                          width="15.6"
                          height="15.6"
                          rx="4.6"
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="2.1"
                        />
                        <circle
                          cx="16"
                          cy="16"
                          r="3.7"
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="2.1"
                        />
                        <circle cx="20.7" cy="11.3" r="1.2" fill="#FFFFFF" />
                      </svg>
                    </span>
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Instagram
                      </span>
                      <span className="block text-[14px] font-semibold text-slate-700 truncate">
                        @majlishijratulfata
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </a>

                  {/* TikTok */}
                  <a
                    href="https://www.tiktok.com/@hijratulfata"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
                  >
                    <span className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                      <svg className="w-6 h-6" viewBox="0 0 32 32" aria-hidden="true">
                        <rect x="3" y="3" width="26" height="26" rx="7" fill="#0f172a" />
                        <path
                          fill="#25F4EE"
                          d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                          transform="translate(-0.8 -0.5)"
                        />
                        <path
                          fill="#FE2C55"
                          d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                          transform="translate(0.6 0.4)"
                        />
                        <path
                          fill="#FFFFFF"
                          d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                        />
                      </svg>
                    </span>
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        TikTok
                      </span>
                      <span className="block text-[14px] font-semibold text-slate-700 truncate">
                        hijratulfata
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
