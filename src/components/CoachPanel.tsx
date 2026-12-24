import {
  ArrowRight,
  Bot,
  ChevronRight,
  Cpu,
  Eye,
  EyeOff,
  Lightbulb,
  MessageSquare,
  RotateCcw,
  Target,
  Undo2,
} from 'lucide-react';
import type { AnalyzedMove, Side } from '../types/chess';
import type { VariationMove } from '../hooks/useGameAnalysis';
import { CLASS_META, classTextColor, formatEval } from '../lib/evalMath';
import { MoveBadge } from './MoveBadge';

interface CoachPanelProps {
  move: AnalyzedMove | null;
  analyzedMoves?: AnalyzedMove[];
  reviewSide?: Side | null;
  mySide?: Side;
  onToggleIncludeOpponent?: (includeOpponent: boolean) => void;
  hasAnalysis: boolean;
  isAnalyzing: boolean;
  showArrows: boolean;
  onToggleArrows: () => void;
  onSelectPly?: (ply: number) => void;
  onStartAnalyze: () => void;
  onJumpNextKeyMoment: () => void;
  hasNextKeyMoment: boolean;
  previewLineKind: 'refutation' | 'best' | null;
  previewStep: number;
  onPreviewMove: (kind: 'refutation' | 'best', stepIndex: number) => void;
  onExitPreview: () => void;
  variationAnchorPly?: number | null;
  variationMoves?: VariationMove[];
  variationIndex?: number;
  variationEvaluating?: boolean;
  onSelectVariationStep?: (idx: number) => void;
  onExitVariation?: () => void;
  // Play vs Calibrated Bot props
  botActive?: boolean;
  botElo?: number;
  botMoves?: string[];
  botThinking?: boolean;
  botResult?: string | null;
  onChangeBotElo?: (elo: number) => void;
  onStartPlayFromHere?: (fen: string, side: Side) => void;
  onRestartBot?: () => void;
  onExitBot?: () => void;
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
  brilliant: 'is brilliant',
  great: 'is a great move',
  best: 'is the best move',
  excellent: 'is an excellent move',
  good: 'is a good move',
  book: 'is a book move',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  miss: 'is a miss',
  blunder: 'is a blunder',
};

