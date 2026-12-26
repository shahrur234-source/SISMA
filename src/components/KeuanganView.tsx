import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  FileText,
  PlusCircle,
  QrCode,
  Receipt,
  Trash2,
  User,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  ActivityRecord,
  ArisanExpense,
  ArisanParticipant,
  ArisanState,
  BendaharaUtamaRecord,
  MemberRecord,
  NavSection,
  PaymentSubmission,
} from '../types/sisma';
import {
  ConfirmModal,
  formatIndonesianDate,
  formatRupiah,
  getActiveArisanMonthKey,
  getArisanMonthFilledCount,
  isArisanPeriodInFuture,
  ARISAN_START_MONTH_KEY,
  getArisanParticipantTotalFilledCount,
  Modal,
  toLocalIsoDate,
} from './SharedUI';

interface KeuanganViewProps {
  arisan: ArisanState;
  members: MemberRecord[];
  activities: ActivityRecord[];
  bendaharaUtamaRecords?: BendaharaUtamaRecord[];
  paymentSubmissions: PaymentSubmission[];
  currentUserEmail: string;
  currentUserName?: string;
  canEdit?: boolean;
  onNavigate: (section: NavSection) => void;
  onOpenQris: () => void;
  onAddTransaction?: (item: Omit<ArisanExpense, 'id'>) => void;
  onDeleteTransaction?: (id: string) => void;
  onDeleteBendaharaUtamaRecord?: (id: string) => void;
  onDeletePaymentSubmission?: (id: string) => void;
}

type ViewTab = 'statement' | 'kas_majlis';
type StatementFilter = 'semua' | 'lunas' | 'qris' | 'tagihan';

interface CombinedLedgerEntry {
  id: string;
  source: 'kas_majlis' | 'bendahara_utama' | 'qris_approved';
  sourceLabel: string;
  type: 'income' | 'expense';
  title: string;
  category: string;
  amount: number;
  date: string;
  notes?: string;
}

interface StatementEntry {
  id: string;
  kind: 'credit' | 'qris_pending' | 'qris_rejected' | 'debit';
  category: 'Arisan' | 'QRIS' | 'Tagihan';
  title: string;
  subtitle: string;
  memberName: string;
  date: string;
  amount: number;
  statusLabel: string;
  paymentSubmissionId?: string;
  paymentStatus?: PaymentSubmission['status'];
}

const MONTH_NAMES_ID = [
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
] as const;

const INCOME_CATEGORIES = [
  'Donatur',
  'Infaq / Donasi',
  'Iuran Kas',
  'Sumbangan Acara',
  'Saldo Awal',
  'Lainnya',
];
const EXPENSE_CATEGORIES = [
  'Konsumsi',
  'Perlengkapan',
  'Operasional',
  'Santunan',
  'Hadrah & Sound',
  'Lainnya',
];

