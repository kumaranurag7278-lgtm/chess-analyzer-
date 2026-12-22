import { Flag } from 'lucide-react';
import type { AnalyzedGameBundle, CareerGameSummary, CareerReport, Side } from '../../types/chess';
import { ProofCard } from './ProofCard';

interface OpeningsEndgamesTabProps {
  report: CareerReport;
  showFixSet: Record<string, boolean>;
  findGame: (gameId: string) => CareerGameSummary | undefined;
  onToggleFix: (key: string) => void;
  onOpenGameAtPly: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
  onRetryProof: (bundle: AnalyzedGameBundle, ply: number, userSide: Side) => void;
}

export function OpeningsEndgamesTab({
  report,
  showFixSet,
  findGame,
  onToggleFix,
  onOpenGameAtPly,
  onRetryProof,
}: OpeningsEndgamesTabProps) {
  return (
    <div className="career-section">
      <div className="career-panel">
        <div className="career-panel-head">
          <h2>Opening Performance</h2>
          <span className="hint-text">Sorted by games played</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="career-table">
            <thead>
              <tr>
                <th>Opening</th>
                <th className="num">Games</th>
                <th className="num">W–L–D</th>
                <th className="num">Win %</th>
                <th className="num">Avg Acc</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {report.openings.map((o) => {
                const worst = findGame(o.worstGameId);
                return (
                  <tr key={o.key}>
                    <td>
                      <strong>{o.name}</strong>{' '}
                      {o.eco && <span className="hint-text">({o.eco})</span>}
                    </td>
                    <td className="num">{o.games}</td>
                    <td className="num">
                      <span style={{ color: '#81b64c' }}>{o.wins}</span>–
                      <span style={{ color: '#ef4444' }}>{o.losses}</span>–
                      <span style={{ color: 'var(--text-muted)' }}>{o.draws}</span>
                    </td>
                    <td
                      className="num"
                      style={{
                        color:
                          o.winRate >= 60
                            ? '#81b64c'
                            : o.winRate <= 35
                            ? '#ef4444'
                            : 'var(--text)',
                      }}
                    >
                      {o.winRate}%
                    </td>
                    <td className="num">{o.avgAccuracy}%</td>
                    <td style={{ textAlign: 'right' }}>
                      {worst && o.worstProof && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            onOpenGameAtPly(worst.bundle, o.worstProof!.ply, worst.userSide)
                          }
                        >
                          Worst game
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Endgame Audit */}
      <div className="career-panel">
        <div className="career-panel-head">
          <h2>
            <Flag size={16} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Endgame Conversion Audit
          </h2>
        </div>
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <div className="kpi-card">
            <div className="kpi-label">Endgames Reached</div>
            <div className="kpi-value">{report.endgame.gamesReached}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Winning Endgames Converted</div>
            <div className="kpi-value">
              {report.endgame.converted}/{report.endgame.winningReached}
            </div>
            <div className="kpi-sub">
              {report.endgame.conversionRate !== null
                ? `${report.endgame.conversionRate}% conversion`
                : 'No winning endgames yet'}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Endgame Avg Accuracy</div>
            <div className="kpi-value">
              {report.endgame.avgAccuracy !== null ? `${report.endgame.avgAccuracy}%` : '—'}
            </div>
          </div>
        </div>
        {report.endgame.worstProof && (
          <div style={{ marginTop: 12 }}>
            <div className="section-heading" style={{ marginBottom: 8 }}>
              Worst Endgame Slip Proof
            </div>
            <ProofCard
              proof={report.endgame.worstProof}
              gameSummary={findGame(report.endgame.worstProof.gameId)}
              showingFix={
                Boolean(
                  showFixSet[
                    `${report.endgame.worstProof.gameId}-${report.endgame.worstProof.ply}`
                  ]
                )
              }
              onToggleFix={onToggleFix}
              onOpenGameAtPly={onOpenGameAtPly}
              onRetryProof={onRetryProof}
            />
          </div>
        )}
      </div>
    </div>
  );
}
