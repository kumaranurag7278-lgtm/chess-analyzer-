import { useEffect, useId, useMemo, useRef } from 'react';
import { Chess } from 'chess.js';
import type { MoveClass, Side } from '../types/chess';
import { MoveBadge } from './MoveBadge';
import 'chessground/assets/chessground.cburnett.css';

function MiniPiece({ pieceClass }: { pieceClass: string }) {
  const slotRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const el = slotRef.current;
    if (!el) return;
    el.textContent = '';
    const pieceEl = document.createElement('piece');
    pieceEl.className = pieceClass;
    el.appendChild(pieceEl);
  }, [pieceClass]);
  return <span ref={slotRef} className="mini-piece-slot" aria-hidden="true" />;
}

interface MiniBoardProps {
  fen: string;
  orientation: Side;
  lastMove?: [string, string];
  bestMoveUci?: string | null;
  refutationUci?: string | null;
  classification?: MoveClass;
  size?: number | string;
  onClick?: () => void;
  title?: string;
}

const FILES = 'abcdefgh';

const ROLE_MAP: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

function sqToCenter(sq: string, orientation: Side): [number, number] {
  const f = FILES.indexOf(sq[0]);
  const r = parseInt(sq[1], 10) - 1;
  const col = orientation === 'w' ? f : 7 - f;
  const row = orientation === 'w' ? 7 - r : r;
  return [col * 12.5 + 6.25, row * 12.5 + 6.25];
}

function sqToTopRight(sq: string, orientation: Side): { left: string; top: string } {
  const f = FILES.indexOf(sq[0]);
  const r = parseInt(sq[1], 10) - 1;
  const col = orientation === 'w' ? f : 7 - f;
  const row = orientation === 'w' ? 7 - r : r;
  const left = Math.min(94, Math.max(6, (col + 0.88) * 12.5));
  const top = Math.min(94, Math.max(6, (row + 0.14) * 12.5));
  return { left: `${left}%`, top: `${top}%` };
}

/**
 * Lightweight static proof chessboard reusing Chessground's crisp embedded CBurnett SVG pieces.
 * Draws exact last-move verdict tint (deep red blunder / light red mistake / green best),
 * green best-move arrow, refutation arrow, and corner classification badge.
 */
export function MiniBoard({
  fen,
  orientation,
  lastMove,
  bestMoveUci,
  refutationUci,
  classification,
  size = 156,
  onClick,
  title,
}: MiniBoardProps) {
  const squares = useMemo(() => {
    const chess = new Chess(fen);
    const board = chess.board();
    const list: Array<{
      sq: string;
      isLight: boolean;
      pieceClass: string | null;
      isLast: boolean;
    }> = [];

    for (let displayRow = 0; displayRow < 8; displayRow++) {
      for (let displayCol = 0; displayCol < 8; displayCol++) {
        const boardRow = orientation === 'w' ? displayRow : 7 - displayRow;
        const boardCol = orientation === 'w' ? displayCol : 7 - displayCol;
        const rank = 8 - boardRow;
        const file = FILES[boardCol];
        const sq = `${file}${rank}`;
        const cell = board[boardRow][boardCol];
        const isLight = (boardRow + boardCol) % 2 === 0;
        const isLast = Boolean(lastMove && (lastMove[0] === sq || lastMove[1] === sq));
        const pieceClass = cell
          ? `${ROLE_MAP[cell.type]} ${cell.color === 'w' ? 'white' : 'black'}`
          : null;
        list.push({ sq, isLight, pieceClass, isLast });
      }
    }
    return list;
  }, [fen, orientation, lastMove]);

  const tintColor =
    classification === 'blunder'
      ? 'rgba(153, 27, 27, 0.58)'
      : classification === 'miss'
      ? 'rgba(224, 113, 156, 0.45)'
      : classification === 'mistake'
      ? 'rgba(248, 113, 113, 0.45)'
      : classification === 'inaccuracy'
      ? 'rgba(247, 198, 49, 0.45)'
      : classification === 'best' || classification === 'excellent'
      ? 'rgba(129, 182, 76, 0.5)'
      : 'rgba(246, 246, 105, 0.46)';

  const arrows: Array<{ x1: number; y1: number; x2: number; y2: number; color: string; id: string }> = [];
  if (bestMoveUci && bestMoveUci.length >= 4) {
    const [x1, y1] = sqToCenter(bestMoveUci.slice(0, 2), orientation);
    const [x2, y2] = sqToCenter(bestMoveUci.slice(2, 4), orientation);
    arrows.push({ x1, y1, x2, y2, color: '#81b64c', id: 'best' });
  }
  if (refutationUci && refutationUci.length >= 4) {
    const [x1, y1] = sqToCenter(refutationUci.slice(0, 2), orientation);
    const [x2, y2] = sqToCenter(refutationUci.slice(2, 4), orientation);
    const color =
      classification === 'blunder'
        ? '#991b1b'
        : classification === 'miss'
        ? '#E0719C'
        : classification === 'mistake'
        ? '#f87171'
        : '#f7c631';
    arrows.push({ x1, y1, x2, y2, color, id: 'ref' });
  }

  const badgePos = lastMove ? sqToTopRight(lastMove[1], orientation) : null;
  const badgeSize = typeof size === 'number' ? Math.max(16, Math.round(size * 0.13)) : 22;
  const markerPrefix = useId();

  return (
    <div
      className={`cg-wrap mini-board ${onClick ? 'clickable' : ''}`}
      style={
        typeof size === 'number'
          ? { width: size, height: size }
          : { width: size, aspectRatio: '1 / 1' }
      }
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      title={title}
    >
      <div className="mini-grid">
        {squares.map((s) => (
          <div
            key={s.sq}
            className={`mini-sq ${s.isLight ? 'light' : 'dark'}`}
          >
            {s.isLast && <div className="mini-tint" style={{ backgroundColor: tintColor }} />}
            {s.pieceClass && <MiniPiece pieceClass={s.pieceClass} />}
          </div>
        ))}
      </div>

      {/* Crisp SVG arrows overlay */}
      {arrows.length > 0 && (
        <svg viewBox="0 0 100 100" className="mini-arrows" aria-hidden="true">
          <defs>
            {arrows.map((a) => (
              <marker
                key={a.id}
                id={`${markerPrefix}-${a.id}`}
                markerWidth="4.2"
                markerHeight="4.2"
                refX="2.7"
                refY="2.1"
                orient="auto"
              >
                <path d="M 0 0 L 4.2 2.1 L 0 4.2 z" fill={a.color} />
              </marker>
            ))}
          </defs>
          {arrows.map((a) => {
            const dx = a.x2 - a.x1;
            const dy = a.y2 - a.y1;
            const len = Math.hypot(dx, dy) || 1;
            const shorten = 3.2;
            return (
              <line
                key={a.id}
                x1={a.x1}
                y1={a.y1}
                x2={a.x2 - (dx / len) * shorten}
                y2={a.y2 - (dy / len) * shorten}
                stroke={a.color}
                strokeWidth="2.8"
                strokeLinecap="round"
                opacity="0.92"
                markerEnd={`url(#${markerPrefix}-${a.id})`}
              />
            );
          })}
        </svg>
      )}

      {badgePos && classification && (
        <div
          className="mini-badge-wrap"
          style={{
            left: badgePos.left,
            top: badgePos.top,
          }}
        >
          <MoveBadge classification={classification} size={badgeSize} />
        </div>
      )}
    </div>
  );
}
