import { useState } from 'react';
import { Compass } from 'lucide-react';

interface ImageWithFallbackProps {
  src: string | null | undefined;
  alt: string;
  title: string;
  subtitle?: string;
  className?: string;
}

export function ImageWithFallback({
  src,
  alt,
  title,
  subtitle,
  className = '',
}: ImageWithFallbackProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`relative flex flex-col justify-end overflow-hidden bg-gradient-to-br from-[#0B4F6C] via-[#0E7490] to-[#0F172A] p-5 text-white ${className}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-8 h-36 w-36 rounded-full bg-white/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-10 left-10 h-28 w-28 rounded-full bg-[#EA6A32]/20"
        />
        <Compass className="mb-3 h-7 w-7 text-cyan-200" strokeWidth={1.6} />
        <p className="font-display text-lg font-semibold leading-tight tracking-tight">{title}</p>
        {subtitle && <p className="mt-1 text-xs text-cyan-100/85">{subtitle}</p>}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
