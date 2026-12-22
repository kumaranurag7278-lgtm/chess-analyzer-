import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { AnalyzedGameBundle, CareerGameSummary, CareerReport, Side } from '../../types/chess';
import { ProofCard } from './ProofCard';

interface MistakeProofsTabProps {
  report: CareerReport;
  showFixSet: Record<string, boolean>;
  findGame: (gameId: string) => CareerGameSummary | undefined;
  onToggleFix: (key: string) => void;
  onOpenGameAtPly: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
  onRetryProof: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
}

export function MistakeProofsTab({
  report,
  showFixSet,
  findGame,
  onToggleFix,
  onOpenGameAtPly,
  onRetryProof,
}: MistakeProofsTabProps) {
  return (
    <div className="career-section">
      {report.patterns.length === 0 ? (
        <div className="career-empty">
          <CheckCircle2 size={34} color="#81b64c" />
          <h2>Clean Games!</h2>
          <p>No major recurring blunder patterns found in these matches.</p>
        </div>
      ) : (
        report.patterns.map((pat) => (
          <div key={pat.kind} className={`career-panel severity-${pat.severity}`}>
            <div className="career-panel-head">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AlertTriangle
                    size={17}
                    color={
                      pat.severity === 'high'
                        ? '#ef4444'
                        : pat.severity === 'medium'
                        ? '#f87171'
                        : '#f7c631'
                    }
                  />
                  {pat.title}
                </h2>
                <span className="hint-text">{pat.summary}</span>
              </div>
              <span className="pattern-badge">
                {pat.totalCount}x in {pat.gameCount} game{pat.gameCount === 1 ? '' : 's'}
              </span>
            </div>

            <div className="proof-list">
              {pat.proofs.map((proof) => {
                const key = `${proof.gameId}-${proof.ply}`;
                return (
                  <ProofCard
                    key={key}
                    proof={proof}
                    gameSummary={findGame(proof.gameId)}
                    showingFix={Boolean(showFixSet[key])}
                    onToggleFix={onToggleFix}
                    onOpenGameAtPly={onOpenGameAtPly}
                    onRetryProof={onRetryProof}
                  />
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
