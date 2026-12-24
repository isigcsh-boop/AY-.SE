import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { getCachedMediaUrl, isCloudMediaUrl, resolveMediaUrl } from '../services/cloudStore.ts';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
}

export function SafeImage({ src, alt, className = '' }: SafeImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>({});

  const needsResolution = isCloudMediaUrl(src);
  const cached = src ? getCachedMediaUrl(src) : null;
  const resolvedSrc = !src
    ? null
    : needsResolution
      ? cached || resolvedMap[src] || null
      : src;

  useEffect(() => {
    if (!src || !needsResolution || cached) return;
    let active = true;
    void resolveMediaUrl(src).then((dataUrl) => {
      if (!active) return;
      if (dataUrl) {
        setResolvedMap((prev) => (prev[src] === dataUrl ? prev : { ...prev, [src]: dataUrl }));
      } else {
        setFailedSrc(src);
      }
    });
    return () => {
      active = false;
    };
  }, [src, needsResolution, cached]);

  if (!src || failedSrc === src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-[#EFEAE2] text-[#655A52] p-4 text-center ${className}`}
      >
        <Package className="w-7 h-7 stroke-[1.5] mb-2 opacity-60" />
        <span className="text-xs leading-snug line-clamp-2 max-w-[16ch]">{alt}</span>
      </div>
    );
  }

  if (needsResolution && !resolvedSrc) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`bg-[#EFEAE2] animate-pulse ${className}`}
      />
    );
  }

  return (
    <img
      src={resolvedSrc || src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}
