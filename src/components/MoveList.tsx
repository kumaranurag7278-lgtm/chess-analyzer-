import { useEffect, useRef } from 'react';
import type { AnalyzedMove, LoadedGame, Side } from '../types/chess';
import { CLASS_META } from '../lib/evalMath';
import { MoveBadge } from './MoveBadge';

interface MoveListProps {
  game: LoadedGame;
  analyzedMoves: AnalyzedMove[];
  currentPly: number;
  reviewSide?: Side | null;
  onSelectPly: (ply: number) => void;
}

export function MoveList({ game, analyzedMoves, currentPly, reviewSide = null, onSelectPly }: MoveListProps) {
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

    return (
      <button
        ref={isActive ? activeRef : undefined}
        type="button"
        className={`move-cell ${isActive ? 'active' : ''}`}
        onClick={() => onSelectPly(m.ply)}
        aria-current={isActive ? 'step' : undefined}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {m.san}
        </span>
        {analyzed && meta && (!reviewSide || analyzed.side === reviewSide) && (
          <MoveBadge
            classification={analyzed.classification}
            size={16}
            title={`${m.san} — ${meta.label}`}
          />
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
