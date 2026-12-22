import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Forward,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import {
  ArisanExpense,
  ArisanParticipant,
  ArisanState,
  MemberRecord,
  PaymentSubmission,
} from '../types/sisma';
import {
  ConfirmModal,
  formatIndonesianDate,
  formatRupiah,
  ARISAN_START_MONTH_KEY,
  getArisanParticipantTotalFilledCount,
  Modal,
} from './SharedUI';

interface ArisanViewProps {
  arisan: ArisanState;
  members: MemberRecord[];
  paymentSubmissions?: PaymentSubmission[];
  canEdit?: boolean;
  isManager?: boolean;
  senderName?: string;
  senderEmail?: string;
  adminSessionToken?: string | null;
  onBack?: () => void;
  onAddParticipant: (item: Omit<ArisanParticipant, 'id'>) => void;
  onTogglePaid: (
    id: string,
    method?: 'Tunai' | 'QRIS' | 'Transfer',
    date?: string
  ) => void;
  onToggleMonthlyCheck?: (
    id: string,
    monthKey: string,
    slotIndex: number,
    date?: string,
    isActiveMonth?: boolean
  ) => void;
  onDeleteParticipant: (id: string) => void;
  onAddExpense?: (item: Omit<ArisanExpense, 'id'>) => void;
  onDeleteExpense?: (id: string) => void;
  onDeletePayment?: (submissionId: string) => void;
  onUpdateConfig: (contributionAmount: number, periodLabel: string) => void;
  onStartNextRound: (nextPeriodLabel: string) => void;
  onResetCycle: (newPeriodLabel: string) => void;
}

type ArisanFilter = 'Semua' | 'Lunas' | 'Belum';
type SubTab = 'anggota' | 'riwayat' | 'rekap';
type TransactionFilter = 'semua' | 'masuk' | 'kas' | 'keluar';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const DONOR_CATEGORIES = [
  'Donatur',
  'Infaq / Donasi',
  'Sumbangan Acara',
  'Lainnya',
];

const EXPENSE_CATEGORIES = [
  'Konsumsi',
  'Operasional',
  'Perlengkapan',
  'Dakwah & Ta\'lim',
  'Santunan & Infaq',
  'Lainnya',
];

