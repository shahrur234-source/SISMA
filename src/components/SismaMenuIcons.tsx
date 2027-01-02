import React from 'react';

export type SismaMenuIconId =
  | 'pemberitahuan'
  | 'bendahara-utama'
  | 'bendahara-kegiatan'
  | 'sekretaris'
  | 'sk-pengurus'
  | 'sk-kepala-majlis'
  | 'sk-kepengurusan'
  | 'legalitas-organisasi'
  | 'sk-kepanitiaan'
  | 'berita-acara'
  | 'profil-majlis'
  | 'anggota'
  | 'qosidah'
  | 'kegiatan'
  | 'rutinan'
  | 'kta-digital'
  | 'inventaris'
  | 'log-kunjungan'
  | 'bantuan'
  | 'arisan'
  | 'kinerja-pengurus'
  | 'about';

interface SismaMenuIconProps {
  id: SismaMenuIconId | string;
  className?: string;
}

/**
 * Flat multi-tone vector icons designed specifically for SISMA.
 * Pairs with soft ice-blue rounded square containers (#EAF3FC).
 */
export const SismaMenuIcon: React.FC<SismaMenuIconProps> = ({
  id,
  className = 'w-8 h-8',
}) => {
  switch (id) {
    case 'pemberitahuan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path
            d="M11 10.5C9.3 12 8.2 14 8 16.3"
            stroke="#F59E0B"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path
            d="M25 10.5C26.7 12 27.8 14 28 16.3"
            stroke="#F59E0B"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.7"
          />
          <circle cx="18" cy="7.5" r="2.2" fill="#F59E0B" />
          <path
            d="M18 8.5C13.5 8.5 10.5 12 10.5 16.5V21L8.4 23.6C7.8 24.4 8.3 25.5 9.3 25.5H26.7C27.7 25.5 28.2 24.4 27.6 23.6L25.5 21V16.5C25.5 12 22.5 8.5 18 8.5Z"
            fill="#FBBF24"
          />
          <path
            d="M18 8.5C15.2 8.5 13 10.2 11.8 12.8C13.6 11.8 15.6 11.2 18 11.2C20.4 11.2 22.4 11.8 24.2 12.8C23 10.2 20.8 8.5 18 8.5Z"
            fill="#FDE68A"
            opacity="0.7"
          />
          <rect x="8.5" y="23" width="19" height="2.6" rx="1.3" fill="#F59E0B" />
          <path
            d="M14.8 26.2C15.1 28 16.4 29.2 18 29.2C19.6 29.2 20.9 28 21.2 26.2H14.8Z"
            fill="#EA580C"
          />
          <circle cx="24.5" cy="11.5" r="3" fill="#EF4444" stroke="#EAF3FC" strokeWidth="1.2" />
        </svg>
      );

    case 'bendahara-utama':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="7" y="10" width="22" height="17" rx="4.5" fill="#4ADE80" />
          <path
            d="M7 14.5C7 12.01 9.01 10 11.5 10H24.5C26.99 10 29 12.01 29 14.5V15H7V14.5Z"
            fill="#22C55E"
          />
          <rect x="20.5" y="16" width="9.5" height="6" rx="2.5" fill="#16A34A" />
          <circle cx="23.5" cy="19" r="1.4" fill="#DCFCE7" />
          <circle cx="10.5" cy="25" r="5" fill="#FFFFFF" />
          <circle cx="10.5" cy="25" r="4" fill="#22C55E" />
          <path
            d="M10.5 22.8V27.2M8.3 25H12.7"
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'bendahara-kegiatan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path
            d="M9.5 7.5H24.5C25.6 7.5 26.5 8.4 26.5 9.5V27.2L23.5 25.4L20.5 27.2L17 25.4L13.5 27.2L10.5 25.4L7.5 27.2V9.5C7.5 8.4 8.4 7.5 9.5 7.5Z"
            fill="#2DD4BF"
          />
          <rect x="11.5" y="10.5" width="11" height="5.5" rx="1.8" fill="#0F766E" opacity="0.22" />
          <text
            x="17"
            y="15"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="6.4"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            Rp
          </text>
          <rect x="11.5" y="18.2" width="11" height="2" rx="1" fill="#CCFBF1" />
          <rect x="11.5" y="21.6" width="7.2" height="2" rx="1" fill="#CCFBF1" />
          <circle cx="24.5" cy="24.5" r="5" fill="#FFFFFF" />
          <circle cx="24.5" cy="24.5" r="4.1" fill="#0D9488" />
          <path
            d="M22.6 24.5L23.9 25.8L26.5 23.2"
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'sekretaris':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="8" y="6.5" width="18" height="23" rx="3.5" fill="#38BDF8" />
          <path
            d="M20.5 6.5L26 12H22C21.17 12 20.5 11.33 20.5 10.5V6.5Z"
            fill="#0284C7"
          />
          <rect x="11.5" y="13.5" width="11" height="2.1" rx="1.05" fill="#FFFFFF" />
          <rect x="11.5" y="17.5" width="11" height="2.1" rx="1.05" fill="#E0F2FE" />
          <rect x="11.5" y="21.5" width="7.2" height="2.1" rx="1.05" fill="#E0F2FE" />
          <circle cx="24.5" cy="24.5" r="5.2" fill="#FFFFFF" />
          <circle cx="24.5" cy="24.5" r="4.2" fill="#0284C7" />
          <path
            d="M22.6 26.2L23.2 24.2L25.8 21.6L27 22.8L24.4 25.4L22.6 26.2Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'sk-pengurus':
    case 'sk-kepengurusan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="8" y="6.5" width="18.5" height="22.5" rx="3.5" fill="#A78BFA" />
          <path
            d="M8 10C8 8.07 9.57 6.5 11.5 6.5H23C24.93 6.5 26.5 8.07 26.5 10V11H8V10Z"
            fill="#7C3AED"
          />
          <rect x="11.5" y="14" width="11.5" height="2.1" rx="1.05" fill="#FFFFFF" />
          <rect x="11.5" y="18" width="9" height="2.1" rx="1.05" fill="#EDE9FE" />
          <rect x="11.5" y="22" width="6.5" height="2.1" rx="1.05" fill="#EDE9FE" />
          <path d="M22 25.2L20.5 30.2L23.7 28.6L26.9 30.2L25.4 25.2H22Z" fill="#7C3AED" />
          <circle cx="23.7" cy="23.2" r="4.6" fill="#FFFFFF" />
          <circle cx="23.7" cy="23.2" r="3.6" fill="#FBBF24" />
          <circle cx="23.7" cy="23.2" r="1.5" fill="#F59E0B" />
        </svg>
      );

    case 'sk-kepala-majlis':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="7.5" y="6.5" width="18.5" height="22.5" rx="3.5" fill="#FBBF24" />
          <path
            d="M7.5 10C7.5 8.07 9.07 6.5 11 6.5H22.5C24.43 6.5 26 8.07 26 10V11H7.5V10Z"
            fill="#D97706"
          />
          <rect x="11" y="14" width="11.5" height="2.1" rx="1.05" fill="#FFFFFF" />
          <rect x="11" y="18" width="9" height="2.1" rx="1.05" fill="#FEF3C7" />
          <rect x="11" y="22" width="6.5" height="2.1" rx="1.05" fill="#FEF3C7" />
          <circle cx="24" cy="24" r="5.6" fill="#FFFFFF" />
          <circle cx="24" cy="24" r="4.6" fill="#D97706" />
          <path
            d="M21 25.6L21.5 22.3L22.9 23.6L24 21.8L25.1 23.6L26.5 22.3L27 25.6H21Z"
            fill="#FEF3C7"
          />
        </svg>
      );

    case 'legalitas-organisasi':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="7.5" y="6.5" width="18.5" height="22.5" rx="3.5" fill="#34D399" />
          <path
            d="M7.5 10C7.5 8.07 9.07 6.5 11 6.5H22.5C24.43 6.5 26 8.07 26 10V11H7.5V10Z"
            fill="#059669"
          />
          <rect x="11" y="14" width="11.5" height="2.1" rx="1.05" fill="#FFFFFF" />
          <rect x="11" y="18" width="9" height="2.1" rx="1.05" fill="#D1FAE5" />
          <rect x="11" y="22" width="6.5" height="2.1" rx="1.05" fill="#D1FAE5" />
          <path
            d="M24 18.2L29.2 20.1V24.1C29.2 27.1 27 29.4 24 30.3C21 29.4 18.8 27.1 18.8 24.1V20.1L24 18.2Z"
            fill="#FFFFFF"
          />
          <path
            d="M24 19.3L28.2 20.85V24.05C28.2 26.5 26.4 28.4 24 29.2C21.6 28.4 19.8 26.5 19.8 24.05V20.85L24 19.3Z"
            fill="#059669"
          />
          <path
            d="M22.2 24.2L23.5 25.5L26 22.9"
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'sk-kepanitiaan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="7.5" y="7.5" width="18.5" height="21.5" rx="3.5" fill="#38BDF8" />
          <rect x="12.2" y="5.5" width="9.1" height="4.4" rx="2.1" fill="#0284C7" />
          <rect x="11" y="13.5" width="11.5" height="2.1" rx="1.05" fill="#FFFFFF" />
          <rect x="11" y="17.5" width="9.2" height="2.1" rx="1.05" fill="#E0F2FE" />
          <rect x="11" y="21.5" width="6.5" height="2.1" rx="1.05" fill="#E0F2FE" />
          <circle cx="24" cy="24.2" r="5.4" fill="#FFFFFF" />
          <circle cx="24" cy="24.2" r="4.4" fill="#F97316" />
          <circle cx="24" cy="22.7" r="1.4" fill="#FFFFFF" />
          <path
            d="M21.4 26.6C21.7 25.1 22.7 24.4 24 24.4C25.3 24.4 26.3 25.1 26.6 26.6H21.4Z"
            fill="#FFEDD5"
          />
        </svg>
      );

    case 'berita-acara':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="10.5" y="5.5" width="17" height="21" rx="3.2" fill="#FDA4AF" />
          <rect x="7" y="8" width="18" height="21.5" rx="3.2" fill="#FB7185" />
          <path
            d="M7 11.2C7 9.43 8.43 8 10.2 8H21.8C23.57 8 25 9.43 25 11.2V12.5H7V11.2Z"
            fill="#E11D48"
          />
          <rect x="10.4" y="15.2" width="11.2" height="2" rx="1" fill="#FFFFFF" />
          <rect x="10.4" y="19" width="8.6" height="2" rx="1" fill="#FFE4E6" />
          <rect x="10.4" y="22.8" width="6.2" height="2" rx="1" fill="#FFE4E6" />
          <circle cx="24.2" cy="24.4" r="5.2" fill="#FFFFFF" />
          <circle cx="24.2" cy="24.4" r="4.2" fill="#E11D48" />
          <path
            d="M22.2 24.4L23.6 25.8L26.3 23.1"
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'profil-majlis':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="17.2" y="5.5" width="1.6" height="4" rx="0.8" fill="#FBBF24" />
          <circle cx="18" cy="5.5" r="1.6" fill="#F59E0B" />
          <path
            d="M18 8.5C13 11.5 10 14.8 10 18.5V19H26V18.5C26 14.8 23 11.5 18 8.5Z"
            fill="#F472B6"
          />
          <rect x="7" y="18" width="22" height="10.5" rx="2.5" fill="#EC4899" />
          <rect x="7" y="17.5" width="22" height="2.2" rx="1.1" fill="#F9A8D4" />
          <path
            d="M14.5 28.5V23.2C14.5 21.27 16.07 19.7 18 19.7C19.93 19.7 21.5 21.27 21.5 23.2V28.5H14.5Z"
            fill="#FFFFFF"
          />
          <circle cx="11.2" cy="23.2" r="1.6" fill="#FCE7F3" />
          <circle cx="24.8" cy="23.2" r="1.6" fill="#FCE7F3" />
          <rect x="6" y="27.5" width="24" height="2" rx="1" fill="#DB2777" />
        </svg>
      );

    case 'anggota':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <circle cx="23.5" cy="13.5" r="4" fill="#60A5FA" />
          <path
            d="M18.2 26.5C18.5 22.2 20.8 19.5 24 19.5C27.2 19.5 29.4 22.2 29.8 26.5H18.2Z"
            fill="#3B82F6"
          />
          <circle cx="14" cy="12.5" r="5" fill="#818CF8" />
          <path
            d="M6.5 27.5C6.8 22 10 18.8 14 18.8C18 18.8 21.2 22 21.5 27.5C21.5 28.33 20.83 29 20 29H8C7.17 29 6.5 28.33 6.5 27.5Z"
            fill="#4F46E5"
          />
          <path
            d="M11.6 19.1L14 22.2L16.4 19.1"
            fill="#C7D2FE"
          />
        </svg>
      );

    case 'qosidah':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="7" y="7" width="22" height="22" rx="11" fill="#34D399" />
          <rect x="9.8" y="9.8" width="16.4" height="16.4" rx="8.2" fill="#10B981" />
          <path
            d="M16 21.5V13.6L22.5 12V19.5"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="14.2" cy="21.5" r="2.1" fill="#FFFFFF" />
          <circle cx="20.7" cy="19.8" r="2.1" fill="#FFFFFF" />
          <circle cx="27.5" cy="9" r="2.2" fill="#FDE047" />
        </svg>
      );

    case 'kegiatan':
    case 'rutinan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="7" y="9.5" width="22" height="19.5" rx="4" fill="#FBBF24" />
          <path
            d="M7 13.5C7 11.29 8.79 9.5 11 9.5H25C27.21 9.5 29 11.29 29 13.5V15H7V13.5Z"
            fill="#F59E0B"
          />
          <rect x="11.5" y="6.8" width="2.8" height="5.2" rx="1.4" fill="#EA580C" />
          <rect x="21.7" y="6.8" width="2.8" height="5.2" rx="1.4" fill="#EA580C" />
          <rect x="10.5" y="17.8" width="4.2" height="3.2" rx="1" fill="#FFFFFF" />
          <rect x="16" y="17.8" width="4.2" height="3.2" rx="1" fill="#FEF3C7" />
          <rect x="21.5" y="17.8" width="4.2" height="3.2" rx="1" fill="#FEF3C7" />
          <rect x="10.5" y="22.4" width="4.2" height="3.2" rx="1" fill="#FEF3C7" />
          <rect x="16" y="22.4" width="4.2" height="3.2" rx="1" fill="#FFFFFF" />
          <circle cx="25" cy="25.2" r="4.8" fill="#FFFFFF" />
          <circle cx="25" cy="25.2" r="3.9" fill="#0EA5E9" />
          <path
            d="M23.1 25.2L24.4 26.5L27 23.9"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'kta-digital':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="5.5" y="9.5" width="25" height="17" rx="4" fill="#38BDF8" />
          <path
            d="M5.5 13.5C5.5 11.29 7.29 9.5 9.5 9.5H26.5C28.71 9.5 30.5 11.29 30.5 13.5V14.5H5.5V13.5Z"
            fill="#0284C7"
          />
          <rect x="8.8" y="17" width="6.5" height="6.5" rx="1.5" fill="#FFFFFF" />
          <rect x="10.1" y="18.3" width="1.8" height="1.8" rx="0.4" fill="#0284C7" />
          <rect x="12.3" y="18.3" width="1.7" height="1.7" rx="0.4" fill="#0284C7" />
          <rect x="10.1" y="20.6" width="1.7" height="1.7" rx="0.4" fill="#0284C7" />
          <rect x="12.4" y="20.6" width="1.6" height="1.6" rx="0.4" fill="#38BDF8" />
          <rect x="17.8" y="17.4" width="9.2" height="2.2" rx="1.1" fill="#FFFFFF" />
          <rect x="17.8" y="21.1" width="6.2" height="2" rx="1" fill="#E0F2FE" />
          <circle cx="26.2" cy="12" r="1.3" fill="#BAE6FD" />
        </svg>
      );

    case 'inventaris':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path
            d="M18 6.5L28.5 11.8L18 17.1L7.5 11.8L18 6.5Z"
            fill="#FDBA74"
          />
          <path
            d="M7.5 11.8L18 17.1V29.2L7.5 23.9V11.8Z"
            fill="#F97316"
          />
          <path
            d="M28.5 11.8L18 17.1V29.2L28.5 23.9V11.8Z"
            fill="#EA580C"
          />
          <path
            d="M13 9.2L23.5 14.5L20.7 15.9L10.2 10.6L13 9.2Z"
            fill="#FFFFFF"
            opacity="0.7"
          />
          <path
            d="M21 20.6L26 18.1V20.9L21 23.4V20.6Z"
            fill="#FED7AA"
          />
        </svg>
      );

    case 'log-kunjungan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="8.5" y="7.5" width="18" height="21.5" rx="3.5" fill="#22D3EE" />
          <rect x="13" y="5.5" width="9" height="4.2" rx="2" fill="#0891B2" />
          <circle cx="15" cy="15.2" r="2.6" fill="#FFFFFF" />
          <path
            d="M11.2 21.6C11.4 19.6 13 18.4 15 18.4C17 18.4 18.6 19.6 18.8 21.6H11.2Z"
            fill="#E0F2FE"
          />
          <rect x="19.8" y="13.8" width="3.8" height="2" rx="1" fill="#FFFFFF" />
          <rect x="19.8" y="17.2" width="3.8" height="2" rx="1" fill="#CFFAFE" />
          <circle cx="24.8" cy="24.6" r="5" fill="#FFFFFF" />
          <circle cx="24.8" cy="24.6" r="4.1" fill="#16A34A" />
          <path
            d="M22.9 24.6L24.2 25.9L26.8 23.3"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'bantuan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path
            d="M9.5 18.5C9.5 13.53 13.31 9.5 18 9.5C22.69 9.5 26.5 13.53 26.5 18.5"
            stroke="#0EA5E9"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <rect x="6.5" y="16.5" width="5.6" height="8.5" rx="2.8" fill="#0284C7" />
          <rect x="23.9" y="16.5" width="5.6" height="8.5" rx="2.8" fill="#0284C7" />
          <path
            d="M26.2 24C26.2 26.4 23.5 28 20 28H18"
            stroke="#0284C7"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <rect x="15.4" y="26.2" width="4.8" height="3.2" rx="1.6" fill="#38BDF8" />
          <circle cx="18" cy="18.2" r="4.4" fill="#38BDF8" opacity="0.25" />
          <circle cx="18" cy="18.2" r="2.2" fill="#0EA5E9" />
        </svg>
      );

    case 'arisan':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path
            d="M18 28.5V20"
            stroke="#EA580C"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M18 24.5C13.5 24.5 10.5 22.8 9.5 19.5C13.2 19.2 16 20.8 18 24.5Z"
            fill="#FB923C"
          />
          <path
            d="M18 24.5C22.5 24.5 25.5 22.8 26.5 19.5C22.8 19.2 20 20.8 18 24.5Z"
            fill="#F97316"
          />
          <circle cx="18" cy="13.5" r="7" fill="#F97316" />
          <circle cx="18" cy="13.5" r="5.3" fill="#FDBA74" opacity="0.45" />
          <text
            x="18"
            y="16"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="7.4"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            Rp
          </text>
        </svg>
      );

    case 'kinerja-pengurus':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="7" width="24" height="22" rx="5" fill="#DBEAFE" />
          <rect x="10" y="19" width="4" height="7" rx="1.6" fill="#38BDF8" />
          <rect x="16" y="14.5" width="4" height="11.5" rx="1.6" fill="#1277C9" />
          <rect x="22" y="11" width="4" height="15" rx="1.6" fill="#10B981" />
          <path
            d="M10 15.5L16.5 11.2L22 13L26 8.8"
            stroke="#0F766E"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="26" cy="8.8" r="2.2" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.2" />
        </svg>
      );

    case 'about':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <circle cx="18" cy="18" r="10.5" fill="#6366F1" />
          <path
            d="M11 12.6C12.8 10.1 15.3 8.8 18 8.8C20.7 8.8 23.2 10.1 25 12.6C23.1 11.4 20.6 10.7 18 10.7C15.4 10.7 12.9 11.4 11 12.6Z"
            fill="#A5B4FC"
            opacity="0.55"
          />
          <circle cx="18" cy="12.6" r="1.75" fill="#FFFFFF" />
          <rect x="16.45" y="16" width="3.1" height="8.2" rx="1.55" fill="#FFFFFF" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="8" y="8" width="20" height="20" rx="6" fill="#38BDF8" />
          <circle cx="18" cy="18" r="5" fill="#FFFFFF" />
        </svg>
      );
  }
};
