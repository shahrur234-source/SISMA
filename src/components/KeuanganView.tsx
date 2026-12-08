import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Coins,
  PlusCircle,
  QrCode,
  Receipt,
  Trash2,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  ActivityRecord,
  ArisanExpense,
  ArisanState,
  MemberRecord,
  NavSection,
  PaymentSubmission,
} from '../types/sisma';
import { ConfirmModal, formatIndonesianDate, formatRupiah, Modal } from './SharedUI';

interface KeuanganViewProps {
  arisan: ArisanState;
  members: MemberRecord[];
  activities: ActivityRecord[];
  paymentSubmissions: PaymentSubmission[];
  currentUserEmail: string;
  currentUserName?: string;
  canEdit?: boolean;
  onNavigate: (section: NavSection) => void;
  onOpenQris: () => void;
  onAddTransaction?: (item: Omit<ArisanExpense, 'id'>) => void;
  onDeleteTransaction?: (id: string) => void;
}

type FinanceTab = 'ringkasan' | 'tunggakan' | 'qris';

const INCOME_CATEGORIES = ['Donatur', 'Infaq / Donasi', 'Iuran Kas', 'Sumbangan Acara', 'Saldo Awal', 'Lainnya'];
const EXPENSE_CATEGORIES = ['Konsumsi', 'Perlengkapan', 'Operasional', 'Santunan', 'Hadrah & Sound', 'Lainnya'];

