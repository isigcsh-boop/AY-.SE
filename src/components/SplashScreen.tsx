import { useCallback, useEffect, useRef, useState } from 'react';
import { BrandLogo } from './BrandLogo.tsx';

interface SplashScreenProps {
  onFinish: () => void;
}

/**
 * Luxury app-style splash intro featuring the transparent metallic gold AY SE logo,
 * a masked champagne light sheen sweeping exclusively across the emblem, a hairline
 * gold divider, and a smooth fade-and-scale reveal into the live storefront.
 */
export function SplashScreen({ onFinish }: SplashScreenProps) {
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(false);
  const finishTimerRef = useRef<number | null>(null);
  const leaveTimerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setLeaving(true);
    if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
    finishTimerRef.current = window.setTimeout(() => {
      onFinish();
    }, 520);
  }, [onFinish]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const holdMs = prefersReduced ? 1200 : 9480;
    leaveTimerRef.current = window.setTimeout(dismiss, holdMs);

    return () => {
      if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
      if (finishTimerRef.current !== null) window.clearTimeout(finishTimerRef.current);
    };
  }, [dismiss]);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="الدخول إلى متجر AY SE Crochet"
      onClick={dismiss}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
          e.preventDefault();
          dismiss();
        }
      }}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 cursor-pointer select-none overflow-hidden transition-[opacity,transform] duration-[520ms] ease-[cubic-bezier(0.16,1,0.3,1)] bg-[#FAF8F4] dark:bg-[#110D0A] ${
        leaving ? 'opacity-0 scale-[1.035] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle radial golden aura */}
      <div
        aria-hidden="true"
        className="splash-aura pointer-events-none absolute w-[min(92vw,520px)] h-[min(92vw,520px)] rounded-full"
      />

      {/* Center lockup */}
      <div className="relative z-10 flex flex-col items-center">
        {/* Metallic gold logo + masked foil light sweep */}
        <div className="splash-logo-wrap relative w-56 sm:w-64 md:w-72">
          <BrandLogo variant="full" className="w-full h-auto" />

          {/* Light-mode masked shimmer */}
          <div
            aria-hidden="true"
            className="splash-sheen splash-sheen-light pointer-events-none absolute inset-0 block dark:hidden"
          />
          {/* Dark-mode masked shimmer */}
          <div
            aria-hidden="true"
            className="splash-sheen splash-sheen-dark pointer-events-none absolute inset-0 hidden dark:block"
          />
        </div>

        {/* Hairline gold divider expanding from center */}
        <div
          aria-hidden="true"
          className="splash-line mt-5 h-px w-32 sm:w-40 bg-gradient-to-r from-transparent via-[#966B20] dark:via-[#E3BD6E] to-transparent"
        />

        {/* Quiet subtitle */}
        <p className="splash-tagline mt-3.5 text-xs sm:text-sm font-medium tracking-wide text-[#6B5C50] dark:text-[#D9C7AE]">
          كروشيه هاند ميد · صُنع بحب في مصر
        </p>

        {/* Minimal shimmer loading bar synced to 10s duration */}
        <div
          aria-hidden="true"
          className="splash-progress-track mt-7 w-32 h-[2px] rounded-full overflow-hidden bg-[#E7DFD3] dark:bg-[#2E231C]"
        >
          <div className="splash-progress-bar h-full w-full origin-right bg-gradient-to-l from-[#B88938] via-[#8F641D] to-[#D4A448] dark:from-[#F8E3A6] dark:via-[#D4A246] dark:to-[#F1D489]" />
        </div>

        {/* Quiet tap-to-enter hint for returning visitors */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismiss();
          }}
          className="splash-tagline mt-6 min-h-[40px] px-5 py-1.5 text-xs font-medium text-[#6B5C50] dark:text-[#D9C7AE] border border-[#D8CCB9] dark:border-[#423328] rounded-xl hover:border-[#966B20] dark:hover:border-[#E3BD6E] hover:text-[#1B1511] dark:hover:text-[#F7F0E6] transition-colors cursor-pointer"
        >
          دخول المتجر
        </button>
      </div>
    </div>
  );
}