export function CoachPanel({
  move,
  analyzedMoves = [],
  reviewSide = null,
  mySide = 'w',
  onToggleIncludeOpponent,
  hasAnalysis,
  isAnalyzing,
  showArrows,
  onToggleArrows,
  onSelectPly,
  onStartAnalyze,
  onJumpNextKeyMoment,
  hasNextKeyMoment,
  previewLineKind,
  previewStep,
  onPreviewMove,
  onExitPreview,
  variationAnchorPly = null,
  variationMoves = [],
  variationIndex = -1,
  variationEvaluating = false,
  onSelectVariationStep,
  onExitVariation,
  botActive = false,
  botElo = 1200,
  botMoves = [],
  botThinking = false,
  botResult = null,
  onChangeBotElo,
  onStartPlayFromHere,
  onRestartBot,
  onExitBot,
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
  const keyMoments = analyzedMoves
    .filter((m) => (!reviewSide || m.side === reviewSide) && m.winLoss > 0)
    .sort((a, b) => b.winLoss - a.winLoss)
    .slice(0, 5);

  const reviewScopeToggle =
    hasAnalysis && onToggleIncludeOpponent ? (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          paddingTop: 2,
        }}
      >
        <span className="hint-text" style={{ margin: 0 }}>
          Review scope
        </span>
        <div className="review-pill-group" role="group" aria-label="Review scope">
          <button
            type="button"
            className={`review-filter-pill ${reviewSide !== null ? 'active' : ''}`}
            onClick={() => onToggleIncludeOpponent(false)}
          >
            My moves ({mySide === 'w' ? 'White' : 'Black'})
          </button>
          <button
            type="button"
            className={`review-filter-pill ${reviewSide === null ? 'active' : ''}`}
            onClick={() => onToggleIncludeOpponent(true)}
          >
            + Opponent
          </button>
        </div>
      </div>
    ) : null;

  const keyMomentsList =
    keyMoments.length > 0 && onSelectPly ? (
      <div className="key-moments-section">
        <div className="section-heading">Key moments</div>
        <div className="key-moments-list">
          {keyMoments.map((km) => {
            const kmMeta = CLASS_META[km.classification];
            const isCurrent = move?.ply === km.ply;
            return (
              <button
                key={km.ply}
                type="button"
                className={`key-moment-row ${isCurrent ? 'active' : ''}`}
                onClick={() => onSelectPly(km.ply)}
              >
                <span className="key-moment-left">
                  <MoveBadge classification={km.classification} size={16} />
                  <span className="key-moment-san">
                    {km.moveNumber}
                    {km.side === 'w' ? '. ' : '... '}
                    {km.san}
                  </span>
                  <span className="key-moment-label">{km.headline || kmMeta.label}</span>
                </span>
                <span className="key-moment-swing" style={{ color: classTextColor(km.classification) }}>
                  -{km.winLoss.toFixed(1)}%
                </span>
              </button>
            );
          })}
        </div>
        {reviewScopeToggle}
      </div>
    ) : (
      reviewScopeToggle
    );

  const activeVariation =
    variationIndex >= 0 && variationIndex < variationMoves.length
      ? variationMoves[variationIndex]
      : null;

  if (botActive) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="variation-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 'var(--text-sm)' }}>
              <Bot size={15} />
              Play vs Bot ({botElo} Elo)
            </span>
            <button type="button" className="btn btn-sm" onClick={onExitBot}>
              <Undo2 size={13} />
              Back to review
            </button>
          </div>
        </div>

        <div className="coach-best-row">
          <div>
            <div className="compare-label">Bot strength</div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
              {botResult ? botResult : botThinking ? 'Bot is thinking…' : 'Your turn — drag a piece to play'}
            </div>
          </div>
          <select
            className="select"
            style={{ width: 112 }}
            value={botElo}
            onChange={(e) => onChangeBotElo?.(Number(e.target.value))}
            aria-label="Bot rating"
          >
            {[800, 1000, 1200, 1500, 1800, 2200].map((elo) => (
              <option key={elo} value={elo}>
                {elo} Elo
              </option>
            ))}
          </select>
        </div>

        {botMoves.length > 0 && (
          <div className="line-box">
            <div className="line-title">Moves played</div>
            <div
              className="coach-explanation-text"
              style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}
            >
              {botMoves.join(' ')}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={onRestartBot}>
            <RotateCcw size={14} />
            Restart position
          </button>
        </div>
      </div>
    );
  }

  if (activeVariation) {
    const ev = activeVariation.eval;
    const anchorLabel =
      variationAnchorPly && variationAnchorPly > 0
        ? `after move ${Math.ceil(variationAnchorPly / 2)}`
        : 'from start';
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="variation-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
              What-If explorer ({anchorLabel})
            </span>
            <button type="button" className="btn btn-sm" onClick={onExitVariation}>
              <Undo2 size={13} />
              Back to game
            </button>
          </div>

          <div className="line-chips" style={{ marginTop: 8 }}>
            {variationMoves.map((vm, idx) => {
              const plyNum = (variationAnchorPly ?? 0) + idx + 1;
              const moveNum = Math.ceil(plyNum / 2);
              const prefix = vm.side === 'w' ? `${moveNum}. ` : idx === 0 ? `${moveNum}... ` : '';
              return (
                <button
                  key={`${vm.uci}-${idx}`}
                  type="button"
                  className={`line-chip ${idx === variationIndex ? 'active' : ''}`}
                  onClick={() => onSelectVariationStep?.(idx)}
                >
                  {prefix}
                  {vm.san}
                </button>
              );
            })}
          </div>
        </div>

        <div className="coach-verdict-header">
          <div className="coach-verdict-body">
            <div className="coach-verdict-row">
              <h2 className="coach-verdict-large" style={{ color: 'var(--text)' }}>
                Played <span style={{ fontFamily: 'var(--font-mono)' }}>{activeVariation.san}</span>
              </h2>
              <span className="eval-pill">
                {variationEvaluating && !ev
                  ? 'Evaluating…'
                  : ev
                    ? formatEval(ev.scoreCpWhite, ev.scoreMateWhite, ev.winChanceWhite)
                    : '—'}
              </span>
            </div>
            <div className="coach-speech-meta">
              <span>
                {ev
                  ? `White win chance: ${ev.winChanceWhite.toFixed(0)}%`
                  : variationEvaluating
                    ? 'Calculating Stockfish evaluation…'
                    : 'Drag any piece to keep exploring'}
              </span>
            </div>
          </div>
        </div>

        {ev?.bestMoveSan && (
          <div className="coach-best-row">
            <div>
              <div className="compare-label">Best reply</div>
              <div className="compare-move" style={{ color: 'var(--class-best)' }}>
                {ev.bestMoveSan}
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${showArrows ? 'btn-active' : ''}`}
              onClick={onToggleArrows}
              aria-pressed={showArrows}
            >
              {showArrows ? <Eye size={14} /> : <EyeOff size={14} />}
              {showArrows ? 'Hide arrows' : 'Show arrows'}
            </button>
          </div>
        )}

        {ev?.lines && ev.lines.length > 0 && (
          <div className="line-box">
            <div className="line-title">Top {ev.lines.length} candidate moves</div>
            <div className="cand-moves-list">
              {ev.lines.map((line, i) => (
                <div key={`${line.pv[0] ?? i}-${i}`} className="cand-move-row">
                  <div className="cand-move-top">
                    <span className="cand-move-rank">#{i + 1}</span>
                    <span className="cand-move-eval">
                      {formatEval(line.scoreCp, line.scoreMate, line.winChance)}
                    </span>
                    <span className="cand-move-pv">{line.sanPv.slice(0, 5).join(' ')}</span>
                  </div>
                  <div className="cand-win-track" title={`White win chance: ${line.winChance.toFixed(0)}%`}>
                    <div
                      className="cand-win-fill"
                      style={{ width: `${Math.max(4, Math.min(96, line.winChance))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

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
          <Cpu size={15} strokeWidth={1.75} />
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
          <span className="move-badge" style={{ background: 'rgba(92, 139, 176, 0.25)', color: 'var(--text)' }}>
            <Target size={14} />
            Retry Mistakes ({retryIndex + 1} / {retryTotal})
          </span>
          <button type="button" className="btn btn-sm" onClick={onRetryExit}>
            Exit
          </button>
        </div>

        <h3 className="coach-headline">
          Move {move.moveNumber}: {sideName} played{' '}
          <span style={{ color: 'var(--danger)', fontFamily: 'var(--font-mono)' }}>{move.san}</span> (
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
        {keyMomentsList}
      </div>
    );
  }

  if (move && reviewSide && move.side !== reviewSide) {
    const oppSideName = move.side === 'w' ? 'White' : 'Black';
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="coach-verdict-header">
          <div className="coach-verdict-body">
            <div className="coach-verdict-row">
              <h2 className="coach-verdict-large" style={{ color: 'var(--text)' }}>
                Opponent played{' '}
                <span style={{ fontFamily: 'var(--font-mono)' }}>{move.san}</span>
              </h2>
              <span className="eval-pill">
                {formatEval(move.cpWhiteAfter, move.mateWhiteAfter, move.whiteWinAfter)}
              </span>
            </div>
            <div className="coach-speech-meta">
              <span>
                Move {move.moveNumber} ({oppSideName}) · {move.phase}
                {move.eco ? ` · ${move.eco}` : ''}
              </span>
            </div>
          </div>
        </div>

        <p className="coach-explanation-text">
          Showing only your moves. Switch to &ldquo;+ Opponent&rdquo; to inspect enemy mistakes too, or step forward for your reply.
        </p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
          {hasNextKeyMoment && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onJumpNextKeyMoment}>
              Next Key Move
              <ArrowRight size={14} />
            </button>
          )}
          {onToggleIncludeOpponent && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onToggleIncludeOpponent(true)}
            >
              Show opponent too
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={onStartRetry}>
            <RotateCcw size={14} />
            Retry Mistakes
          </button>
        </div>

        {keyMomentsList}
      </div>
    );
  }

  const meta = CLASS_META[move.classification];
  const sideName = move.side === 'w' ? 'White' : 'Black';
  const showRefutationLine =
    (move.classification === 'blunder' ||
      move.classification === 'miss' ||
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
            borderRadius: 'var(--radius-sm)',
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

      {/* Verdict Headline + Badge */}
      <div className="coach-verdict-header">
        <MoveBadge
          classification={move.classification}
          size="lg"
          title={`${move.san} — ${meta.label}`}
        />
        <div className="coach-verdict-body">
          <div className="coach-verdict-row">
            <h2
              className="coach-verdict-large"
              style={{ color: classTextColor(move.classification) }}
            >
              <span style={{ fontFamily: 'var(--font-mono)' }}>{move.san}</span>{' '}
              <span>{VERDICT_PHRASE[move.classification]}</span>
            </h2>
            <span className="eval-pill">
              {formatEval(move.cpWhiteAfter, move.mateWhiteAfter, move.whiteWinAfter)}
            </span>
          </div>
          <div className="coach-speech-meta">
            <span>
              Move {move.moveNumber} ({sideName}) · {move.phase}
              {move.eco ? ` · ${move.eco}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Short Plain Explanation */}
      <p className="coach-explanation-text">{move.explanation}</p>

      {/* Best Move + Arrow Toggle */}
      <div className="coach-best-row">
        <div>
          <div className="compare-label">
            {move.bestMoveSan === move.san ? 'Engine Top Choice' : 'Best move'}
          </div>
          <div className="compare-move" style={{ color: 'var(--class-best)' }}>
            {move.bestMoveSan ?? move.san}
          </div>
        </div>
        <button
          type="button"
          className={`btn btn-sm ${showArrows ? 'btn-active' : ''}`}
          onClick={onToggleArrows}
          aria-pressed={showArrows}
        >
          {showArrows ? <Eye size={14} /> : <EyeOff size={14} />}
          {showArrows ? 'Hide arrows' : 'Show arrows'}
        </button>
      </div>

      {/* Collapsible Secondary Details (why better, follow-up lines, facts, AI coach) */}
      {(move.betterExplanation ||
        showRefutationLine ||
        (move.bestLineSan.length > 0 && move.bestMoveSan !== move.san) ||
        move.facts.length > 0 ||
        hasGeminiKey ||
        move.aiExplanation) && (
        <details className="coach-details">
          <summary className="coach-details-summary">
            Details &amp; follow-up lines
          </summary>
          <div className="coach-details-body">
            {move.betterExplanation && (
              <div className="better-box">
                <strong>Why {move.bestMoveSan} was better: </strong>
                {move.betterExplanation.replace(/^[^\s]+ was better:?\s*/i, '')}
              </div>
            )}

            {move.facts.length > 0 && (
              <div className="facts-list">
                {move.facts.map((f, idx) => (
                  <div key={`${f.kind}-${idx}`} className="fact-item">
                    <strong>{f.label}:</strong> {f.detail}
                  </div>
                ))}
              </div>
            )}

            {showRefutationLine && (
              <div className="line-box">
                <div className="line-title" style={{ color: 'var(--danger)' }}>
                  Opponent’s refutation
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

            {move.bestLineSan.length > 0 && move.bestMoveSan !== move.san && (
              <div className="line-box">
                <div className="line-title" style={{ color: 'var(--class-best)' }}>
                  Best follow-up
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

            {move.aiExplanation && (
              <div className="ai-box">
                <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: 4 }}>
                  AI Coach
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
                <MessageSquare size={14} strokeWidth={1.75} />
                {aiLoading ? 'Asking AI Coach…' : 'Explain simpler with AI Coach'}
              </button>
            )}
            {aiError && (
              <div className="error-banner" role="alert">
                {aiError}
              </div>
            )}
          </div>
        </details>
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
        {onStartPlayFromHere && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onStartPlayFromHere(move.fenBefore, move.side)}
          >
            <Bot size={14} />
            Play from here
          </button>
        )}
      </div>

      {keyMomentsList}
    </div>
  );
}
