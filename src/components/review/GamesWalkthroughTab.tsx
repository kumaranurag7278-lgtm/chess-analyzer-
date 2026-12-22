import type { AnalyzedGameBundle, CareerGameSummary, CareerReport, Side } from '../../types/chess';
import { ProofCard } from './ProofCard';

interface GamesWalkthroughTabProps {
  report: CareerReport;
  showFixSet: Record<string, boolean>;
  findGame: (gameId: string) => CareerGameSummary | undefined;
  onToggleFix: (key: string) => void;
  onOpenGameAtPly: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
  onRetryProof: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
}

export function GamesWalkthroughTab({
  report,
  showFixSet,
  findGame,
  onToggleFix,
  onOpenGameAtPly,
  onRetryProof,
}: GamesWalkthroughTabProps) {
  return (
    <div className="career-section">
      {report.games.map((g, idx) => (
        <div key={g.gameId} className="career-panel game-walk-card">
          <div className="game-walk-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span className={`result-box ${g.outcome}`}>
                {g.outcome === 'win' ? '+' : g.outcome === 'loss' ? '−' : '='}
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                  Game {idx + 1}: vs {g.opponent}{' '}
                  {g.opponentElo ? (
                    <span className="hint-text">({g.opponentElo})</span>
                  ) : null}
                </div>
                <div className="hint-text">
                  <span className={`remote-side-dot ${g.userSide}`} />
                  Played {g.userSide === 'w' ? 'White' : 'Black'} · {g.opening}
                  {g.eco ? ` (${g.eco})` : ''} · {g.date}
                </div>
              </div>
            </div>

            <div className="game-walk-metrics">
              <span className="eval-pill">{g.accuracy.toFixed(1)}% Acc</span>
              {g.blunders > 0 && (
                <span className="move-dot" style={{ background: '#b91c1c', color: '#fff' }}>
                  {g.blunders} ??
                </span>
              )}
              {g.misses > 0 && (
                <span className="move-dot" style={{ background: '#E0719C', color: '#fff' }}>
                  {g.misses} X
                </span>
              )}
              {g.mistakes > 0 && (
                <span className="move-dot" style={{ background: '#f87171', color: '#fff' }}>
                  {g.mistakes} ?
                </span>
              )}
              {g.threwAwayWin && (
                <span className="thrown-pill">Winning game slipped</span>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onOpenGameAtPly(
                    g.bundle,
                    g.decidingProof?.ply ?? 1,
                    g.userSide
                  )
                }
              >
                Open Full Review
              </button>
            </div>
          </div>

          {g.decidingProof && (
            <div style={{ marginTop: 10 }}>
              <ProofCard
                proof={g.decidingProof}
                compact
                gameSummary={findGame(g.decidingProof.gameId)}
                showingFix={
                  Boolean(showFixSet[`${g.decidingProof.gameId}-${g.decidingProof.ply}`])
                }
                onToggleFix={onToggleFix}
                onOpenGameAtPly={onOpenGameAtPly}
                onRetryProof={onRetryProof}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
