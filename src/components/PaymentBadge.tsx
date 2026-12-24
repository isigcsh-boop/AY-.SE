import type { PaymentMethod } from '../types.ts';

interface PaymentBadgeProps {
  method: PaymentMethod;
  size?: 'sm' | 'md';
}

/**
 * Crisp, compact vector badges for checkout payment methods (Vodafone Cash,
 * Etisalat Cash, WhatsApp, and Cash on Delivery) that render sharply on both
 * light and dark themes at retina resolution.
 */
export function PaymentBadge({ method, size = 'md' }: PaymentBadgeProps) {
  const boxClass = size === 'sm' ? 'w-6 h-6 rounded-md' : 'w-8 h-8 rounded-lg';
  const iconClass = size === 'sm' ? 'w-3.5 h-3.5' : 'w-[18px] h-[18px]';

  if (method === 'vodafone_cash') {
    return (
      <span
        aria-hidden="true"
        className={`${boxClass} shrink-0 inline-flex items-center justify-center bg-[#E60000] text-white shadow-sm ring-1 ring-black/10`}
      >
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm3.26 11.45c-.38 2.38-2.36 4.05-4.74 4.05-2.76 0-4.82-2.2-4.82-5.05 0-3.22 2.42-5.95 5.98-6.45.28-.04.5.2.46.48-.28 1.85.56 2.15 1.38 2.55 1.18.57 2.08 1.66 1.74 4.42zM11.6 10.6c-.98.06-1.76.87-1.76 1.9 0 1.07.78 1.86 1.82 1.86 1.02 0 1.78-.77 1.78-1.82 0-1.08-.77-2.01-1.84-1.94z" />
        </svg>
      </span>
    );
  }

  if (method === 'etisalat_cash') {
    return (
      <span
        aria-hidden="true"
        className={`${boxClass} shrink-0 inline-flex items-center justify-center bg-gradient-to-br from-[#22C55E] to-[#15803D] text-white shadow-sm ring-1 ring-black/10`}
      >
        <svg viewBox="0 0 24 24" className={iconClass} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="6" width="18" height="12" rx="2.5" />
          <path d="M16 12h2.5" />
          <path d="M7 10.5c1.2-1.1 3.2-1.1 4.2.1.6.7.2 1.7-.7 1.9H7.5c.3 1.4 1.8 2.1 3.4 1.5" />
        </svg>
      </span>
    );
  }

  if (method === 'whatsapp_cash') {
    return (
      <span
        aria-hidden="true"
        className={`${boxClass} shrink-0 inline-flex items-center justify-center bg-[#25D366] text-white shadow-sm ring-1 ring-black/10`}
      >
        <svg viewBox="0 0 24 24" className={iconClass} fill="currentColor">
          <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.86 9.86 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm5.79 14.11c-.24.68-1.42 1.31-1.95 1.39-.5.07-1.13.1-1.83-.12-.42-.13-.97-.31-1.66-.61-2.92-1.26-4.83-4.2-4.97-4.39-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.24 1.61 2 .17.15 1.11.98 1.98 1.26.29.1.46.08.63-.1.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.7-.17 1.38z" />
        </svg>
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${boxClass} shrink-0 inline-flex items-center justify-center bg-gradient-to-br from-[#B88938] to-[#8F641D] text-white shadow-sm ring-1 ring-black/10`}
    >
      <svg viewBox="0 0 24 24" className={iconClass} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <circle cx="12" cy="12" r="2.5" />
        <path d="M6 12h.01M18 12h.01" />
      </svg>
    </span>
  );
}