function normalizeIdentityText(value?: string): string {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function formatMonthKeyLabel(monthKey: string): string {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey;
  const monthIdx = parseInt(m[2], 10) - 1;
  const monthName = MONTH_NAMES_ID[monthIdx] || m[2];
  return `${monthName} ${m[1]}`;
}

export const KeuanganView: React.FC<KeuanganViewProps> = ({
  arisan,
  members,
  activities,
  bendaharaUtamaRecords = [],
  paymentSubmissions,
  currentUserEmail,
  currentUserName = 'Anggota Majlis',
  canEdit = false,
  onNavigate,
  onOpenQris,
  onAddTransaction,
  onDeleteTransaction,
  onDeleteBendaharaUtamaRecord,
  onDeletePaymentSubmission,
}) => {
  const [activeTab, setActiveTab] = useState<ViewTab>('statement');
  const [statementFilter, setStatementFilter] = useState<StatementFilter>('semua');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('self');

  // Manager-only Majlis cash transaction modal state
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txType, setTxType] = useState<'income' | 'expense'>('income');
  const [txTitle, setTxTitle] = useState('');
  const [txCategory, setTxCategory] = useState(INCOME_CATEGORIES[0]);
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(() => toLocalIsoDate());
  const [txNotes, setTxNotes] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<CombinedLedgerEntry | null>(null);

  useEffect(() => {
    window.__sismaModuleBackPress = () => {
      if (activeTab !== 'statement') {
        setActiveTab('statement');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__sismaModuleBackPress;
    };
  }, [activeTab]);

  const currentMember = useMemo(() => {
    const emailNorm = normalizeIdentityText(currentUserEmail);
    if (emailNorm && emailNorm !== '-' && emailNorm !== 'anggota@hijratulfata.org') {
      const byEmail = members.find(
        (m) => normalizeIdentityText(m.email) === emailNorm
      );
      if (byEmail) return byEmail;
    }
    const nameNorm = normalizeIdentityText(currentUserName);
    if (nameNorm && nameNorm !== 'anggota majlis') {
      const byName = members.find(
        (m) => normalizeIdentityText(m.name) === nameNorm
      );
      if (byName) return byName;
    }
    return null;
  }, [members, currentUserEmail, currentUserName]);

  // For managers/admin: allow switching between "all" or any specific member
  const targetMember = useMemo<MemberRecord | null>(() => {
    if (!canEdit) return currentMember;
    if (selectedMemberId === 'all') return null;
    if (selectedMemberId === 'self') return currentMember;
    return members.find((m) => m.id === selectedMemberId) ?? currentMember;
  }, [canEdit, selectedMemberId, members, currentMember]);

  const isViewingAllMembers = canEdit && selectedMemberId === 'all';
  const activeArisanMonthKey = useMemo(
    () => getActiveArisanMonthKey(arisan.periodLabel),
    [arisan.periodLabel]
  );

  const participantMatchesMember = (p: ArisanParticipant, m: MemberRecord | null): boolean => {
    if (!m) {
      const userNameNorm = normalizeIdentityText(currentUserName);
      return Boolean(userNameNorm && normalizeIdentityText(p.memberName) === userNameNorm);
    }
    if (p.id === `ARS-${m.id}`) return true;
    if (
      p.memberNumber &&
      m.nia &&
      normalizeIdentityText(p.memberNumber) === normalizeIdentityText(m.nia)
    ) {
      return true;
    }
    return normalizeIdentityText(p.memberName) === normalizeIdentityText(m.name);
  };

  const paymentMatchesMember = (
    sub: PaymentSubmission,
    m: MemberRecord | null
  ): boolean => {
    if (!m) {
      const emailNorm = normalizeIdentityText(currentUserEmail);
      const nameNorm = normalizeIdentityText(currentUserName);
      if (
        emailNorm &&
        emailNorm !== '-' &&
        normalizeIdentityText(sub.memberEmail) === emailNorm
      ) {
        return true;
      }
      return Boolean(nameNorm && normalizeIdentityText(sub.memberName) === nameNorm);
    }
    if (sub.memberId && sub.memberId === m.id) return true;
    const mEmail = normalizeIdentityText(m.email);
    if (mEmail && mEmail !== '-' && normalizeIdentityText(sub.memberEmail) === mEmail) {
      return true;
    }
    return normalizeIdentityText(sub.memberName) === normalizeIdentityText(m.name);
  };

  // Build Statement / Mutation Entries
  const statementEntries = useMemo<StatementEntry[]>(() => {
    const entries: StatementEntry[] = [];
    const monthlyUnit = arisan.contributionAmount || 20000;
    const halfUnit = Math.round(monthlyUnit / 2);

    const scopedMembers: MemberRecord[] = isViewingAllMembers
      ? members
      : targetMember
        ? [targetMember]
        : [];

    const scopedParticipants: ArisanParticipant[] = isViewingAllMembers
      ? arisan.participants
      : arisan.participants.filter((p) => participantMatchesMember(p, targetMember));

    const scopedPayments: PaymentSubmission[] = isViewingAllMembers
      ? paymentSubmissions
      : paymentSubmissions.filter((sub) => paymentMatchesMember(sub, targetMember));

    // 1. Arisan Setoran (from monthlyChecks or legacy paid flag)
    for (const p of scopedParticipants) {
      if (p.monthlyChecks && Object.keys(p.monthlyChecks).length > 0) {
        for (const [monthKey, slots] of Object.entries(p.monthlyChecks)) {
          if (monthKey < ARISAN_START_MONTH_KEY) continue;
          if (!Array.isArray(slots)) continue;
          slots.forEach((checkedDate, slotIdx) => {
            if (!checkedDate) return;
            entries.push({
              id: `ars-${p.id}-${monthKey}-${slotIdx}`,
              kind: 'credit',
              category: 'Arisan',
              title: `Setoran Arisan ${formatMonthKeyLabel(monthKey)} · Kotak ${slotIdx + 1}`,
              subtitle: `${p.memberName} · Metode: ${p.paymentMethod || 'Tunai'}`,
              memberName: p.memberName,
              date: checkedDate,
              amount: halfUnit,
              statusLabel: 'Lunas',
            });
          });
        }
      } else if (p.paid && activeArisanMonthKey >= ARISAN_START_MONTH_KEY) {
        entries.push({
          id: `ars-${p.id}-legacy`,
          kind: 'credit',
          category: 'Arisan',
          title: `Setoran Arisan (${arisan.periodLabel})`,
          subtitle: `${p.memberName} · Metode: ${p.paymentMethod || 'Tunai'}`,
          memberName: p.memberName,
          date: p.paidDate || toLocalIsoDate(),
          amount: monthlyUnit,
          statusLabel: 'Lunas',
        });
      }

      // Unpaid active-month arisan tagihan (skip when period month has not arrived yet)
      const activeFilled = getArisanMonthFilledCount(p, activeArisanMonthKey);
      if (activeFilled < 2 && !isArisanPeriodInFuture(arisan.periodLabel)) {
        const remainingArisan = activeFilled === 1 ? halfUnit : monthlyUnit;
        entries.push({
          id: `tagihan-ars-${p.id}-${activeArisanMonthKey}`,
          kind: 'debit',
          category: 'Tagihan',
          title: `Tagihan Arisan ${arisan.periodLabel}`,
          subtitle: `${p.memberName} · Terbayar ${activeFilled}/2 kotak`,
          memberName: p.memberName,
          date: toLocalIsoDate(),
          amount: remainingArisan,
          statusLabel: 'Belum Lunas',
        });
      }
    }

    // 2. Pembayaran QRIS
    for (const sub of scopedPayments) {
      const isoDate = (sub.reviewedAt || sub.submittedAt || '').slice(0, 10);
      entries.push({
        id: `qris-${sub.id}`,
        kind:
          sub.status === 'Disetujui'
            ? 'credit'
            : sub.status === 'Ditolak'
              ? 'qris_rejected'
              : 'qris_pending',
        category: 'QRIS',
        title: `Pembayaran QRIS${sub.note ? ` — ${sub.note}` : ''}`,
        subtitle: `${sub.memberName}${
          typeof sub.remainingArrears === 'number' && sub.status === 'Disetujui'
            ? ` · Sisa tunggakan: ${formatRupiah(sub.remainingArrears)}`
            : ''
        }`,
        memberName: sub.memberName,
        date: isoDate || toLocalIsoDate(),
        amount: sub.amount || 0,
        statusLabel: sub.status,
        paymentSubmissionId: sub.id,
        paymentStatus: sub.status,
      });
    }

    // 3. Tunggakan Iuran Majlis (dari data anggota)
    for (const m of scopedMembers) {
      const arrears = m.arrearsAmount ?? 0;
      if (arrears > 0) {
        entries.push({
          id: `tagihan-iuran-${m.id}`,
          kind: 'debit',
          category: 'Tagihan',
          title: m.arrearsNote?.trim() || 'Tunggakan Iuran Kas Majlis',
          subtitle: `${m.name} (${m.nia}) · Tagihan aktif`,
          memberName: m.name,
          date: m.joinedAt || toLocalIsoDate(),
          amount: arrears,
          statusLabel: 'Belum Lunas',
        });
      }
    }

    return entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [
    arisan,
    members,
    paymentSubmissions,
    targetMember,
    isViewingAllMembers,
    activeArisanMonthKey,
    currentUserEmail,
    currentUserName,
  ]);

  const statementMetrics = useMemo(() => {
    let totalPaid = 0;
    let totalPendingQris = 0;
    let totalTagihan = 0;
    for (const item of statementEntries) {
      if (item.kind === 'credit') totalPaid += item.amount;
      else if (item.kind === 'qris_pending') totalPendingQris += item.amount;
      else if (item.kind === 'debit') totalTagihan += item.amount;
    }
    return {
      totalPaid,
      totalPendingQris,
      totalTagihan,
      countAll: statementEntries.length,
      countLunas: statementEntries.filter((e) => e.kind === 'credit').length,
      countQris: statementEntries.filter((e) => e.category === 'QRIS').length,
      countTagihan: statementEntries.filter((e) => e.kind === 'debit').length,
    };
  }, [statementEntries]);

  const filteredStatement = useMemo(() => {
    if (statementFilter === 'lunas') {
      return statementEntries.filter((e) => e.kind === 'credit');
    }
    if (statementFilter === 'qris') {
      return statementEntries.filter((e) => e.category === 'QRIS');
    }
    if (statementFilter === 'tagihan') {
      return statementEntries.filter((e) => e.kind === 'debit');
    }
    return statementEntries;
  }, [statementEntries, statementFilter]);

  const handleDownloadStatementCsv = () => {
    const headers = ['Tanggal', 'Nama Anggota', 'Kategori', 'Keterangan', 'Status', 'Nominal (Rp)'];
    const escapeCell = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredStatement.map((e) => [
      e.date ? formatIndonesianDate(e.date) : '-',
      e.memberName,
      e.category,
      e.title,
      e.statusLabel,
      String(e.amount),
    ]);
    const csv =
      '\uFEFF' +
      [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join(
        '\r\n'
      );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const suffix = isViewingAllMembers
      ? 'semua_anggota'
      : (targetMember?.name || currentUserName).replace(/\s+/g, '_').toLowerCase();
    link.href = url;
    link.download = `statement_mutasi_${suffix}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Manager-only Majlis Cashflow data (unified with Bendahara Utama so every rupiah in Beranda is visible)
  const transactions = useMemo(() => arisan.expenses || [], [arisan.expenses]);
  const combinedTransactions = useMemo<CombinedLedgerEntry[]>(() => {
    const kasEntries: CombinedLedgerEntry[] = transactions.map((tx) => ({
      id: tx.id,
      source: 'kas_majlis',
      sourceLabel: 'Kas Majlis',
      type: tx.type === 'income' ? 'income' : 'expense',
      title: tx.title,
      category: tx.category || (tx.type === 'income' ? 'Pemasukan Kas' : 'Pengeluaran Kas'),
      amount: tx.amount || 0,
      date: tx.date,
      notes: tx.notes,
    }));
    const bendaharaEntries: CombinedLedgerEntry[] = bendaharaUtamaRecords.map((rec) => ({
      id: rec.id,
      source: 'bendahara_utama',
      sourceLabel: 'Bendahara Utama',
      type: rec.type === 'Pemasukan' ? 'income' : 'expense',
      title: rec.title,
      category: rec.category || rec.type,
      amount: rec.amount || 0,
      date: rec.date,
      notes: rec.notes || rec.sourceOrRecipient,
    }));
    const approvedQrisEntries: CombinedLedgerEntry[] = paymentSubmissions
      .filter((sub) => sub.status === 'Disetujui')
      .map((sub) => ({
        id: sub.id,
        source: 'qris_approved',
        sourceLabel: 'QRIS Disetujui',
        type: 'income',
        title: `QRIS: ${sub.memberName}`,
        category: 'Pembayaran QRIS',
        amount: sub.amount || 0,
        date: (sub.reviewedAt || sub.submittedAt || '').slice(0, 10) || toLocalIsoDate(),
        notes: sub.note || (sub.reviewedBy ? `Disetujui oleh ${sub.reviewedBy}` : undefined),
      }));
    return [...kasEntries, ...bendaharaEntries, ...approvedQrisEntries].sort((a, b) => {
      const ta = Date.parse(a.date);
      const tb = Date.parse(b.date);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
  }, [transactions, bendaharaUtamaRecords, paymentSubmissions]);

  const majlisSummary = useMemo(() => {
    const unit = arisan.contributionAmount || 20000;
    let arisanIncome = 0;
    for (const p of arisan.participants) {
      const filled = getArisanParticipantTotalFilledCount(p);
      arisanIncome += Math.round((filled * unit) / 2);
    }
    const approvedQrisTotal = paymentSubmissions
      .filter((s) => s.status === 'Disetujui')
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const pendingQrisCount = paymentSubmissions.filter((s) => s.status === 'Menunggu').length;
    const manualIncome = transactions
      .filter((e) => e.type === 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const arisanExpense = transactions
      .filter((e) => e.type !== 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const bendaharaUtamaIncome = bendaharaUtamaRecords
      .filter((r) => r.type === 'Pemasukan')
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    const bendaharaUtamaExpense = bendaharaUtamaRecords
      .filter((r) => r.type !== 'Pemasukan')
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    const totalActivityBudget = activities.reduce((sum, a) => sum + (a.budget || 0), 0);
    const totalIncome = arisanIncome + approvedQrisTotal + manualIncome + bendaharaUtamaIncome;
    const totalExpense = arisanExpense + bendaharaUtamaExpense;
    const netBalance = totalIncome - totalExpense;
    return {
      arisanIncome,
      arisanExpense,
      approvedQrisTotal,
      pendingQrisCount,
      manualIncome,
      bendaharaUtamaIncome,
      bendaharaUtamaExpense,
      totalIncome,
      totalExpense,
      totalActivityBudget,
      netBalance,
    };
  }, [arisan, activities, bendaharaUtamaRecords, paymentSubmissions, transactions, activeArisanMonthKey]);

  const openTransactionModal = (initialType: 'income' | 'expense' = 'income') => {
    setTxType(initialType);
    setTxCategory(initialType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    setTxTitle('');
    setTxAmount('');
    setTxDate(toLocalIsoDate());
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
      date: txDate || toLocalIsoDate(),
      picName: currentUserName,
      notes: txNotes.trim() || undefined,
    });
    setTxModalOpen(false);
    setActiveTab('kas_majlis');
  };

  const categories = txType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const statementOwnerLabel = isViewingAllMembers
    ? `Semua Anggota (${members.length})`
    : targetMember
      ? `${targetMember.name} · ${targetMember.nia}`
      : currentUserName;

  return (
    <div className="space-y-4 pb-6">
      {/* Manager Tab Switcher (Only visible for Pengurus & Administrator) */}
      {canEdit && (
        <div className="bg-white border border-slate-200/90 rounded-xl p-1 grid grid-cols-2 gap-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab('statement')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'statement'
                ? 'bg-[#1277c9] text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Statement Anggota</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('kas_majlis')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'kas_majlis'
                ? 'bg-[#1277c9] text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Arus Kas Majlis</span>
          </button>
        </div>
      )}

      {activeTab === 'statement' && (
        <>
          {/* Statement Hero Summary Card */}
          <section className="rounded-2xl bg-gradient-to-br from-[#1277c9] to-[#083b6e] text-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-100">
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>Mutasi &amp; Laporan Statement Anggota</span>
                </div>
                <h2 className="mt-1 text-lg sm:text-xl font-bold text-white truncate">
                  {statementOwnerLabel}
                </h2>
                {targetMember && !isViewingAllMembers && (
                  <p className="text-[11px] text-sky-100/90 mt-0.5 truncate">
                    {targetMember.division} · {targetMember.position}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenQris}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#0e62a8] hover:bg-sky-50 rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>Bayar QRIS</span>
                </button>
                {filteredStatement.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadStatementCsv}
                    title="Unduh Laporan Statement (CSV)"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Unduh</span>
                  </button>
                )}
              </div>
            </div>

            {/* Manager Member Selector */}
            {canEdit && (
              <div className="bg-white/10 border border-white/15 rounded-xl p-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
                <label
                  htmlFor="statement-member-select"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sky-100 shrink-0"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Filter Anggota:</span>
                </label>
                <select
                  id="statement-member-select"
                  value={selectedMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  className="w-full sm:flex-1 px-2.5 py-1.5 text-xs font-semibold text-[#1b2b36] bg-white rounded-lg focus:outline-none cursor-pointer"
                >
                  {currentMember && (
                    <option value="self">
                      Akun Saya ({currentMember.name})
                    </option>
                  )}
                  <option value="all">Semua Anggota Majlis ({members.length})</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} — {m.nia}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="pt-3 border-t border-white/15 grid grid-cols-3 gap-2.5">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] text-emerald-200">
                  <ArrowDownLeft className="w-3 h-3 shrink-0" />
                  <span className="truncate">Total Terbayar</span>
                </p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums truncate">
                  {formatRupiah(statementMetrics.totalPaid)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] text-amber-200">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="truncate">QRIS Proses</span>
                </p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums truncate">
                  {formatRupiah(statementMetrics.totalPendingQris)}
                </p>
              </div>
              <div className="min-w-0 text-right">
                <p className="inline-flex items-center justify-end gap-1 text-[10px] sm:text-[11px] text-rose-200 w-full">
                  <Receipt className="w-3 h-3 shrink-0" />
                  <span className="truncate">Tunggakan</span>
                </p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums truncate">
                  {formatRupiah(statementMetrics.totalTagihan)}
                </p>
              </div>
            </div>
          </section>

          {/* Statement Entries Card */}
          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#1b2b36]">
                  Riwayat Mutasi Statement
                </h3>
                <p className="text-[11px] text-slate-500">
                  Catatan setoran iuran, pembayaran QRIS, dan tagihan anggota
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(NavSection.ARISAN)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#1277c9] bg-sky-50 hover:bg-sky-100 border border-sky-200 cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5" />
                <span>Cek Arisan</span>
              </button>
            </div>

            {/* Filter Chips */}
            <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setStatementFilter('semua')}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  statementFilter === 'semua'
                    ? 'bg-[#1277c9] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Semua ({statementMetrics.countAll})
              </button>
              <button
                type="button"
                onClick={() => setStatementFilter('lunas')}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  statementFilter === 'lunas'
                    ? 'bg-[#00a65a] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Lunas ({statementMetrics.countLunas})
              </button>
              <button
                type="button"
                onClick={() => setStatementFilter('qris')}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  statementFilter === 'qris'
                    ? 'bg-[#0e62a8] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                QRIS ({statementMetrics.countQris})
              </button>
              <button
                type="button"
                onClick={() => setStatementFilter('tagihan')}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  statementFilter === 'tagihan'
                    ? 'bg-[#dd4b39] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Tagihan ({statementMetrics.countTagihan})
              </button>
            </div>

            {filteredStatement.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-2">
                <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  Belum ada mutasi statement pada filter ini
                </p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {!targetMember && !isViewingAllMembers
                    ? 'Masuk menggunakan akun anggota terdaftar untuk melihat riwayat setoran dan mutasi pribadi Anda.'
                    : 'Riwayat setoran arisan, pembayaran QRIS, dan tagihan anggota akan tercatat otomatis di sini.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredStatement.map((item) => {
                  const isCredit = item.kind === 'credit';
                  const isDebit = item.kind === 'debit';
                  const isPending = item.kind === 'qris_pending';
                  return (
                    <div
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            isCredit
                              ? 'bg-emerald-50 text-[#008d4c]'
                              : isDebit
                                ? 'bg-red-50 text-[#dd4b39]'
                                : isPending
                                  ? 'bg-amber-50 text-amber-600'
                                  : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {isCredit ? (
                            <ArrowDownLeft className="w-4 h-4" />
                          ) : isDebit ? (
                            <ArrowUpRight className="w-4 h-4" />
                          ) : isPending ? (
                            <Clock className="w-4 h-4" />
                          ) : (
                            <XCircle className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-[#1b2b36] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {item.date ? formatIndonesianDate(item.date) : '-'} · {item.subtitle}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <p
                            className={`text-xs sm:text-sm font-bold font-mono tabular-nums ${
                              isCredit
                                ? 'text-[#008d4c]'
                                : isDebit
                                  ? 'text-[#dd4b39]'
                                  : isPending
                                    ? 'text-amber-700'
                                    : 'text-slate-500'
                            }`}
                          >
                            {isCredit ? '+' : isDebit ? '-' : ''}
                            {formatRupiah(item.amount)}
                          </p>
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-semibold mt-0.5 ${
                              isCredit
                                ? 'text-[#008d4c]'
                                : isDebit
                                  ? 'text-[#dd4b39]'
                                  : isPending
                                    ? 'text-amber-700'
                                    : 'text-slate-500'
                            }`}
                          >
                            {isCredit && <CheckCircle2 className="w-3 h-3" />}
                            <span>{item.statusLabel}</span>
                          </span>
                        </div>
                        {canEdit &&
                          onDeletePaymentSubmission &&
                          item.category === 'QRIS' &&
                          item.paymentSubmissionId && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  id: item.paymentSubmissionId!,
                                  source: 'qris_approved',
                                  sourceLabel:
                                    item.paymentStatus === 'Disetujui'
                                      ? 'QRIS Disetujui'
                                      : `QRIS (${item.statusLabel})`,
                                  type: 'income',
                                  title: `${item.memberName} — ${item.title}`,
                                  category: 'Pembayaran QRIS',
                                  amount: item.amount,
                                  date: item.date,
                                })
                              }
                              title="Hapus pembayaran QRIS ini"
                              aria-label={`Hapus ${item.title}`}
                              className="p-1.5 rounded-md text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Manager-Only Majlis Cashflow Tab */}
      {canEdit && activeTab === 'kas_majlis' && (
        <>
          <section className="rounded-2xl bg-gradient-to-br from-[#1277c9] to-[#083b6e] text-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-white/85">
                  <Wallet className="w-4 h-4 shrink-0" />
                  <span>Saldo Kas &amp; Arisan Majlis</span>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight">
                  {formatRupiah(majlisSummary.netBalance)}
                </p>
              </div>

              {onAddTransaction && (
                <button
                  type="button"
                  onClick={() => openTransactionModal('income')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#0e62a8] hover:bg-sky-50 rounded-lg shadow-xs transition-colors shrink-0 cursor-pointer"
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
                  {formatRupiah(majlisSummary.totalIncome)}
                </p>
              </div>
              <div>
                <p className="inline-flex items-center gap-1 text-[11px] text-amber-200">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Pengeluaran Kas</span>
                </p>
                <p className="mt-0.5 text-sm font-bold font-mono tabular-nums">
                  {formatRupiah(majlisSummary.totalExpense)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="inline-flex items-center gap-1 text-[11px] text-sky-200">
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QRIS Menunggu</span>
                </p>
                <p className="mt-0.5 text-sm font-bold font-mono tabular-nums">
                  {majlisSummary.pendingQrisCount} Pengajuan
                </p>
              </div>
            </div>
          </section>

          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden divide-y divide-slate-100">
            <div className="px-4 py-3 bg-sky-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600">
                Pemasukan Arisan:{' '}
                <strong className="text-[#008d4c] font-mono tabular-nums">
                  {formatRupiah(majlisSummary.arisanIncome)}
                </strong>
              </span>
              <span className="text-slate-600">
                Donatur/Lain:{' '}
                <strong className="text-[#008d4c] font-mono tabular-nums">
                  {formatRupiah(majlisSummary.manualIncome)}
                </strong>
              </span>
              <span className="text-slate-600">
                QRIS Disetujui:{' '}
                <strong className="text-[#1277c9] font-mono tabular-nums">
                  {formatRupiah(majlisSummary.approvedQrisTotal)}
                </strong>
              </span>
              <span className="text-slate-600">
                Keluar Kas:{' '}
                <strong className="text-[#dd4b39] font-mono tabular-nums">
                  {formatRupiah(majlisSummary.arisanExpense)}
                </strong>
              </span>
              <span className="text-slate-600">
                Keluar Bendahara Utama:{' '}
                <strong className="text-[#dd4b39] font-mono tabular-nums">
                  {formatRupiah(majlisSummary.bendaharaUtamaExpense)}
                </strong>
              </span>
            </div>

            {combinedTransactions.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium text-slate-600">
                  Belum ada catatan pemasukan atau pengeluaran kas.
                </p>
              </div>
            ) : (
              combinedTransactions.map((tx) => {
                const isIncome = tx.type === 'income';
                const canDeleteItem =
                  tx.source === 'kas_majlis'
                    ? Boolean(onDeleteTransaction)
                    : tx.source === 'qris_approved'
                      ? Boolean(onDeletePaymentSubmission)
                      : Boolean(onDeleteBendaharaUtamaRecord);
                return (
                  <div
                    key={`${tx.source}-${tx.id}`}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded-sm ${
                            isIncome
                              ? 'bg-emerald-50 text-[#008d4c]'
                              : 'bg-red-50 text-[#dd4b39]'
                          }`}
                        >
                          {isIncome ? 'Masuk' : 'Keluar'}
                        </span>
                        <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded-sm bg-slate-100 text-slate-600">
                          {tx.sourceLabel}
                        </span>
                        <p className="text-sm font-medium text-[#222d32] truncate">{tx.title}</p>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {tx.category} · {formatIndonesianDate(tx.date)}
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
                      {canDeleteItem && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(tx)}
                          title={`Hapus catatan ${tx.sourceLabel}`}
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
          </section>
        </>
      )}

      {/* Modal Input Pemasukan / Pengeluaran (Manager Only) */}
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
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
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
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
          if (!deleteTarget) return;
          if (deleteTarget.source === 'bendahara_utama') {
            onDeleteBendaharaUtamaRecord?.(deleteTarget.id);
          } else if (deleteTarget.source === 'qris_approved') {
            onDeletePaymentSubmission?.(deleteTarget.id);
          } else {
            onDeleteTransaction?.(deleteTarget.id);
          }
        }}
        title={
          deleteTarget?.source === 'bendahara_utama'
            ? 'Hapus Catatan Bendahara Utama'
            : deleteTarget?.source === 'qris_approved'
              ? 'Hapus Pembayaran QRIS'
              : 'Hapus Catatan Kas'
        }
        message={
          deleteTarget?.source === 'qris_approved'
            ? `Hapus data "${deleteTarget.title}" sebesar ${formatRupiah(
                deleteTarget.amount
              )}? Nominal pemasukan kas dan tunggakan terkait akan otomatis disesuaikan.`
            : `Hapus catatan "${deleteTarget?.title}" sebesar ${formatRupiah(
                deleteTarget?.amount ?? 0
              )}?`
        }
      />
    </div>
  );
};
