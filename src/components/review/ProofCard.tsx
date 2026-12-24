import { CheckCircle2, ExternalLink, Target } from 'lucide-react';
import type { AnalyzedGameBundle, CareerGameSummary, CareerProofCard, Side } from '../../types/chess';
import { CLASS_META } from '../../lib/evalMath';
import { MiniBoard } from '../MiniBoard';

interface ProofCardProps {
  proof: CareerProofCard;
  gameSummary?: CareerGameSummary;
  compact?: boolean;
  showingFix: boolean;
  onToggleFix: (key: string) => void;
  onOpenGameAtPly: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
  onRetryProof: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
}

export function ProofCard({
  proof: p,
  gameSummary,
  compact = false,
  showingFix,
  onToggleFix,
  onOpenGameAtPly,
  onRetryProof,
}: ProofCardProps) {
  const meta = CLASS_META[p.classification];
  const badgeColor = p.classification === 'blunder' ? '#ef4444' : meta.color;
  const cardKey = `${p.gameId}-${p.ply}`;

  return (
    <div className={`proof-card ${compact ? 'compact' : ''}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'center' }}>
        <MiniBoard
          fen={showingFix ? p.fenBefore : p.fenAfter}
          orientation={p.userSide}
          lastMove={
            showingFix
              ? p.bestMoveUci && p.bestMoveUci.length >= 4
                ? [p.bestMoveUci.slice(0, 2), p.bestMoveUci.slice(2, 4)]
                : undefined
              : [p.from, p.to]
          }
          bestMoveUci={showingFix ? p.bestMoveUci : null}
          refutationUci={showingFix ? null : p.refutationFirstUci}
          classification={showingFix ? 'best' : p.classification}
          size={compact ? 136 : 158}
          onClick={() => gameSummary && onOpenGameAtPly(gameSummary.bundle, p.ply, p.userSide)}
          title="Click to open this position on the full board"
        />
        {p.bestMoveUci && (
          <button
            type="button"
            className="btn btn-sm"
            style={{ width: '100%', padding: '3px 6px', fontSize: '0.7rem' }}
            onClick={() => onToggleFix(cardKey)}
          >
            {showingFix ? `Show ${p.san} (Mistake)` : `Show Fix (${p.bestMoveSan ?? 'Best'})`}
          </button>
        )}
      </div>

      <div className="proof-content">
        <div className="proof-top-row">
          <span className={`result-box ${p.outcome}`} style={{ width: 20, height: 20, fontSize: '0.78rem' }}>
            {p.outcome === 'win' ? '+' : p.outcome === 'loss' ? '−' : '='}
          </span>
          <span className="proof-opponent">
            vs <strong>{p.opponent}</strong>
            {p.opponentElo ? ` (${p.opponentElo})` : ''}
          </span>
          <span className="proof-move-tag" style={{ backgroundColor: meta.color }}>
            {meta.symbol} {p.moveNumber}
            {p.userSide === 'w' ? '.' : '...'} {p.san}
          </span>
          {p.deepVerified && (
            <span className="verified-pill" title="Verified">
              <CheckCircle2 size={11} />
              Verified
            </span>
          )}
        </div>

        <div className="proof-headline" style={{ color: badgeColor }}>
          {p.headline}
        </div>
        <p className="proof-copy">{p.explanation}</p>

        <div className="proof-fix">
          <strong style={{ color: 'var(--class-best)' }}>Fix: </strong>
          {p.fixText}
        </div>

        <div className="proof-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={!gameSummary}
            onClick={() => gameSummary && onOpenGameAtPly(gameSummary.bundle, p.ply, p.userSide)}
          >
            <ExternalLink size={13} />
            Open Game
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={!gameSummary}
            onClick={() => gameSummary && onRetryProof(gameSummary.bundle, p.ply, p.userSide)}
          >
            <Target size={13} />
            Retry
          </button>
        </div>
      </div>
    </div>
  );
}
