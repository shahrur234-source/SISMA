import React from 'react';

interface NetworkIssueSheetProps {
  open: boolean;
  isLaptop?: boolean;
  checking?: boolean;
  hint?: string;
  onClose: () => void;
}

const NetworkIssueIllustration: React.FC = () => (
  <svg
    viewBox="0 0 220 176"
    className="w-[184px] h-[147px] mx-auto select-none"
    aria-hidden="true"
    focusable="false"
  >
    {/* Soft sky-blue organic background blob */}
    <path
      d="M111 12c27-4 53 16 61 42 7 23 19 42 15 66-5 25-32 41-59 42-22 1-42 6-62-2-23-9-38-34-36-59 1-20 13-36 27-51 15-16 28-34 54-38z"
      fill="#EAF3FE"
    />

    {/* Tiny orange X sparkle (bottom-left) */}
    <g transform="translate(50 122)" stroke="#F59318" strokeWidth="2.6" strokeLinecap="round">
      <line x1="-3.2" y1="-3.2" x2="3.2" y2="3.2" />
      <line x1="3.2" y1="-3.2" x2="-3.2" y2="3.2" />
    </g>

    {/* Tiny blue X sparkle (right) */}
    <g transform="translate(174 108)" stroke="#1E6091" strokeWidth="2.6" strokeLinecap="round">
      <line x1="-3.2" y1="-3.2" x2="3.2" y2="3.2" />
      <line x1="3.2" y1="-3.2" x2="-3.2" y2="3.2" />
    </g>

    {/* Horizontal navy bar & orange pill below speech bubble */}
    <rect x="34" y="69" width="38" height="4.8" rx="2.4" fill="#0B4A7C" />
    <rect x="76" y="69" width="9" height="4.8" rx="2.4" fill="#F59318" />

    {/* Floating speech bubble with crossed-out Wi-Fi */}
    <g transform="translate(30 22)">
      {/* Subtle orange dotted accent along right & bottom */}
      <path
        d="M50 7v22c0 3.6-2.9 6.5-6.5 6.5H42l4.5 5.2L37 35.5H8"
        fill="none"
        stroke="#F58220"
        strokeWidth="2.2"
        strokeDasharray="1.5 3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Cyan bubble body */}
      <path
        d="M7 2h35c3.9 0 7 3.1 7 7v19c0 3.9-3.1 7-7 7h-3l6.2 7.2L34 35H7c-3.9 0-7-3.1-7-7V9c0-3.9 3.1-7 7-7z"
        fill="#39C5E7"
      />
      {/* Orange bottom-right solid accent */}
      <path
        d="M49 26v2c0 3.9-3.1 7-7 7h-3l5.5 6.3"
        fill="none"
        stroke="#F58220"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 35H34"
        fill="none"
        stroke="#F58220"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* White Wi-Fi arcs */}
      <path
        d="M11 16.5c7.5-6.4 19.5-6.4 27 0"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M15.6 21.2c4.9-4.1 12.9-4.1 17.8 0"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M20.2 25.6c2.4-2 6.2-2 8.6 0"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="24.5" cy="29.1" r="2.1" fill="#FFFFFF" />
      {/* Bold diagonal slash */}
      <line
        x1="31"
        y1="7"
        x2="18.5"
        y2="30"
        stroke="#EF3E11"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </g>

    {/* Tilted dark-navy smartphone with sad face */}
    <g transform="translate(120 92) rotate(19)">
      {/* Outer dark frame */}
      <rect
        x="-38"
        y="-65"
        width="76"
        height="130"
        rx="12"
        fill="#042C47"
        stroke="#031D30"
        strokeWidth="2.5"
      />
      {/* Subtle top bezel highlight */}
      <rect x="-35.5" y="-62.5" width="71" height="125" rx="9.5" fill="none" stroke="#184C70" strokeWidth="1" />
      {/* Speaker slot */}
      <rect x="-11" y="-56" width="22" height="3.2" rx="1.6" fill="#1C5378" />
      {/* White screen */}
      <rect x="-33" y="-45" width="66" height="89" fill="#FFFFFF" />
      {/* Orange top strip inside screen */}
      <rect x="-33" y="-45" width="66" height="7.5" fill="#F59318" />

      {/* Sad worried eyebrows */}
      <path
        d="M-21 -12c3.5 3.6 9.5 4.2 13.8 1.2"
        fill="none"
        stroke="#A9D5F7"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M21 -12c-3.5 3.6-9.5 4.2-13.8 1.2"
        fill="none"
        stroke="#A9D5F7"
        strokeWidth="5"
        strokeLinecap="round"
      />

      {/* Eyes */}
      <circle cx="-13" cy="2" r="4.3" fill="#0B2235" />
      <circle cx="13" cy="2" r="4.3" fill="#0B2235" />

      {/* Small surprised/sad orange mouth */}
      <ellipse cx="0" cy="15.5" rx="2.7" ry="2.9" fill="#DC5112" />

      {/* Home button circle on chin */}
      <circle cx="0" cy="54.5" r="5.6" fill="none" stroke="#7A9CB5" strokeWidth="1.4" />
    </g>
  </svg>
);

export const NetworkIssueSheet: React.FC<NetworkIssueSheetProps> = ({
  open,
  isLaptop = false,
  checking = false,
  hint = '',
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="network-issue-title"
      aria-describedby="network-issue-desc"
      className={`fixed inset-0 z-[200] flex bg-slate-900/55 animate-sisma-backdrop ${
        isLaptop ? 'items-center justify-center p-4' : 'items-end justify-center'
      }`}
    >
      <div
        className={`w-full bg-white text-center shadow-2xl ${
          isLaptop
            ? 'max-w-[380px] rounded-2xl px-6 pt-6 pb-6 animate-sisma-page-enter'
            : 'max-w-md rounded-t-[26px] px-5 pt-3 pb-[calc(var(--safe-bottom)+1.25rem)] animate-sisma-sheet-up'
        }`}
      >
        {!isLaptop && (
          <div
            aria-hidden="true"
            className="w-11 h-1 rounded-full bg-slate-200 mx-auto mb-3"
          />
        )}

        <NetworkIssueIllustration />

        <h2
          id="network-issue-title"
          className="mt-2 text-[19px] font-bold text-[#1f2937] tracking-tight leading-snug"
        >
          Koneksi internetmu kurang baik
        </h2>

        <p
          id="network-issue-desc"
          className="mt-2 text-[13.5px] leading-[1.45] text-[#6b7280] max-w-[300px] mx-auto"
        >
          Periksa kembali koneksi internet dengan cek ulang Paket Data, Wifi atau Jaringanmu.
        </p>

        {hint && (
          <p className="mt-2.5 text-[12px] font-medium text-[#d97706] leading-snug max-w-[300px] mx-auto">
            {hint}
          </p>
        )}

        <button
          type="button"
          onClick={onClose}
          disabled={checking}
          className="mt-6 w-full h-11 rounded-lg bg-[#1277c9] hover:bg-[#0e62a8] active:scale-[0.99] disabled:opacity-70 disabled:cursor-wait text-white text-[14.5px] font-bold shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
        >
          {checking && (
            <span
              aria-hidden="true"
              className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"
            />
          )}
          {checking ? 'Memeriksa...' : 'OKE'}
        </button>
      </div>
    </div>
  );
};
