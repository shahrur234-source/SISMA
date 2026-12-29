import React, { useEffect, useRef, useState } from 'react';
import sismaSplashV231 from '../assets/images/sisma_splash_v231_1798544525592.jpg';

export const MOBILE_SPLASH_IMAGE_PATH = sismaSplashV231;

interface MobileSplashScreenProps {
  durationMs?: number;
  onComplete: () => void;
}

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

  return (
    <div
      role="img"
      aria-label="SISMA Mobile Application"
      className={`fixed inset-0 z-[9999] bg-[#034e99] flex items-center justify-center overflow-hidden transition-opacity duration-300 ease-out select-none ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <img
        src={MOBILE_SPLASH_IMAGE_PATH}
        alt="SISMA Mobile Application"
        draggable={false}
        className="w-full h-full object-cover object-center select-none pointer-events-none"
      />
    </div>
  );
};
