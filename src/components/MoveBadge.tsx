import type { MoveClass } from '../types/chess';
import { CLASS_META } from '../lib/evalMath';

export type MoveBadgeSize = 'sm' | 'md' | 'lg' | number;

interface MoveBadgeProps {
  classification: MoveClass;
  size?: MoveBadgeSize;
  title?: string;
  className?: string;
}

const SIZE_MAP: Record<'sm' | 'md' | 'lg', number> = {
  sm: 18,
  md: 26,
  lg: 40,
};

const CLASS_FILL: Record<MoveClass, string> = {
  brilliant: '#1BACA6',
  great: '#5C8BB0',
  best: '#81B64C',
  excellent: '#B8BCC4',
  good: '#8EA576',
  book: '#D5A47D',
  inaccuracy: '#F7C631',
  mistake: '#E58F2A',
  miss: '#E0719C',
  blunder: '#B01C1C',
};

export function MoveBadge({
  classification,
  size = 'sm',
  title,
  className = '',
}: MoveBadgeProps) {
  const meta = CLASS_META[classification];
  const fill = CLASS_FILL[classification];
  const px = typeof size === 'number' ? size : SIZE_MAP[size];
  const label = title ?? meta.label;
  const fg =
    classification === 'inaccuracy' || classification === 'excellent'
      ? '#1a1c20'
      : '#ffffff';

  const renderIcon = () => {
    switch (classification) {
      case 'brilliant':
        return (
          <text
            x="16"
            y="21.5"
            textAnchor="middle"
            fill={fg}
            fontSize="16"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-1"
          >
            !!
          </text>
        );
      case 'great':
        return (
          <text
            x="16"
            y="22"
            textAnchor="middle"
            fill={fg}
            fontSize="18"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            !
          </text>
        );
      case 'best':
        return (
          <path
            d="M16 6.2l2.9 6.1 6.7.9-4.9 4.7 1.2 6.6L16 21.3l-5.9 3.2 1.2-6.6-4.9-4.7 6.7-.9L16 6.2z"
            fill="#ffffff"
          />
        );
      case 'excellent':
        return (
          <path
            d="M9.5 16.5l4.4 4.4 8.8-9.2"
            fill="none"
            stroke={fg}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'good':
        return (
          <path
            d="M10.5 16.5l3.8 3.8 7.4-7.8"
            fill="none"
            stroke={fg}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'book':
        return (
          <path
            d="M8.5 10.5c2.2 0 5.3.7 7.5 2.1 2.2-1.4 5.3-2.1 7.5-2.1v11.2c-2.2 0-5.3.6-7.5 2-2.2-1.4-5.3-2-7.5-2V10.5zm7.5 2.1v11.1"
            fill="none"
            stroke={fg}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'inaccuracy':
        return (
          <text
            x="16"
            y="21.5"
            textAnchor="middle"
            fill={fg}
            fontSize="14.5"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-0.5"
          >
            ?!
          </text>
        );
      case 'mistake':
        return (
          <text
            x="16"
            y="22"
            textAnchor="middle"
            fill={fg}
            fontSize="18"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            ?
          </text>
        );
      case 'miss':
        return (
          <path
            d="M10.5 10.5l11 11M21.5 10.5l-11 11"
            fill="none"
            stroke={fg}
            strokeWidth="3.1"
            strokeLinecap="round"
          />
        );
      case 'blunder':
        return (
          <text
            x="16"
            y="21"
            textAnchor="middle"
            fill={fg}
            fontSize="14.5"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-0.8"
          >
            ??
          </text>
        );
    }
  };

  return (
    <span
      className={`move-class-badge ${className}`.trim()}
      title={label}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: px,
        height: px,
        flexShrink: 0,
        lineHeight: 0,
      }}
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 32 32"
        role="img"
        aria-label={label}
      >
        <title>{label}</title>
        <circle
          cx="16"
          cy="16"
          r="14.5"
          fill={fill}
          stroke="rgba(21, 26, 34, 0.8)"
          strokeWidth="1.6"
        />
        {renderIcon()}
      </svg>
    </span>
  );
}
