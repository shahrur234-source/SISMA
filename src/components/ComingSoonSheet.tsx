import React, { useEffect } from 'react';

interface ComingSoonSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  message?: string;
  buttonLabel?: string;
}

const ComingSoonIllustration: React.FC = () => (
  <svg
    viewBox="0 0 320 236"
    className="w-full max-w-[300px] h-auto mx-auto block select-none"
    aria-hidden="true"
    focusable="false"
  >
    {/* Hanging strings from top edge */}
    <line x1="114" y1="0" x2="114" y2="82" stroke="#85D0EB" strokeWidth="2.4" />
    <line x1="216" y1="0" x2="216" y2="96" stroke="#85D0EB" strokeWidth="2.4" />

    {/* Soft pale-blue organic ground backdrop */}
    <path
      d="M28 228c-6 0-11-5-10-12 4-24 10-50 31-59 18-7 34-3 48-19 20-23 50-35 80-33 27 2 50-10 70 8 15 14 21 38 35 53 14 14 24 27 24 47 0 9-6 15-14 15H28z"
      fill="#EDF6FD"
    />

    {/* Golden-orange sun */}
    <defs>
      <linearGradient id="sismaCsSun" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FCD05C" />
        <stop offset="100%" stopColor="#F58D32" />
      </linearGradient>
    </defs>
    <circle cx="80" cy="64" r="18" fill="url(#sismaCsSun)" />

    {/* Clouds */}
    <g fill="#DBF0FC">
      {/* Top cloud */}
      <path d="M161 58h34c5 0 8-3 8-7s-4-7-8-7c-1-6-6-10-12-10-5 0-9 3-11 7-2-1-4-1-6-1-5 0-9 4-9 9s4 9 4 9z" />
      {/* Left cloud */}
      <path d="M36 108h29c4 0 7-3 7-6s-3-6-7-6c-1-5-5-9-10-9-4 0-8 3-9 6-2-1-4-1-5-1-5 0-8 3-8 8 0 6 3 10 3 10z" />
      {/* Right cloud */}
      <path d="M242 117h31c4 0 7-3 7-6s-3-6-7-6c-1-5-5-9-10-9-4 0-8 2-10 6-1-1-3-1-5-1-4 0-8 3-8 8 0 5 2 8 2 8z" />
    </g>

    {/* Tilted hanging browser card: COMING SOON */}
    <g transform="translate(160 120) rotate(5.5)">
      <rect x="-60" y="-48" width="120" height="90" rx="8" fill="#DCF1FC" />
      {/* Dark navy window header */}
      <path
        d="M-60 -40c0-4.4 3.6-8 8-8h104c4.4 0 8 3.6 8 8v10H-60v-10z"
        fill="#043353"
      />
      {/* Browser dots */}
      <circle cx="-48" cy="-39" r="3" fill="#B6E1F5" />
      <circle cx="-37" cy="-39" r="3" fill="#F2C89B" />
      <circle cx="-26" cy="-39" r="3" fill="#F9CE59" />
      {/* Text */}
      <text
        x="0"
        y="-4"
        textAnchor="middle"
        fill="#70C5E6"
        fontSize="24"
        fontWeight="800"
        letterSpacing="1"
        fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
      >
        COMING
      </text>
      <text
        x="0"
        y="24"
        textAnchor="middle"
        fill="#70C5E6"
        fontSize="25"
        fontWeight="800"
        letterSpacing="1.2"
        fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
      >
        SOON
      </text>
    </g>

    {/* Potted plant on left */}
    <g transform="translate(50 156)">
      {/* Leaves */}
      <path d="M18 48C4 37-2 22 4 10c10 11 16 25 14 38z" fill="#69BFE0" />
      <path d="M22 48C14 30 14 14 25 0c6 15 6 33-3 48z" fill="#8CD5EE" />
      <path d="M25 48c3-14 11-26 24-34-1 16-8 29-24 34z" fill="#4BA8D1" />
      <path d="M17 49c-9-4-16-10-19-18 8 2 14 7 19 18z" fill="#9BDDF3" />
      {/* Pot */}
      <path d="M6 48h28l-4 24H10L6 48z" fill="#FBB94C" />
      <rect x="4" y="45" width="32" height="5" rx="2" fill="#F79B32" />
    </g>

    {/* Standing person scratching head */}
    <g transform="translate(86 113)">
      {/* Back arm on hip */}
      <path
        d="M17 26L4 40l10 16"
        fill="none"
        stroke="#2DD2DF"
        strokeWidth="7.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Right arm raised to head */}
      <path
        d="M31 27l13-11-10-7"
        fill="none"
        stroke="#2DD2DF"
        strokeWidth="7.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Hand near head */}
      <circle cx="33" cy="9" r="3.6" fill="#FCD4BD" />
      {/* Legs */}
      <path
        d="M17 62L14 115"
        stroke="#043A6B"
        strokeWidth="9.5"
        strokeLinecap="round"
      />
      <path
        d="M27 62l11 53"
        stroke="#084C87"
        strokeWidth="9.5"
        strokeLinecap="round"
      />
      {/* Shoes */}
      <path d="M8 115h10l3 4H8v-4z" fill="#1791DC" />
      <path d="M33 115h10l4 4H33v-4z" fill="#1791DC" />
      {/* Waistband */}
      <rect x="13" y="57" width="21" height="8" rx="3" fill="#043A6B" />
      {/* Torso / Shirt */}
      <path
        d="M14 23c0-3 3-5 6-5h11c3 0 6 2 6 5l-2 36H13l1-36z"
        fill="#28CBD8"
      />
      {/* Neck & Head */}
      <rect x="22" y="13" width="6" height="7" rx="2" fill="#FCD4BD" />
      <circle cx="25" cy="9.5" r="7" fill="#FCD4BD" />
      {/* Hair */}
      <path
        d="M18 9c0-5 4-8 9-7 3 .5 5 2 5 4-3-1-6 0-8 1-1 3-1 5-3 6-2-1-3-2-3-4z"
        fill="#043353"
      />
    </g>

    {/* Construction barrier */}
    <g transform="translate(132 162)">
      {/* Legs */}
      <rect x="9" y="34" width="6.5" height="33" rx="2" fill="#0E5A94" />
      <rect x="74" y="34" width="6.5" height="33" rx="2" fill="#0E5A94" />
      {/* Warning beacon lights */}
      <circle cx="12.2" cy="4" r="7" fill="#F6931E" />
      <circle cx="12.2" cy="4" r="3.2" fill="#4BA8D1" />
      <rect x="9.5" y="10" width="5.5" height="4" fill="#F6931E" />

      <circle cx="77.2" cy="4" r="7" fill="#F6931E" />
      <circle cx="77.2" cy="4" r="3.2" fill="#4BA8D1" />
      <rect x="74.5" y="10" width="5.5" height="4" fill="#F6931E" />

      {/* Barrier board with orange/blue diagonal stripes */}
      <clipPath id="sismaBarrierClip">
        <rect x="0" y="13" width="90" height="23" rx="2.5" />
      </clipPath>
      <rect x="0" y="13" width="90" height="23" rx="2.5" fill="#F78E1E" />
      <g clipPath="url(#sismaBarrierClip)" fill="#16609B">
        <polygon points="8,13 21,13 10,36 -3,36" />
        <polygon points="31,13 44,13 33,36 20,36" />
        <polygon points="54,13 67,13 56,36 43,36" />
        <polygon points="77,13 90,13 79,36 66,36" />
      </g>
    </g>

    {/* Traffic cone */}
    <g transform="translate(230 183)">
      <clipPath id="sismaConeClip">
        <polygon points="18,0 24,0 38,41 4,41" />
      </clipPath>
      <polygon points="18,0 24,0 38,41 4,41" fill="#F78E1E" />
      <g clipPath="url(#sismaConeClip)">
        <rect x="0" y="15" width="42" height="7" fill="#16609B" />
        <rect x="0" y="29" width="42" height="6" fill="#16609B" />
      </g>
      <rect x="0" y="40" width="42" height="6" rx="2" fill="#6BB6E3" />
    </g>

    {/* Ground baseline shadow */}
    <line x1="22" y1="229" x2="296" y2="229" stroke="#DCECF8" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);

