import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Crown,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { NavSection } from '../types/sisma';

export type AdminPreviewRoleId =
  | 'administrator'
  | 'kepala_majlis'
  | 'bendahara_utama'
  | 'bendahara_kegiatan'
  | 'sekretaris'
  | 'anggota';

interface RoleMenuOption {
  id: Exclude<AdminPreviewRoleId, 'administrator'>;
  label: string;
  subtitle: string;
  section: NavSection;
  icon: React.ComponentType<{ className?: string }>;
}

export const ADMIN_ROLE_MENU_OPTIONS: RoleMenuOption[] = [
  {
    id: 'kepala_majlis',
    label: 'Kepala Majlis',
    subtitle: 'Rekap & Laporan Majlis',
    section: NavSection.LAPORAN,
    icon: Crown,
  },
  {
    id: 'bendahara_utama',
    label: 'Bendahara Utama',
    subtitle: 'Kas Utama Majlis',
    section: NavSection.BENDAHARA_UTAMA,
    icon: Wallet,
  },
  {
    id: 'bendahara_kegiatan',
    label: 'Bendahara Kegiatan',
    subtitle: 'Keuangan & LPJ Kegiatan',
    section: NavSection.BENDAHARA_KEGIATAN,
    icon: FileSpreadsheet,
  },
  {
    id: 'sekretaris',
    label: 'Sekretaris',
    subtitle: 'Administrasi Sekretaris',
    section: NavSection.SEKRETARIS,
    icon: FileText,
  },
  {
    id: 'anggota',
    label: 'Anggota',
    subtitle: 'Hak Akses Anggota Majlis',
    section: NavSection.ANGGOTA,
    icon: Users,
  },
];

interface AdminRoleDropdownProps {
  selectedRole: AdminPreviewRoleId;
  onSelectRole: (roleId: AdminPreviewRoleId, targetSection: NavSection) => void;
  variant?: 'desktop' | 'mobile';
}

export const AdminRoleDropdown: React.FC<AdminRoleDropdownProps> = ({
  selectedRole,
  onSelectRole,
  variant = 'desktop',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeOption = ADMIN_ROLE_MENU_OPTIONS.find(
    (opt) => opt.id === selectedRole
  );

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleChoose = (roleId: AdminPreviewRoleId, section: NavSection) => {
    setOpen(false);
    onSelectRole(roleId, section);
  };

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5 shrink-0">
      <span
        className={
          variant === 'mobile'
            ? 'text-[11px] font-medium text-white/95 whitespace-nowrap'
            : 'text-xs font-medium text-white/95 whitespace-nowrap'
        }
      >
        Akses:
      </span>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Akses: Pilih menu peran"
        title="Pilih hak akses Kepala Majlis, Bendahara, Sekretaris, atau Anggota"
        className={
          variant === 'mobile'
            ? 'h-8 px-2.5 inline-flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold transition-colors cursor-pointer active:scale-95'
            : `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                activeOption
                  ? 'bg-[#00a65a] hover:bg-[#008d4c] border-white/35'
                  : 'bg-[#0e62a8]/90 hover:bg-[#0c538f] border-white/25'
              }`
        }
      >
        <span>{activeOption ? activeOption.label : 'Menu Peran'}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Navigasi menu jabatan"
          className="absolute right-0 top-full mt-1.5 w-64 bg-white text-slate-800 border border-slate-200 rounded-sm shadow-lg py-1 z-50 animate-sisma-fade-in"
        >
          <div className="px-3 py-1.5 border-b border-slate-100">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
              Pilih Hak Akses Peran
            </p>
          </div>
          {ADMIN_ROLE_MENU_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isSelected = selectedRole === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="menuitem"
                onClick={() => handleChoose(opt.id, opt.section)}
                className={`w-full px-3 py-2 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-sky-50 text-[#0e62a8]'
                    : 'hover:bg-slate-50 text-slate-700'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-sm flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'bg-[#1277c9] text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold truncate">
                    {opt.label}
                  </span>
                  <span className="block text-[11px] text-slate-400 truncate">
                    {opt.subtitle}
                  </span>
                </span>
                {isSelected && (
                  <Check className="w-3.5 h-3.5 text-[#1277c9] shrink-0" />
                )}
              </button>
            );
          })}
          {selectedRole !== 'administrator' && (
            <>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                role="menuitem"
                onClick={() => handleChoose('administrator', NavSection.BERANDA)}
                className="w-full px-3 py-2 text-left flex items-center gap-2.5 transition-colors cursor-pointer hover:bg-emerald-50 text-emerald-700"
              >
                <span className="w-7 h-7 rounded-sm flex items-center justify-center shrink-0 bg-emerald-100 text-emerald-700">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold truncate">
                    Administrator
                  </span>
                  <span className="block text-[11px] text-emerald-600/80 truncate">
                    Kembalikan semua akses menu
                  </span>
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