export const KeuanganView: React.FC<KeuanganViewProps> = ({
  arisan,
  members,
  activities,
  paymentSubmissions,
  currentUserEmail,
  currentUserName = 'Pengurus',
  canEdit = false,
  onNavigate,
  onOpenQris,
  onAddTransaction,
  onDeleteTransaction,
}) => {
  const [activeTab, setActiveTab] = useState<FinanceTab>('ringkasan');
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txType, setTxType] = useState<'income' | 'expense'>('income');
  const [txTitle, setTxTitle] = useState('');
  const [txCategory, setTxCategory] = useState(INCOME_CATEGORIES[0]);
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txNotes, setTxNotes] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ArisanExpense | null>(null);

  useEffect(() => {
    window.__sismaModuleBackPress = () => {
      if (activeTab !== 'ringkasan') {
        setActiveTab('ringkasan');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__sismaModuleBackPress;
    };
  }, [activeTab]);

  const transactions = useMemo(() => arisan.expenses || [], [arisan.expenses]);

  const summary = useMemo(() => {
    const unit = arisan.contributionAmount || 20000;
    const monthNames = [
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ];
    const now = new Date();
    const mIdx = monthNames.findIndex((m) =>
      new RegExp(`\\b${m}\\b`, 'i').test(arisan.periodLabel)
    );
    const yMatch = arisan.periodLabel.match(/\b(20\d{2})\b/);
    const activeMonthKey = `${yMatch ? yMatch[1] : now.getFullYear()}-${String(
      (mIdx >= 0 ? mIdx : now.getMonth()) + 1
    ).padStart(2, '0')}`;
    let paidArisanCount = 0;
    let arisanIncome = 0;
    for (const p of arisan.participants) {
      const checks = p.monthlyChecks?.[activeMonthKey];
      const filled = checks
        ? checks.filter(Boolean).length
        : !p.monthlyChecks && p.paid
          ? 2
          : 0;
      if (filled === 2) paidArisanCount += 1;
      arisanIncome += Math.round((filled * unit) / 2);
    }

    const approvedQrisTotal = paymentSubmissions
      .filter((s) => s.status === 'Disetujui')
      .reduce((sum, s) => sum + (s.amount || 0), 0);

    const pendingQrisCount = paymentSubmissions.filter((s) => s.status === 'Menunggu').length;

    const manualIncome = transactions
      .filter((e) => e.type === 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const totalExpense = transactions
      .filter((e) => e.type !== 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const totalActivityBudget = activities.reduce((sum, a) => sum + (a.budget || 0), 0);
    const totalIncome = arisanIncome + approvedQrisTotal + manualIncome;
    const netBalance = totalIncome - totalExpense;

    const membersWithArrears = members
      .filter((m) => (m.arrearsAmount ?? 0) > 0)
      .sort((a, b) => (b.arrearsAmount ?? 0) - (a.arrearsAmount ?? 0));
    const totalArrears = membersWithArrears.reduce(
      (sum, m) => sum + Math.max(0, m.arrearsAmount ?? 0),
      0
    );

    return {
      paidArisanCount,
      totalParticipants: arisan.participants.length,
      arisanIncome,
      approvedQrisTotal,
      manualIncome,
      pendingQrisCount,
      totalIncome,
      totalExpense,
      totalActivityBudget,
      netBalance,
      membersWithArrears,
      totalArrears,
    };
  }, [arisan, members, activities, paymentSubmissions, transactions]);

  const visiblePayments = useMemo(() => {
    if (canEdit) return paymentSubmissions;
    const normEmail = currentUserEmail.trim().toLowerCase();
    return paymentSubmissions.filter(
      (s) => s.memberEmail?.trim().toLowerCase() === normEmail
    );
  }, [paymentSubmissions, canEdit, currentUserEmail]);

  const openTransactionModal = (initialType: 'income' | 'expense' = 'income') => {
    setTxType(initialType);
    setTxCategory(initialType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    setTxTitle('');
    setTxAmount('');
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxNotes('');
    setTxModalOpen(true);
  };

  const handleSwitchTxType = (nextType: 'income' | 'expense') => {
    setTxType(nextType);
    setTxCategory(nextType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
  };

  const handleSubmitTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !onAddTransaction) return;
    const parsedAmount = Number(txAmount.replace(/[^0-9]/g, ''));
    if (!txTitle.trim() || !parsedAmount || parsedAmount <= 0) return;

    onAddTransaction({
      type: txType,
      title: txTitle.trim(),
      category: txCategory,
      amount: parsedAmount,
      date: txDate || new Date().toISOString().slice(0, 10),
      picName: currentUserName,
      notes: txNotes.trim() || undefined,
    });
    setTxModalOpen(false);
    setActiveTab('ringkasan');
  };

  const categories = txType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <div className="space-y-4 pb-6">
      {/* Main Saldo Card */}
      <section className="rounded-xl bg-gradient-to-br from-[#0f72c3] to-[#083b6e] text-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-white/85">
              <Wallet className="w-4 h-4 shrink-0" />
              <span>Saldo Kas &amp; Arisan Majlis</span>
            </div>
            <p className="mt-1.5 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight">
              {formatRupiah(summary.netBalance)}
            </p>
          </div>

          {canEdit && onAddTransaction && (
            <button
              type="button"
              onClick={() => openTransactionModal('income')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#0c5da1] hover:bg-sky-50 rounded-sm shadow-xs transition-colors shrink-0 cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Input Pemasukan/Pengeluaran</span>
            </button>
          )}
        </div>

        <div className="mt-4 pt-3.5 border-t border-white/15 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div>
            <p className="inline-flex items-center gap-1 text-[11px] text-emerald-200">
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>Total Pemasukan</span>
            </p>
            <p className="mt-0.5 text-sm font-bold font-mono tabular-nums">
              {formatRupiah(summary.totalIncome)}
            </p>
          </div>
          <div>
            <p className="inline-flex items-center gap-1 text-[11px] text-amber-200">
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Pengeluaran Kas</span>
            </p>
            <p className="mt-0.5 text-sm font-bold font-mono tabular-nums">
              {formatRupiah(summary.totalExpense)}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className="inline-flex items-center gap-1 text-[11px] text-rose-200">
              <Receipt className="w-3.5 h-3.5" />
              <span>Total Tunggakan</span>
            </p>
            <p className="mt-0.5 text-sm font-bold font-mono tabular-nums">
              {formatRupiah(summary.totalArrears)}
            </p>
          </div>
        </div>
      </section>

      {/* Quick Shortcut Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => onNavigate(NavSection.ARISAN)}
          className="bg-white border border-slate-200/90 hover:border-[#0f72c3] rounded-sm p-3 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
        >
          <span className="w-9 h-9 rounded-sm bg-sky-50 text-[#0f72c3] flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#222d32] truncate">Kelola Arisan</p>
            <p className="text-[11px] text-slate-500 truncate">Iuran &amp; pengeluaran</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(NavSection.ANGGOTA)}
          className="bg-white border border-slate-200/90 hover:border-[#0f72c3] rounded-sm p-3 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
        >
          <span className="w-9 h-9 rounded-sm bg-emerald-50 text-[#00a65a] flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#222d32] truncate">Data Anggota</p>
            <p className="text-[11px] text-slate-500 truncate">{members.length} terdaftar</p>
          </div>
        </button>

        {canEdit && (
          <button
            type="button"
            onClick={() => onNavigate(NavSection.PEMBERITAHUAN)}
            className="col-span-2 sm:col-span-1 bg-white border border-slate-200/90 hover:border-[#0f72c3] rounded-sm p-3 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
          >
            <span className="relative w-9 h-9 rounded-sm bg-amber-50 text-[#f39c12] flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
              {summary.pendingQrisCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#dd4b39] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {summary.pendingQrisCount}
                </span>
              )}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#222d32] truncate">Verifikasi QRIS</p>
              <p className="text-[11px] text-slate-500 truncate">
                {summary.pendingQrisCount > 0
                  ? `${summary.pendingQrisCount} menunggu`
                  : 'Semua terverifikasi'}
              </p>
            </div>
          </button>
        )}
      </div>

      {/* Tabs Container */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="flex border-b border-slate-200 bg-slate-50/70 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('ringkasan')}
            className={`flex-1 min-w-[110px] px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'ringkasan'
                ? 'border-[#0f72c3] text-[#0f72c3] bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Arus Kas ({transactions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tunggakan')}
            className={`flex-1 min-w-[110px] px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'tunggakan'
                ? 'border-[#0f72c3] text-[#0f72c3] bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Tunggakan ({summary.membersWithArrears.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('qris')}
            className={`flex-1 min-w-[110px] px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'qris'
                ? 'border-[#0f72c3] text-[#0f72c3] bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Riwayat QRIS ({visiblePayments.length})
          </button>
        </div>

        {activeTab === 'ringkasan' && (
          <div className="divide-y divide-slate-100">
            <div className="px-4 py-3 bg-sky-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600">
                Pemasukan Arisan:{' '}
                <strong className="text-[#008d4c] font-mono tabular-nums">
                  {formatRupiah(summary.arisanIncome)}
                </strong>
              </span>
              <span className="text-slate-600">
                Pemasukan Lain:{' '}
                <strong className="text-[#008d4c] font-mono tabular-nums">
                  {formatRupiah(summary.manualIncome)}
                </strong>
              </span>
              <span className="text-slate-600">
                QRIS Disetujui:{' '}
                <strong className="text-[#0f72c3] font-mono tabular-nums">
                  {formatRupiah(summary.approvedQrisTotal)}
                </strong>
              </span>
              <span className="text-slate-600">
                Anggaran Kegiatan:{' '}
                <strong className="text-slate-800 font-mono tabular-nums">
                  {formatRupiah(summary.totalActivityBudget)}
                </strong>
              </span>
            </div>

            {transactions.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium text-slate-600">
                  Belum ada catatan pemasukan atau pengeluaran kas.
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {canEdit
                    ? 'Tekan "Input Pemasukan/Pengeluaran" di atas untuk menambahkan catatan baru.'
                    : 'Catatan arus kas majlis akan tampil otomatis di sini.'}
                </p>
              </div>
            ) : (
              transactions.map((tx) => {
                const isIncome = tx.type === 'income';
                return (
                  <div
                    key={tx.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded-sm ${
                            isIncome
                              ? 'bg-emerald-50 text-[#008d4c]'
                              : 'bg-red-50 text-[#dd4b39]'
                          }`}
                        >
                          {isIncome ? 'Masuk' : 'Keluar'}
                        </span>
                        <p className="text-sm font-medium text-[#222d32] truncate">{tx.title}</p>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {tx.category || (isIncome ? 'Pemasukan Kas' : 'Pengeluaran Kas')} ·{' '}
                        {formatIndonesianDate(tx.date)}
                        {tx.notes ? ` · ${tx.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-sm font-bold font-mono tabular-nums ${
                          isIncome ? 'text-[#008d4c]' : 'text-[#dd4b39]'
                        }`}
                      >
                        {isIncome ? '+' : '-'}
                        {formatRupiah(tx.amount)}
                      </span>
                      {canEdit && onDeleteTransaction && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(tx)}
                          title="Hapus catatan"
                          aria-label={`Hapus ${tx.title}`}
                          className="p-1.5 rounded-sm text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'tunggakan' && (
          <div className="divide-y divide-slate-100">
            {summary.membersWithArrears.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <CheckCircle2 className="w-7 h-7 text-[#00a65a] mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">Seluruh iuran anggota lunas.</p>
              </div>
            ) : (
              summary.membersWithArrears.map((m) => (
                <div
                  key={m.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#222d32] truncate">{m.name}</p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {m.nia} · {m.arrearsNote || 'Tunggakan iuran kas majlis'}
                    </p>
                  </div>
                  <span className="text-sm font-bold font-mono tabular-nums text-[#dd4b39] shrink-0">
                    {formatRupiah(m.arrearsAmount ?? 0)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'qris' && (
          <div className="divide-y divide-slate-100">
            {visiblePayments.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium text-slate-600">
                  Belum ada riwayat pembayaran QRIS.
                </p>
                <button
                  type="button"
                  onClick={onOpenQris}
                  className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Konfirmasi Pembayaran QRIS</span>
                </button>
              </div>
            ) : (
              visiblePayments.map((sub) => {
                const submittedDate = new Date(sub.submittedAt);
                const dateLabel = Number.isNaN(submittedDate.getTime())
                  ? '-'
                  : submittedDate.toLocaleDateString('id-ID', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    });
                return (
                  <div
                    key={sub.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#222d32] truncate">
                        {sub.memberName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {dateLabel}
                        {sub.note ? ` · ${sub.note}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold font-mono tabular-nums text-[#0f72c3]">
                        {formatRupiah(sub.amount)}
                      </p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium mt-0.5">
                        {sub.status === 'Menunggu' && (
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <Clock className="w-3 h-3" />
                            Menunggu
                          </span>
                        )}
                        {sub.status === 'Disetujui' && (
                          <span className="inline-flex items-center gap-1 text-[#008d4c]">
                            <CheckCircle2 className="w-3 h-3" />
                            Disetujui
                          </span>
                        )}
                        {sub.status === 'Ditolak' && (
                          <span className="inline-flex items-center gap-1 text-[#dd4b39]">
                            <XCircle className="w-3 h-3" />
                            Ditolak
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </section>

      {/* Modal Input Pemasukan / Pengeluaran */}
      <Modal
        isOpen={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        title="Input Pemasukan / Pengeluaran"
      >
        <form onSubmit={handleSubmitTransaction} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-sm">
            <button
              type="button"
              onClick={() => handleSwitchTxType('income')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
                txType === 'income'
                  ? 'bg-[#00a65a] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>Pemasukan</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTxType('expense')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
                txType === 'expense'
                  ? 'bg-[#dd4b39] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Pengeluaran</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Keterangan / Judul Transaksi
            </label>
            <input
              type="text"
              value={txTitle}
              onChange={(e) => setTxTitle(e.target.value)}
              placeholder={
                txType === 'income'
                  ? 'Contoh: Infaq Rutinan Malam Jumat'
                  : 'Contoh: Konsumsi Pembacaan Maulid'
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nominal (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={txAmount}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
                  const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
                  setTxAmount(formatted);
                }}
                placeholder="50.000"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal
              </label>
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Kategori
            </label>
            <select
              value={txCategory}
              onChange={(e) => setTxCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Catatan Tambahan (Opsional)
            </label>
            <input
              type="text"
              value={txNotes}
              onChange={(e) => setTxNotes(e.target.value)}
              placeholder="Contoh: Diterima tunai oleh bendahara"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
            />
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setTxModalOpen(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className={`px-4 py-2 text-xs font-semibold text-white rounded-sm transition-colors cursor-pointer ${
                txType === 'income'
                  ? 'bg-[#00a65a] hover:bg-[#008d4c]'
                  : 'bg-[#dd4b39] hover:bg-[#c63e2d]'
              }`}
            >
              {txType === 'income' ? 'Simpan Pemasukan' : 'Simpan Pengeluaran'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteTransaction?.(deleteTarget.id);
        }}
        title="Hapus Catatan Keuangan"
        message={`Hapus catatan "${deleteTarget?.title}" sebesar ${formatRupiah(
          deleteTarget?.amount ?? 0
        )}?`}
      />
    </div>
  );
};