export const ComingSoonSheet: React.FC<ComingSoonSheetProps> = ({
  open,
  onClose,
  title = 'Mohon Maaf',
  message = 'Fitur ini akan segera hadir di SISMA. Terimakasih atas pengertiannya.',
  buttonLabel = "Baiklah :')",
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coming-soon-title"
      aria-describedby="coming-soon-desc"
      className="fixed inset-0 z-[125] flex items-center justify-center p-4 bg-slate-900/60 animate-sisma-backdrop"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[360px] rounded-2xl bg-white px-6 pt-0 pb-6 text-center shadow-2xl overflow-hidden animate-sisma-page-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <ComingSoonIllustration />

        <h2
          id="coming-soon-title"
          className="mt-4 text-[21px] font-bold text-[#0F76C9] tracking-tight leading-snug"
        >
          {title}
        </h2>

        <p
          id="coming-soon-desc"
          className="mt-2 text-[13.5px] leading-[1.45] text-[#374151] max-w-[290px] mx-auto"
        >
          {message}
        </p>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full h-11 rounded-md bg-[#0B71C4] hover:bg-[#095EA3] active:scale-[0.99] text-white text-[14.5px] font-bold shadow-sm transition-all cursor-pointer"
        >
          {buttonLabel}
        </button>
      </div>
    </div>
  );
};
