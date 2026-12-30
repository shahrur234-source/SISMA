import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SISMA_LOGO_TRANSPARENT_PATH } from './SharedUI';

export const MOBILE_SPLASH_VERSION = '2.42.0.26';

interface MobileSplashScreenProps {
  durationMs?: number;
  onComplete: () => void;
}

const TOP_WAVE_COUNT = 14;
const BOTTOM_WAVE_COUNT = 12;

const CONSTELLATION_NODES: ReadonlyArray<[number, number]> = [
  [48, 1690],
  [180, 1595],
  [330, 1665],
  [155, 1795],
  [370, 1810],
  [520, 1715],
  [685, 1790],
  [795, 1640],
  [925, 1465],
  [1045, 1555],
  [945, 1725],
  [850, 1855],
  [1055, 1825],
];

const CONSTELLATION_EDGES: ReadonlyArray<[number, number]> = [
  [0, 1],
  [0, 3],
  [1, 2],
  [1, 3],
  [2, 3],
  [2, 4],
  [2, 5],
  [3, 4],
  [4, 5],
  [5, 6],
  [5, 7],
  [6, 7],
  [6, 10],
  [6, 11],
  [7, 8],
  [7, 9],
  [7, 10],
  [8, 9],
  [9, 10],
  [9, 12],
  [10, 11],
  [10, 12],
  [11, 12],
];

export const MobileSplashScreen: React.FC<MobileSplashScreenProps> = ({
  durationMs = 2000,
  onComplete,
}) => {
  const [fadingOut, setFadingOut] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, durationMs);

    const finishTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, durationMs + 280);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(finishTimer);
    };
  }, [durationMs]);

  const topWavePaths = useMemo(
    () =>
      Array.from({ length: TOP_WAVE_COUNT }, (_, idx) => {
        const yOffset = idx * 14;
        const c1y = 180 + yOffset * 1.15;
        const c2y = 520 - yOffset * 0.45;
        const endY = 470 + yOffset * 1.3;
        return `M -40 ${310 + yOffset * 0.7} C 260 ${c1y}, 680 ${c2y}, 1140 ${endY}`;
      }),
    []
  );

  const bottomWavePaths = useMemo(
    () =>
      Array.from({ length: BOTTOM_WAVE_COUNT }, (_, idx) => {
        const yOffset = idx * 13;
        return `M -40 ${1390 + yOffset * 0.9} C 320 ${1260 + yOffset * 0.65}, 690 ${1590 + yOffset * 0.95}, 1140 ${1375 + yOffset * 1.05}`;
      }),
    []
  );

  return (
    <div
      role="img"
      aria-label={`SISMA Mobile Application Versi ${MOBILE_SPLASH_VERSION}`}
      className={`fixed inset-0 z-[9999] bg-[#04509E] flex flex-col justify-between overflow-hidden transition-opacity duration-300 ease-out select-none ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Ultra-HD Vector Background Layer */}
      <svg
        viewBox="0 0 1080 1920"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <linearGradient id="sisma-splash-bg" x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#0969C3" />
            <stop offset="48%" stopColor="#04519F" />
            <stop offset="100%" stopColor="#023D7A" />
          </linearGradient>
          <radialGradient id="sisma-splash-glow" cx="50%" cy="46%" r="55%">
            <stop offset="0%" stopColor="#1B82DF" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#04509E" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="1080" height="1920" fill="url(#sisma-splash-bg)" />
        <rect width="1080" height="1920" fill="url(#sisma-splash-glow)" />

        {/* Soft Translucent Flowing Ribbons (Top) */}
        <path
          d="M -60 -40 L 890 -40 C 660 220, 320 430, -60 540 Z"
          fill="#63B5FF"
          fillOpacity="0.11"
        />
        <path
          d="M 1140 -40 L 1140 500 C 860 390, 560 260, 290 -40 Z"
          fill="#85C7FF"
          fillOpacity="0.06"
        />

        {/* Crisp Multi-Strand Vector Waves (Top) */}
        <g fill="none" stroke="#89C9FF" strokeOpacity="0.17" strokeWidth="1.6">
          {topWavePaths.map((d, i) => (
            <path key={`tw-${i}`} d={d} />
          ))}
        </g>

        {/* Soft Translucent Curved Shape (Bottom) */}
        <path
          d="M -40 1940 L -40 1580 C 310 1760, 740 1690, 1120 1320 L 1120 1940 Z"
          fill="#55ACFF"
          fillOpacity="0.10"
        />

        {/* Crisp Multi-Strand Vector Waves (Bottom) */}
        <g fill="none" stroke="#89C9FF" strokeOpacity="0.14" strokeWidth="1.5">
          {bottomWavePaths.map((d, i) => (
            <path key={`bw-${i}`} d={d} />
          ))}
        </g>

        {/* Geometric Constellation Mesh (Bottom) */}
        <g stroke="#7AC2FF" strokeOpacity="0.18" strokeWidth="1.4">
          {CONSTELLATION_EDGES.map(([a, b], idx) => {
            const [x1, y1] = CONSTELLATION_NODES[a];
            const [x2, y2] = CONSTELLATION_NODES[b];
            return <line key={`ce-${idx}`} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </g>
        <g fill="#9AD2FF" fillOpacity="0.28">
          {CONSTELLATION_NODES.map(([cx, cy], idx) => (
            <circle key={`cn-${idx}`} cx={cx} cy={cy} r="4.2" />
          ))}
        </g>
      </svg>

      {/* Center Brand Logo & Subtitle */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 text-center">
        <svg
          viewBox="0 0 380 321"
          className="w-[128px] sm:w-[144px] h-auto drop-shadow-[0_4px_14px_rgba(0,0,0,0.16)]"
          role="img"
          aria-label="Logo SISma"
        >
          <defs>
            <mask id="sisma-splash-logo-mask">
              <image
                href={SISMA_LOGO_TRANSPARENT_PATH}
                x="0"
                y="0"
                width="380"
                height="321"
              />
            </mask>
          </defs>
          <g mask="url(#sisma-splash-logo-mask)">
            <rect x="0" y="0" width="380" height="193" fill="#FFFFFF" />
            <rect x="0" y="193" width="380" height="128" fill="#F36523" />
          </g>
        </svg>
        <p className="mt-2.5 text-[15px] sm:text-[16px] font-normal tracking-[0.025em] text-white/95 antialiased">
          Mobile Application
        </p>
      </div>

      {/* Crisp HD Version & Copyright Footer */}
      <div className="relative z-10 pb-[max(2rem,env(safe-area-inset-bottom))] pt-4 px-6 text-center space-y-1.5">
        <p className="text-[13px] font-medium tracking-[0.02em] text-white/95 tabular-nums antialiased">
          Versi {MOBILE_SPLASH_VERSION}
        </p>
        <div className="text-[11px] leading-[1.45] text-white/85 antialiased">
          <p>© 2026 Sistem Mobile (Majlis Hijratulfata)</p>
          <p>SISma | Hak Cipta Dilindungi.</p>
        </div>
      </div>
    </div>
  );
};
