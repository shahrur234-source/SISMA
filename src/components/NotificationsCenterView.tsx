import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  Eye,
  KeyRound,
  MessageSquareWarning,
  QrCode,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  MemberRecord,
  PasswordResetRequest,
  PasswordResetStatus,
  PaymentSubmission,
  SupportTicket,
  SupportTicketStatus,
} from '../types/sisma';
import { ConfirmModal, formatIndonesianDate, formatRupiah, Modal } from './SharedUI';

interface NotificationsCenterViewProps {
  reviewerName: string;
  members: MemberRecord[];
  paymentSubmissions: PaymentSubmission[];
  supportTickets: SupportTicket[];
  passwordResetRequests: PasswordResetRequest[];
  requestedTab?: ActiveTab | null;
  onApprovePayment: (submissionId: string, reviewerName: string) => void;
  onRejectPayment: (submissionId: string, reviewerName: string) => void;
  onDeletePayment: (submissionId: string) => void;
  onUpdateTicket: (
    ticketId: string,
    updates: {
      status?: SupportTicketStatus;
      adminReply?: string;
      repliedBy?: string;
    }
  ) => void;
  onDeleteTicket: (ticketId: string) => void;
  onApprovePasswordReset: (request: PasswordResetRequest, reviewerName: string) => void;
  onRejectPasswordReset: (requestId: string, reviewerName: string) => void;
  onDeletePasswordReset: (requestId: string) => void;
}

type ActiveTab = 'qris' | 'aduan' | 'reset';
type QrisFilter = 'semua' | 'Menunggu' | 'Disetujui' | 'Ditolak';
type TicketFilter = 'terbuka' | 'Selesai' | 'semua';
type ResetFilter = 'semua' | 'Menunggu' | 'Disetujui' | 'Selesai' | 'Ditolak';

