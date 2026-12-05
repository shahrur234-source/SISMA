import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  HelpCircle,
  MessageSquarePlus,
  MoreHorizontal,
  Search,
} from 'lucide-react';
import { AdminProfile, NavSection } from '../types/sisma';
import { formatIndonesianDate, Modal, useIsLaptopLayout } from './SharedUI';

interface HelpCenterViewProps {
  profile: AdminProfile;
  canEdit?: boolean;
  onNavigate: (section: NavSection) => void;
}

interface SupportTicket {
  id: string;
  reporterEmail: string;
  reporterName: string;
  topic: string;
  title: string;
  description: string;
  createdAt: string;
  status: 'Menunggu Tanggapan' | 'Diproses Pengurus' | 'Selesai';
}

const TICKETS_STORAGE_KEY = 'sisma_hijratulfata_tickets_v1';

const DEFAULT_TICKETS: SupportTicket[] = [
  {
    id: 'ADU-101',
    reporterEmail: 'wais.alqorni@hijratulfata.org',
    reporterName: 'Wais Alqorni',
    topic: 'Jadwal & Agenda',
    title: 'Konfirmasi lokasi tuan rumah rutinan bulan depan',
    description:
      'Mohon informasi jadwal dan alamat tuan rumah pembacaan Maulid Simtudduror awal bulan depan.',
    createdAt: '2026-12-01',
    status: 'Selesai',
  },
  {
    id: 'ADU-102',
    reporterEmail: 'dimas.pratama@hijratulfata.org',
    reporterName: 'Dimas Pratama',
    topic: 'Iuran & Arisan',
    title: 'Verifikasi catatan iuran kas bulan November',
    description:
      'Sudah melakukan penyetoran langsung ke bendahara saat pertemuan rutinan, mohon dicek kembali.',
    createdAt: '2026-12-02',
    status: 'Diproses Pengurus',
  },
];

function loadTickets(): SupportTicket[] {
  try {
    const raw = localStorage.getItem(TICKETS_STORAGE_KEY);
    if (!raw) return DEFAULT_TICKETS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_TICKETS;
  } catch {
    return DEFAULT_TICKETS;
  }
}

