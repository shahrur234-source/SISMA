import React from 'react';
import {
  BookOpen,
  Calendar,
  Compass,
  HeartHandshake,
  History,
  Landmark,
  Layers,
  Users,
} from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import { AdminProfile } from '../types/sisma';
import { SismaLogo } from './SharedUI';

interface MajlisProfileViewProps {
  profile: AdminProfile;
  membersCount: number;
}

const HISTORY_MILESTONES = [
  {
    year: '2023',
    title: 'Awal Berdiri & Perintisan Majlis',
    description:
      "Majlis Maulid Wat Ta'lim Hijratulfata resmi berdiri pada tahun 2023 dari inisiatif para pemuda dan tokoh masyarakat setempat yang bertekad menghidupkan syiar sholawat serta majelis ilmu. Pertemuan perdana dimulai secara sederhana dari rumah ke rumah dengan pembacaan Maulid Simtudduror dan doa bersama setiap pekan.",
  },
  {
    year: '2024',
    title: 'Pembentukan Divisi & Penguatan Tim Hadrah',
    description:
      'Seiring bertambahnya jamaah, kepengurusan mulai ditata secara resmi melalui pembentukan 5 divisi kerja, penertiban Nomor Induk Anggota (NIA), serta pengadaan seperangkat alat hadrah dan perlengkapan suara untuk menunjang rutinan mingguan.',
  },
  {
    year: '2025',
    title: 'Program Santunan & Safari Maulid',
    description:
      'Majlis memperluas kiprah sosial kemasyarakatan melalui program rutin penyaluran infaq Jumat, santunan anak yatim bulanan, arisan kebersamaan anggota, serta silaturahmi dan safari maulid bersama majlis-majlis di wilayah sekitar.',
  },
  {
    year: '2026–2027',
    title: 'Transformasi Digital melalui SISMA',
    description:
      'Memasuki periode kepengurusan 2026–2027, majlis menghadirkan Sistem Informasi Majlis (SISMA) agar seluruh jamaah dan pengurus dapat memantau jadwal kegiatan, data anggota, aset inventaris, dan transparansi iuran secara tertib.',
  },
];

export const MajlisProfileView: React.FC<MajlisProfileViewProps> = ({
  profile,
  membersCount,
}) => {
  return (
    <div className="space-y-4">
      {/* Header Banner Profil Majlis */}
      <section className="bg-gradient-to-br from-[#0c5da1] via-[#0f72c3] to-[#265f82] text-white rounded-xl sm:rounded-sm p-5 shadow-sm overflow-hidden relative">
        <div className="flex items-start gap-3.5 relative z-10">
          <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <SismaLogo sizeClass="w-10 h-10" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-white/85">
              Profil Resmi Organisasi
            </p>
            <h2 className="text-lg font-bold text-white leading-snug mt-0.5">
              {profile.organizationName}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/90">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>Berdiri Sejak 2023</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums">{membersCount} Anggota Terdaftar</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>{ORGANIZATION_DIVISIONS.length} Divisi Aktif</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Sejarah Berdirinya Majlis */}
      <section className="bg-white border border-slate-200/90 rounded-xl sm:rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-[#0f72c3] shrink-0" />
          <h3 className="text-sm font-semibold text-[#222d32]">
            Sejarah Berdirinya Majlis (Sejak Tahun 2023)
          </h3>
        </div>
        <div className="p-4 space-y-3 text-sm text-slate-700 leading-relaxed">
          <p>
            <strong className="text-[#222d32]">{profile.organizationName}</strong>{' '}
            didirikan pada tahun <strong>2023</strong> sebagai wadah kebersamaan umat dalam
            menghidupkan tradisi pembacaan Maulid Nabi Muhammad SAW, majelis ta&apos;lim, serta
            pembinaan akhlak bagi generasi muda dan masyarakat sekitar.
          </p>
          <p>
            Berawal dari sekumpulan jamaah dan tim hadrah kecil pada pertengahan tahun 2023 yang
            menggelar rutinan malam Jum&apos;at secara bergilir dari rumah ke rumah, majlis ini terus
            tumbuh berkat semangat gotong royong, keikhlasan khidmat, dan dukungan para asatidz
            serta jamaah.
          </p>
          <p>
            Hingga kini pada periode kepengurusan{' '}
            <span className="font-mono font-medium text-[#0c5da1]">{profile.period}</span>,
            Majlis Hijratulfata terus menjaga konsistensi dakwah bil hikmah, mempererat ukhuwah
            islamiyah, dan menyalurkan kepedulian sosial kepada masyarakat yang membutuhkan.
          </p>
        </div>
      </section>

      {/* Tonggak Perjalanan Sejak 2023 */}
      <section className="bg-white border border-slate-200/90 rounded-xl sm:rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <Landmark className="w-4 h-4 text-[#0f72c3] shrink-0" />
          <h3 className="text-sm font-semibold text-[#222d32]">
            Tonggak Perjalanan Majlis (2023 – Sekarang)
          </h3>
        </div>
        <div className="p-4 space-y-4">
          {HISTORY_MILESTONES.map((item, idx) => (
            <div key={item.year} className="flex gap-3">
              <div className="flex flex-col items-center shrink-0">
                <span className="px-2 py-0.5 rounded-sm bg-sky-50 border border-sky-200 text-[11px] font-bold font-mono text-[#0c5da1] tabular-nums">
                  {item.year}
                </span>
                {idx < HISTORY_MILESTONES.length - 1 && (
                  <span className="w-px flex-1 bg-slate-200 my-1.5" aria-hidden="true" />
                )}
              </div>
              <div className="pb-1 min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-[#222d32]">
                  {item.title}
                </p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  {item.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Visi, Misi & Struktur Divisi */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white border border-slate-200/90 rounded-xl sm:rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#00a65a] shrink-0" />
            <h3 className="text-sm font-semibold text-[#222d32]">
              Visi &amp; Misi Majlis
            </h3>
          </div>
          <div className="p-4 space-y-3 text-xs text-slate-600 leading-relaxed">
            <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-sm">
              <p className="font-semibold text-[#008d4c] mb-1">Visi</p>
              <p className="text-slate-700">
                Menjadi majlis sholawat dan ta&apos;lim yang istiqomah menumbuhkan kecintaan kepada
                Rasulullah SAW serta membentuk jamaah berakhlak mulia dan peduli sesama.
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#222d32] mb-1.5">Misi Utama</p>
              <ul className="space-y-1.5 list-disc list-inside text-slate-600">
                <li>Menyelenggarakan pembacaan Maulid Simtudduror &amp; kajian kitab secara rutin.</li>
                <li>Membina generasi muda dalam seni hadrah, adab majelis, dan kepengurusan.</li>
                <li>Menggerakkan program santunan yatim serta bantuan sosial kemasyarakatan.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-xl sm:rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-[#0f72c3] shrink-0" />
            <h3 className="text-sm font-semibold text-[#222d32]">
              Divisi Penggerak Majlis
            </h3>
          </div>
          <div className="p-4 space-y-2.5">
            {ORGANIZATION_DIVISIONS.map((div, index) => (
              <div
                key={div}
                className="flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200/70 rounded-sm"
              >
                <span className="w-6 h-6 rounded-full bg-[#0f72c3] text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#222d32] truncate">{div}</p>
                </div>
              </div>
            ))}
            <div className="pt-1 flex items-center gap-2 text-[11px] text-slate-500">
              <BookOpen className="w-3.5 h-3.5 text-[#0f72c3] shrink-0" />
              <span>Periode Kepengurusan Aktif: {profile.period}</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