function formatDateTime(iso?: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const NotificationsCenterView: React.FC<NotificationsCenterViewProps> = ({
  reviewerName,
  members,
  paymentSubmissions,
  supportTickets,
  passwordResetRequests,
  requestedTab = null,
  onApprovePayment,
  onRejectPayment,
  onDeletePayment,
  onUpdateTicket,
  onDeleteTicket,
  onApprovePasswordReset,
  onRejectPasswordReset,
  onDeletePasswordReset,
}) => {
  const pendingQrisCount = useMemo(
    () => paymentSubmissions.filter((p) => p.status === 'Menunggu').length,
    [paymentSubmissions]
  );

  const openTicketCount = useMemo(
    () => supportTickets.filter((t) => t.status !== 'Selesai').length,
    [supportTickets]
  );

  const pendingResetCount = useMemo(
    () => passwordResetRequests.filter((r) => r.status === 'Menunggu').length,
    [passwordResetRequests]
  );

  const hasManualTabRef = useRef<boolean>(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>(
    requestedTab ||
      (pendingResetCount > 0 && pendingQrisCount === 0
        ? 'reset'
        : pendingQrisCount > 0
          ? 'qris'
          : openTicketCount > 0
            ? 'aduan'
            : pendingResetCount > 0
              ? 'reset'
              : 'qris')
  );

  useEffect(() => {
    if (requestedTab) {
      hasManualTabRef.current = true;
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (hasManualTabRef.current || requestedTab) return;
    if (pendingResetCount > 0 && pendingQrisCount === 0 && openTicketCount === 0) {
      setActiveTab('reset');
    } else if (pendingQrisCount > 0) {
      setActiveTab('qris');
    } else if (pendingResetCount > 0 && activeTab === 'qris' && pendingQrisCount === 0) {
      setActiveTab('reset');
    }
  }, [pendingResetCount, pendingQrisCount, openTicketCount, requestedTab, activeTab]);

  const handleSelectTab = (tab: ActiveTab) => {
    hasManualTabRef.current = true;
    setActiveTab(tab);
  };
  const [qrisFilter, setQrisFilter] = useState<QrisFilter>('semua');
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>('semua');
  const [resetFilter, setResetFilter] = useState<ResetFilter>('semua');
  const [previewProof, setPreviewProof] = useState<PaymentSubmission | null>(null);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState<PaymentSubmission | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const showFeedback = (text: string) => {
    setFeedbackBanner(text);
    window.setTimeout(() => {
      setFeedbackBanner((prev) => (prev === text ? null : prev));
    }, 3000);
  };

  const filteredPayments = useMemo(() => {
    const sorted = [...paymentSubmissions].sort((a, b) => {
      if (a.status === 'Menunggu' && b.status !== 'Menunggu') return -1;
      if (a.status !== 'Menunggu' && b.status === 'Menunggu') return 1;
      return b.submittedAt.localeCompare(a.submittedAt);
    });
    if (qrisFilter === 'semua') return sorted;
    return sorted.filter((p) => p.status === qrisFilter);
  }, [paymentSubmissions, qrisFilter]);

  const filteredTickets = useMemo(() => {
    const sorted = [...supportTickets].sort((a, b) => {
      const rank = (s: SupportTicketStatus) =>
        s === 'Menunggu Tanggapan' ? 0 : s === 'Diproses Pengurus' ? 1 : 2;
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return b.createdAt.localeCompare(a.createdAt);
    });
    if (ticketFilter === 'semua') return sorted;
    if (ticketFilter === 'terbuka') return sorted.filter((t) => t.status !== 'Selesai');
    return sorted.filter((t) => t.status === 'Selesai');
  }, [supportTickets, ticketFilter]);

  const filteredResets = useMemo(() => {
    const rank = (s: PasswordResetStatus) =>
      s === 'Menunggu' ? 0 : s === 'Disetujui' ? 1 : s === 'Selesai' ? 2 : 3;
    const sorted = [...passwordResetRequests].sort((a, b) => {
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return b.requestedAt.localeCompare(a.requestedAt);
    });
    if (resetFilter === 'semua') return sorted;
    return sorted.filter((r) => r.status === resetFilter);
  }, [passwordResetRequests, resetFilter]);

  const findMemberArrears = (submission: PaymentSubmission): number | null => {
    const match = members.find(
      (m) =>
        (submission.memberId && m.id === submission.memberId) ||
        (submission.memberEmail &&
          m.email.trim().toLowerCase() === submission.memberEmail.trim().toLowerCase()) ||
        m.name.trim().toLowerCase() === submission.memberName.trim().toLowerCase()
    );
    return match ? match.arrearsAmount ?? 0 : null;
  };

  const handleSaveReply = (ticket: SupportTicket, nextStatus?: SupportTicketStatus) => {
    const draft = (replyDrafts[ticket.id] ?? ticket.adminReply ?? '').trim();
    const statusToSet =
      nextStatus ??
      (ticket.status === 'Menunggu Tanggapan' && draft
        ? 'Diproses Pengurus'
        : ticket.status);
    onUpdateTicket(ticket.id, {
      status: statusToSet,
      ...(draft ? { adminReply: draft, repliedBy: reviewerName } : {}),
    });
    showFeedback(
      nextStatus === 'Selesai'
        ? `Aduan ${ticket.id} ditandai selesai.`
        : draft
          ? `Tanggapan untuk aduan ${ticket.id} berhasil disimpan.`
          : `Status aduan ${ticket.id} diperbarui menjadi ${statusToSet}.`
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Summary Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => handleSelectTab('qris')}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            activeTab === 'qris'
              ? 'bg-[#0f72c3] text-white border-[#0c5da1] shadow-sm'
              : 'bg-white text-[#222d32] border-slate-200 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                activeTab === 'qris' ? 'bg-white/15 text-white' : 'bg-sky-50 text-[#0f72c3]'
              }`}
            >
              <QrCode className="w-4 h-4" />
            </span>
            <span
              className={`text-lg font-bold tabular-nums ${
                activeTab === 'qris' ? 'text-white' : 'text-[#0f72c3]'
              }`}
            >
              {pendingQrisCount}
            </span>
          </div>
          <p className="mt-2 text-[11px] sm:text-xs font-semibold leading-tight">
            Verifikasi QRIS
          </p>
          <p
            className={`text-[10px] mt-0.5 truncate ${
              activeTab === 'qris' ? 'text-white/85' : 'text-slate-500'
            }`}
          >
            {pendingQrisCount > 0 ? `${pendingQrisCount} menunggu` : 'Selesai semua'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('aduan')}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            activeTab === 'aduan'
              ? 'bg-[#0f72c3] text-white border-[#0c5da1] shadow-sm'
              : 'bg-white text-[#222d32] border-slate-200 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                activeTab === 'aduan' ? 'bg-white/15 text-white' : 'bg-amber-50 text-[#f39c12]'
              }`}
            >
              <MessageSquareWarning className="w-4 h-4" />
            </span>
            <span
              className={`text-lg font-bold tabular-nums ${
                activeTab === 'aduan' ? 'text-white' : 'text-[#f39c12]'
              }`}
            >
              {openTicketCount}
            </span>
          </div>
          <p className="mt-2 text-[11px] sm:text-xs font-semibold leading-tight">
            Aduan Anggota
          </p>
          <p
            className={`text-[10px] mt-0.5 truncate ${
              activeTab === 'aduan' ? 'text-white/85' : 'text-slate-500'
            }`}
          >
            {openTicketCount > 0 ? `${openTicketCount} terbuka` : 'Tidak ada baru'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('reset')}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            activeTab === 'reset'
              ? 'bg-[#0f72c3] text-white border-[#0c5da1] shadow-sm'
              : 'bg-white text-[#222d32] border-slate-200 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                activeTab === 'reset' ? 'bg-white/15 text-white' : 'bg-red-50 text-[#dd4b39]'
              }`}
            >
              <KeyRound className="w-4 h-4" />
            </span>
            <span
              className={`text-lg font-bold tabular-nums ${
                activeTab === 'reset' ? 'text-white' : 'text-[#dd4b39]'
              }`}
            >
              {pendingResetCount}
            </span>
          </div>
          <p className="mt-2 text-[11px] sm:text-xs font-semibold leading-tight">
            Reset Sandi
          </p>
          <p
            className={`text-[10px] mt-0.5 truncate ${
              activeTab === 'reset' ? 'text-white/85' : 'text-slate-500'
            }`}
          >
            {pendingResetCount > 0 ? `${pendingResetCount} permintaan` : 'Tidak ada'}
          </p>
        </button>
      </div>

      {feedbackBanner && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-lg">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackBanner}</span>
        </div>
      )}

      {/* Main Content Card */}
      <section className="bg-white border border-slate-200/90 rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.04)] overflow-hidden">
        {/* Tabs Header */}
        <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={() => handleSelectTab('qris')}
            className={`py-3 px-2 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'qris'
                ? 'border-[#0f72c3] text-[#0f72c3] bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-800'
            }`}
          >
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">QRIS</span>
            {pendingQrisCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#dd4b39] text-white rounded-full tabular-nums">
                {pendingQrisCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('aduan')}
            className={`py-3 px-2 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'aduan'
                ? 'border-[#0f72c3] text-[#0f72c3] bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-800'
            }`}
          >
            <MessageSquareWarning className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Aduan</span>
            {openTicketCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#f39c12] text-white rounded-full tabular-nums">
                {openTicketCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('reset')}
            className={`py-3 px-2 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'reset'
                ? 'border-[#0f72c3] text-[#0f72c3] bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-800'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Reset Sandi</span>
            {pendingResetCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#dd4b39] text-white rounded-full tabular-nums">
                {pendingResetCount}
              </span>
            )}
          </button>
        </div>

        {/* ================= TAB 1: VERIFIKASI QRIS ================= */}
        {activeTab === 'qris' && (
          <div className="p-4 space-y-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['semua', 'Menunggu', 'Disetujui', 'Ditolak'] as QrisFilter[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQrisFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    qrisFilter === key
                      ? 'bg-[#0f72c3] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {key === 'semua' ? `Semua (${paymentSubmissions.length})` : key}
                </button>
              ))}
            </div>

            {filteredPayments.length === 0 ? (
              <div className="py-10 text-center space-y-2 text-slate-500">
                <Bell className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-sm font-medium text-slate-600">
                  Belum ada kiriman pembayaran QRIS
                </p>
                <p className="text-xs text-slate-400">
                  Bukti transfer QRIS yang dikirim anggota lewat tombol Bayar akan muncul di sini.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPayments.map((item) => {
                  const currentArrears = findMemberArrears(item);
                  const isPending = item.status === 'Menunggu';
                  const isApproved = item.status === 'Disetujui';
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-xl border space-y-3 ${
                        isPending
                          ? 'bg-amber-50/40 border-amber-200'
                          : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-[#222d32] truncate">
                              {item.memberName}
                            </p>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-sm border ${
                                isPending
                                  ? 'bg-amber-100 text-amber-800 border-amber-200'
                                  : isApproved
                                    ? 'bg-emerald-100 text-[#008d4c] border-emerald-200'
                                    : 'bg-red-100 text-[#dd4b39] border-red-200'
                              }`}
                            >
                              {isPending ? (
                                <Clock className="w-3 h-3" />
                              ) : isApproved ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <XCircle className="w-3 h-3" />
                              )}
                              <span>{item.status}</span>
                            </span>
                          </div>
                          {item.memberEmail && (
                            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {item.memberEmail}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Dikirim: {formatDateTime(item.submittedAt)}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-base font-bold text-[#0f72c3] font-mono tabular-nums">
                            {formatRupiah(item.amount)}
                          </p>
                          {isPending && currentArrears !== null && (
                            <p className="text-[10px] text-slate-500 tabular-nums mt-0.5">
                              Tunggakan: {formatRupiah(currentArrears)}
                            </p>
                          )}
                          {isApproved && typeof item.remainingArrears === 'number' && (
                            <p className="text-[10px] text-[#008d4c] tabular-nums mt-0.5">
                              Sisa: {formatRupiah(item.remainingArrears)}
                            </p>
                          )}
                        </div>
                      </div>

                      {item.note && (
                        <p className="text-xs text-slate-600 bg-white border border-slate-200/80 rounded-lg px-3 py-2">
                          Catatan: {item.note}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {item.proofDataUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewProof(item)}
                            className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-[#0c5da1] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg cursor-pointer"
                          >
                            <img
                              src={item.proofDataUrl}
                              alt={`Bukti transfer ${item.memberName}`}
                              className="w-6 h-6 object-cover rounded border border-sky-200"
                            />
                            <Eye className="w-3.5 h-3.5" />
                            <span>Lihat Bukti</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">
                            Tanpa lampiran gambar
                          </span>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                          {isPending ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onApprovePayment(item.id, reviewerName);
                                  showFeedback(
                                    `Pembayaran ${item.memberName} (${formatRupiah(item.amount)}) disetujui & tunggakan diperbarui.`
                                  );
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-lg transition-colors cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Setujui</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onRejectPayment(item.id, reviewerName);
                                  showFeedback(`Pembayaran ${item.memberName} ditolak.`);
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c53d2c] rounded-lg transition-colors cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Tolak</span>
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-500 mr-1">
                              Oleh {item.reviewedBy || 'Pengurus'} ·{' '}
                              {formatDateTime(item.reviewedAt)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeletePaymentTarget(item)}
                            aria-label={`Hapus pembayaran QRIS ${item.memberName}`}
                            title={isApproved ? 'Hapus QRIS yang terlanjur disetujui' : 'Hapus'}
                            className={
                              isPending
                                ? 'p-1.5 text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 rounded-lg transition-colors cursor-pointer'
                                : 'inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer'
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {!isPending && <span>Hapus</span>}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: ADUAN ANGGOTA ================= */}
        {activeTab === 'aduan' && (
          <div className="p-4 space-y-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'semua', label: `Semua (${supportTickets.length})` },
                  { id: 'terbuka', label: `Belum Selesai (${openTicketCount})` },
                  { id: 'Selesai', label: 'Selesai' },
                ] as { id: TicketFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTicketFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    ticketFilter === tab.id
                      ? 'bg-[#0f72c3] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredTickets.length === 0 ? (
              <div className="py-10 text-center space-y-2 text-slate-500">
                <MessageSquareWarning className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-sm font-medium text-slate-600">
                  Belum ada aduan anggota
                </p>
                <p className="text-xs text-slate-400">
                  Aduan atau pertanyaan yang dikirim anggota lewat Pusat Bantuan akan tampil di sini.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTickets.map((ticket) => {
                  const isWaiting = ticket.status === 'Menunggu Tanggapan';
                  const isDone = ticket.status === 'Selesai';
                  const draftValue = replyDrafts[ticket.id] ?? ticket.adminReply ?? '';

                  return (
                    <div
                      key={ticket.id}
                      className={`p-3.5 rounded-xl border space-y-2.5 ${
                        isWaiting
                          ? 'bg-amber-50/40 border-amber-200'
                          : isDone
                            ? 'bg-slate-50/70 border-slate-200'
                            : 'bg-sky-50/40 border-sky-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span className="font-mono font-semibold text-[#0c5da1]">
                              {ticket.id}
                            </span>
                            <span>·</span>
                            <span>{ticket.topic}</span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {formatIndonesianDate(ticket.createdAt)}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-[#222d32] mt-0.5">
                            {ticket.title}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Pengirim: <strong className="text-slate-700">{ticket.reporterName}</strong>
                            {ticket.reporterEmail ? ` (${ticket.reporterEmail})` : ''}
                          </p>
                        </div>

                        <span
                          className={`px-2 py-0.5 text-[10px] font-semibold rounded-sm border shrink-0 ${
                            isDone
                              ? 'bg-emerald-100 text-[#008d4c] border-emerald-200'
                              : isWaiting
                                ? 'bg-amber-100 text-amber-800 border-amber-200'
                                : 'bg-sky-100 text-[#0c5da1] border-sky-200'
                          }`}
                        >
                          {ticket.status}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700 leading-relaxed bg-white border border-slate-200/80 rounded-lg px-3 py-2">
                        {ticket.description}
                      </p>

                      {ticket.adminReply && (
                        <div className="text-xs text-[#0d4d82] bg-sky-50 border border-sky-200 rounded-lg px-3 py-2">
                          <p className="font-semibold text-[11px]">
                            Tanggapan {ticket.repliedBy || 'Pengurus'}
                            {ticket.repliedAt ? ` · ${formatDateTime(ticket.repliedAt)}` : ''}
                          </p>
                          <p className="mt-0.5 leading-relaxed">{ticket.adminReply}</p>
                        </div>
                      )}

                      <div className="space-y-2 pt-1">
                        <textarea
                          value={draftValue}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({
                              ...prev,
                              [ticket.id]: e.target.value,
                            }))
                          }
                          rows={2}
                          maxLength={600}
                          placeholder="Tulis tanggapan pengurus untuk anggota..."
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0f72c3]"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveReply(ticket)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-lg transition-colors cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Kirim Tanggapan</span>
                            </button>
                            {ticket.status === 'Menunggu Tanggapan' && (
                              <button
                                type="button"
                                onClick={() => handleSaveReply(ticket, 'Diproses Pengurus')}
                                className="px-2.5 py-1.5 text-xs font-medium text-[#0c5da1] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors cursor-pointer"
                              >
                                Proses
                              </button>
                            )}
                            {!isDone && (
                              <button
                                type="button"
                                onClick={() => handleSaveReply(ticket, 'Selesai')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-lg transition-colors cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Selesai</span>
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              onDeleteTicket(ticket.id);
                              showFeedback(`Aduan ${ticket.id} dihapus.`);
                            }}
                            aria-label="Hapus aduan"
                            title="Hapus aduan"
                            className="p-1.5 text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 3: RESET PASSWORD ANGGOTA ================= */}
        {activeTab === 'reset' && (
          <div className="p-4 space-y-3.5">
            <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs text-[#0d4d82] leading-relaxed">
              Menyetujui reset akan menghapus kata sandi lama agar anggota dapat{' '}
              <strong>Register ulang</strong> dengan password baru.{' '}
              <strong>Seluruh data anggota</strong> (NIA, divisi, jabatan, arisan, dan tunggakan)
              di halaman pengurus <strong>tetap tersimpan</strong>.
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['semua', 'Menunggu', 'Disetujui', 'Selesai', 'Ditolak'] as ResetFilter[]).map(
                (key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setResetFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      resetFilter === key
                        ? 'bg-[#0f72c3] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {key === 'semua' ? `Semua (${passwordResetRequests.length})` : key}
                  </button>
                )
              )}
            </div>

            {filteredResets.length === 0 ? (
              <div className="py-10 text-center space-y-2 text-slate-500">
                <KeyRound className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-sm font-medium text-slate-600">
                  Belum ada permintaan reset password
                </p>
                <p className="text-xs text-slate-400">
                  Permintaan anggota yang menekan tombol Lupa Password akan muncul di sini.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredResets.map((req) => {
                  const isPending = req.status === 'Menunggu';
                  const isApproved = req.status === 'Disetujui';
                  const isDone = req.status === 'Selesai';
                  const matchedMember = members.find(
                    (m) =>
                      (req.memberId && m.id === req.memberId) ||
                      m.email.trim().toLowerCase() === req.memberEmail.trim().toLowerCase() ||
                      m.name.trim().toLowerCase() === req.memberName.trim().toLowerCase()
                  );

                  return (
                    <div
                      key={req.id}
                      className={`p-3.5 rounded-xl border space-y-2.5 ${
                        isPending
                          ? 'bg-red-50/40 border-red-200'
                          : isApproved
                            ? 'bg-amber-50/40 border-amber-200'
                            : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold text-[#222d32] truncate">
                              {matchedMember?.name || req.memberName}
                            </p>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-sm border ${
                                isPending
                                  ? 'bg-red-100 text-[#dd4b39] border-red-200'
                                  : isApproved
                                    ? 'bg-amber-100 text-amber-800 border-amber-200'
                                    : isDone
                                      ? 'bg-emerald-100 text-[#008d4c] border-emerald-200'
                                      : 'bg-slate-200 text-slate-700 border-slate-300'
                              }`}
                            >
                              {isApproved ? 'Menunggu Register Ulang' : req.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                            Email: <span className="font-mono">{req.memberEmail}</span>
                          </p>
                          {(matchedMember || req.division) && (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {matchedMember
                                ? `${matchedMember.position} · ${matchedMember.division} · NIA ${matchedMember.nia}`
                                : req.division}
                            </p>
                          )}
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            Diminta: {formatDateTime(req.requestedAt)}
                          </p>
                        </div>
                      </div>

                      {req.note && (
                        <p className="text-xs text-slate-600 bg-white border border-slate-200/80 rounded-lg px-3 py-2">
                          Catatan: {req.note}
                        </p>
                      )}

                      {isApproved && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                          Password sudah direset oleh {req.reviewedBy || 'Pengurus'}. Anggota
                          tinggal klik <strong>Register</strong> ulang untuk membuat password baru.
                        </p>
                      )}

                      {isDone && (
                        <p className="text-[11px] text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
                          Anggota telah memperbarui password pada {formatDateTime(req.completedAt)}.
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                        {isPending && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onApprovePasswordReset(req, reviewerName);
                                showFeedback(
                                  `Password ${matchedMember?.name || req.memberName} direset. Anggota diminta Register ulang (data tetap tersimpan).`
                                );
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-lg transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reset Password</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onRejectPasswordReset(req.id, reviewerName);
                                showFeedback(
                                  `Permintaan reset ${matchedMember?.name || req.memberName} ditolak.`
                                );
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c53d2c] rounded-lg transition-colors cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Tolak</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePasswordReset(req.id);
                            showFeedback('Riwayat permintaan reset dihapus.');
                          }}
                          aria-label="Hapus permintaan reset"
                          title="Hapus"
                          className="p-1.5 text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Proof Image Lightbox Modal */}
      <Modal
        isOpen={previewProof !== null}
        onClose={() => setPreviewProof(null)}
        title={previewProof ? `Bukti Transfer · ${previewProof.memberName}` : 'Bukti Transfer'}
        maxWidthClass="max-w-md"
      >
        {previewProof && (
          <div className="space-y-3">
            {previewProof.proofDataUrl && (
              <img
                src={previewProof.proofDataUrl}
                alt={`Bukti transfer ${previewProof.memberName}`}
                className="w-full max-h-[60vh] object-contain rounded-lg border border-slate-200 bg-slate-50"
              />
            )}
            <div className="flex items-center justify-between text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <span className="text-slate-600">Nominal Konfirmasi</span>
              <span className="font-bold text-[#0f72c3] font-mono tabular-nums">
                {formatRupiah(previewProof.amount)}
              </span>
            </div>
            {previewProof.status === 'Menunggu' && (
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    onRejectPayment(previewProof.id, reviewerName);
                    setPreviewProof(null);
                    showFeedback(`Pembayaran ${previewProof.memberName} ditolak.`);
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c53d2c] rounded-sm cursor-pointer"
                >
                  Tolak
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApprovePayment(previewProof.id, reviewerName);
                    setPreviewProof(null);
                    showFeedback(
                      `Pembayaran ${previewProof.memberName} disetujui & tunggakan diperbarui.`
                    );
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm cursor-pointer"
                >
                  Setujui &amp; Potong Tunggakan
                </button>
              </div>
            )}
            {previewProof.status === 'Disetujui' && (
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    const target = previewProof;
                    setPreviewProof(null);
                    setDeletePaymentTarget(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus QRIS Disetujui</span>
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        isOpen={Boolean(deletePaymentTarget)}
        onClose={() => setDeletePaymentTarget(null)}
        onConfirm={() => {
          if (!deletePaymentTarget) return;
          onDeletePayment(deletePaymentTarget.id);
          showFeedback(
            deletePaymentTarget.status === 'Disetujui'
              ? `QRIS disetujui dari ${deletePaymentTarget.memberName} (${formatRupiah(
                  deletePaymentTarget.amount
                )}) berhasil dihapus.`
              : 'Riwayat pembayaran QRIS dihapus.'
          );
        }}
        title={
          deletePaymentTarget?.status === 'Disetujui'
            ? 'Hapus QRIS Disetujui'
            : 'Hapus Riwayat QRIS'
        }
        message={
          deletePaymentTarget?.status === 'Disetujui'
            ? `Hapus pembayaran QRIS dari "${deletePaymentTarget.memberName}" sebesar ${formatRupiah(
                deletePaymentTarget.amount
              )}? Nominal pemasukan kas dan tunggakan terkait akan otomatis disesuaikan.`
            : `Hapus riwayat pembayaran QRIS dari "${deletePaymentTarget?.memberName}" sebesar ${formatRupiah(
                deletePaymentTarget?.amount || 0
              )}?`
        }
        confirmLabel="Ya, Hapus"
      />
    </div>
  );
};
