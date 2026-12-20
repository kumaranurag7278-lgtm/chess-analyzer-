import { useEffect, useRef } from 'react';
import type { AnalyzedMove, LoadedGame } from '../types/chess';
import { CLASS_META } from '../lib/evalMath';

interface MoveListProps {
  game: LoadedGame;
  analyzedMoves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export function MoveList({ game, analyzedMoves, currentPly, onSelectPly }: MoveListProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentPly]);

  const rows: Array<{
    moveNumber: number;
    white?: LoadedGame['moves'][number];
    black?: LoadedGame['moves'][number];
  }> = [];

  for (let i = 0; i < game.moves.length; i += 2) {
    rows.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: game.moves[i],
      black: game.moves[i + 1],
    });
  }

  const renderCell = (m?: LoadedGame['moves'][number]) => {
    if (!m) return <div />;
    const analyzed = analyzedMoves[m.ply - 1];
    const meta = analyzed ? CLASS_META[analyzed.classification] : null;
    const isActive = currentPly === m.ply;
    const showBadge =
      meta &&
      analyzed &&
      (analyzed.classification === 'brilliant' ||
        analyzed.classification === 'great' ||
        analyzed.classification === 'blunder' ||
        analyzed.classification === 'mistake' ||
        analyzed.classification === 'inaccuracy' ||
        analyzed.classification === 'book');

    return (
      <button
        ref={isActive ? activeRef : undefined}
        type="button"
        className={`move-cell ${isActive ? 'active' : ''}`}
        onClick={() => onSelectPly(m.ply)}
      >
        <span>{m.san}</span>
        {showBadge && meta && (
          <span
            className="move-dot"
            style={
              analyzed.classification === 'blunder' || analyzed.classification === 'mistake'
                ? { backgroundColor: meta.color, color: '#ffffff' }
                : { backgroundColor: meta.bg, color: meta.color }
            }
            title={meta.label}
          >
            {meta.shortLabel}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="move-table">
      {rows.map((row) => (
        <div key={row.moveNumber} className="move-row">
          <div className="move-num">{row.moveNumber}.</div>
          {renderCell(row.white)}
          {renderCell(row.black)}
        </div>
      ))}
      <div
        style={{
          textAlign: 'center',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.82rem',
          color: 'var(--text-muted)',
          padding: '10px 0 4px',
        }}
      >
        {game.meta.result}
      </div>
    </div>
  );
}
