import React from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Briefcase,
  CalendarDays,
  Hash,
  Layers,
  Mail,
  Phone,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { MemberRecord } from '../types/sisma';
import { KtaScanPayload } from '../utils/ktaPayload';
import {
  formatIndonesianDate,
  getSavedUserAvatar,
  SismaLogo,
  UserAvatar,
} from './SharedUI';

interface KtaVerifyViewProps {
  payload: KtaScanPayload;
  members?: MemberRecord[];
  onClose?: () => void;
  closeLabel?: string;
  embedded?: boolean;
}

export const KtaVerifyView: React.FC<KtaVerifyViewProps> = ({
  payload,
  members = [],
  onClose,
  closeLabel = 'Buka Aplikasi SISMA',
  embedded = false,
}) => {
  const matchedMember = members.find(
    (m) =>
      (payload.id && m.id === payload.id) ||
      (payload.nia &&
        payload.nia !== '-' &&
        m.nia.trim().toLowerCase() === payload.nia.trim().toLowerCase()) ||
      (payload.email &&
        payload.email !== '-' &&
        m.email.trim().toLowerCase() === payload.email.trim().toLowerCase())
  );

  const displayName = matchedMember?.name || payload.name || '-';
  const displayNia = matchedMember?.nia || payload.nia || '-';
  const displayPosition = matchedMember?.position || payload.position || '-';
  const displayDivision = matchedMember?.division || payload.division || '-';
  const displayStatus = matchedMember?.status || payload.status || 'Aktif';
  const displayJoinedAt = matchedMember?.joinedAt || payload.joinedAt || '';
  const displayEmail = matchedMember?.email || payload.email || '-';
  const displayPhone = matchedMember?.phone || payload.phone || '-';
  const displayOrg = payload.organizationName || 'Majlis Hijratulfata';
  const displayPeriod = payload.period || '-';
  const displayId = matchedMember?.id || payload.id || '-';
  const avatarSrc =
    (displayEmail && displayEmail !== '-' ? getSavedUserAvatar(displayEmail) : '') || '';

  const statusTone =
    displayStatus === 'Aktif'
      ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
      : displayStatus === 'Cuti'
        ? 'bg-amber-50 text-[#b45309] border-amber-200'
        : 'bg-slate-100 text-slate-600 border-slate-200';

  const hasValidEmail = Boolean(displayEmail && displayEmail !== '-' && displayEmail.includes('@'));
  const hasValidPhone = Boolean(displayPhone && displayPhone !== '-' && /\d{6,}/.test(displayPhone));

  const cardContent = (
    <div className="w-full max-w-lg mx-auto bg-white border border-slate-200 rounded-md shadow-sm overflow-hidden">
      {/* Official Header */}
      <div className="bg-gradient-to-r from-[#0e62a8] to-[#083b6e] px-5 py-4 text-white border-b-4 border-sky-400">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SismaLogo sizeClass="w-10 h-10" />
            <div className="min-w-0">
              <p className="text-[10px] font-bold tracking-[0.14em] text-sky-200 uppercase">
                Verifikasi QR KTA Digital
              </p>
              <h1 className="text-base font-bold tracking-tight truncate">
                {displayOrg}
              </h1>
              <p className="text-[11px] text-sky-100/90 font-mono tabular-nums">
                SISMA · Periode {displayPeriod}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold bg-emerald-500/20 text-emerald-100 border border-emerald-300/35 rounded-sm shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Terverifikasi</span>
          </span>
        </div>
      </div>

      {/* Member Identity Hero */}
      <div className="p-5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-4">
        <div className="shrink-0 flex flex-col items-center gap-1.5">
          <UserAvatar
            src={avatarSrc}
            name={displayName}
            shape="portrait3x4"
            sizeClass="w-20 sm:w-24 ring-2 ring-[#1277c9]/25 shadow-xs"
          />
          <span
            className={`inline-block px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide border rounded-sm ${statusTone}`}
          >
            {displayStatus}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#008d4c]">
            <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Identitas Anggota Resmi</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-[#222d32] uppercase leading-snug break-words">
            {displayName}
          </h2>
          <p className="text-xs font-bold font-mono text-[#0e62a8] tabular-nums">
            NIA: {displayNia}
          </p>
          <p className="text-xs text-slate-600 font-medium">
            {displayPosition} · {displayDivision}
          </p>
        </div>
      </div>

      {/* Structured Detail Rows */}
      <div className="p-5 space-y-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Data Diri &amp; Keanggotaan
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Briefcase className="w-3.5 h-3.5 text-[#1277c9]" />
              <span>Jabatan</span>
            </p>
            <p className="mt-1 font-semibold text-slate-800">{displayPosition}</p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Layers className="w-3.5 h-3.5 text-[#1277c9]" />
              <span>Divisi / Bidang</span>
            </p>
            <p className="mt-1 font-semibold text-slate-800">{displayDivision}</p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <CalendarDays className="w-3.5 h-3.5 text-[#1277c9]" />
              <span>Tanggal Bergabung</span>
            </p>
            <p className="mt-1 font-semibold font-mono text-slate-800 tabular-nums">
              {displayJoinedAt ? formatIndonesianDate(displayJoinedAt) : '-'}
            </p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <UserCheck className="w-3.5 h-3.5 text-[#1277c9]" />
              <span>Status Keanggotaan</span>
            </p>
            <p className="mt-1 font-semibold text-slate-800">{displayStatus}</p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Mail className="w-3.5 h-3.5 text-[#1277c9]" />
              <span>Alamat Email</span>
            </p>
            {hasValidEmail ? (
              <a
                href={`mailto:${displayEmail}`}
                className="mt-1 block font-medium text-[#0e62a8] hover:underline break-all"
              >
                {displayEmail}
              </a>
            ) : (
              <p className="mt-1 font-medium text-slate-700 break-all">{displayEmail}</p>
            )}
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Phone className="w-3.5 h-3.5 text-[#1277c9]" />
              <span>No. Telepon / HP</span>
            </p>
            {hasValidPhone ? (
              <a
                href={`tel:${displayPhone.replace(/\s+/g, '')}`}
                className="mt-1 block font-semibold font-mono text-[#0e62a8] hover:underline tabular-nums"
              >
                {displayPhone}
              </a>
            ) : (
              <p className="mt-1 font-semibold font-mono text-slate-700 tabular-nums">
                {displayPhone}
              </p>
            )}
          </div>
        </div>

        <div className="px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-sm flex items-center justify-between text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Hash className="w-3.5 h-3.5 text-slate-400" />
            <span>ID Kartu SISMA</span>
          </span>
          <span className="font-mono text-slate-700">{displayId}</span>
        </div>
      </div>

      {onClose && (
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{closeLabel}</span>
          </button>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return cardContent;
  }

  return (
    <div className="min-h-screen bg-[#ecf0f5] px-4 py-6 sm:py-10 flex flex-col justify-center">
      {cardContent}
    </div>
  );
};
