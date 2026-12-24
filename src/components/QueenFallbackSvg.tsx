interface QueenFallbackSvgProps {
  className?: string;
}

/**
 * Lightweight static orange Staunton queen SVG used while the 3D viewer loads
 * or when WebGL is unavailable.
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
      {/* Soft contact shadow */}
      <ellipse cx="120" cy="272" rx="50" ry="9" fill="#000000" fillOpacity="0.22" />

      {/* Crown finials + center orb */}
      <circle cx="120" cy="40" r="7" fill="#FF5A1F" />
      <circle cx="84" cy="57" r="4.5" fill="#FF5A1F" />
      <circle cx="101" cy="49" r="4.5" fill="#FF5A1F" />
      <circle cx="139" cy="49" r="4.5" fill="#FF5A1F" />
      <circle cx="156" cy="57" r="4.5" fill="#FF5A1F" />

      {/* Clean flared coronet */}
      <path
        d="M85 62 L98 92 L102 55 L115 90 L120 48 L125 90 L138 55 L142 92 L155 62 L143 108 H97 L85 62 Z"
        fill="#FF5A1F"
      />

      {/* Crisp single collar */}
      <rect x="92" y="108" width="56" height="8" rx="4" fill="#FF733F" />

      {/* Slender concave stem */}
      <path
        d="M104 116 C105 162 96 202 84 228 H156 C144 202 135 162 136 116 H104 Z"
        fill="#FF5A1F"
      />

      {/* Stepped pedestal base */}
      <rect x="76" y="228" width="88" height="12" rx="6" fill="#FF733F" />
      <rect x="68" y="242" width="104" height="20" rx="7" fill="#E0460E" />
      <rect x="72" y="242" width="96" height="6" rx="3" fill="#FF5A1F" />
    </svg>
  );
}