export const HelpCenterView: React.FC<HelpCenterViewProps> = ({
  profile,
  canEdit = true,
  onNavigate,
}) => {
  const [tickets, setTickets] = useState<SupportTicket[]>(loadTickets);
  const [myTicketsOpen, setMyTicketsOpen] = useState(false);
  const isLaptop = useIsLaptopLayout();
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  const [servicesModalOpen, setServicesModalOpen] = useState(false);

  // Form state for new complaint/feedback
  const [topic, setTopic] = useState('Jadwal & Agenda');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(TICKETS_STORAGE_KEY, JSON.stringify(tickets));
    } catch {
      // Ignore storage errors
    }
  }, [tickets]);

  const myTickets = tickets.filter((t) => {
    const emailLower = profile.email.trim().toLowerCase();
    const nameLower = profile.name.trim().toLowerCase();
    if (emailLower === 'admin@hijratulfata.org') {
      return t.reporterName.trim().toLowerCase() === nameLower;
    }
    return (
      t.reporterEmail.trim().toLowerCase() === emailLower ||
      t.reporterName.trim().toLowerCase() === nameLower
    );
  });

  const handleSubmitTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!title.trim() || !description.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const nextTicket: SupportTicket = {
      id: `ADU-${Math.floor(103 + Math.random() * 890)}`,
      reporterEmail: profile.email,
      reporterName: profile.name,
      topic,
      title: title.trim(),
      description: description.trim(),
      createdAt: today,
      status: 'Menunggu Tanggapan',
    };
    setTickets((prev) => [nextTicket, ...prev]);
    setTitle('');
    setDescription('');
    setSubmittedNotice(true);
    window.setTimeout(() => {
      setSubmittedNotice(false);
      setSubmitModalOpen(false);
      setMyTicketsOpen(true);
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
      <div className="relative bg-gradient-to-b from-[#3c8dbc] via-[#2d7eb0] to-[#1f6a9b] text-white pt-4 pb-12 px-4 overflow-hidden">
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
            fill="#2070a4"
            fontSize="9"
            fontWeight="800"
          >
            ?
          </text>

          {/* Floating mini app cards around orbit */}
          <g transform="translate(178 46)">
            <rect width="26" height="26" rx="6" fill="#ffffff" />
            <rect x="5" y="6" width="16" height="10" rx="2" fill="#3c8dbc" />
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
            <circle cx="9" cy="11" r="1.5" fill="#3c8dbc" />
            <circle cx="13" cy="11" r="1.5" fill="#3c8dbc" />
            <circle cx="17" cy="11" r="1.5" fill="#3c8dbc" />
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
              fill="#2070a4"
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
        {!canEdit && (
          <div className="px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-[#367fa9]">
            Mode Lihat Saja (Akun Anggota) — Anda hanya dapat melihat informasi dan status pengaduan, tidak dapat mengisi data.
          </div>
        )}

        {/* Pengaduan Section */}
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#205885]">Pengaduan</h2>
          <button
            type="button"
            onClick={() => setMyTicketsOpen(true)}
            className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-10 h-10 rounded-full bg-sky-50 text-[#367fa9] flex items-center justify-center shrink-0">
                <ClipboardList className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#222d32]">Pengaduan Saya</p>
                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                  Lihat semua status pengaduan atau pertanyaan Anda di sini.
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[#3c8dbc] shrink-0" />
          </button>
        </section>

        {/* Semua Topik Section */}
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#205885]">Semua Topik</h2>

          <div className="space-y-2.5">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setSubmittedNotice(false);
                  setSubmitModalOpen(true);
                }}
                className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-sky-50 text-[#3c8dbc] flex items-center justify-center shrink-0">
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
                <ChevronRight className="w-5 h-5 text-[#3c8dbc] shrink-0" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setAboutModalOpen(true)}
              className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-cyan-50 text-[#0097bc] flex items-center justify-center shrink-0">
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
              <ChevronRight className="w-5 h-5 text-[#3c8dbc] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setServicesModalOpen(true)}
              className="w-full bg-white rounded-xl border border-slate-200/80 shadow-2xs px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:scale-[0.99] transition-all"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-slate-100 text-[#367fa9] flex items-center justify-center shrink-0">
                  <MoreHorizontal className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#222d32]">
                    Program Majlis Lainnya
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                    Cari tahu lebih lanjut agenda Rutinan Maulid, Tim Hadrah, Arisan, &amp; Infaq Majlis.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-[#3c8dbc] shrink-0" />
            </button>
          </div>
        </section>
      </div>

      {/* Modal: Pengaduan Saya */}
      <Modal
        isOpen={myTicketsOpen}
        onClose={() => setMyTicketsOpen(false)}
        title="Pengaduan Saya"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Menampilkan pengaduan atas akun{' '}
            <strong className="text-[#222d32]">{profile.name}</strong>
          </p>

          {myTickets.length === 0 ? (
            <div className="p-5 text-center bg-slate-50 border border-slate-200 rounded-sm">
              <HelpCircle className="w-7 h-7 text-slate-400 mx-auto mb-1.5" />
              <p className="text-xs font-medium text-slate-600">
                Belum ada pengaduan yang Anda kirimkan.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {myTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="p-3 bg-slate-50 border border-slate-200 rounded-sm space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-slate-500 tabular-nums">
                      {ticket.id} · {formatIndonesianDate(ticket.createdAt)}
                    </span>
                    <span
                      className={`font-semibold ${
                        ticket.status === 'Selesai'
                          ? 'text-[#008d4c]'
                          : ticket.status === 'Diproses Pengurus'
                          ? 'text-[#3c8dbc]'
                          : 'text-[#d97706]'
                      }`}
                    >
                      {ticket.status}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#222d32]">
                    {ticket.title}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {ticket.description}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setMyTicketsOpen(false);
                  setSubmitModalOpen(true);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm"
              >
                Buat Pengaduan Baru
              </button>
            )}
            <button
              type="button"
              onClick={() => setMyTicketsOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Ajukan Pengaduan */}
      <Modal
        isOpen={submitModalOpen}
        onClose={() => setSubmitModalOpen(false)}
        title="Ajukan Pengaduan ke Pengurus"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSubmitTicket} className="space-y-3.5">
          {submittedNotice && (
            <div className="p-2.5 flex items-center gap-2 text-xs font-medium text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Pengaduan Anda berhasil dikirim ke pengurus majlis.</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Topik Pengaduan
            </label>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#3c8dbc]"
            >
              <option value="Jadwal & Agenda">Jadwal &amp; Agenda</option>
              <option value="Iuran & Arisan">Iuran &amp; Arisan</option>
              <option value="Data Anggota">Data Anggota</option>
              <option value="Inventaris Majlis">Inventaris Majlis</option>
              <option value="Lainnya">Lainnya</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Judul Singkat
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Perbaikan catatan iuran bulanan"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Keterangan Detail
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tuliskan pertanyaan, kendala, atau masukan Anda untuk pengurus majlis..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
              required
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setSubmitModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm"
            >
              Kirim Pengaduan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Tentang SISMA */}
      <Modal
        isOpen={aboutModalOpen}
        onClose={() => setAboutModalOpen(false)}
        title="Tentang SISMA Hijratulfata"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
          <div className="p-3 bg-sky-50 border border-sky-200/80 rounded-sm">
            <p className="font-bold text-[#222d32] text-sm">
              {profile.organizationName}
            </p>
            <p className="mt-1">
              SISMA (Sistem Informasi Majlis) memudahkan anggota dan pengurus dalam memantau agenda maulid, iuran, arisan, dan data inventaris majlis.
            </p>
          </div>
          <div className="space-y-2">
            <p className="font-semibold text-[#222d32]">
              Pertanyaan yang Sering Diajukan:
            </p>
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-sm">
              <p className="font-semibold text-slate-800">
                Mengapa akun saya hanya bisa melihat data?
              </p>
              <p className="mt-0.5">
                Pada tampilan HP dan tablet, akun anggota diatur dalam mode lihat saja demi keamanan data. Hanya akun pengurus yang dapat mengubah data.
              </p>
            </div>
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-sm">
              <p className="font-semibold text-slate-800">
                Bagaimana cara cek tunggakan pribadi?
              </p>
              <p className="mt-0.5">
                Tunggakan pribadi tampil otomatis di kartu biru beranda sesuai akun anggota yang digunakan saat login.
              </p>
            </div>
          </div>
          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setAboutModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm"
            >
              Mengerti
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Program Majlis Lainnya */}
      <Modal
        isOpen={servicesModalOpen}
        onClose={() => setServicesModalOpen(false)}
        title="Program & Layanan Majlis"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3">
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-sm">
            <button
              type="button"
              onClick={() => {
                setServicesModalOpen(false);
                onNavigate(NavSection.KEGIATAN);
              }}
              className="w-full p-3 text-left flex items-center justify-between hover:bg-slate-50"
            >
              <div>
                <p className="text-xs font-semibold text-[#222d32]">
                  Rutinan Pembacaan Maulid &amp; Ta&apos;lim
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Lihat agenda kegiatan mingguan dan lokasi pelaksanaan
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-[#3c8dbc]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setServicesModalOpen(false);
                onNavigate(NavSection.ARISAN);
              }}
              className="w-full p-3 text-left flex items-center justify-between hover:bg-slate-50"
            >
              <div>
                <p className="text-xs font-semibold text-[#222d32]">
                  Arisan &amp; Kas Kebersamaan Majlis
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Pantau status setoran dan riwayat pemenang putaran arisan
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-[#3c8dbc]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setServicesModalOpen(false);
                onNavigate(NavSection.ANGGOTA);
              }}
              className="w-full p-3 text-left flex items-center justify-between hover:bg-slate-50"
            >
              <div>
                <p className="text-xs font-semibold text-[#222d32]">
                  Tim Hadrah &amp; Pengurus Divisi
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Daftar pengurus inti dan anggota aktif Majlis Hijratulfata
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-[#3c8dbc]" />
            </button>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setServicesModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
