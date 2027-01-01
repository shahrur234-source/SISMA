import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Hash,
  Search,
  X,
} from 'lucide-react';

export interface LetterClassificationSubItem {
  code: string;
  label: string;
}

export interface LetterClassificationGroup {
  code: string;
  title: string;
  items: LetterClassificationSubItem[];
}

export const LETTER_CLASSIFICATION_GROUPS: readonly LetterClassificationGroup[] = [
  {
    code: '00',
    title: 'UMUM & KESEKRETARIATAN',
    items: [
      { code: '00.01', label: 'Surat Pemberitahuan / Edaran Umum' },
      { code: '00.02', label: 'Surat Keterangan / Rekomendasi' },
      { code: '00.03', label: 'Surat Permohonan Umum (Bukan Kegiatan)' },
      { code: '00.04', label: 'Berita Acara & Notulensi Rapat' },
      { code: '00.05', label: 'Surat Balasan' },
    ],
  },
  {
    code: '01',
    title: 'ORGANISASI & KEANGGOTAAN',
    items: [
      { code: '01.01', label: 'Pembentukan, Perubahan, & SK Kepengurusan' },
      { code: '01.02', label: 'Pendaftaran & Data Jamaah / Anggota' },
      { code: '01.03', label: 'Surat Tugas / Surat Kuasa / Mandat' },
      { code: '01.04', label: 'Pembinaan, Disiplin, & Surat Peringatan (SP)' },
      { code: '01.05', label: 'Peraturan / AD/ART Majlis' },
    ],
  },
  {
    code: '02',
    title: 'KEUANGAN & DONASI',
    items: [
      { code: '02.01', label: 'Rencana Anggaran & Proposal Dana' },
      { code: '02.02', label: 'Permohonan Donasi / Sponsorship / Infaq' },
      { code: '02.03', label: 'Bukti Penerimaan & Ucapan Terima Kasih Donatur' },
      { code: '02.04', label: 'Laporan Keuangan & Kas Majlis' },
    ],
  },
  {
    code: '03',
    title: 'DAKWAH, SYIAR & KEGIATAN',
    items: [
      { code: '03.01', label: 'Kajian Rutin (Mingguan / Bulanan)' },
      { code: '03.02', label: "Hari Besar Islam (Maulid, Isra Mi'raj, Haul, Ramadhan)" },
      { code: '03.03', label: 'Undangan Habaib / Ustadz / Penceramah' },
      { code: '03.04', label: 'Undangan Tokoh Masyarakat / Majlis Lain / Jamaah' },
      { code: '03.05', label: 'Surat Izin Kegiatan (RT/RW/Desa/Polsek)' },
    ],
  },
  {
    code: '04',
    title: 'SARANA, PRASARANA & HADRAH',
    items: [
      { code: '04.01', label: 'Peminjaman Tempat / Gedung / Halaman' },
      { code: '04.02', label: 'Peminjaman Alat (Sound, Tenda, Panggung, Karpet)' },
      { code: '04.03', label: 'Inventaris & Pengadaan Barang' },
      { code: '04.04', label: 'Jadwal & Undangan Tim Hadrah / Shalawat' },
    ],
  },
  {
    code: '05',
    title: 'HUBUNGAN MASYARAKAT & MEDIA',
    items: [
      { code: '05.01', label: 'Kerja Sama / Nota Kesepahaman (MoU)' },
      { code: '05.02', label: 'Publikasi, Dokumentasi, & Live Streaming' },
      { code: '05.03', label: 'Piagam Penghargaan / Sertifikat' },
    ],
  },
];

export interface ResolvedLetterClassification {
  groupCode: string;
  groupTitle: string;
  code: string;
  label: string;
}

export function findLetterClassificationByCode(
  code?: string | null
): ResolvedLetterClassification | null {
  const clean = (code || '').trim();
  if (!clean) return null;
  for (const group of LETTER_CLASSIFICATION_GROUPS) {
    const matched = group.items.find((item) => item.code === clean);
    if (matched) {
      return {
        groupCode: group.code,
        groupTitle: group.title,
        code: matched.code,
        label: matched.label,
      };
    }
  }
  return null;
}

