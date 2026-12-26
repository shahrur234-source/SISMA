import React from 'react';
import { MemberRecord } from '../types/sisma';
import {
  Modal,
  SismaLogo,
  UserAvatar,
} from './SharedUI';

interface DigitalKtaModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: MemberRecord | null;
  organizationName: string;
  period: string;
  avatarUrl?: string;
}

export interface DigitalKtaCardProps {
  member: MemberRecord | null;
  organizationName: string;
  period: string;
  avatarUrl?: string;
}

export const DigitalKtaCard: React.FC<DigitalKtaCardProps> = ({
  member,
  organizationName,
  period,
  avatarUrl = '',
}) => {
  if (!member) return null;

  const isMemberActive = member.status === 'Aktif';
  const statusLabel = isMemberActive ? 'Aktif' : 'Non-Aktif';

  const statusTone = isMemberActive
    ? 'bg-emerald-50 text-[#008d4c] border-emerald-200'
    : 'bg-slate-100 text-slate-600 border-slate-200';

  const statusTextColor = isMemberActive ? 'text-[#008d4c]' : 'text-slate-600';

  return (
    <div className="w-full">
      {/* KTA Digital Landscape Card (2-column horizontal ID card on HP & Desktop) */}
      <div
        id="sisma-digital-kta-card"
        className="w-full border border-slate-300 rounded-md overflow-hidden bg-white shadow-sm"
      >
        {/* Card Header */}
        <div className="bg-gradient-to-r from-[#0e62a8] to-[#083b6e] px-3 py-2.5 sm:px-5 sm:py-3.5 text-white border-b-[3px] sm:border-b-4 border-sky-400">
          <div className="flex items-start sm:items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <div className="shrink-0">
                <SismaLogo sizeClass="w-8 h-8 sm:w-11 sm:h-11" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[8.5px] sm:text-[10px] font-bold tracking-[0.06em] sm:tracking-[0.14em] text-sky-200 uppercase leading-tight break-words">
                  Kartu Tanda Anggota Digital
                </p>
                <h3 className="text-[13px] sm:text-lg font-bold tracking-tight leading-snug break-words">
                  {organizationName || 'Majlis Hijratulfata'}
                </h3>
                <p className="text-[10px] sm:text-xs text-sky-100/90 font-mono tabular-nums leading-tight break-words">
                  SISMA · Periode {period || '-'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Landscape 2-Column Card Body: Identity | 3x4 Photo */}
        <div className="p-3.5 sm:p-5 grid grid-cols-[1fr_auto] gap-3.5 sm:gap-6 items-center">
          {/* Left: Member Identity Details */}
          <div className="min-w-0 space-y-2 sm:space-y-2.5 text-left">
            <div>
              <p className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Nama Lengkap
              </p>
              <p className="text-sm sm:text-lg font-bold text-[#222d32] uppercase leading-tight break-words">
                {member.name}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <div className="min-w-0">
                <p className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                  Nomor Induk (NIA)
                </p>
                <p className="text-xs sm:text-sm font-bold font-mono text-[#0e62a8] tabular-nums truncate">
                  {member.nia || '-'}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                  Keanggotaan
                </p>
                <p className={`text-xs sm:text-sm font-bold truncate ${statusTextColor}`}>
                  Status : {statusLabel}
                </p>
              </div>
            </div>

            <div className="min-w-0">
              <p className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Jabatan &amp; Divisi
              </p>
              <p className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                {member.position}
              </p>
              <p className="text-[11px] sm:text-xs text-slate-600 truncate">
                {member.division}
              </p>
            </div>
          </div>

          {/* Right: 3x4 Portrait Photo + Status */}
          <div className="flex flex-col items-center gap-2 shrink-0">
            <UserAvatar
              src={avatarUrl}
              name={member.name}
              shape="portrait3x4"
              sizeClass="w-[68px] sm:w-[96px] ring-2 ring-[#1277c9]/25 shadow-xs"
            />
            <span
              className={`inline-block px-2 sm:px-2.5 py-0.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-wide border rounded-sm ${statusTone}`}
            >
              {statusLabel}
            </span>
          </div>
        </div>

        {/* Card Footer */}
        <div className="px-3.5 py-2 sm:px-5 sm:py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] text-slate-500">
          <span className="truncate">{member.email || '-'}</span>
          <span className="font-mono tabular-nums shrink-0">{member.phone || '-'}</span>
        </div>
      </div>
    </div>
  );
};

export const DigitalKtaModal: React.FC<DigitalKtaModalProps> = ({
  isOpen,
  onClose,
  member,
  organizationName,
  period,
  avatarUrl = '',
}) => {
  if (!isOpen || !member) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Kartu Tanda Anggota (KTA) Digital"
      maxWidthClass="max-w-2xl"
    >
      <DigitalKtaCard
        member={member}
        organizationName={organizationName}
        period={period}
        avatarUrl={avatarUrl}
      />
    </Modal>
  );
};