const INDONESIAN_MONTHS = [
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

const AVAILABLE_YEARS = [2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030];

function parsePeriodLabel(label: string): { month: string; year: number } {
  let foundMonth = 'Desember';
  let foundYear = new Date().getFullYear();

  for (const m of INDONESIAN_MONTHS) {
    if (new RegExp(`\\b${m}\\b`, 'i').test(label)) {
      foundMonth = m;
      break;
    }
  }

  const yearMatch = label.match(/\b(20\d{2})\b/);
  if (yearMatch) {
    foundYear = parseInt(yearMatch[1], 10);
  }

  return { month: foundMonth, year: foundYear };
}

const WEEKDAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return {
      year: parseInt(match[1], 10),
      month: parseInt(match[2], 10) - 1,
      day: parseInt(match[3], 10),
    };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

interface InlineCalendarPickerProps {
  value: string;
  onChange: (isoDate: string) => void;
  onClose?: () => void;
}

const InlineCalendarPicker: React.FC<InlineCalendarPickerProps> = ({
  value,
  onChange,
  onClose,
}) => {
  const parsed = parseIsoDateParts(value);
  const [viewYear, setViewYear] = useState(parsed.year);
  const [viewMonth, setViewMonth] = useState(parsed.month);

  useEffect(() => {
    const p = parseIsoDateParts(value);
    setViewYear(p.year);
    setViewMonth(p.month);
  }, [value]);

  const todayStr = toLocalIsoDate(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayStr = toLocalIsoDate(yesterdayDate);

  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const selectDate = (iso: string) => {
    onChange(iso);
    onClose?.();
  };

  const cells: Array<number | null> = [];
  for (let i = 0; i < firstDayOfWeek; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl p-3 text-[#1b2b36] select-none">
      {/* Month / Year Navigation */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <button
          type="button"
          onClick={handlePrevMonth}
          aria-label="Bulan sebelumnya"
          className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5">
          <select
            value={viewMonth}
            onChange={(e) => setViewMonth(Number(e.target.value))}
            aria-label="Pilih bulan kalender"
            className="text-xs font-bold text-[#1a5b88] bg-sky-50 border border-sky-200 rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
          >
            {INDONESIAN_MONTHS.map((m, idx) => (
              <option key={m} value={idx}>
                {m}
              </option>
            ))}
          </select>
          <select
            value={viewYear}
            onChange={(e) => setViewYear(Number(e.target.value))}
            aria-label="Pilih tahun kalender"
            className="text-xs font-bold text-[#1a5b88] bg-sky-50 border border-sky-200 rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
          >
            {AVAILABLE_YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleNextMonth}
          aria-label="Bulan berikutnya"
          className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Weekday Header */}
      <div className="grid grid-cols-7 gap-1 pt-2.5 pb-1 text-center">
        {WEEKDAY_LABELS.map((day) => (
          <span key={day} className="text-[10px] font-bold text-slate-400 uppercase">
            {day}
          </span>
        ))}
      </div>

      {/* Day Grid */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, idx) => {
          if (day === null) {
            return <span key={`empty-${idx}`} className="h-8" />;
          }
          const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const isSelected = iso === value;
          const isToday = iso === todayStr;

          return (
            <button
              key={iso}
              type="button"
              onClick={() => selectDate(iso)}
              className={`h-8 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center ${
                isSelected
                  ? 'bg-[#1a6497] text-white shadow-xs font-bold'
                  : isToday
                    ? 'bg-sky-50 text-[#1a6497] border border-sky-300 font-bold hover:bg-sky-100'
                    : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>

      {/* Quick Presets Footer */}
      <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => selectDate(todayStr)}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
              value === todayStr
                ? 'bg-[#1a6497] text-white border-[#1a6497]'
                : 'bg-sky-50 text-[#1a6497] border-sky-200 hover:bg-sky-100'
            }`}
          >
            Hari Ini
          </button>
          <button
            type="button"
            onClick={() => selectDate(yesterdayStr)}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
              value === yesterdayStr
                ? 'bg-[#1a6497] text-white border-[#1a6497]'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            Kemarin
          </button>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
          >
            Tutup
          </button>
        )}
      </div>
    </div>
  );
};

export const ArisanView: React.FC<ArisanViewProps> = ({
  arisan,
  members,
  paymentSubmissions = [],
  canEdit = false,
  isManager = false,
  senderName = 'Pengurus SISMA',
  senderEmail = '',
  adminSessionToken = null,
  onBack,
  onAddParticipant,
  onTogglePaid,
  onToggleMonthlyCheck,
  onDeleteParticipant,
  onAddExpense,
  onDeleteExpense,
  onDeletePayment,
  onUpdateConfig,
  onStartNextRound,
  onResetCycle,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('anggota');
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ArisanFilter>('Semua');
  const [txFilter, setTxFilter] = useState<TransactionFilter>('semua');
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [sentReminderIds, setSentReminderIds] = useState<Record<string, boolean>>({});
  const [reminderFeedback, setReminderFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!reminderFeedback) return;
    const timer = window.setTimeout(() => setReminderFeedback(null), 4000);
    return () => window.clearTimeout(timer);
  }, [reminderFeedback]);

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [nextRoundModalOpen, setNextRoundModalOpen] = useState(false);
  const [resetCycleConfirmOpen, setResetCycleConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ArisanParticipant | null>(null);
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState<ArisanExpense | null>(null);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState<PaymentSubmission | null>(null);

  // Payment Date Selector & Confirmation Modal
  const todayIso = () => toLocalIsoDate(new Date());
  const [selectedPaymentDate, setSelectedPaymentDate] = useState<string>(todayIso);
  const [quickCalendarOpen, setQuickCalendarOpen] = useState(false);
  const [modalCalendarOpen, setModalCalendarOpen] = useState(false);
  const [paymentModalTarget, setPaymentModalTarget] = useState<ArisanParticipant | null>(null);
  const [paymentMethodChoice, setPaymentMethodChoice] = useState<'Tunai' | 'QRIS' | 'Transfer'>('Tunai');
  const [paymentDateChoice, setPaymentDateChoice] = useState<string>(todayIso);

  // Forms - Anggota Baru
  const [newName, setNewName] = useState('');
  const [newDivision, setNewDivision] = useState<string>(ORGANIZATION_DIVISIONS[0]);
  const [newRole, setNewRole] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPaid, setNewPaid] = useState(false);

  // Forms - Pemasukan Donatur
  const [donorName, setDonorName] = useState('');
  const [donorCategory, setDonorCategory] = useState<string>(DONOR_CATEGORIES[0]);
  const [donorAmount, setDonorAmount] = useState<number>(50000);
  const [donorDate, setDonorDate] = useState<string>(() =>
    toLocalIsoDate(new Date())
  );
  const [donorPic, setDonorPic] = useState('');
  const [donorNotes, setDonorNotes] = useState('');

  // Forms - Pengeluaran Kas
  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [expenseAmount, setExpenseAmount] = useState<number>(25000);
  const [expenseDate, setExpenseDate] = useState<string>(() =>
    toLocalIsoDate(new Date())
  );
  const [expensePic, setExpensePic] = useState('');
  const [expenseNotes, setExpenseNotes] = useState('');

  // Config
  const [configAmount, setConfigAmount] = useState(
    Math.round((arisan.contributionAmount || 20000) / 2)
  );
  const [configPeriod, setConfigPeriod] = useState(arisan.periodLabel);
  const [nextPeriodInput, setNextPeriodInput] = useState('');

  // Month & Year Dropdown State (non-editors can only switch local preview without mutating shared period)
  const [monthDropdownOpen, setMonthDropdownOpen] = useState(false);
  const [viewPeriodOverride, setViewPeriodOverride] = useState<string | null>(null);
  const displayedPeriodLabel = canEdit ? arisan.periodLabel : viewPeriodOverride || arisan.periodLabel;
  const parsedCurrentPeriod = useMemo(
    () => parsePeriodLabel(displayedPeriodLabel),
    [displayedPeriodLabel]
  );
  const [selectedYear, setSelectedYear] = useState<number>(() => parsedCurrentPeriod.year);

  // Sync selectedYear whenever periodLabel changes
  useEffect(() => {
    if (!monthDropdownOpen) {
      setSelectedYear(parsedCurrentPeriod.year);
    }
  }, [parsedCurrentPeriod.year, monthDropdownOpen]);

  useEffect(() => {
    window.__sismaModuleBackPress = () => {
      if (monthDropdownOpen) {
        setMonthDropdownOpen(false);
        return true;
      }
      if (quickCalendarOpen) {
        setQuickCalendarOpen(false);
        return true;
      }
      if (subTab !== 'anggota') {
        setSubTab('anggota');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__sismaModuleBackPress;
    };
  }, [monthDropdownOpen, quickCalendarOpen, subTab]);

  const handleSelectMonth = (monthName: string) => {
    const newPeriod = `${monthName} ${selectedYear}`;
    if (canEdit) {
      onUpdateConfig(arisan.contributionAmount, newPeriod);
    } else {
      setViewPeriodOverride(newPeriod);
    }
    setMonthDropdownOpen(false);
  };

  const handleYearChange = (newYear: number) => {
    setSelectedYear(newYear);
    // Follow the year change immediately for current selected month
    const currentMonth = parsedCurrentPeriod.month;
    const newPeriod = `${currentMonth} ${newYear}`;
    if (canEdit) {
      onUpdateConfig(arisan.contributionAmount, newPeriod);
    } else {
      setViewPeriodOverride(newPeriod);
    }
  };

  // Expandable monthly 4-box checklist state
  const [expandedParticipantId, setExpandedParticipantId] = useState<string | null>(null);
  const [checklistYear, setChecklistYear] = useState<number>(() => parsedCurrentPeriod.year);

  useEffect(() => {
    setChecklistYear(parsedCurrentPeriod.year);
  }, [parsedCurrentPeriod.year]);

  const activeMonthIndex = useMemo(() => {
    const idx = INDONESIAN_MONTHS.findIndex(
      (m) => m.toLowerCase() === parsedCurrentPeriod.month.toLowerCase()
    );
    return idx >= 0 ? idx : new Date().getMonth();
  }, [parsedCurrentPeriod.month]);

  const makeMonthKey = (year: number, monthIdx: number) =>
    `${year}-${String(monthIdx + 1).padStart(2, '0')}`;

  const activeMonthKey = makeMonthKey(parsedCurrentPeriod.year, activeMonthIndex);

  const getMonthChecks = (p: ArisanParticipant, monthKey: string): (string | null)[] => {
    const raw = p.monthlyChecks?.[monthKey];
    if (raw) {
      return [0, 1].map((i) => (raw[i] ? raw[i] : null));
    }
    if (!p.monthlyChecks && p.paid && monthKey === activeMonthKey && monthKey >= ARISAN_START_MONTH_KEY) {
      const fallback = p.paidDate || '2027-01-01';
      return [fallback, fallback];
    }
    return [null, null];
  };

  const formatShortDayMonth = (iso: string): string => {
    const parts = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!parts) return '';
    return `${parts[3]}/${parts[2]}`;
  };

  const monthlyNominal = arisan.contributionAmount || 20000;
  const halfMonthlyNominal = Math.round(monthlyNominal / 2);

  const totalCount = arisan.participants.length;
  const paidCount = useMemo(
    () =>
      arisan.participants.filter(
        (p) => getMonthChecks(p, activeMonthKey).filter(Boolean).length === 2
      ).length,
    [arisan.participants, activeMonthKey]
  );
  const unpaidCount = totalCount - paidCount;

  const totalCheckedActiveMonth = useMemo(
    () =>
      arisan.participants.reduce(
        (sum, p) => sum + getMonthChecks(p, activeMonthKey).filter(Boolean).length,
        0
      ),
    [arisan.participants, activeMonthKey]
  );
  const totalCheckedAllMonths = useMemo(
    () =>
      arisan.participants.reduce(
        (sum, p) => sum + getArisanParticipantTotalFilledCount(p),
        0
      ),
    [arisan.participants]
  );
  const totalSlotsActiveMonth = totalCount * 2;
  const collectedAmount = Math.round((totalCheckedActiveMonth * monthlyNominal) / 2);
  const totalArisanCollectedAllMonths = Math.round((totalCheckedAllMonths * monthlyNominal) / 2);
  const targetPot = totalCount * monthlyNominal;
  const progressPercent =
    totalSlotsActiveMonth > 0
      ? Math.round((totalCheckedActiveMonth / totalSlotsActiveMonth) * 100)
      : 0;

  const donorIncomes = useMemo(
    () => (arisan.expenses || []).filter((e) => e.type === 'income'),
    [arisan.expenses]
  );
  const totalDonorIncome = useMemo(
    () => donorIncomes.reduce((sum, e) => sum + e.amount, 0),
    [donorIncomes]
  );
  const canViewAllParticipants = isManager || canEdit;

  const normalizeIdentityText = (value?: string) =>
    (value || '').trim().replace(/\s+/g, ' ').toLowerCase();

  const currentMember = useMemo(() => {
    const emailNorm = normalizeIdentityText(senderEmail);
    if (emailNorm && emailNorm !== '-') {
      const byEmail = members.find(
        (m) => normalizeIdentityText(m.email) === emailNorm
      );
      if (byEmail) return byEmail;
    }
    const nameNorm = normalizeIdentityText(senderName);
    if (nameNorm) {
      const byName = members.find(
        (m) => normalizeIdentityText(m.name) === nameNorm
      );
      if (byName) return byName;
    }
    return null;
  }, [members, senderEmail, senderName]);

  const ownParticipants = useMemo(() => {
    const senderNameNorm = normalizeIdentityText(senderName);
    return arisan.participants.filter((p) => {
      if (currentMember) {
        if (p.id === `ARS-${currentMember.id}`) return true;
        if (
          p.memberNumber &&
          currentMember.nia &&
          normalizeIdentityText(p.memberNumber) === normalizeIdentityText(currentMember.nia)
        ) {
          return true;
        }
        if (normalizeIdentityText(p.memberName) === normalizeIdentityText(currentMember.name)) {
          return true;
        }
      }
      return Boolean(senderNameNorm && normalizeIdentityText(p.memberName) === senderNameNorm);
    });
  }, [arisan.participants, currentMember, senderName]);

  const scopedParticipants = useMemo(
    () => (canViewAllParticipants ? arisan.participants : ownParticipants),
    [canViewAllParticipants, arisan.participants, ownParticipants]
  );

  const scopedTotalCount = scopedParticipants.length;
  const scopedPaidCount = useMemo(
    () =>
      scopedParticipants.filter(
        (p) => getMonthChecks(p, activeMonthKey).filter(Boolean).length === 2
      ).length,
    [scopedParticipants, activeMonthKey]
  );
  const scopedUnpaidCount = scopedTotalCount - scopedPaidCount;

  const visibleKasParticipants = useMemo(
    () =>
      scopedParticipants.filter(
        (p) => getMonthChecks(p, activeMonthKey).filter(Boolean).length > 0
      ),
    [scopedParticipants, activeMonthKey]
  );
  const expenses = useMemo(
    () => (arisan.expenses || []).filter((e) => e.type !== 'income'),
    [arisan.expenses]
  );
  const totalExpenses = useMemo(
    () => expenses.reduce((sum, e) => sum + e.amount, 0),
    [expenses]
  );
  const approvedQrisPayments = useMemo(
    () => (paymentSubmissions || []).filter((s) => s.status === 'Disetujui'),
    [paymentSubmissions]
  );
  const visibleApprovedQrisPayments = useMemo(() => {
    if (canViewAllParticipants) return approvedQrisPayments;
    const emailNorm = normalizeIdentityText(senderEmail);
    const senderNameNorm = normalizeIdentityText(senderName);
    const memberNameNorm = normalizeIdentityText(currentMember?.name);
    return approvedQrisPayments.filter((pay) => {
      if (currentMember && pay.memberId && pay.memberId === currentMember.id) return true;
      if (emailNorm && emailNorm !== '-' && normalizeIdentityText(pay.memberEmail) === emailNorm) {
        return true;
      }
      const payNameNorm = normalizeIdentityText(pay.memberName);
      if (memberNameNorm && payNameNorm === memberNameNorm) return true;
      if (senderNameNorm && payNameNorm === senderNameNorm) return true;
      return false;
    });
  }, [approvedQrisPayments, canViewAllParticipants, currentMember, senderEmail, senderName]);
  const approvedQrisTotal = useMemo(
    () => approvedQrisPayments.reduce((sum, s) => sum + (s.amount || 0), 0),
    [approvedQrisPayments]
  );
  const totalKasMasuk = totalArisanCollectedAllMonths + totalDonorIncome + approvedQrisTotal;
  const netBalance = totalKasMasuk - totalExpenses;

  const filteredParticipants = useMemo(() => {
    const q = canViewAllParticipants ? searchQuery.trim().toLowerCase() : '';
    const activeFilter: ArisanFilter = canViewAllParticipants ? 'Semua' : filter;
    return scopedParticipants.filter((p) => {
      const isComplete = getMonthChecks(p, activeMonthKey).filter(Boolean).length === 2;
      if (activeFilter === 'Lunas' && !isComplete) return false;
      if (activeFilter === 'Belum' && isComplete) return false;
      if (!q) return true;
      return (
        p.memberName.toLowerCase().includes(q) ||
        p.division.toLowerCase().includes(q) ||
        (p.role && p.role.toLowerCase().includes(q)) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [scopedParticipants, activeMonthKey, filter, searchQuery, canViewAllParticipants]);

  // 1. BUKA / TUTUP KOLOM CENTANG ANGGOTA (4 KOTAK PER BULAN)
  const handleCardClick = (p: ArisanParticipant) => {
    setExpandedParticipantId((prev) => (prev === p.id ? null : p.id));
  };

  const handleToggleCheckSlot = (
    e: React.MouseEvent,
    participantId: string,
    monthKey: string,
    slotIndex: number
  ) => {
    e.stopPropagation();
    if (!canEdit || !onToggleMonthlyCheck) return;
    onToggleMonthlyCheck(
      participantId,
      monthKey,
      slotIndex,
      selectedPaymentDate,
      monthKey === activeMonthKey
    );
  };

  const handleConfirmPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !paymentModalTarget) return;
    setSelectedPaymentDate(paymentDateChoice);
    onTogglePaid(paymentModalTarget.id, paymentMethodChoice, paymentDateChoice);
    setModalCalendarOpen(false);
    setPaymentModalTarget(null);
  };

  const getOffsetIsoDate = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return toLocalIsoDate(d);
  };

  // 2. INPUT ANGGOTA BARU (Ambil dari Data Anggota)
  const existingNames = useMemo(
    () => new Set(arisan.participants.map((p) => p.memberName.trim().toLowerCase())),
    [arisan.participants]
  );

  const unregisteredMembers = useMemo(
    () => members.filter((m) => !existingNames.has(m.name.trim().toLowerCase())),
    [members, existingNames]
  );

  const [selectedMemberId, setSelectedMemberId] = useState<string>('');

  const handleOpenAdd = () => {
    if (!canEdit) return;
    const suggested = unregisteredMembers[0] || members[0];
    if (suggested) {
      setSelectedMemberId(suggested.id);
      setNewName(suggested.name);
      setNewDivision(suggested.division || ORGANIZATION_DIVISIONS[0]);
      setNewRole(suggested.position || '');
      setNewPhone(suggested.phone || '');
    } else {
      setSelectedMemberId('');
      setNewName('');
      setNewDivision(ORGANIZATION_DIVISIONS[0]);
      setNewRole('');
      setNewPhone('');
    }
    setNewPaid(false);
    setAddModalOpen(true);
  };

  const handleSelectMemberFromDataAnggota = (memberId: string) => {
    setSelectedMemberId(memberId);
    if (!memberId) {
      setNewName('');
      setNewRole('');
      setNewPhone('');
      return;
    }
    const target = members.find((m) => m.id === memberId);
    if (target) {
      setNewName(target.name);
      setNewDivision(target.division || ORGANIZATION_DIVISIONS[0]);
      setNewRole(target.position || '');
      setNewPhone(target.phone || '');
    }
  };

  const handleSyncAllFromDataAnggota = () => {
    if (!canEdit || unregisteredMembers.length === 0) return;
    unregisteredMembers.forEach((m, idx) => {
      const nextNum = arisan.participants.length + idx + 1;
      onAddParticipant({
        memberName: m.name,
        division: m.division || ORGANIZATION_DIVISIONS[0],
        role: m.position || undefined,
        memberNumber: String(nextNum).padStart(2, '0'),
        phone: m.phone || undefined,
        paid: false,
      });
    });
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newName.trim()) return;
    const nextNum = arisan.participants.length + 1;
    onAddParticipant({
      memberName: newName.trim(),
      division: newDivision,
      role: newRole.trim() || undefined,
      memberNumber: String(nextNum).padStart(2, '0'),
      phone: newPhone.trim() || undefined,
      paid: newPaid,
      paymentMethod: newPaid ? 'Tunai' : undefined,
      paidDate: newPaid ? selectedPaymentDate : undefined,
    });
    setAddModalOpen(false);
  };

  // 3. INPUT PENGELUARAN KAS
  const handleOpenExpenseModal = () => {
    if (!canEdit) return;
    setExpenseTitle('');
    setExpenseCategory(EXPENSE_CATEGORIES[0]);
    setExpenseAmount(25000);
    setExpenseDate(toLocalIsoDate(new Date()));
    setExpensePic(members[0]?.name || '');
    setExpenseNotes('');
    setExpenseModalOpen(true);
  };

  const handleExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !expenseTitle.trim() || expenseAmount <= 0) return;
    if (onAddExpense) {
      onAddExpense({
        type: 'expense',
        title: expenseTitle.trim(),
        category: expenseCategory,
        amount: Number(expenseAmount),
        date: expenseDate,
        picName: expensePic.trim() || 'Bendahara',
        notes: expenseNotes.trim() || undefined,
      });
    }
    setExpenseModalOpen(false);
  };

  // 4. INPUT PEMASUKAN DONATUR
  const handleOpenIncomeModal = () => {
    if (!canEdit) return;
    setDonorName('');
    setDonorCategory(DONOR_CATEGORIES[0]);
    setDonorAmount(50000);
    setDonorDate(toLocalIsoDate(new Date()));
    setDonorPic(senderName || members[0]?.name || 'Bendahara');
    setDonorNotes('');
    setIncomeModalOpen(true);
  };

  const handleIncomeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !donorName.trim() || donorAmount <= 0) return;
    if (onAddExpense) {
      onAddExpense({
        type: 'income',
        title: donorName.trim(),
        category: donorCategory,
        amount: Number(donorAmount),
        date: donorDate,
        picName: donorPic.trim() || 'Bendahara',
        notes: donorNotes.trim() || undefined,
      });
    }
    setIncomeModalOpen(false);
    setTxFilter('masuk');
  };

  const handleOpenConfig = () => {
    if (!canEdit) return;
    setConfigAmount(Math.round((arisan.contributionAmount || 20000) / 2));
    setConfigPeriod(arisan.periodLabel);
    setConfigModalOpen(true);
  };

  const handleConfigSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !configPeriod.trim() || configAmount < 0) return;
    onUpdateConfig(configAmount * 2, configPeriod.trim());
    setConfigModalOpen(false);
  };

  const handleOpenNextRound = () => {
    if (!canEdit) return;
    setNextPeriodInput(`Putaran #${arisan.currentRound + 1}`);
    setNextRoundModalOpen(true);
  };

  const handleNextRoundSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !nextPeriodInput.trim()) return;
    onStartNextRound(nextPeriodInput.trim());
    setNextRoundModalOpen(false);
  };

  const handleSendNotificationReminder = async (e: React.MouseEvent, p: ArisanParticipant) => {
    e.stopPropagation();
    if (!canEdit || sendingReminderId === p.id) return;

    const normKey = (value?: string) =>
      (value || '')
        .trim()
        .replace(/[.,\-_'`]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

    const pKey = normKey(p.memberName);
    const pNia = p.memberNumber?.trim().toLowerCase() || '';
    const strippedParticipantMemberId = p.id.startsWith('ARS-') ? p.id.slice(4) : '';

    const matchedMember = members.find(
      (m) =>
        (strippedParticipantMemberId && m.id === strippedParticipantMemberId) ||
        (pNia && m.nia && m.nia.trim().toLowerCase() === pNia) ||
        (pKey && normKey(m.name) === pKey)
    );
    const targetName = matchedMember?.name || p.memberName;
    const targetEmail =
      matchedMember?.email && matchedMember.email.trim() !== '-'
        ? matchedMember.email.trim()
        : '';
    const activeChecked = getMonthChecks(p, activeMonthKey).filter(Boolean).length;
    const unpaidNominal = activeChecked === 1 ? halfMonthlyNominal : monthlyNominal;
    const title = `Pengingat Iuran Kas/Arisan — ${targetName}`;
    const body = `Waduh, kamu memiliki tunggakan arisan sebesar ${formatRupiah(
      unpaidNominal
    )}. Segera lakukan pembayaran yaa!`;

    setSendingReminderId(p.id);
    setReminderFeedback(null);
    try {
      const res = await fetch('/api/push/remind-member', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
        },
        body: JSON.stringify({
          targetMemberId: matchedMember?.id || p.id,
          targetName,
          targetEmail,
          title,
          body,
          url: '/',
          senderName,
          senderEmail,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const json = contentType.includes('application/json')
        ? ((await res.json()) as {
            ok?: boolean;
            error?: string;
            sent?: number;
            matchedDevices?: number;
            reminder?: unknown;
          })
        : null;

      if (!res.ok || !json?.ok) {
        setReminderFeedback({
          type: 'error',
          text: json?.error || `Gagal mengirim pengingat notifikasi ke ${targetName}.`,
        });
        return;
      }

      // Sinkronkan antar-tab browser yang sama & tab aktif secara instan
      if (json.reminder) {
        try {
          window.dispatchEvent(
            new CustomEvent('sisma:member-reminder', { detail: json.reminder })
          );
        } catch {
          // ignore
        }
        if (typeof BroadcastChannel !== 'undefined') {
          try {
            const bc = new BroadcastChannel('sisma_realtime_sync_v1');
            bc.postMessage({ type: 'reminder:created', reminder: json.reminder });
            bc.close();
          } catch {
            // Abaikan jika BroadcastChannel dibatasi
          }
        }
      }

      setSentReminderIds((prev) => ({ ...prev, [p.id]: true }));
      const pushCount = typeof json.sent === 'number' ? json.sent : 0;
      setReminderFeedback({
        type: 'success',
        text:
          pushCount > 0
            ? `Notifikasi pengingat berhasil terkirim ke ${targetName} (${pushCount} perangkat push).`
            : `Notifikasi pengingat berhasil dikirim ke ${targetName}.`,
      });
      window.setTimeout(() => {
        setSentReminderIds((prev) => {
          const next = { ...prev };
          delete next[p.id];
          return next;
        });
      }, 4000);
    } catch {
      setReminderFeedback({
        type: 'error',
        text: 'Tidak dapat terhubung ke server untuk mengirim notifikasi pengingat.',
      });
    } finally {
      setSendingReminderId(null);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'ID',
      'Nama Anggota',
      'Divisi',
      'Jabatan',
      'Nominal Bulanan',
      'Dibayar Bulan Ini',
      'Status Bulan Ini',
      'Metode',
      'Tanggal',
    ];
    const escapeCell = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = scopedParticipants.map((p) => {
      const checks = getMonthChecks(p, activeMonthKey);
      const filledDates = checks.filter((v): v is string => Boolean(v));
      const filledCount = filledDates.length;
      const paidAmount = Math.round((filledCount * monthlyNominal) / 2);
      const statusLabel =
        filledCount === 2
          ? 'Lunas (2/2)'
          : filledCount === 1
            ? 'Sebagian (1/2)'
            : 'Belum Bayar';
      const latestDate =
        filledDates.length > 0
          ? [...filledDates].sort()[filledDates.length - 1]
          : p.paidDate || '';
      return [
        p.id,
        p.memberName,
        p.division,
        p.role || '-',
        monthlyNominal.toString(),
        paidAmount.toString(),
        statusLabel,
        filledCount > 0 ? p.paymentMethod || 'Tunai' : '-',
        latestDate ? formatIndonesianDate(latestDate) : '-',
      ];
    });

    const csvText =
      '\uFEFF' +
      [headers.map(escapeCell).join(','), ...rows.map((e) => e.map(escapeCell).join(','))].join(
        '\r\n'
      );

    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap_iuran_kas_${displayedPeriodLabel.replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#f0f4f8] text-[#1b2b36] flex flex-col">
      {/* ============================================================== */}
      {/* HEADER SECTION (Deep Blue Curved Header with Logo, Period, Card) */}
      {/* ============================================================== */}
      <header className="relative bg-[#0f74c7] bg-gradient-to-b from-[#0f74c7] to-[#0c5da1] text-white pt-safe-arisan xl:pt-4 pb-6 px-4 rounded-b-[36px] shadow-md transition-all">
        <div className="max-w-xl mx-auto space-y-3.5">
          {/* Top Row: Back button, SISMA logo & title, and Month/Period Dropdown */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  title="Kembali ke Beranda SISMA"
                  aria-label="Kembali"
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 -ml-1 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}

              {/* Square Rounded Logo with "SIS" (white) and "ma" (orange) */}
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#1a6497] to-[#0e4b75] border border-white/25 flex flex-col items-center justify-center shadow-xs select-none shrink-0">
                <span className="text-[9px] font-black tracking-wider text-white leading-tight">
                  SIS
                </span>
                <span className="text-[9px] font-black text-[#f97316] leading-none">
                  ma
                </span>
              </div>

              <div className="flex flex-col min-w-0">
                <div className="flex items-center text-base sm:text-lg font-black tracking-tight text-white leading-none">
                  <span>SIS</span>
                  <span className="text-[#f97316]">ma</span>
                </div>
                <span className="text-[10px] sm:text-[11px] text-sky-100/90 font-medium leading-tight mt-0.5 truncate">
                  Sistem Iuran Kas Digital
                </span>
              </div>
            </div>

            {/* Dropdown Button: Period Label with Month (Jan-Des) & Year Selector */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const parsed = parsePeriodLabel(displayedPeriodLabel);
                  setSelectedYear(parsed.year);
                  setMonthDropdownOpen((prev) => !prev);
                }}
                title="Pilih Bulan & Tahun Kas"
                aria-label="Pilih Bulan dan Tahun Kas"
                aria-expanded={monthDropdownOpen}
                className="bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-2xs transition-colors shrink-0 cursor-pointer active:scale-95"
              >
                <span className="truncate max-w-[130px] sm:max-w-[170px]">
                  {displayedPeriodLabel}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 opacity-80 transition-transform duration-200 ${
                    monthDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Month (Januari - Desember) & Year Dropdown Popup */}
              {monthDropdownOpen && (
                <>
                  {/* Backdrop to close on click outside */}
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setMonthDropdownOpen(false)}
                  />

                  <div className="absolute right-0 top-full mt-2 z-50 w-72 sm:w-80 bg-white rounded-2xl shadow-xl border border-slate-200/90 p-3.5 text-[#1b2b36] animate-in fade-in zoom-in-95 duration-150">
                    {/* Year Navigation Header */}
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleYearChange(selectedYear - 1);
                        }}
                        className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
                        title="Tahun Sebelumnya"
                        aria-label="Tahun Sebelumnya"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-slate-500 font-medium">Tahun</span>
                        <select
                          value={selectedYear}
                          onChange={(e) => {
                            const y = Number(e.target.value);
                            handleYearChange(y);
                          }}
                          className="font-bold text-sm text-[#1a5b88] bg-sky-50 border border-sky-200 rounded-lg px-2 py-0.5 focus:outline-none cursor-pointer"
                        >
                          {AVAILABLE_YEARS.map((y) => (
                            <option key={y} value={y}>
                              {y}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleYearChange(selectedYear + 1);
                        }}
                        className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
                        title="Tahun Berikutnya"
                        aria-label="Tahun Berikutnya"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    {/* 12 Months Grid: Januari - Desember */}
                    <div className="grid grid-cols-3 gap-1.5 pt-3">
                      {INDONESIAN_MONTHS.map((m) => {
                        const isCurrentActive =
                          parsedCurrentPeriod.month.toLowerCase() === m.toLowerCase() &&
                          parsedCurrentPeriod.year === selectedYear;

                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => handleSelectMonth(m)}
                            className={`py-2 px-1 text-xs rounded-xl font-semibold transition-all cursor-pointer text-center truncate ${
                              isCurrentActive
                                ? 'bg-[#1a6497] text-white shadow-xs'
                                : 'bg-slate-50 hover:bg-sky-50 text-slate-700 hover:text-[#1a6497] border border-slate-200/60'
                            }`}
                          >
                            {m}
                          </button>
                        );
                      })}
                    </div>

                    {/* Footer: Quick summary & Config trigger */}
                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs gap-2">
                      <span className="text-slate-500 text-[11px]">
                        Iuran: {formatRupiah(halfMonthlyNominal)} / kotak ({formatRupiah(monthlyNominal)} / bln)
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setMonthDropdownOpen(false);
                            handleOpenConfig();
                          }}
                          className="text-[#1a6497] hover:underline font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Atur Nominal</span>
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* White Floating Summary Card inside the Blue Header */}
          <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-lg border border-white/60 space-y-3.5 text-[#1b2b36]">
            {/* Top row of card: Title & Quick Add Participant Button */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500">
                Total Kas Terkumpul ({displayedPeriodLabel})
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  title="Input Anggota Baru"
                  aria-label="Input Anggota Baru"
                  className="w-9 h-9 rounded-xl bg-[#f27429] hover:bg-[#d96018] active:scale-95 text-white flex items-center justify-center shadow-xs transition-all shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Big Amount Row: e.g. Rp 175.000 / Rp 250.000 */}
            <div className="flex items-baseline font-mono tracking-tight">
              <span className="text-2xl sm:text-3xl font-extrabold text-[#1a5b88] tabular-nums">
                {formatRupiah(collectedAmount)}
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-400 font-mono ml-1.5 tabular-nums">
                / {formatRupiah(targetPot)}
              </span>
            </div>

            {/* Dual Color Progress Bar */}
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex shadow-inner">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#1a6497] via-[#2980b9] to-[#f27429] transition-all duration-500"
                style={{ width: `${Math.min(progressPercent, 100)}%` }}
              />
            </div>

            {/* 2 Metric Boxes Side-by-Side: Sudah Lunas & Belum Bayar */}
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              {/* Box 1: Sudah Lunas (Mint Green) */}
              <div className="bg-[#edfbf4] border border-emerald-100/90 rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-[#00a65a]/15 text-[#00a65a] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500 font-medium leading-none">
                    Sudah Lunas
                  </p>
                  <p className="text-xs sm:text-sm font-bold text-[#008d4c] leading-tight mt-1 truncate">
                    {paidCount} Anggota
                  </p>
                </div>
              </div>

              {/* Box 2: Belum Bayar (Peach Orange) */}
              <div className="bg-[#fff8f2] border border-orange-100/90 rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-[#ea580c]/15 text-[#ea580c] flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500 font-medium leading-none">
                    Belum Bayar
                  </p>
                  <p className="text-xs sm:text-sm font-bold text-[#ea580c] leading-tight mt-1 truncate">
                    {unpaidCount} Anggota
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* ============================================================== */}
      {/* BODY CONTENT AREA */}
      {/* ============================================================== */}
      <main className="flex-1 max-w-xl mx-auto w-full px-4 py-4 space-y-3.5 pb-24">
        {/* ============================================================== */}
        {/* TAB 1: ANGGOTA (DAFTAR ANGGOTA & INPUT PEMBAYARAN KAS) */}
        {/* ============================================================== */}
        {subTab === 'anggota' && (
          <>
            {/* Search Bar (Rounded Pill with Magnifier Icon — only for pengurus/admin viewing all members) */}
            {canViewAllParticipants && (
              <div className="bg-white rounded-2xl border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2.5 shadow-2xs focus-within:border-[#1a6497] transition-all">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama anggota atau divisi..."
                  aria-label="Cari nama anggota atau divisi"
                  className="w-full text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="p-1 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Filter Pills: Semua | Lunas | Belum (hanya untuk tampilan anggota) */}
            {!canViewAllParticipants && (
              <div className="flex items-center gap-2 py-0.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setFilter('Semua')}
                  className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-all shrink-0 cursor-pointer ${
                    filter === 'Semua'
                      ? 'bg-[#1a6497] text-white shadow-2xs'
                      : 'bg-white border border-slate-200/90 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Semua ({scopedTotalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('Lunas')}
                  className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-all shrink-0 cursor-pointer ${
                    filter === 'Lunas'
                      ? 'bg-[#1a6497] text-white shadow-2xs'
                      : 'bg-white border border-slate-200/90 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Lunas ({scopedPaidCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('Belum')}
                  className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-all shrink-0 cursor-pointer ${
                    filter === 'Belum'
                      ? 'bg-[#1a6497] text-white shadow-2xs'
                      : 'bg-white border border-slate-200/90 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Belum ({scopedUnpaidCount})
                </button>
              </div>
            )}

            {/* Title Row: "Daftar Anggota" and "+ Anggota" Button (Sejajar) */}
            <div className="flex items-center justify-between gap-2 pt-1 pb-0.5">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-[#1b2b36]">
                  {canViewAllParticipants ? 'Daftar Anggota' : 'Data Iuran Saya'}
                </h3>
                <span className="text-xs text-slate-500 font-medium">
                  ({filteredParticipants.length})
                </span>
              </div>

              {canEdit && (
                <div className="flex items-center gap-1.5">
                  {unregisteredMembers.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSyncAllFromDataAnggota}
                      title={`Ambil semua ${unregisteredMembers.length} anggota dari Menu Data Anggota ke Daftar Arisan`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#1a6497] bg-sky-50 hover:bg-sky-100 border border-sky-200 active:scale-95 transition-all cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Ambil Semua ({unregisteredMembers.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleOpenAdd}
                    title="Tambah Anggota dari Data Anggota"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-[#1a6497] hover:bg-[#15537d] active:scale-95 transition-all shadow-xs cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ Anggota</span>
                  </button>
                </div>
              )}
            </div>

            {/* Payment Date Picker Bar for Arisan Payments */}
            {canEdit && (
              <div className="relative">
                <div className="bg-white rounded-2xl border border-slate-200/80 px-3.5 py-2.5 shadow-2xs flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-100 text-[#1a6497] flex items-center justify-center shrink-0">
                      <CalendarDays className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-500 leading-none">
                        Tanggal Input Pembayaran
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-[#1b2b36] leading-tight mt-1 truncate">
                        {formatIndonesianDate(selectedPaymentDate)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setQuickCalendarOpen((prev) => !prev)}
                    aria-expanded={quickCalendarOpen}
                    aria-label="Pilih tanggal pembayaran arisan"
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border active:scale-95 transition-all cursor-pointer ${
                      quickCalendarOpen
                        ? 'bg-[#1a6497] text-white border-[#1a6497] shadow-xs'
                        : 'text-[#1a6497] bg-sky-50 hover:bg-sky-100 border-sky-200'
                    }`}
                  >
                    <CalendarDays className="w-3.5 h-3.5" />
                    <span>Pilih Tanggal</span>
                  </button>
                </div>

                {quickCalendarOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setQuickCalendarOpen(false)}
                    />
                    <div className="relative z-50 mt-2">
                      <InlineCalendarPicker
                        value={selectedPaymentDate}
                        onChange={(iso) => setSelectedPaymentDate(iso)}
                        onClose={() => setQuickCalendarOpen(false)}
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Instruction Banner */}
            {scopedTotalCount > 0 && (
              <p className="text-[11px] text-slate-500 italic bg-sky-50/70 border border-sky-100 rounded-xl px-3 py-1.5">
                {canEdit
                  ? `Tip: Pilih tanggal di atas, lalu ketuk nama anggota untuk mencentang iuran (${formatRupiah(
                      halfMonthlyNominal
                    )}/kotak, 2 kotak = ${formatRupiah(monthlyNominal)}/bulan).`
                  : canViewAllParticipants
                    ? `Mode Lihat Saja · Hanya Bendahara, Sekretaris, dan Administrator yang dapat mengedit menu Arisan. Ketuk nama anggota untuk melihat daftar centang iuran (${formatRupiah(
                        halfMonthlyNominal
                      )}/kotak).`
                    : `Mode Anggota · Untuk menjaga kerahasiaan, hanya data atas nama Anda sendiri yang ditampilkan. Ketuk kartu nama Anda untuk melihat daftar centang iuran (${formatRupiah(
                        halfMonthlyNominal
                      )}/kotak).`}
              </p>
            )}

            {reminderFeedback && (
              <div
                role="status"
                aria-live="polite"
                className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-2rem)] max-w-md px-4 py-2.5 rounded-2xl shadow-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                  reminderFeedback.type === 'success'
                    ? 'bg-[#0c5da1] text-white border-white/20'
                    : 'bg-[#dd4b39] text-white border-white/20'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Bell className="w-4 h-4 shrink-0" />
                  <span className="truncate">{reminderFeedback.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setReminderFeedback(null)}
                  aria-label="Tutup status pengingat"
                  className="p-1 rounded-full hover:bg-white/15 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* List of Member Cards (Click name to open 2-checkbox-per-month checklist) */}
            <div className="space-y-2.5">
              {filteredParticipants.length === 0 ? (
                <div className="bg-white rounded-2xl p-8 text-center border border-slate-200/80 shadow-2xs space-y-2">
                  <p className="text-sm font-semibold text-slate-700">
                    {canViewAllParticipants
                      ? 'Tidak ada anggota kas yang sesuai'
                      : 'Data iuran Anda tidak ditemukan pada filter ini'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {canViewAllParticipants
                      ? searchQuery
                        ? `Tidak ditemukan anggota dengan kata kunci "${searchQuery}"`
                        : 'Belum ada data anggota pada filter ini.'
                      : scopedTotalCount === 0
                        ? 'Nama Anda belum masuk dalam daftar arisan. Hubungi Bendahara, Sekretaris, atau Administrator.'
                        : 'Tidak ada data iuran Anda pada filter status ini.'}
                  </p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleOpenAdd}
                      className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1a6497] hover:bg-[#15537d] rounded-full transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>+ Anggota Baru</span>
                    </button>
                  )}
                </div>
              ) : (
                filteredParticipants.map((p) => {
                  const initials = getInitials(p.memberName);
                  const isExpanded = expandedParticipantId === p.id;
                  const activeChecks = getMonthChecks(p, activeMonthKey);
                  const activeCheckedCount = activeChecks.filter(Boolean).length;
                  const isCompleteActive = activeCheckedCount === 2;

                  return (
                    <div
                      key={p.id}
                      className={`bg-white rounded-2xl border transition-all overflow-hidden ${
                        isExpanded
                          ? 'border-[#1a6497]/50 shadow-sm'
                          : 'border-slate-200/80 hover:border-sky-200 shadow-2xs'
                      }`}
                    >
                      {/* Clickable Member Name Row (NO nominal, NO Lunas button) */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => handleCardClick(p)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleCardClick(p);
                          }
                        }}
                        aria-expanded={isExpanded}
                        className="p-3.5 sm:p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 transition-colors select-none"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                              isCompleteActive
                                ? 'bg-[#e6f9f0] text-[#008d4c]'
                                : 'bg-[#e6f2fb] text-[#1a6497]'
                            }`}
                          >
                            {initials}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-[#1b2b36] truncate leading-tight">
                              {p.memberName}
                            </p>
                            <p className="text-xs text-slate-500 font-medium mt-0.5 truncate leading-tight">
                              {p.role || p.division} • #{p.memberNumber || p.id.slice(-2)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right">
                            <p
                              className={`text-xs font-mono font-bold tabular-nums leading-tight ${
                                activeCheckedCount === 0
                                  ? 'text-[#ea580c]'
                                  : activeCheckedCount === 1
                                    ? 'text-amber-600'
                                    : 'text-[#008d4c]'
                              }`}
                            >
                              {activeCheckedCount === 0
                                ? formatRupiah(monthlyNominal)
                                : activeCheckedCount === 1
                                  ? `Sisa ${formatRupiah(halfMonthlyNominal)}`
                                  : 'Lunas'}
                            </p>
                            <p className="text-[10px] font-mono font-semibold text-slate-400 tabular-nums leading-tight mt-0.5">
                              {activeCheckedCount}/2
                            </p>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                              isExpanded ? 'rotate-180 text-[#1a6497]' : ''
                            }`}
                          />
                        </div>
                      </div>

                      {/* Expanded Monthly Checklist: 12 Months x 2 Checkboxes */}
                      {isExpanded && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="border-t border-slate-100 bg-slate-50/60 px-3 sm:px-4 py-3 space-y-2.5"
                        >
                          {/* Checklist Year Header & Notification Reminder */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setChecklistYear((y) => y - 1)}
                                aria-label="Tahun sebelumnya"
                                className="w-7 h-7 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-xs font-bold text-[#1a5b88] px-2 font-mono tabular-nums">
                                {checklistYear}
                              </span>
                              <button
                                type="button"
                                onClick={() => setChecklistYear((y) => y + 1)}
                                aria-label="Tahun berikutnya"
                                className="w-7 h-7 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {canEdit && !isCompleteActive && (
                              <button
                                type="button"
                                disabled={sendingReminderId === p.id}
                                onClick={(e) => void handleSendNotificationReminder(e, p)}
                                title={`Kirim pengingat notifikasi ke ${p.memberName}`}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                                  sentReminderIds[p.id]
                                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                    : 'text-[#0f72c3] bg-sky-50 border-sky-200 hover:bg-sky-100'
                                }`}
                              >
                                {sentReminderIds[p.id] ? (
                                  <>
                                    <CheckCircle2 className="w-3 h-3 text-[#00a65a]" />
                                    <span>Terkirim</span>
                                  </>
                                ) : (
                                  <>
                                    <Bell className="w-3 h-3 text-[#0f72c3]" />
                                    <span>
                                      {sendingReminderId === p.id
                                        ? 'Mengirim...'
                                        : 'Ingatkan Notifikasi'}
                                    </span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          {/* Column Headers */}
                          <div className="grid grid-cols-[minmax(96px,1fr)_repeat(2,minmax(64px,80px))] items-center gap-2 px-2.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                            <span>Bulan</span>
                            <span className="text-center leading-tight">
                              Kotak 1
                              <span className="block text-[9px] font-mono font-semibold text-[#1a5b88] normal-case">
                                {formatRupiah(halfMonthlyNominal)}
                              </span>
                            </span>
                            <span className="text-center leading-tight">
                              Kotak 2
                              <span className="block text-[9px] font-mono font-semibold text-[#1a5b88] normal-case">
                                {formatRupiah(halfMonthlyNominal)}
                              </span>
                            </span>
                          </div>

                          {/* 12 Months Rows (2 Checkboxes Each) */}
                          <div className="space-y-1">
                            {INDONESIAN_MONTHS.map((monthName, monthIdx) => {
                              const mKey = makeMonthKey(checklistYear, monthIdx);
                              const rowChecks = getMonthChecks(p, mKey);
                              const isCurrentMonth = mKey === activeMonthKey;
                              const rowFilled = rowChecks.filter(Boolean).length;

                              return (
                                <div
                                  key={mKey}
                                  className={`grid grid-cols-[minmax(96px,1fr)_repeat(2,minmax(64px,80px))] items-center gap-2 px-2.5 py-1.5 rounded-xl border ${
                                    isCurrentMonth
                                      ? 'bg-sky-50/90 border-sky-200'
                                      : 'bg-white border-slate-200/70'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p
                                      className={`text-xs truncate leading-tight ${
                                        isCurrentMonth
                                          ? 'font-bold text-[#1a5b88]'
                                          : 'font-semibold text-slate-700'
                                      }`}
                                    >
                                      {monthName}
                                    </p>
                                    <p
                                      className={`text-[10px] font-mono leading-none mt-0.5 tabular-nums ${
                                        rowFilled === 0
                                          ? isCurrentMonth
                                            ? 'font-bold text-[#ea580c]'
                                            : 'font-semibold text-slate-400'
                                          : rowFilled === 1
                                            ? 'font-semibold text-amber-600'
                                            : 'font-semibold text-[#008d4c]'
                                      }`}
                                    >
                                      {rowFilled === 0
                                        ? formatRupiah(monthlyNominal)
                                        : rowFilled === 1
                                          ? `1/2 · Sisa ${formatRupiah(halfMonthlyNominal)}`
                                          : '2/2 · Lunas'}
                                    </p>
                                  </div>

                                  {rowChecks.map((checkedDate, slotIdx) => {
                                    const isChecked = Boolean(checkedDate);
                                    return (
                                      <div key={slotIdx} className="flex flex-col items-center">
                                        <button
                                          type="button"
                                          disabled={!canEdit}
                                          onClick={(e) =>
                                            handleToggleCheckSlot(e, p.id, mKey, slotIdx)
                                          }
                                          title={
                                            isChecked && checkedDate
                                              ? `${monthName} ${checklistYear} - Kotak ${slotIdx + 1} (${formatRupiah(
                                                  halfMonthlyNominal
                                                )}): ${formatIndonesianDate(checkedDate)}`
                                              : canEdit
                                                ? `Centang ${monthName} ${checklistYear} - Kotak ${slotIdx + 1} (${formatRupiah(
                                                    halfMonthlyNominal
                                                  )}, ${formatIndonesianDate(selectedPaymentDate)})`
                                                : `Belum dicentang (${formatRupiah(halfMonthlyNominal)})`
                                          }
                                          aria-label={`${p.memberName} ${monthName} ${checklistYear} kotak ${slotIdx + 1}`}
                                          aria-pressed={isChecked}
                                          className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-all ${
                                            isChecked
                                              ? 'bg-[#00a65a] border-[#008d4c] text-white shadow-2xs'
                                              : canEdit
                                                ? 'bg-white border-slate-300 hover:border-[#1a6497] hover:bg-sky-50 text-transparent'
                                                : 'bg-slate-100 border-slate-200 text-transparent'
                                          } ${canEdit ? 'cursor-pointer active:scale-90' : 'cursor-default'}`}
                                        >
                                          <Check className="w-4 h-4 stroke-[3]" />
                                        </button>
                                        {isChecked && checkedDate ? (
                                          <span className="text-[9px] font-mono font-semibold text-emerald-700 leading-none mt-0.5 tabular-nums">
                                            {formatShortDayMonth(checkedDate)}
                                          </span>
                                        ) : (
                                          <span className="text-[9px] font-mono text-slate-400 leading-none mt-0.5 tabular-nums">
                                            {formatRupiah(halfMonthlyNominal)}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* ============================================================== */}
        {/* TAB 2: RIWAYAT (RIWAYAT TRANSAKSI & INPUT PENGELUARAN KAS) */}
        {/* ============================================================== */}
        {subTab === 'riwayat' && (
          <div className="space-y-4">
            {/* Header: Judul Riwayat Transaksi & Tombol + Donatur / + Pengeluaran */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-[#1b2b36]">
                  Riwayat Transaksi
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pemasukan donatur, kas anggota & pengeluaran majlis
                </p>
              </div>

              {canEdit && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleOpenIncomeModal}
                    title="Input Pemasukan Donatur"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-[#00a65a] hover:bg-[#008d4c] active:scale-95 transition-all shadow-xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Donatur</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenExpenseModal}
                    title="Input Pengeluaran Kas"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-[#dd4b39] hover:bg-[#c23321] active:scale-95 transition-all shadow-xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Pengeluaran</span>
                  </button>
                </div>
              )}
            </div>

            {/* Financial Balance Summary Box */}
            <div className="grid grid-cols-3 gap-2 bg-white rounded-2xl p-3.5 border border-slate-100 shadow-2xs">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-tight">
                  Kas Masuk
                </p>
                <p className="text-xs sm:text-sm font-bold text-emerald-600 font-mono tabular-nums mt-0.5 truncate">
                  {formatRupiah(totalKasMasuk)}
                </p>
              </div>
              <div className="min-w-0 border-x border-slate-100 px-2">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-tight">
                  Pengeluaran
                </p>
                <p className="text-xs sm:text-sm font-bold text-red-600 font-mono tabular-nums mt-0.5 truncate">
                  {formatRupiah(totalExpenses)}
                </p>
              </div>
              <div className="min-w-0 text-right">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-tight">
                  Sisa Saldo
                </p>
                <p className="text-xs sm:text-sm font-bold text-[#1a5b88] font-mono tabular-nums mt-0.5 truncate">
                  {formatRupiah(netBalance)}
                </p>
              </div>
            </div>

            {/* Transaction Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setTxFilter('semua')}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer shrink-0 ${
                  txFilter === 'semua'
                    ? 'bg-[#1b2b36] text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => setTxFilter('masuk')}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer shrink-0 ${
                  txFilter === 'masuk'
                    ? 'bg-[#00a65a] text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                Pemasukan ({donorIncomes.length + visibleApprovedQrisPayments.length})
              </button>
              <button
                type="button"
                onClick={() => setTxFilter('kas')}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer shrink-0 ${
                  txFilter === 'kas'
                    ? 'bg-[#1a6497] text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                Pemasukan Kas ({visibleKasParticipants.length})
              </button>
              <button
                type="button"
                onClick={() => setTxFilter('keluar')}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer shrink-0 ${
                  txFilter === 'keluar'
                    ? 'bg-[#dd4b39] text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                Pengeluaran ({expenses.length})
              </button>
            </div>

            {/* Transaction Feed */}
            <div className="space-y-2.5">
              {/* Pemasukan Donatur */}
              {(txFilter === 'semua' || txFilter === 'masuk') &&
                donorIncomes.map((inc) => (
                  <div
                    key={`donor-${inc.id}`}
                    className="bg-white rounded-2xl p-3 border border-emerald-100 shadow-2xs flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <ArrowDownLeft className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#1b2b36] truncate">
                          Donatur: {inc.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {inc.category} • Penerima: {inc.picName} • {formatIndonesianDate(inc.date)}
                        </p>
                        {inc.notes && (
                          <p className="text-[10px] text-slate-400 truncate mt-0.5 italic">
                            Catatan: {inc.notes}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs font-bold text-emerald-600 tabular-nums">
                        +{formatRupiah(inc.amount)}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setDeleteExpenseTarget(inc)}
                          title="Hapus catatan donatur ini"
                          className="p-1 text-slate-300 hover:text-red-500 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

              {/* Pemasukan QRIS Disetujui */}
              {(txFilter === 'semua' || txFilter === 'masuk') &&
                visibleApprovedQrisPayments.map((pay) => (
                  <div
                    key={`qris-${pay.id}`}
                    className="bg-white rounded-2xl p-3 border border-emerald-100 shadow-2xs flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <ArrowDownLeft className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#1b2b36] truncate">
                          QRIS Disetujui: {pay.memberName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          Pembayaran QRIS • {formatIndonesianDate((pay.reviewedAt || pay.submittedAt || '').slice(0, 10))}
                        </p>
                        {pay.note && (
                          <p className="text-[10px] text-slate-400 truncate mt-0.5 italic">
                            Catatan: {pay.note}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-xs font-bold text-emerald-600 tabular-nums">
                        +{formatRupiah(pay.amount)}
                      </span>
                      {canEdit && onDeletePayment && (
                        <button
                          type="button"
                          onClick={() => setDeletePaymentTarget(pay)}
                          aria-label={`Hapus QRIS disetujui ${pay.memberName}`}
                          title="Hapus QRIS yang disetujui"
                          className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

              {donorIncomes.length === 0 &&
                visibleApprovedQrisPayments.length === 0 &&
                txFilter === 'masuk' && (
                <div className="bg-white rounded-2xl p-6 text-center border border-slate-200/80 shadow-2xs space-y-2">
                  <p className="text-xs text-slate-500">
                    Belum ada pemasukan dari donatur atau QRIS.
                  </p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleOpenIncomeModal}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-[#00a65a] hover:bg-[#008d4c] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Donatur</span>
                    </button>
                  )}
                </div>
              )}

              {/* Pemasukan Kas Anggota */}
              {(txFilter === 'semua' || txFilter === 'kas') &&
                visibleKasParticipants.map((p) => {
                  const checkedSlots = getMonthChecks(p, activeMonthKey).filter(Boolean).length;
                  const paidAmount = Math.round((checkedSlots * monthlyNominal) / 2);
                  return (
                    <div
                      key={`income-${p.id}`}
                      className="bg-white rounded-2xl p-3 border border-slate-100 shadow-2xs flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-sky-50 text-[#1a6497] flex items-center justify-center shrink-0">
                          <ArrowDownLeft className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1b2b36] truncate">
                            Kas Masuk: {p.memberName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {p.role || p.division} • {checkedSlots}/2 kotak • {p.paymentMethod || 'Tunai'} •{' '}
                            {p.paidDate
                              ? formatIndonesianDate(p.paidDate)
                              : '02 Des 2026'}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#1a6497] shrink-0 tabular-nums">
                        +{formatRupiah(paidAmount)}
                      </span>
                    </div>
                  );
                })}

              {visibleKasParticipants.length === 0 && txFilter === 'kas' && (
                <div className="bg-white rounded-2xl p-6 text-center border border-slate-200/80 shadow-2xs text-xs text-slate-500">
                  Belum ada pemasukan kas anggota pada periode ini.
                </div>
              )}

              {/* Pengeluaran Kas */}
              {(txFilter === 'semua' || txFilter === 'keluar') &&
                expenses.map((exp) => (
                  <div
                    key={`exp-${exp.id}`}
                    className="bg-white rounded-2xl p-3 border border-slate-100 shadow-2xs flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                        <ArrowUpRight className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#1b2b36] truncate">
                          {exp.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {exp.category} • PIC: {exp.picName} • {formatIndonesianDate(exp.date)}
                        </p>
                        {exp.notes && (
                          <p className="text-[10px] text-slate-400 truncate mt-0.5 italic">
                            Catatan: {exp.notes}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs font-bold text-red-600 tabular-nums">
                        -{formatRupiah(exp.amount)}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setDeleteExpenseTarget(exp)}
                          title="Hapus pengeluaran ini"
                          className="p-1 text-slate-300 hover:text-red-500 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

              {expenses.length === 0 && txFilter === 'keluar' && (
                <div className="bg-white rounded-2xl p-6 text-center border border-slate-200/80 shadow-2xs text-xs text-slate-500">
                  Belum ada catatan pengeluaran kas.
                </div>
              )}

              {txFilter === 'semua' &&
                donorIncomes.length === 0 &&
                visibleApprovedQrisPayments.length === 0 &&
                visibleKasParticipants.length === 0 &&
                expenses.length === 0 && (
                  <div className="bg-white rounded-2xl p-6 text-center border border-slate-200/80 shadow-2xs text-xs text-slate-500">
                    Belum ada transaksi tercatat pada periode ini.
                  </div>
                )}
            </div>

            {/* Advance Round / Reset Cycle Actions */}
            {canEdit && (
              <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={handleOpenNextRound}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#f27429] hover:bg-[#d96018] transition-colors"
                >
                  <Forward className="w-3.5 h-3.5" />
                  <span>Mulai Putaran #{arisan.currentRound + 1}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setResetCycleConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:text-[#dd4b39] hover:bg-red-50 border border-slate-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Siklus</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 3: REKAP (STATISTICS & EXPORT) */}
        {/* ============================================================== */}
        {subTab === 'rekap' && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-[#1b2b36]">
                    Rekapitulasi Kas Majlis
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ringkasan setoran berdasarkan divisi
                  </p>
                </div>
                {canViewAllParticipants && (
                  <button
                    type="button"
                    onClick={handleExportCSV}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] transition-colors shadow-2xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh CSV</span>
                  </button>
                )}
              </div>

              {/* Progress Summary */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-600">Capaian Kas Putaran #{arisan.currentRound}</span>
                  <span className="text-[#1a6497] font-mono">{progressPercent}%</span>
                </div>
                <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1a6497] rounded-full transition-all duration-500"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 font-mono">
                  <span>Terkumpul: {formatRupiah(collectedAmount)}</span>
                  <span>Target: {formatRupiah(targetPot)}</span>
                </div>
              </div>

              {/* Breakdown by Division */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                  Rincian per Divisi
                </p>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                  {ORGANIZATION_DIVISIONS.map((div) => {
                    const membersInDiv = arisan.participants.filter(
                      (p) => p.division === div
                    );
                    if (membersInDiv.length === 0) return null;
                    const divPaid = membersInDiv.filter(
                      (p) => getMonthChecks(p, activeMonthKey).filter(Boolean).length === 2
                    ).length;
                    const divCheckedSlots = membersInDiv.reduce(
                      (sum, p) => sum + getMonthChecks(p, activeMonthKey).filter(Boolean).length,
                      0
                    );
                    const divTotal = membersInDiv.length;
                    const pct = Math.round((divCheckedSlots / (divTotal * 2)) * 100);

                    return (
                      <div
                        key={div}
                        className="p-3 bg-white flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#1b2b36] truncate">{div}</p>
                          <p className="text-slate-500 text-[11px] mt-0.5">
                            {divPaid} dari {divTotal} anggota lunas ({pct}%)
                          </p>
                        </div>
                        <span className="font-mono font-bold text-slate-800 tabular-nums shrink-0">
                          {formatRupiah(Math.round((divCheckedSlots * monthlyNominal) / 2))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ============================================================== */}
      {/* BOTTOM NAVIGATION BAR (Anggota | Riwayat | Rekap) */}
      {/* ============================================================== */}
      <nav
        aria-label="Navigasi Iuran Kas"
        className="no-print fixed bottom-0 left-0 right-0 xl:left-[230px] z-40 pb-safe bg-white border-t border-slate-200/80 shadow-[0_-2px_12px_rgba(15,41,66,0.06)]"
      >
        <div className="max-w-xl mx-auto h-16 grid grid-cols-3 items-center px-2 bg-white">
          {/* 1. Anggota */}
          <button
            type="button"
            onClick={() => setSubTab('anggota')}
            className="flex flex-col items-center justify-center gap-1 h-full py-1 bg-white transition-all cursor-pointer"
          >
            <div
              className={`w-12 h-7 rounded-full flex items-center justify-center bg-white transition-colors ${
                subTab === 'anggota'
                  ? 'text-[#0f72c3]'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Users className="w-5 h-5" />
            </div>
            <span
              className={`text-[11px] leading-none transition-colors ${
                subTab === 'anggota'
                  ? 'font-bold text-[#0f72c3]'
                  : 'font-medium text-slate-500'
              }`}
            >
              Anggota
            </span>
          </button>

          {/* 2. Riwayat */}
          <button
            type="button"
            onClick={() => setSubTab('riwayat')}
            className="flex flex-col items-center justify-center gap-1 h-full py-1 bg-white transition-all cursor-pointer"
          >
            <div
              className={`w-12 h-7 rounded-full flex items-center justify-center bg-white transition-colors ${
                subTab === 'riwayat'
                  ? 'text-[#0f72c3]'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Clock className="w-5 h-5" />
            </div>
            <span
              className={`text-[11px] leading-none transition-colors ${
                subTab === 'riwayat'
                  ? 'font-bold text-[#0f72c3]'
                  : 'font-medium text-slate-500'
              }`}
            >
              Riwayat
            </span>
          </button>

          {/* 3. Rekap */}
          <button
            type="button"
            onClick={() => setSubTab('rekap')}
            className="flex flex-col items-center justify-center gap-1 h-full py-1 bg-white transition-all cursor-pointer"
          >
            <div
              className={`w-12 h-7 rounded-full flex items-center justify-center bg-white transition-colors ${
                subTab === 'rekap'
                  ? 'text-[#0f72c3]'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <BarChart3 className="w-5 h-5" />
            </div>
            <span
              className={`text-[11px] leading-none transition-colors ${
                subTab === 'rekap'
                  ? 'font-bold text-[#0f72c3]'
                  : 'font-medium text-slate-500'
              }`}
            >
              Rekap
            </span>
          </button>
        </div>
      </nav>

      {/* ============================================================== */}
      {/* MODALS (Hanya aktif untuk Bendahara & Administrator) */}
      {/* ============================================================== */}
      {canEdit && (
      <>
      {/* 1. Modal Konfirmasi Pembayaran Kas Anggota (Pilih Metode, Tanggal, Tandai Lunas) */}
      <Modal
        isOpen={Boolean(paymentModalTarget)}
        onClose={() => setPaymentModalTarget(null)}
        title="Konfirmasi Pembayaran Kas"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleConfirmPayment} className="space-y-4">
          <div className="p-3.5 bg-sky-50 border border-sky-200/80 rounded-2xl flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">Nama Anggota</p>
              <p className="text-sm font-bold text-[#1b2b36]">
                {paymentModalTarget?.memberName}
              </p>
              <p className="text-xs text-slate-500">
                {paymentModalTarget?.role || paymentModalTarget?.division}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Nominal Iuran</p>
              <p className="text-base font-bold text-[#1a5b88] font-mono">
                {formatRupiah(arisan.contributionAmount)}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Pilih Metode Penyetoran
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['Tunai', 'QRIS', 'Transfer'] as const).map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethodChoice(method)}
                  className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    paymentMethodChoice === method
                      ? 'bg-[#1a6497] text-white border-[#1a6497] shadow-xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {method}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Tanggal Penyetoran
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPaymentDateChoice(getOffsetIsoDate(0))}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                    paymentDateChoice === getOffsetIsoDate(0)
                      ? 'bg-[#1a6497] text-white border-[#1a6497]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentDateChoice(getOffsetIsoDate(-1))}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                    paymentDateChoice === getOffsetIsoDate(-1)
                      ? 'bg-[#1a6497] text-white border-[#1a6497]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Kemarin
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModalCalendarOpen((prev) => !prev)}
                className="flex-1 px-3 py-2 text-sm text-left font-medium text-[#1b2b36] bg-white border border-slate-300 hover:border-[#1a6497] rounded-xl focus:outline-none focus:border-[#1a6497] cursor-pointer transition-colors"
              >
                {formatIndonesianDate(paymentDateChoice)}
              </button>
              <button
                type="button"
                onClick={() => setModalCalendarOpen((prev) => !prev)}
                title="Buka kalender"
                aria-label="Buka kalender"
                aria-expanded={modalCalendarOpen}
                className={`px-3 py-2 rounded-xl border inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  modalCalendarOpen
                    ? 'bg-[#1a6497] text-white border-[#1a6497]'
                    : 'border-sky-200 bg-sky-50 hover:bg-sky-100 text-[#1a6497]'
                }`}
              >
                <CalendarDays className="w-4 h-4" />
                <span>Tanggal</span>
              </button>
            </div>
            {modalCalendarOpen && (
              <div className="mt-2">
                <InlineCalendarPicker
                  value={paymentDateChoice}
                  onChange={(iso) => setPaymentDateChoice(iso)}
                  onClose={() => setModalCalendarOpen(false)}
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setPaymentModalTarget(null)}
              className="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-xl shadow-xs cursor-pointer active:scale-95 transition-transform"
            >
              Tandai Lunas
            </button>
          </div>
        </form>
      </Modal>

      {/* 2. Modal Input Anggota Baru (+ Anggota) */}
      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Input Anggota Baru"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAddSubmit} className="space-y-3.5">
          {/* Dropdown Ambil dari Menu Data Anggota */}
          <div className="p-3 bg-sky-50 border border-sky-200/90 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-[#1a5b88]">
                Ambil Nama dari Menu Data Anggota
              </label>
              <span className="text-[10px] font-semibold text-sky-700 bg-sky-100/80 px-2 py-0.5 rounded-full">
                {members.length} Anggota Tersedia
              </span>
            </div>
            <select
              value={selectedMemberId}
              onChange={(e) => handleSelectMemberFromDataAnggota(e.target.value)}
              className="w-full px-3 py-2 text-xs sm:text-sm font-medium border border-sky-300 rounded-xl focus:outline-none focus:border-[#1a6497] bg-white text-[#1b2b36] cursor-pointer"
            >
              <option value="">-- Pilih Anggota dari Menu Data Anggota --</option>
              {members.map((m) => {
                const already = existingNames.has(m.name.trim().toLowerCase());
                return (
                  <option key={m.id} value={m.id}>
                    {m.name} — {m.position || m.division} {already ? '(Sudah Ada)' : ''}
                  </option>
                );
              })}
            </select>
            <p className="text-[11px] text-sky-800 leading-tight">
              Pilih nama anggota di atas untuk mengisi data nama, divisi, jabatan, dan no. WhatsApp secara otomatis dari menu Data Anggota.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Lengkap Anggota
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Contoh: Rizky Ramadhan"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1a6497]"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Divisi / Bagian
            </label>
            <select
              value={newDivision}
              onChange={(e) => setNewDivision(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1a6497] bg-white"
            >
              {ORGANIZATION_DIVISIONS.map((div) => (
                <option key={div} value={div}>
                  {div}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Jabatan / Peran (Opsional)
            </label>
            <input
              type="text"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              placeholder="Contoh: Bendahara, Anggota, dsb."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1a6497]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              No. Kontak WhatsApp (Opsional)
            </label>
            <input
              type="text"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Contoh: 0812-3456-7890"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1a6497]"
            />
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="newPaidCheck"
              checked={newPaid}
              onChange={(e) => setNewPaid(e.target.checked)}
              className="rounded border-slate-300 text-[#00a65a] focus:ring-0 w-4 h-4 cursor-pointer"
            />
            <label htmlFor="newPaidCheck" className="text-xs font-medium text-slate-700 cursor-pointer">
              Langsung tandai sudah bayar untuk putaran ini
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-bold text-white bg-[#1a6497] hover:bg-[#15537d] rounded-xl shadow-xs cursor-pointer active:scale-95"
            >
              Simpan Anggota
            </button>
          </div>
        </form>
      </Modal>

      {/* 3. Modal Input Pengeluaran Kas (+ Pengeluaran) */}
      <Modal
        isOpen={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title="Input Pengeluaran Kas Majlis"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleExpenseSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Keperluan Pengeluaran
            </label>
            <input
              type="text"
              value={expenseTitle}
              onChange={(e) => setExpenseTitle(e.target.value)}
              placeholder="Contoh: Pembelian Konsumsi Jamaah Rutinan"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#dd4b39]"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori
              </label>
              <select
                value={expenseCategory}
                onChange={(e) => setExpenseCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#dd4b39] bg-white"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nominal (Rp)
              </label>
              <input
                type="number"
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(Number(e.target.value))}
                min={1000}
                step={1000}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#dd4b39]"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Pengeluaran
              </label>
              <input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#dd4b39]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Penanggung Jawab (PIC)
              </label>
              <input
                type="text"
                value={expensePic}
                onChange={(e) => setExpensePic(e.target.value)}
                placeholder="Nama PIC"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#dd4b39]"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Catatan Tambahan (Opsional)
            </label>
            <textarea
              value={expenseNotes}
              onChange={(e) => setExpenseNotes(e.target.value)}
              placeholder="Contoh: Air mineral 2 dus, teh, dan snack..."
              rows={2}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#dd4b39]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setExpenseModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold text-white bg-[#dd4b39] hover:bg-[#c23321] rounded-xl shadow-xs cursor-pointer active:scale-95 transition-transform"
            >
              Simpan Pengeluaran
            </button>
          </div>
        </form>
      </Modal>

      {/* 4. Modal Input Pemasukan Donatur (+ Donatur) */}
      <Modal
        isOpen={incomeModalOpen}
        onClose={() => setIncomeModalOpen(false)}
        title="Input Pemasukan Donatur"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleIncomeSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Donatur / Sumber Dana
            </label>
            <input
              type="text"
              value={donorName}
              onChange={(e) => setDonorName(e.target.value)}
              placeholder="Contoh: Hamba Allah / Bapak H. Ahmad"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#00a65a]"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori
              </label>
              <select
                value={donorCategory}
                onChange={(e) => setDonorCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#00a65a] bg-white"
              >
                {DONOR_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nominal (Rp)
              </label>
              <input
                type="number"
                value={donorAmount}
                onChange={(e) => setDonorAmount(Number(e.target.value))}
                min={1000}
                step={1000}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#00a65a]"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Diterima
              </label>
              <input
                type="date"
                value={donorDate}
                onChange={(e) => setDonorDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#00a65a]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Penerima (PIC)
              </label>
              <input
                type="text"
                value={donorPic}
                onChange={(e) => setDonorPic(e.target.value)}
                placeholder="Nama Penerima"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#00a65a]"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Catatan Tambahan (Opsional)
            </label>
            <textarea
              value={donorNotes}
              onChange={(e) => setDonorNotes(e.target.value)}
              placeholder="Contoh: Donasi untuk konsumsi rutinan malam Jumat..."
              rows={2}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#00a65a]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIncomeModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-xl shadow-xs cursor-pointer active:scale-95 transition-transform"
            >
              Simpan Donatur
            </button>
          </div>
        </form>
      </Modal>

      {/* Config Modal (Periode & Nominal Iuran) */}
      <Modal
        isOpen={configModalOpen}
        onClose={() => setConfigModalOpen(false)}
        title="Pengaturan Kas & Periode"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleConfigSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Keterangan Periode / Waktu
            </label>
            <input
              type="text"
              value={configPeriod}
              onChange={(e) => setConfigPeriod(e.target.value)}
              placeholder="Contoh: Januari 2027"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1a6497]"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nominal Pembayaran per Kotak (Rp)
            </label>
            <input
              type="number"
              value={configAmount}
              onChange={(e) => setConfigAmount(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1a6497]"
              min={0}
              step={1000}
              required
            />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Total 1 bulan (2 kotak):{' '}
              <span className="font-mono font-bold text-[#1a5b88] tabular-nums">
                {formatRupiah((configAmount || 0) * 2)}
              </span>
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setConfigModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-bold text-white bg-[#1a6497] hover:bg-[#15537d] rounded-xl shadow-xs cursor-pointer"
            >
              Simpan Pengaturan
            </button>
          </div>
        </form>
      </Modal>

      {/* Next Round Modal */}
      <Modal
        isOpen={nextRoundModalOpen}
        onClose={() => setNextRoundModalOpen(false)}
        title={`Mulai Putaran #${arisan.currentRound + 1}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleNextRoundSubmit} className="space-y-4">
          <p className="text-xs text-slate-600">
            Mulai putaran baru akan mereset status penyetoran seluruh anggota menjadi belum bayar untuk periode baru.
          </p>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Label Periode Putaran #{arisan.currentRound + 1}
            </label>
            <input
              type="text"
              value={nextPeriodInput}
              onChange={(e) => setNextPeriodInput(e.target.value)}
              placeholder="Contoh: Januari 2027"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1a6497]"
              required
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setNextRoundModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-bold text-white bg-[#f27429] hover:bg-[#d96018] rounded-xl shadow-xs cursor-pointer"
            >
              Mulai Putaran #{arisan.currentRound + 1}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Participant Modal */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (canEdit && deleteTarget) {
            onDeleteParticipant(deleteTarget.id);
          }
        }}
        title="Hapus Anggota Iuran"
        message={`Apakah Anda yakin ingin mengeluarkan "${deleteTarget?.memberName}" dari daftar iuran kas?`}
      />

      {/* Confirm Delete Transaction (Donatur / Pengeluaran) Modal */}
      <ConfirmModal
        isOpen={Boolean(deleteExpenseTarget)}
        onClose={() => setDeleteExpenseTarget(null)}
        onConfirm={() => {
          if (canEdit && deleteExpenseTarget && onDeleteExpense) {
            onDeleteExpense(deleteExpenseTarget.id);
          }
        }}
        title={
          deleteExpenseTarget?.type === 'income'
            ? 'Hapus Catatan Donatur'
            : 'Hapus Catatan Pengeluaran'
        }
        message={`Apakah Anda yakin ingin menghapus catatan ${
          deleteExpenseTarget?.type === 'income' ? 'donatur' : 'pengeluaran'
        } "${deleteExpenseTarget?.title}" (${formatRupiah(
          deleteExpenseTarget?.amount || 0
        )})?`}
      />

      {/* Confirm Delete Approved QRIS Modal */}
      <ConfirmModal
        isOpen={Boolean(deletePaymentTarget)}
        onClose={() => setDeletePaymentTarget(null)}
        onConfirm={() => {
          if (canEdit && deletePaymentTarget && onDeletePayment) {
            onDeletePayment(deletePaymentTarget.id);
          }
        }}
        title="Hapus QRIS Disetujui"
        message={`Hapus pembayaran QRIS dari "${deletePaymentTarget?.memberName}" sebesar ${formatRupiah(
          deletePaymentTarget?.amount || 0
        )}? Nominal pemasukan kas dan tunggakan terkait akan disesuaikan otomatis.`}
        confirmLabel="Ya, Hapus"
      />

      {/* Reset Cycle Modal */}
      <ConfirmModal
        isOpen={resetCycleConfirmOpen}
        onClose={() => setResetCycleConfirmOpen(false)}
        onConfirm={() => {
          if (canEdit) {
            onResetCycle(`Putaran 1 (${new Date().getFullYear()})`);
          }
        }}
        title="Mulai Siklus Baru"
        message="Seluruh status setoran putaran saat ini akan diatur ulang untuk memulai Putaran #1 yang baru. Lanjutkan?"
        confirmLabel="Ya, Mulai Siklus Baru"
      />
      </>
      )}
    </div>
  );
};
