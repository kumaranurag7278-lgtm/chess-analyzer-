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

const VERDICT_PHRASE: Record<AnalyzedMove['classification'], string> = {
  brilliant: 'is brilliant!!',
  great: 'is a great move!',
  best: 'is the best move',
  excellent: 'is an excellent move',
  good: 'is a good move',
  book: 'is a book move',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  blunder: 'is a blunder',
};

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
        <div
          className="coach-avatar"
          style={{ background: '#81b64c', width: 56, height: 56, fontSize: '1.3rem' }}
          aria-hidden="true"
        >
          ★
        </div>
        <h3>Ready for Game Review</h3>
        <p style={{ maxWidth: 290, fontSize: '0.86rem', margin: 0 }}>
          Stockfish 19 analyzes every move right in your browser—showing best moves, arrows, and
          simple coach explanations.
        </p>
        <button type="button" className="btn btn-primary" onClick={onStartAnalyze}>
          <Sparkles size={15} />
          Start Game Review
        </button>
      </div>
    );
  }

  if (retryActive && move) {
    const sideName = move.side === 'w' ? 'White' : 'Black';
    return (
      <div className="retry-card">
        <div className="coach-badge-row">
          <span className="move-badge" style={{ background: 'rgba(92, 139, 176, 0.25)', color: '#c4dced' }}>
            <Target size={14} />
            Retry Mistakes ({retryIndex + 1} / {retryTotal})
          </span>
          <button type="button" className="btn btn-sm" onClick={onRetryExit}>
            Exit
          </button>
        </div>

        <h3 className="coach-headline">
          Move {move.moveNumber}: {sideName} played{' '}
          <span style={{ color: '#ff9c91', fontFamily: 'var(--font-mono)' }}>{move.san}</span> (
          {CLASS_META[move.classification].label})
        </h3>
        <p className="coach-copy">
          Drag a piece on the board to find the better move for {sideName}.
        </p>

        {retryStatus === 'wrong' && (
          <div className="retry-feedback err">
            {retryWrongSan ? `${retryWrongSan} isn’t the best move here.` : 'Not quite!'} Try again
            or use a hint.
          </div>
        )}
        {retryStatus === 'correct' && (
          <div className="retry-feedback ok">
            Great find! <strong>{move.bestMoveSan}</strong> was the strongest move.{' '}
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
        <Target size={32} color="#81b64c" />
        <h3>Starting Position</h3>
        <p style={{ maxWidth: 290, fontSize: '0.85rem', margin: 0 }}>
          Use arrow keys or click the eval graph to inspect each move with Coach feedback.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          {hasNextKeyMoment && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onJumpNextKeyMoment}>
              First Key Moment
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Preview Line Banner */}
      {previewLineKind && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '7px 11px',
            borderRadius: 6,
            background: 'rgba(247, 198, 49, 0.16)',
            border: '1px solid rgba(247, 198, 49, 0.4)',
            fontSize: '0.78rem',
            fontWeight: 700,
          }}
        >
          <span>
            {previewLineKind === 'best' ? 'Previewing Best Line' : 'Previewing Refutation'}
          </span>
          <button type="button" className="btn btn-sm" onClick={onExitPreview}>
            <Undo2 size={13} />
            Back
          </button>
        </div>
      )}

      {/* Chess.com-style Coach Avatar + Speech Bubble */}
      <div className="coach-bubble-layout">
        <div
          className="coach-avatar"
          style={{ backgroundColor: meta.color }}
          title={meta.label}
          aria-hidden="true"
        >
          {meta.symbol === '·' ? '✓' : meta.symbol}
        </div>

        <div className="coach-speech">
          <div className="coach-verdict-row">
            <span className="coach-verdict-title" style={{ color: '#262421' }}>
              <span style={{ color: meta.color, fontFamily: 'var(--font-mono)' }}>{move.san}</span>
              <span>{VERDICT_PHRASE[move.classification]}</span>
            </span>
            <span className="eval-pill light">
              {formatEval(move.cpWhiteAfter, move.mateWhiteAfter, move.whiteWinAfter)}
            </span>
          </div>
          <p className="coach-speech-copy">{move.explanation}</p>
          <div className="coach-speech-meta">
            <span style={{ textTransform: 'capitalize' }}>
              {move.phase}
              {move.eco ? ` · ${move.eco}` : ''}
            </span>
            <span>{move.headline}</span>
          </div>
        </div>
      </div>

      {/* Played vs Best Move comparison */}
      <div className="coach-compare">
        <div className="compare-box">
          <div className="compare-label">
            {sideName} played ({move.moveNumber}
            {move.side === 'w' ? '.' : '...'})
          </div>
          <div
            className="compare-move"
            style={{
              color: move.classification === 'blunder' ? '#ef4444' : meta.color,
            }}
          >
            {move.san}
          </div>
        </div>
        <div className="compare-box">
          <div className="compare-label">
            {move.bestMoveSan === move.san ? 'Engine Top Choice' : 'Best Move'}
          </div>
          <div className="compare-move" style={{ color: '#81b64c' }}>
            {move.bestMoveSan ?? move.san}
          </div>
        </div>
      </div>

      {/* Why Best Move Was Better */}
      {move.betterExplanation && (
        <div className="better-box">
          <strong style={{ color: '#9ed367' }}>Why {move.bestMoveSan} was better: </strong>
          {move.betterExplanation.replace(/^[^\s]+ was better:?\s*/i, '')}
        </div>
      )}

      {/* Optional AI Deep Dive */}
      {move.aiExplanation && (
        <div className="ai-box">
          <div style={{ fontSize: '0.7rem', fontWeight: 700, marginBottom: 4, color: '#d8b4fe' }}>
            AI COACH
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
          {aiLoading ? 'Asking AI Coach…' : 'Explain Simpler with AI Coach'}
        </button>
      )}
      {aiError && <div className="error-banner">{aiError}</div>}

      {/* Interactive Refutation Line */}
      {showRefutationLine && (
        <div className="line-box">
          <div className="line-title" style={{ color: '#ff9c91' }}>
            Opponent’s Refutation (click moves to step through)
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
          <div className="line-title" style={{ color: '#9ed367' }}>
            Best Follow-up (click moves to step through)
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
            Next Key Move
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
