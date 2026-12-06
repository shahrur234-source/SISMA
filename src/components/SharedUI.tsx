import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  PlayCircle,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { ActivityStatus, AssetCondition, MemberStatus } from '../types/sisma';

export function formatIndonesianDate(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatRupiah(amount: number): string {
  if (!amount) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function isManagerRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r) return false;
  return (
    r.includes('admin') ||
    r.includes('pengurus') ||
    r.includes('ketua') ||
    r.includes('wakil') ||
    r.includes('sekretaris') ||
    r.includes('bendahara') ||
    r.includes('koordinator')
  );
}

export function isBroadcastRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r || r.includes('anggota')) return false;
  return (
    r.includes('admin') ||
    r.includes('pengurus') ||
    r.includes('ketua') ||
    r.includes('wakil') ||
    r.includes('sekretaris') ||
    r.includes('bendahara')
  );
}

export function useIsLaptopLayout(): boolean {
  const checkIsLaptop = () => {
    if (typeof window === 'undefined') return true;
    const width = window.innerWidth;
    if (width >= 1280) return true;
    if (width >= 1024) {
      const isCoarseOnly =
        window.matchMedia('(pointer: coarse)').matches &&
        !window.matchMedia('(any-pointer: fine)').matches;
      return !isCoarseOnly;
    }
    return false;
  };

  const [isLaptop, setIsLaptop] = useState<boolean>(checkIsLaptop);

  useEffect(() => {
    const update = () => setIsLaptop(checkIsLaptop());
    update();
    window.addEventListener('resize', update);
    const coarseMq = window.matchMedia('(pointer: coarse)');
    coarseMq.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      coarseMq.removeEventListener?.('change', update);
    };
  }, []);

  return isLaptop;
}

const AVATAR_STORAGE_KEY = 'sisma_user_avatars_v1';

export function getSavedUserAvatar(email: string): string | null {
  const key = email.trim().toLowerCase();
  if (!key) return null;
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[key] === 'string' ? map[key] : null;
  } catch {
    return null;
  }
}

export function saveUserAvatar(email: string, dataUrl: string): boolean {
  const key = email.trim().toLowerCase();
  if (!key) return false;
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[key] = dataUrl;
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function removeSavedUserAvatar(email: string): void {
  const key = email.trim().toLowerCase();
  if (!key) return;
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, string>;
    delete map[key];
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

interface UserAvatarProps {
  src: string;
  name: string;
  sizeClass?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  sizeClass = 'w-10 h-10',
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  if (hasError || !src) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-[#0f72c3] text-white flex items-center justify-center font-semibold text-xs shrink-0 select-none border border-white/25`}
        aria-label={name}
      >
        {initials || <User className="w-4 h-4" />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Foto profil ${name}`}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`${sizeClass} rounded-full object-cover shrink-0 border border-white/25 bg-[#0f72c3]`}
    />
  );
};

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 modal-safe-pad"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div
        className={`w-full ${maxWidthClass} bg-white rounded-sm border border-slate-200 shadow-lg overflow-hidden`}
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f72c3] text-white">
          <h2 id="modal-title" className="text-base font-semibold tracking-tight">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            aria-label="Tutup jendela"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 max-h-[78dvh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Hapus Data',
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidthClass="max-w-md">
      <div className="space-y-4">
        <div className="flex items-start gap-3 text-slate-700">
          <AlertTriangle className="w-5 h-5 text-[#dd4b39] shrink-0 mt-0.5" />
          <p className="text-sm leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="px-4 py-2 text-sm font-medium text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export const ActivityStatusText: React.FC<{ status: ActivityStatus }> = ({ status }) => {
  if (status === 'Selesai') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Selesai</span>
      </span>
    );
  }
  if (status === 'Berlangsung') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
        <PlayCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Berlangsung</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0f72c3]">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Terjadwal</span>
    </span>
  );
};

export const MemberStatusText: React.FC<{ status: MemberStatus }> = ({ status }) => {
  if (status === 'Aktif') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Aktif</span>
      </span>
    );
  }
  if (status === 'Cuti') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Cuti</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
      <User className="w-3.5 h-3.5 shrink-0" />
      <span>Alumni</span>
    </span>
  );
};

export const AssetConditionText: React.FC<{ condition: AssetCondition }> = ({ condition }) => {
  if (condition === 'Baik') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Baik</span>
      </span>
    );
  }
  if (condition === 'Perlu Perawatan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#dd4b39]">
        <Wrench className="w-3.5 h-3.5 shrink-0" />
        <span>Perlu Perawatan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Dipinjam</span>
    </span>
  );
};

export const SISMA_LOGO_PATH = '/assets/aistudio/sisma-logo.png?v=2';

export const SismaLogo: React.FC<{ sizeClass?: string }> = ({
  sizeClass = 'w-10 h-10',
}) => {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <span className="font-display text-lg font-bold italic tracking-tight text-white whitespace-nowrap shrink-0">
        SISMA
      </span>
    );
  }

  return (
    <span
      className={`${sizeClass} inline-flex items-center justify-center shrink-0`}
    >
      <img
        src={SISMA_LOGO_PATH}
        alt="Logo SISMA"
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className="w-full h-full object-contain drop-shadow-xs"
      />
    </span>
  );
};

