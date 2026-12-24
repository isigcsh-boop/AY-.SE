interface BrandLogoProps {
  variant?: 'mark' | 'full';
  className?: string;
  alt?: string;
}

/**
 * Renders the transparent metallic gold AY SE Crochet logo extracted from the brand artwork.
 * Switches cleanly between burnished antique gold (light mode) and luminous champagne gold (dark mode)
 * with zero rectangular background box.
 */
export function BrandLogo({
  variant = 'mark',
  className = '',
  alt = 'AY SE Crochet',
}: BrandLogoProps) {
  const lightSrc =
    variant === 'full' ? '/assets/ayse-logo-full.png' : '/assets/ayse-logo-mark.png';
  const darkSrc =
    variant === 'full' ? '/assets/ayse-logo-full-light.png' : '/assets/ayse-logo-mark-light.png';

  return (
    <>
      <img
        src={lightSrc}
        alt={alt}
        className={`block dark:hidden object-contain select-none ${className}`}
        draggable={false}
      />
      <img
        src={darkSrc}
        alt={alt}
        className={`hidden dark:block object-contain select-none ${className}`}
        draggable={false}
      />
    </>
  );
}
