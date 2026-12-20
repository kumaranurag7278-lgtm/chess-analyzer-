import {
  ArrowRight,
  ChevronRight,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Target,
  Undo2,
} from 'lucide-react';
import type { AnalyzedMove } from '../types/chess';
import { CLASS_META, formatEval } from '../lib/evalMath';

interface CoachPanelProps {
  move: AnalyzedMove | null;
  hasAnalysis: boolean;
  isAnalyzing: boolean;
  onStartAnalyze: () => void;
  onJumpNextKeyMoment: () => void;
  hasNextKeyMoment: boolean;
  previewLineKind: 'refutation' | 'best' | null;
  previewStep: number;
  onPreviewMove: (kind: 'refutation' | 'best', stepIndex: number) => void;
  onExitPreview: () => void;
  // Retry mistakes props
  retryActive: boolean;
  retryIndex: number;
  retryTotal: number;
  retryStatus: 'prompt' | 'wrong' | 'correct' | 'revealed';
  retryWrongSan: string | null;
  onStartRetry: () => void;
  onRetryHint: () => void;
  onRetryReveal: () => void;
  onRetryNext: () => void;
  onRetryExit: () => void;
  // Optional AI Coach props
  hasGeminiKey: boolean;
  aiLoading: boolean;
  aiError: string | null;
  onAskAiForMove: (move: AnalyzedMove) => void;
}

