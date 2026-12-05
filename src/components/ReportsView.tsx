import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  ActivityRecord,
  AdminProfile,
  AssetRecord,
  MemberRecord,
  VisitorRecord,
} from '../types/sisma';
import {
  ActivityStatusText,
  AssetConditionText,
  formatIndonesianDate,
  formatRupiah,
  MemberStatusText,
} from './SharedUI';

type ReportType = 'kegiatan' | 'anggota' | 'aset' | 'tamu';

interface ReportsViewProps {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  assets: AssetRecord[];
  visitors: VisitorRecord[];
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  profile,
  activities,
  members,
  assets,
  visitors,
}) => {
  const [reportType, setReportType] = useState<ReportType>('kegiatan');

  const totalBudget = useMemo(
    () => activities.reduce((sum, item) => sum + (item.budget || 0), 0),
    [activities]
  );

  const handleDownloadCsv = () => {
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];
    let filename = 'laporan_sisma.csv';

    if (reportType === 'kegiatan') {
      headers = ['ID', 'Nama Kegiatan', 'Penanggung Jawab', 'Divisi', 'Jenis', 'Tanggal', 'Anggaran', 'Status'];
      rows = activities.map((a) => [
        a.id,
        a.title,
        a.memberName,
        a.division,
        a.type,
        formatIndonesianDate(a.date),
        a.budget,
        a.status,
      ]);
      filename = 'sisma_laporan_kegiatan.csv';
    } else if (reportType === 'anggota') {
      headers = ['NIA', 'Nama Lengkap', 'Jabatan', 'Divisi', 'Telepon', 'Email', 'Tanggal Gabung', 'Status'];
      rows = members.map((m) => [
        m.nia,
        m.name,
        m.position,
        m.division,
        m.phone,
        m.email,
        formatIndonesianDate(m.joinedAt),
        m.status,
      ]);
      filename = 'sisma_laporan_anggota.csv';
    } else if (reportType === 'aset') {
      headers = ['Kode', 'Nama Aset', 'Kategori', 'Divisi', 'Jumlah', 'Penanggung Jawab', 'Kondisi'];
      rows = assets.map((a) => [
        a.code,
        a.name,
        a.category,
        a.division,
        a.quantity,
        a.picName,
        a.condition,
      ]);
      filename = 'sisma_laporan_aset.csv';
    } else {
      headers = ['ID', 'Nama Tamu', 'Asal Instansi', 'Keperluan', 'Menemui', 'Tanggal', 'Jam', 'Kategori'];
      rows = visitors.map((v) => [
        v.id,
        v.visitorName,
        v.origin,
        v.purpose,
        v.hostName,
        formatIndonesianDate(v.visitDate),
        v.checkInTime,
        v.category,
      ]);
      filename = 'sisma_laporan_tamu.csv';
    }

    const csvContent =
      [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join(
        '\n'
      );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const reportTitles: Record<ReportType, string> = {
    kegiatan: 'Laporan Kegiatan & Anggaran Organisasi',
    anggota: 'Laporan Direktori Anggota & Pengurus',
    aset: 'Laporan Inventaris, Fasilitas & Arsip',
    tamu: 'Laporan Buku Tamu & Daftar Hadir',
  };

  return (
    <div className="space-y-4">
      <div className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
          {(
            [
              { id: 'kegiatan', label: 'Kegiatan & Anggaran' },
              { id: 'anggota', label: 'Data Anggota' },
              { id: 'aset', label: 'Divisi & Aset' },
              { id: 'tamu', label: 'Tamu & Kehadiran' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReportType(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                reportType === tab.id
                  ? 'bg-white text-[#222d32] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Unduh CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Laporan</span>
          </button>
        </div>
      </div>

      {/* Printable Report Sheet */}
      <section className="print-container bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-6">
        <header className="pb-4 border-b-2 border-[#222d32] flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              {profile.organizationName} · Periode {profile.period}
            </p>
            <h2 className="text-xl font-bold text-[#222d32] mt-1">
              {reportTitles[reportType]}
            </h2>
          </div>
          <div className="text-xs text-slate-500 sm:text-right">
            <p>Admin: {profile.name}</p>
            <p className="font-mono tabular-nums">
              Dicetak: {formatIndonesianDate(new Date().toISOString().slice(0, 10))}
            </p>
          </div>
        </header>

        <div className="mt-5 overflow-x-auto">
          {reportType === 'kegiatan' && (
            <>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 text-xs font-semibold text-[#222d32]">
                    <th className="py-2 pr-3">ID</th>
                    <th className="py-2 px-3">Kegiatan</th>
                    <th className="py-2 px-3">Penanggung Jawab</th>
                    <th className="py-2 px-3">Divisi</th>
                    <th className="py-2 px-3">Tanggal</th>
                    <th className="py-2 px-3 text-right">Anggaran</th>
                    <th className="py-2 pl-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activities.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-mono tabular-nums">{a.id}</td>
                      <td className="py-2 px-3 font-medium text-slate-800">{a.title}</td>
                      <td className="py-2 px-3 text-slate-700">{a.memberName}</td>
                      <td className="py-2 px-3 text-slate-600">{a.division}</td>
                      <td className="py-2 px-3 font-mono tabular-nums">
                        {formatIndonesianDate(a.date)}
                      </td>
                      <td className="py-2 px-3 font-mono text-right tabular-nums">
                        {formatRupiah(a.budget)}
                      </td>
                      <td className="py-2 pl-3">
                        <ActivityStatusText status={a.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-semibold text-xs text-[#222d32]">
                    <td colSpan={5} className="py-2.5 pr-3 text-right">
                      Total Anggaran Kegiatan ({activities.length} agenda)
                    </td>
                    <td className="py-2.5 px-3 font-mono text-right tabular-nums">
                      {formatRupiah(totalBudget)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </>
          )}

          {reportType === 'anggota' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-300 text-xs font-semibold text-[#222d32]">
                  <th className="py-2 pr-3">NIA</th>
                  <th className="py-2 px-3">Nama Lengkap</th>
                  <th className="py-2 px-3">Jabatan</th>
                  <th className="py-2 px-3">Divisi</th>
                  <th className="py-2 px-3">Kontak</th>
                  <th className="py-2 px-3">Tgl Gabung</th>
                  <th className="py-2 pl-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3 font-mono tabular-nums">{m.nia}</td>
                    <td className="py-2 px-3 font-medium text-slate-800">{m.name}</td>
                    <td className="py-2 px-3 text-slate-700">{m.position}</td>
                    <td className="py-2 px-3 text-slate-600">{m.division}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">{m.phone}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">
                      {formatIndonesianDate(m.joinedAt)}
                    </td>
                    <td className="py-2 pl-3">
                      <MemberStatusText status={m.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportType === 'aset' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-300 text-xs font-semibold text-[#222d32]">
                  <th className="py-2 pr-3">Kode</th>
                  <th className="py-2 px-3">Nama Aset / Arsip</th>
                  <th className="py-2 px-3">Kategori</th>
                  <th className="py-2 px-3">Divisi</th>
                  <th className="py-2 px-3 text-right">Jumlah</th>
                  <th className="py-2 px-3">Penanggung Jawab</th>
                  <th className="py-2 pl-3">Kondisi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {assets.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3 font-mono tabular-nums">{a.code}</td>
                    <td className="py-2 px-3 font-medium text-slate-800">{a.name}</td>
                    <td className="py-2 px-3 text-slate-600">{a.category}</td>
                    <td className="py-2 px-3 text-slate-600">{a.division}</td>
                    <td className="py-2 px-3 font-mono text-right tabular-nums">
                      {a.quantity}
                    </td>
                    <td className="py-2 px-3 text-slate-700">{a.picName}</td>
                    <td className="py-2 pl-3">
                      <AssetConditionText condition={a.condition} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportType === 'tamu' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-300 text-xs font-semibold text-[#222d32]">
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 px-3">Nama Tamu</th>
                  <th className="py-2 px-3">Asal / Instansi</th>
                  <th className="py-2 px-3">Keperluan</th>
                  <th className="py-2 px-3">Menemui</th>
                  <th className="py-2 px-3">Tanggal & Jam</th>
                  <th className="py-2 pl-3">Kategori</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visitors.map((v) => (
                  <tr key={v.id}>
                    <td className="py-2 pr-3 font-mono tabular-nums">{v.id}</td>
                    <td className="py-2 px-3 font-medium text-slate-800">{v.visitorName}</td>
                    <td className="py-2 px-3 text-slate-700">{v.origin}</td>
                    <td className="py-2 px-3 text-slate-700">{v.purpose}</td>
                    <td className="py-2 px-3 text-slate-700">{v.hostName}</td>
                    <td className="py-2 px-3 font-mono tabular-nums">
                      {formatIndonesianDate(v.visitDate)} · {v.checkInTime}
                    </td>
                    <td className="py-2 pl-3 text-slate-600">{v.category}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
