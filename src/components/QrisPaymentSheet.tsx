import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  ImagePlus,
  Loader2,
  Send,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { MemberRecord, PaymentSubmission } from '../types/sisma';
import { formatRupiah } from './SharedUI';

const QRIS_IMAGE_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-12-06_at_12.48.03_712a04e8.jpeg';

interface QrisPaymentSheetProps {
  organizationName: string;
  userEmail: string;
  userName: string;
  members: MemberRecord[];
  submissions: PaymentSubmission[];
  onSubmitPayment: (payload: {
    memberId?: string;
    memberName: string;
    memberEmail?: string;
    amount: number;
    note?: string;
    proofDataUrl?: string;
  }) => void;
  onClose: () => void;
}

function resizeImageToJpeg(file: File, maxDim: number, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Gagal memproses gambar.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function formatDateTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const QrisPaymentSheet: React.FC<QrisPaymentSheetProps> = ({
  organizationName,
  userEmail,
  userName,
  members,
  submissions,
  onSubmitPayment,
  onClose,
}) => {
  const normalizedEmail = userEmail.trim().toLowerCase();
  const normalizedName = userName.trim().toLowerCase();

  const loggedInMember = useMemo(
    () =>
      members.find((m) => m.email.trim().toLowerCase() === normalizedEmail) ||
      members.find((m) => m.name.trim().toLowerCase() === normalizedName) ||
      null,
    [members, normalizedEmail, normalizedName]
  );

  const accountDisplayName = loggedInMember?.name || userName.trim() || userEmail;
  const activeArrears = Math.max(0, loggedInMember?.arrearsAmount ?? 0);

  const [tab, setTab] = useState<'qris' | 'riwayat'>('qris');
  const [showConfirmForm, setShowConfirmForm] = useState(false);
  const [amountInput, setAmountInput] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [proofDataUrl, setProofDataUrl] = useState<string>('');
  const [proofError, setProofError] = useState<string>('');
  const [ocrStatus, setOcrStatus] = useState<{
    type: 'loading' | 'success' | 'info';
    text: string;
  } | null>(null);
  const [formError, setFormError] = useState<string>('');
  const [submittedNotice, setSubmittedNotice] = useState<string>('');
  const [processingImage, setProcessingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mySubmissions = useMemo(() => {
    return submissions.filter((s) => {
      if (loggedInMember && s.memberId === loggedInMember.id) return true;
      if (normalizedEmail && s.memberEmail?.trim().toLowerCase() === normalizedEmail) {
        return true;
      }
      if (
        accountDisplayName &&
        s.memberName.trim().toLowerCase() === accountDisplayName.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    });
  }, [submissions, loggedInMember, normalizedEmail, accountDisplayName]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setProofError('File harus berupa gambar (JPG/PNG).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setProofError('Ukuran gambar maksimal 10 MB.');
      return;
    }

    setProofError('');
    setFormError('');
    setProcessingImage(true);
    setOcrStatus({
      type: 'loading',
      text: 'Membaca nominal dari bukti transfer...',
    });

    try {
      // Compact copy for sync storage, sharper copy for accurate OCR extraction
      const [storedProof, ocrImage] = await Promise.all([
        resizeImageToJpeg(file, 640, 0.72),
        resizeImageToJpeg(file, 1100, 0.85),
      ]);
      setProofDataUrl(storedProof);

      try {
        const res = await fetch('/api/payments/extract-receipt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageDataUrl: ocrImage }),
        });
        const text = await res.text();
        interface ReceiptExtractResponse {
          detected?: boolean;
          amount?: number | null;
          sourceApp?: string;
          error?: string;
        }
        let data: ReceiptExtractResponse | null = null;
        try {
          data = text ? (JSON.parse(text) as ReceiptExtractResponse) : null;
        } catch {
          data = null;
        }

        if (res.ok && data?.detected && typeof data.amount === 'number' && data.amount > 0) {
          setAmountInput(String(Math.round(data.amount)));
          setOcrStatus({
            type: 'success',
            text: data.sourceApp
              ? `Nominal ${formatRupiah(data.amount)} terbaca otomatis dari ${data.sourceApp}.`
              : `Nominal ${formatRupiah(data.amount)} terbaca otomatis dari bukti transfer.`,
          });
        } else {
          setOcrStatus({
            type: 'info',
            text:
              data?.error ||
              'Nominal belum terbaca otomatis. Silakan ketik jumlah yang dibayar secara manual.',
          });
        }
      } catch {
        setOcrStatus({
          type: 'info',
          text: 'Nominal belum terbaca otomatis. Silakan ketik jumlah yang dibayar secara manual.',
        });
      }
    } catch (err) {
      setOcrStatus(null);
      setProofError(err instanceof Error ? err.message : 'Gagal memproses bukti transfer.');
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmittedNotice('');

    if (!proofDataUrl) {
      setFormError('Silakan unggah bukti transfer QRIS terlebih dahulu.');
      return;
    }

    const numericAmount = Number(amountInput.replace(/[^\d]/g, ''));
    if (!Number.isFinite(numericAmount) || numericAmount < 1000) {
      setFormError('Masukkan nominal pembayaran minimal Rp 1.000.');
      return;
    }

    onSubmitPayment({
      memberId: loggedInMember?.id,
      memberName: accountDisplayName,
      memberEmail: loggedInMember?.email || userEmail,
      amount: numericAmount,
      note: note.trim() || undefined,
      proofDataUrl,
    });

    setAmountInput('');
    setNote('');
    setProofDataUrl('');
    setOcrStatus(null);
    setShowConfirmForm(false);
    setSubmittedNotice(
      `Konfirmasi ${formatRupiah(numericAmount)} terkirim. Tunggakan akan berkurang otomatis setelah disetujui admin/bendahara.`
    );
  };

  const parsedAmount = Number(amountInput.replace(/[^\d]/g, '')) || 0;
  const estimatedRemaining = Math.max(0, activeArrears - parsedAmount);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pembayaran QRIS"
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl mx-auto bg-white rounded-t-3xl px-5 pt-2 pb-[calc(var(--safe-bottom)+2rem)] shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto my-2.5" />

        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#222d32]">
              Bayar via QRIS
            </h2>
            <p className="text-xs text-slate-500 truncate">{organizationName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup QRIS"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub Tabs */}
        <div className="mt-3 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('qris')}
            className={`min-h-[38px] text-xs font-semibold rounded-lg transition-colors ${
              tab === 'qris'
                ? 'bg-white text-[#1277c9] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            QRIS &amp; Konfirmasi
          </button>
          <button
            type="button"
            onClick={() => setTab('riwayat')}
            className={`min-h-[38px] text-xs font-semibold rounded-lg transition-colors ${
              tab === 'riwayat'
                ? 'bg-white text-[#1277c9] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Riwayat ({mySubmissions.length})
          </button>
        </div>

        {tab === 'qris' ? (
          <div className="mt-4 space-y-4">
            {submittedNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#00a65a] shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p>{submittedNotice}</p>
                  <button
                    type="button"
                    onClick={() => setTab('riwayat')}
                    className="mt-1 font-semibold text-[#008d4c] underline"
                  >
                    Lihat status verifikasi
                  </button>
                </div>
              </div>
            )}

            {/* Current Arrears Info */}
            {loggedInMember && (
              <div className="px-3.5 py-2.5 rounded-xl bg-sky-50/80 border border-sky-100 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500 truncate">
                    Tunggakan • {loggedInMember.name}
                  </p>
                  <p className="text-sm font-bold text-[#1277c9] tabular-nums">
                    {activeArrears > 0 ? formatRupiah(activeArrears) : 'Lunas (Rp 0)'}
                  </p>
                </div>
                {loggedInMember.arrearsNote && activeArrears > 0 && (
                  <span className="text-[11px] text-slate-500 text-right truncate max-w-[140px]">
                    {loggedInMember.arrearsNote}
                  </span>
                )}
              </div>
            )}

            {!showConfirmForm ? (
              <div className="flex flex-col items-center">
                <div className="w-full max-w-[270px] bg-white rounded-2xl border border-slate-200 shadow-sm p-3">
                  <img
                    src={QRIS_IMAGE_PATH}
                    alt="Barcode QRIS Pembayaran Majlis Hijratulfata"
                    className="w-full h-auto aspect-square object-contain rounded-xl bg-white"
                  />
                </div>
                <p className="mt-2.5 text-center text-xs text-slate-500 leading-relaxed max-w-xs">
                  Scan barcode QRIS di atas melalui m-banking atau e-wallet, lalu unggah bukti transfer agar nominal terbaca otomatis.
                </p>

                <div className="mt-4 w-full space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedNotice('');
                      setShowConfirmForm(true);
                    }}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1277c9] hover:bg-[#0e62a8] text-white text-sm font-semibold transition-colors"
                  >
                    <Send className="w-4 h-4" />
                    <span>Sudah Transfer? Konfirmasi Bayar</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <a
                      href={QRIS_IMAGE_PATH}
                      download="QRIS-Majlis-Hijratulfata.jpeg"
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors"
                    >
                      <Download className="w-4 h-4 text-[#1277c9]" />
                      <span>Simpan QRIS</span>
                    </a>
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-sm font-medium transition-colors"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#222d32]">
                    Konfirmasi Pembayaran QRIS
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowConfirmForm(false)}
                    className="text-xs font-medium text-[#1277c9] hover:underline"
                  >
                    Lihat Barcode Lagi
                  </button>
                </div>

                {formError && (
                  <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-lg">
                    {formError}
                  </div>
                )}

                {/* Read-only Member Name from Logged-in Account */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Anggota
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      readOnly
                      value={accountDisplayName}
                      aria-readonly="true"
                      className="w-full min-h-[42px] pl-3 pr-9 py-2 text-sm font-semibold text-[#222d32] bg-slate-100 border border-slate-200 rounded-xl cursor-not-allowed focus:outline-none select-none"
                    />
                    <UserCheck className="w-4 h-4 text-[#1277c9] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Upload Receipt FIRST so amount auto-fills right below */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bukti Transfer QRIS
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  {proofDataUrl ? (
                    <div className="relative rounded-xl border border-slate-200 bg-slate-50 p-2 flex items-center gap-3">
                      <img
                        src={proofDataUrl}
                        alt="Pratinjau bukti transfer"
                        className="w-16 h-16 object-cover rounded-lg border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-700">
                          {processingImage
                            ? 'Membaca bukti transfer...'
                            : 'Bukti transfer terunggah'}
                        </p>
                        <button
                          type="button"
                          disabled={processingImage}
                          onClick={() => fileInputRef.current?.click()}
                          className="text-[11px] font-medium text-[#1277c9] hover:underline mt-0.5 disabled:opacity-50"
                        >
                          Ganti foto
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={processingImage}
                        onClick={() => {
                          setProofDataUrl('');
                          setAmountInput('');
                          setOcrStatus(null);
                        }}
                        aria-label="Hapus bukti transfer"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={processingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full min-h-[54px] px-3 py-3 rounded-xl border border-dashed border-[#1277c9]/50 bg-sky-50/60 hover:bg-sky-50 text-xs font-semibold text-[#1277c9] flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      {processingImage ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ImagePlus className="w-4 h-4" />
                      )}
                      <span>
                        {processingImage
                          ? 'Memproses bukti transfer...'
                          : 'Unggah Bukti Transfer (Nominal Terbaca Otomatis)'}
                      </span>
                    </button>
                  )}
                  {proofError && (
                    <p className="mt-1 text-[11px] text-[#dd4b39]">{proofError}</p>
                  )}
                </div>

                {/* Auto-filled Amount (appears once proof is uploaded, or stays editable) */}
                {(proofDataUrl || processingImage || parsedAmount > 0) && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Jumlah yang Dibayar (Rp)
                      </label>
                      {activeArrears > 0 && !processingImage && (
                        <button
                          type="button"
                          onClick={() => setAmountInput(String(activeArrears))}
                          className="text-[11px] font-semibold text-[#1277c9] hover:underline"
                        >
                          Isi sesuai tunggakan
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        disabled={processingImage}
                        value={
                          parsedAmount > 0
                            ? parsedAmount.toLocaleString('id-ID')
                            : amountInput
                        }
                        onChange={(e) =>
                          setAmountInput(e.target.value.replace(/[^\d]/g, ''))
                        }
                        placeholder={
                          processingImage
                            ? 'Membaca nominal...'
                            : 'Masukkan nominal jika belum terbaca'
                        }
                        className={`w-full min-h-[44px] px-3 py-2 text-sm font-semibold tabular-nums border rounded-xl focus:outline-none focus:border-[#1277c9] disabled:bg-slate-50 ${
                          ocrStatus?.type === 'success'
                            ? 'border-emerald-300 bg-emerald-50/40 text-[#222d32]'
                            : 'border-slate-300'
                        }`}
                        required
                      />
                      {processingImage && (
                        <Loader2 className="w-4 h-4 text-[#1277c9] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                      )}
                    </div>
                    {ocrStatus && (
                      <p
                        className={`mt-1 text-[11px] ${
                          ocrStatus.type === 'success'
                            ? 'text-[#008d4c] font-medium'
                            : ocrStatus.type === 'loading'
                              ? 'text-[#1277c9]'
                              : 'text-amber-700'
                        }`}
                      >
                        {ocrStatus.text}
                      </p>
                    )}
                    {loggedInMember && parsedAmount > 0 && activeArrears > 0 && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Perkiraan sisa tunggakan setelah disetujui:{' '}
                        <span className="font-semibold text-[#008d4c] tabular-nums">
                          {formatRupiah(estimatedRemaining)}
                        </span>
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Catatan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={200}
                    placeholder="Contoh: Bayar tunggakan bulan lalu"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#1277c9]"
                  />
                </div>

                <div className="pt-1 flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={processingImage || !proofDataUrl}
                    className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1277c9] hover:bg-[#0e62a8] text-white text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    <span>Kirim Konfirmasi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowConfirmForm(false)}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-sm font-medium transition-colors"
                  >
                    Batal
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="mt-4">
            {mySubmissions.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-slate-600">
                  Belum ada riwayat konfirmasi QRIS
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Setelah transfer via QRIS, unggah bukti di tab sebelah.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {mySubmissions.map((item) => (
                  <div key={item.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[#222d32] tabular-nums">
                          {formatRupiah(item.amount)}
                        </span>
                        {item.status === 'Menunggu' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                            <Clock className="w-3.5 h-3.5" />
                            Menunggu Verifikasi
                          </span>
                        )}
                        {item.status === 'Disetujui' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#008d4c]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Disetujui
                          </span>
                        )}
                        {item.status === 'Ditolak' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#dd4b39]">
                            <XCircle className="w-3.5 h-3.5" />
                            Ditolak
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {item.memberName}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {formatDateTimeShort(item.submittedAt)}
                      </p>
                      {item.note && (
                        <p className="text-xs text-slate-500 mt-1">{item.note}</p>
                      )}
                      {item.status === 'Disetujui' &&
                        typeof item.remainingArrears === 'number' && (
                          <p className="text-[11px] text-[#008d4c] mt-1 tabular-nums">
                            Sisa tunggakan: {formatRupiah(item.remainingArrears)}
                          </p>
                        )}
                    </div>
                    {item.proofDataUrl && (
                      <img
                        src={item.proofDataUrl}
                        alt="Bukti transfer"
                        className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
