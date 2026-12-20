import { ArrowRight, RotateCcw, Sparkles, TrendingUp } from 'lucide-react';
import type { AnalyzedMove, GameMeta, GameReport, MoveClass, Side } from '../types/chess';
import { CLASS_META } from '../lib/evalMath';

interface ReportPanelProps {
  meta: GameMeta;
  report: GameReport | null;
  analyzedMoves: AnalyzedMove[];
  onJumpToPly: (ply: number) => void;
  onStartRetry: () => void;
  hasGeminiKey: boolean;
  aiSummaryLoading: boolean;
  aiSummaryError: string | null;
  onGenerateAiSummary: () => void;
}

const ORDERED_CLASSES: MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'blunder',
];

export function ReportPanel({
  meta,
  report,
  analyzedMoves,
  onJumpToPly,
  onStartRetry,
  hasGeminiKey,
  aiSummaryLoading,
  aiSummaryError,
  onGenerateAiSummary,
}: ReportPanelProps) {
  if (!report) {
    return (
      <div className="empty-coach">
        <TrendingUp size={32} color="#10b981" />
        <h3>No Report Yet</h3>
        <p style={{ maxWidth: 300, fontSize: '0.86rem', margin: 0 }}>
          Run the Stockfish analysis to generate accuracy scores, phase breakdowns, and personalized
          Rank-Up tips.
        </p>
      </div>
    );
  }

  const renderPhase = (label: string, w: number | null, b: number | null) => (
    <div className="phase-card">
      <div className="phase-name">{label}</div>
      <div className="phase-vals">
        <span style={{ color: '#f8fafc' }} title="White">
          {w !== null ? `${Math.round(w)}%` : '—'}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>/</span>
        <span style={{ color: '#94a3b8' }} title="Black">
          {b !== null ? `${Math.round(b)}%` : '—'}
        </span>
      </div>
    </div>
  );

  const renderTips = (side: Side, name: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="section-heading">How {name} Can Rank Up</div>
      {report.tips[side].map((tip, i) => (
        <div key={i} className={`tip-card ${tip.priority}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className="tip-title">{tip.title}</span>
            {tip.examplePly && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '2px 8px', fontSize: '0.7rem' }}
                onClick={() => onJumpToPly(tip.examplePly!)}
              >
                See move
              </button>
            )}
          </div>
          <div className="tip-detail">{tip.detail}</div>
        </div>
      ))}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Opening Pill */}
      {report.opening && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '10px 13px',
            fontSize: '0.84rem',
          }}
        >
          <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Opening</span>
          <span style={{ fontWeight: 700 }}>
            {report.opening.eco} · {report.opening.name}
          </span>
        </div>
      )}

      {/* Accuracy Cards */}
      <div className="acc-grid">
        <div className="acc-card">
          <div className="acc-label">White · {meta.white}</div>
          <div className="acc-score" style={{ color: '#f8fafc' }}>
            {report.white.accuracy.toFixed(1)}%
          </div>
          <div className="hint-text">Result: {meta.result}</div>
        </div>
        <div className="acc-card">
          <div className="acc-label">Black · {meta.black}</div>
          <div className="acc-score" style={{ color: '#94a3b8' }}>
            {report.black.accuracy.toFixed(1)}%
          </div>
          <div className="hint-text">Avg loss: {report.black.avgWinLoss}%</div>
        </div>
      </div>

      {/* Phase Accuracy */}
      <div>
        <div className="section-heading" style={{ marginBottom: 8 }}>
          Phase Accuracy (White / Black)
        </div>
        <div className="phase-grid">
          {renderPhase('Opening', report.white.openingAccuracy, report.black.openingAccuracy)}
          {renderPhase('Middle', report.white.middlegameAccuracy, report.black.middlegameAccuracy)}
          {renderPhase('Endgame', report.white.endgameAccuracy, report.black.endgameAccuracy)}
        </div>
      </div>

      {/* Classification Table */}
      <table className="breakdown-table">
        <thead>
          <tr>
            <th className="num">White</th>
            <th style={{ textAlign: 'center' }}>Move Quality</th>
            <th className="num">Black</th>
          </tr>
        </thead>
        <tbody>
          {ORDERED_CLASSES.map((cls) => {
            const m = CLASS_META[cls];
            const wCount = report.white.counts[cls];
            const bCount = report.black.counts[cls];
            if (wCount === 0 && bCount === 0 && (cls === 'brilliant' || cls === 'great')) return null;
            return (
              <tr key={cls}>
                <td className="num" style={{ color: wCount > 0 ? m.color : 'var(--text-muted)' }}>
                  {wCount}
                </td>
                <td style={{ textAlign: 'center', fontWeight: 600, color: m.color }}>
                  <span style={{ fontFamily: 'var(--font-mono)', marginRight: 6 }}>{m.symbol}</span>
                  {m.label}
                </td>
                <td className="num" style={{ color: bCount > 0 ? m.color : 'var(--text-muted)' }}>
                  {bCount}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* AI Coach Game Summary */}
      {report.aiSummary && (
        <div className="ai-box">
          <div style={{ fontSize: '0.72rem', fontWeight: 700, marginBottom: 5, color: '#d8b4fe' }}>
            AI COACH MATCH SUMMARY
          </div>
          {report.aiSummary}
        </div>
      )}
      {hasGeminiKey && !report.aiSummary && (
        <button
          type="button"
          className="btn"
          onClick={onGenerateAiSummary}
          disabled={aiSummaryLoading}
        >
          <Sparkles size={15} color="#c084fc" />
          {aiSummaryLoading ? 'Generating Match Summary…' : 'Generate AI Coach Game Summary'}
        </button>
      )}
      {aiSummaryError && <div className="error-banner">{aiSummaryError}</div>}

      {/* Rank-Up Tips */}
      {renderTips('w', meta.white)}
      {renderTips('b', meta.black)}

      {/* Key Turning Points */}
      {report.turningPoints.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="section-heading">Key Turning Points</div>
          {report.turningPoints.map((ply) => {
            const m = analyzedMoves[ply - 1];
            if (!m) return null;
            const cm = CLASS_META[m.classification];
            return (
              <button
                key={ply}
                type="button"
                className="turning-chip"
                onClick={() => onJumpToPly(ply)}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    className="move-dot"
                    style={{ backgroundColor: cm.bg, color: cm.color, fontFamily: 'var(--font-mono)' }}
                  >
                    {cm.shortLabel}
                  </span>
                  <strong>
                    {m.moveNumber}
                    {m.side === 'w' ? '.' : '...'} {m.san}
                  </strong>
                  <span style={{ color: 'var(--text-secondary)' }}>— {m.headline}</span>
                </span>
                <ArrowRight size={14} color="#64748b" />
              </button>
            );
          })}
        </div>
      )}

      <button type="button" className="btn btn-primary" onClick={onStartRetry}>
        <RotateCcw size={15} />
        Retry Mistakes Drill
      </button>
    </div>
  );
}
