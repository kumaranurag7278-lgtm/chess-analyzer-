interface QueenFallbackSvgProps {
  className?: string;
}

/**
 * Lightweight static Pawn SVG (theme-colored body on #FF5A1F orange base ring)
 * shown briefly while the 3D Pawn->Queen chunk loads or when WebGL is unavailable.
 */
export function QueenFallbackSvg({ className }: QueenFallbackSvgProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 240 300"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Soft floor shadow */}
      <ellipse cx="120" cy="268" rx="58" ry="10" fill="#000000" fillOpacity="0.22" />

      {/* Pawn orb */}
      <circle cx="120" cy="96" r="24" fill="currentColor" />

      {/* Subtle collar */}
      <rect x="94" y="118" width="52" height="9" rx="4.5" fill="currentColor" fillOpacity="0.92" />

      {/* Hourglass stem & flared base */}
      <path
        d="M104 127 C106 168 88 214 66 244 H174 C152 214 134 168 136 127 H104 Z"
        fill="currentColor"
      />

      {/* Signature orange base ring */}
      <rect x="60" y="244" width="120" height="14" rx="7" fill="#FF5A1F" />
    </svg>
  );
}