export function CoachPanel({
  move,
  hasAnalysis,
  isAnalyzing,
  onStartAnalyze,
  onJumpNextKeyMoment,
  hasNextKeyMoment,
  previewLineKind,
  previewStep,
  onPreviewMove,
  onExitPreview,
  retryActive,
  retryIndex,
  retryTotal,
  retryStatus,
  retryWrongSan,
  onStartRetry,
  onRetryHint,
  onRetryReveal,
  onRetryNext,
  onRetryExit,
  hasGeminiKey,
  aiLoading,
  aiError,
  onAskAiForMove,
}: CoachPanelProps) {
  if (!hasAnalysis && !isAnalyzing) {
    return (
      <div className="empty-coach">
        <Sparkles size={34} color="#10b981" />
        <h3>Ready to Review This Game</h3>
        <p style={{ maxWidth: 320, fontSize: '0.88rem', margin: 0 }}>
          Stockfish 19 runs free inside your browser to grade every move, draw coaching arrows, and
          explain <strong>why</strong> each move worked or failed.
        </p>
        <button type="button" className="btn btn-primary" onClick={onStartAnalyze}>
          <Sparkles size={16} />
          Analyze Game Free
        </button>
      </div>
    );
  }

  if (retryActive && move) {
    const sideName = move.side === 'w' ? 'White' : 'Black';
    return (
      <div className="retry-card">
        <div className="coach-badge-row">
          <span className="move-badge" style={{ background: 'rgba(96, 165, 250, 0.2)', color: '#93c5fd' }}>
            <Target size={14} />
            Retry Mistakes ({retryIndex + 1} / {retryTotal})
          </span>
          <button type="button" className="btn btn-sm" onClick={onRetryExit}>
            Exit
          </button>
        </div>

        <h3 className="coach-headline" style={{ fontSize: '1rem' }}>
          Move {move.moveNumber}: {sideName} played{' '}
          <span style={{ color: '#fca5a5', fontFamily: 'var(--font-mono)' }}>{move.san}</span> (
          {CLASS_META[move.classification].label})
        </h3>
        <p className="coach-copy" style={{ fontSize: '0.86rem' }}>
          Can you find a better move directly on the board? Drag a piece to try your idea.
        </p>

        {retryStatus === 'wrong' && (
          <div className="retry-feedback err">
            {retryWrongSan ? `${retryWrongSan} isn’t the best move here.` : 'Not quite!'} Try again
            or use a hint.
          </div>
        )}
        {retryStatus === 'correct' && (
          <div className="retry-feedback ok">
            Spot on! <strong>{move.bestMoveSan}</strong> was the strongest move.{' '}
            {move.betterExplanation ?? ''}
          </div>
        )}
        {retryStatus === 'revealed' && (
          <div className="retry-feedback ok">
            Best move: <strong>{move.bestMoveSan}</strong>. {move.betterExplanation ?? ''}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {retryStatus === 'prompt' || retryStatus === 'wrong' ? (
            <>
              <button type="button" className="btn btn-sm" onClick={onRetryHint}>
                <Lightbulb size={14} />
                Show Hint
              </button>
              <button type="button" className="btn btn-sm" onClick={onRetryReveal}>
                Reveal Answer
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={onRetryNext}>
              {retryIndex + 1 < retryTotal ? 'Next Mistake' : 'Finish Retry'}
              <ChevronRight size={15} />
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!move) {
    return (
      <div className="empty-coach">
        <Target size={32} color="#60a5fa" />
        <h3>Starting Position</h3>
        <p style={{ maxWidth: 320, fontSize: '0.87rem', margin: 0 }}>
          Step forward with the arrow keys or click any move on the graph to see the move-by-move
          coach breakdown.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          {hasNextKeyMoment && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onJumpNextKeyMoment}>
              Jump to First Key Moment
              <ArrowRight size={14} />
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={onStartRetry}>
            <RotateCcw size={14} />
            Retry Mistakes
          </button>
        </div>
      </div>
    );
  }

  const meta = CLASS_META[move.classification];
  const sideName = move.side === 'w' ? 'White' : 'Black';
  const showRefutationLine =
    (move.classification === 'blunder' ||
      move.classification === 'mistake' ||
      move.classification === 'inaccuracy') &&
    move.refutationLineSan.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Preview Line Banner */}
      {previewLineKind && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderRadius: 8,
            background: 'rgba(250, 204, 21, 0.14)',
            border: '1px solid rgba(250, 204, 21, 0.35)',
            fontSize: '0.8rem',
            fontWeight: 600,
          }}
        >
          <span>
            Viewing {previewLineKind === 'best' ? 'Best Move Line' : 'Opponent Refutation'}
          </span>
          <button type="button" className="btn btn-sm" onClick={onExitPreview}>
            <Undo2 size={13} />
            Back to game
          </button>
        </div>
      )}

      {/* Main Coach Card */}
      <div className="coach-hero">
        <div className="coach-badge-row">
          <span
            className="move-badge"
            style={{ backgroundColor: meta.bg, color: meta.color, border: `1px solid ${meta.color}55` }}
          >
            <span className="move-badge-symbol">{meta.symbol}</span>
            {meta.label}
          </span>
          <span className="eval-pill">
            {formatEval(move.cpWhiteAfter, move.mateWhiteAfter, move.whiteWinAfter)}
          </span>
        </div>

        <h3 className="coach-headline">{move.headline}</h3>
        <p className="coach-copy">{move.explanation}</p>

        {/* Played vs Best Move comparison */}
        <div className="coach-compare">
          <div className="compare-box">
            <div className="compare-label">
              {sideName} played (Move {move.moveNumber})
            </div>
            <div className="compare-move" style={{ color: meta.color }}>
              {move.san}
            </div>
          </div>
          <div className="compare-box">
            <div className="compare-label">
              {move.bestMoveSan === move.san ? 'Engine Top Choice' : 'Best Move'}
            </div>
            <div className="compare-move" style={{ color: '#34d399' }}>
              {move.bestMoveSan ?? move.san}
            </div>
          </div>
        </div>

        {/* Win% Delta Strip */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.78rem',
            color: 'var(--text-secondary)',
            paddingTop: 2,
          }}
        >
          <span>
            Win chance: <strong>{move.winBefore.toFixed(0)}%</strong> →{' '}
            <strong>{move.winAfter.toFixed(0)}%</strong>
          </span>
          <span style={{ textTransform: 'capitalize' }}>
            {move.phase}
            {move.eco ? ` • ${move.eco}` : ''}
          </span>
        </div>
      </div>

      {/* Why Best Move Was Better */}
      {move.betterExplanation && (
        <div className="better-box">
          <strong style={{ color: '#34d399' }}>Why {move.bestMoveSan} was better: </strong>
          {move.betterExplanation.replace(/^[^\s]+ was better:?\s*/i, '')}
        </div>
      )}

      {/* Optional AI Deep Dive */}
      {move.aiExplanation && (
        <div className="ai-box">
          <div style={{ fontSize: '0.72rem', fontWeight: 700, marginBottom: 4, color: '#d8b4fe' }}>
            AI COACH EXPLANATION
          </div>
          {move.aiExplanation}
        </div>
      )}

      {hasGeminiKey && !move.aiExplanation && (
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onAskAiForMove(move)}
          disabled={aiLoading}
        >
          <Sparkles size={14} color="#c084fc" />
          {aiLoading ? 'Asking AI Coach…' : 'Explain Even Simpler with AI Coach'}
        </button>
      )}
      {aiError && <div className="error-banner">{aiError}</div>}

      {/* Interactive Refutation Line */}
      {showRefutationLine && (
        <div className="line-box">
          <div className="line-title">
            <span style={{ color: '#fca5a5' }}>Opponent’s Refutation (click to step through)</span>
          </div>
          <div className="line-chips">
            {move.refutationLineSan.slice(0, 6).map((san, idx) => (
              <button
                key={`${san}-${idx}`}
                type="button"
                className={`line-chip ${
                  previewLineKind === 'refutation' && previewStep === idx ? 'active' : ''
                }`}
                onClick={() => onPreviewMove('refutation', idx)}
              >
                {san}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Best Line */}
      {move.bestLineSan.length > 0 && move.bestMoveSan !== move.san && (
        <div className="line-box">
          <div className="line-title">
            <span style={{ color: '#6ee7b7' }}>Best Move Follow-up (click to step through)</span>
          </div>
          <div className="line-chips">
            {move.bestLineSan.slice(0, 6).map((san, idx) => (
              <button
                key={`${san}-${idx}`}
                type="button"
                className={`line-chip ${
                  previewLineKind === 'best' && previewStep === idx ? 'active' : ''
                }`}
                onClick={() => onPreviewMove('best', idx)}
              >
                {san}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
        {hasNextKeyMoment && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onJumpNextKeyMoment}>
            Next Key Moment
            <ArrowRight size={14} />
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={onStartRetry}>
          <RotateCcw size={14} />
          Practice Mistakes
        </button>
      </div>
    </div>
  );
}