export function extractLetterCodeFromText(text?: string | null): string {
  const source = (text || '').trim();
  if (!source) return '';
  const matches = source.match(/\b\d{2}\.\d{2}\b/g);
  if (!matches) return '';
  for (const candidate of matches) {
    if (findLetterClassificationByCode(candidate)) {
      return candidate;
    }
  }
  return '';
}

export const LetterClassificationCard: React.FC = () => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const totalSubCodes = useMemo(
    () =>
      LETTER_CLASSIFICATION_GROUPS.reduce((sum, group) => sum + group.items.length, 0),
    []
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return LETTER_CLASSIFICATION_GROUPS;
    return LETTER_CLASSIFICATION_GROUPS.map((group) => {
      const groupMatches =
        group.code.toLowerCase().includes(q) ||
        group.title.toLowerCase().includes(q);
      if (groupMatches) return group;
      const matchedItems = group.items.filter(
        (item) =>
          item.code.toLowerCase().includes(q) ||
          item.label.toLowerCase().includes(q)
      );
      return matchedItems.length > 0 ? { ...group, items: matchedItems } : null;
    }).filter((g): g is LetterClassificationGroup => g !== null);
  }, [searchQuery]);

  const showBody = isExpanded || searchQuery.trim().length > 0;

  return (
    <section className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-sm bg-sky-50 border border-sky-200 text-[#1277c9] flex items-center justify-center shrink-0">
            <Hash className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#222d32]">
                Klasifikasi Kode Surat
              </h3>
              <span className="text-[11px] font-semibold font-mono px-1.5 py-0.5 rounded-sm bg-slate-100 text-slate-600 tabular-nums">
                {LETTER_CLASSIFICATION_GROUPS.length} Kategori · {totalSubCodes} Kode
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Pedoman kode klasifikasi penomoran surat resmi Majlis
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kode atau perihal..."
              aria-label="Cari klasifikasi kode surat"
              className="w-40 sm:w-48 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian kode surat"
                className="px-2 py-1.5 bg-slate-100 text-slate-500 hover:text-slate-700 border-l border-slate-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="px-2 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-3.5 h-3.5" />
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={showBody}
            className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showBody ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Tampilkan</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showBody && (
        <div
          className="p-3.5 sm:p-4 bg-slate-50/50 select-none"
          onCopy={(e) => e.preventDefault()}
          onCut={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {filteredGroups.length === 0 ? (
            <div className="py-6 px-4 text-center bg-white border border-slate-200/80 rounded-sm">
              <p className="text-xs sm:text-sm font-medium text-slate-600">
                Tidak ada klasifikasi kode surat yang sesuai pencarian.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredGroups.map((group) => (
                <div
                  key={group.code}
                  className="bg-white border border-slate-200/90 rounded-sm overflow-hidden flex flex-col"
                >
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200/80 flex items-center gap-2">
                    <span className="px-1.5 py-0.5 text-[11px] font-bold font-mono rounded-sm bg-[#1277c9] text-white shrink-0 tabular-nums">
                      {group.code}
                    </span>
                    <h4 className="text-xs font-bold text-[#222d32] tracking-tight leading-snug">
                      {group.title}
                    </h4>
                  </div>

                  <div className="divide-y divide-slate-100 flex-1">
                    {group.items.map((item) => (
                      <div
                        key={item.code}
                        className="w-full min-h-[40px] text-left px-3 py-2 flex items-start gap-2"
                      >
                        <span className="mt-0.5 px-1.5 py-0.5 text-[11px] font-bold font-mono text-[#0e62a8] bg-sky-50 border border-sky-200/80 rounded-sm shrink-0 tabular-nums">
                          {item.code}
                        </span>
                        <span className="text-xs text-slate-700 leading-snug">
                          {item.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
