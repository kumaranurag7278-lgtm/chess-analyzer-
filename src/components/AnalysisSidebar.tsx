import { BarChart3, MessageSquareText, PanelRightClose, PanelRightOpen } from 'lucide-react';
import type {
  AnalyzedMove,
  GameReport,
  LoadedGame,
  Side,
} from '../types/chess';
import { CoachPanel } from './CoachPanel';
import { ReportPanel } from './ReportPanel';
import type { VariationMove } from '../hooks/useGameAnalysis';

export type PanelTab = 'coach' | 'report';

interface AnalysisSidebarProps {
  activeTab: PanelTab;
  onSelectTab: (tab: PanelTab) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  game: LoadedGame;
  analyzedMoves: AnalyzedMove[];
  report: GameReport | null;
  activeMove: AnalyzedMove | null;
  reviewSide?: Side | null;
  mySide?: Side;
  onToggleIncludeOpponent?: (includeOpponent: boolean) => void;
  isAnalyzing: boolean;
  progressPct: number;
  analysisStatus?: string;
  analysisError: string | null;
  nextKeyPly: number | null;
  previewLineKind: 'refutation' | 'best' | null;
  previewStep: number;
  variationAnchorPly?: number | null;
  variationMoves?: VariationMove[];
  variationIndex?: number;
  variationEvaluating?: boolean;
  onSelectVariationStep?: (idx: number) => void;
  onExitVariation?: () => void;
  botActive?: boolean;
  botElo?: number;
  botMoves?: string[];
  botThinking?: boolean;
  botResult?: string | null;
  onChangeBotElo?: (elo: number) => void;
  onStartPlayFromHere?: (fen: string, side: Side) => void;
  onRestartBot?: () => void;
  onExitBot?: () => void;
  showArrows: boolean;
  onToggleArrows: () => void;
  retryActive: boolean;
  retryIndex: number;
  retryTotal: number;
  retryStatus: 'prompt' | 'wrong' | 'correct' | 'revealed';
  retryWrongSan: string | null;
  hasGeminiKey: boolean;
  aiMoveLoading: boolean;
  aiMoveError: string | null;
  aiSummaryLoading: boolean;
  aiSummaryError: string | null;
  onSelectPly: (ply: number) => void;
  onStartAnalyze: () => void;
  onCancelAnalyze?: () => void;
  onJumpNextKey: () => void;
  onPreviewMove: (kind: 'refutation' | 'best', step: number) => void;
  onExitPreview: () => void;
  onStartRetry: () => void;
  onRetryHint: () => void;
  onRetryReveal: () => void;
  onRetryNext: () => void;
  onRetryExit: () => void;
  onAskAiForMove: (move: AnalyzedMove) => void;
  onGenerateAiSummary: () => void;
}

export function AnalysisSidebar({
  activeTab,
  onSelectTab,
  collapsed = false,
  onToggleCollapse,
  game,
  analyzedMoves,
  report,
  activeMove,
  reviewSide = null,
  mySide = 'w',
  onToggleIncludeOpponent,
  isAnalyzing,
  progressPct,
  analysisStatus,
  analysisError,
  nextKeyPly,
  previewLineKind,
  previewStep,
  variationAnchorPly,
  variationMoves,
  variationIndex,
  variationEvaluating,
  onSelectVariationStep,
  onExitVariation,
  botActive,
  botElo,
  botMoves,
  botThinking,
  botResult,
  onChangeBotElo,
  onStartPlayFromHere,
  onRestartBot,
  onExitBot,
  showArrows,
  onToggleArrows,
  retryActive,
  retryIndex,
  retryTotal,
  retryStatus,
  retryWrongSan,
  hasGeminiKey,
  aiMoveLoading,
  aiMoveError,
  aiSummaryLoading,
  aiSummaryError,
  onSelectPly,
  onStartAnalyze,
  onCancelAnalyze,
  onJumpNextKey,
  onPreviewMove,
  onExitPreview,
  onStartRetry,
  onRetryHint,
  onRetryReveal,
  onRetryNext,
  onRetryExit,
  onAskAiForMove,
  onGenerateAiSummary,
}: AnalysisSidebarProps) {
  if (collapsed && onToggleCollapse) {
    return (
      <aside className="side-panel collapsed" aria-label="Coach panel (minimized)">
        <button
          type="button"
          className="panel-rail-btn"
          onClick={onToggleCollapse}
          aria-label="Expand Coach panel"
          title="Show Coach"
        >
          <PanelRightOpen size={15} />
          <span className="panel-rail-label">{activeTab === 'report' ? 'Report' : 'Coach'}</span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="side-panel">
      <div className="panel-tabs" role="tablist" aria-label="Coach views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'coach'}
          className={`panel-tab ${activeTab === 'coach' ? 'active' : ''}`}
          onClick={() => onSelectTab('coach')}
        >
          <MessageSquareText size={14} />
          Coach
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'report'}
          className={`panel-tab ${activeTab === 'report' ? 'active' : ''}`}
          onClick={() => onSelectTab('report')}
        >
          <BarChart3 size={14} />
          Report
        </button>
        {onToggleCollapse && (
          <button
            type="button"
            className="panel-collapse-btn"
            onClick={onToggleCollapse}
            aria-label="Minimize Coach panel"
            title="Minimize Coach"
          >
            <PanelRightClose size={15} />
          </button>
        )}
      </div>

      <div className="panel-body scroller">
        {isAnalyzing && (
          <div className="progress-card" role="status" aria-live="polite">
            <div className="progress-row">
              <span>{analysisStatus || 'Analyzing game…'}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ color: 'var(--accent)' }}>{progressPct}%</span>
                {onCancelAnalyze && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={onCancelAnalyze}
                    aria-label="Stop analysis"
                  >
                    Stop
                  </button>
                )}
              </div>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        {analysisError && (
          <div className="error-banner" role="alert">
            {analysisError}
          </div>
        )}

        {activeTab === 'coach' && (
          <CoachPanel
            move={activeMove}
            analyzedMoves={analyzedMoves}
            reviewSide={reviewSide}
            mySide={mySide}
            onToggleIncludeOpponent={onToggleIncludeOpponent}
            hasAnalysis={analyzedMoves.length > 0}
            isAnalyzing={isAnalyzing}
            showArrows={showArrows}
            onToggleArrows={onToggleArrows}
            onSelectPly={onSelectPly}
            onStartAnalyze={onStartAnalyze}
            onJumpNextKeyMoment={onJumpNextKey}
            hasNextKeyMoment={nextKeyPly !== null}
            previewLineKind={previewLineKind}
            previewStep={previewStep}
            onPreviewMove={onPreviewMove}
            onExitPreview={onExitPreview}
            variationAnchorPly={variationAnchorPly}
            variationMoves={variationMoves}
            variationIndex={variationIndex}
            variationEvaluating={variationEvaluating}
            onSelectVariationStep={onSelectVariationStep}
            onExitVariation={onExitVariation}
            botActive={botActive}
            botElo={botElo}
            botMoves={botMoves}
            botThinking={botThinking}
            botResult={botResult}
            onChangeBotElo={onChangeBotElo}
            onStartPlayFromHere={onStartPlayFromHere}
            onRestartBot={onRestartBot}
            onExitBot={onExitBot}
            retryActive={retryActive}
            retryIndex={retryIndex}
            retryTotal={retryTotal}
            retryStatus={retryStatus}
            retryWrongSan={retryWrongSan}
            onStartRetry={onStartRetry}
            onRetryHint={onRetryHint}
            onRetryReveal={onRetryReveal}
            onRetryNext={onRetryNext}
            onRetryExit={onRetryExit}
            hasGeminiKey={hasGeminiKey}
            aiLoading={aiMoveLoading}
            aiError={aiMoveError}
            onAskAiForMove={onAskAiForMove}
          />
        )}

        {activeTab === 'report' && (
          <ReportPanel
            game={game}
            meta={game.meta}
            report={report}
            analyzedMoves={analyzedMoves}
            onJumpToPly={(ply) => {
              onSelectPly(ply);
              onSelectTab('coach');
            }}
            onStartRetry={onStartRetry}
            hasGeminiKey={hasGeminiKey}
            aiSummaryLoading={aiSummaryLoading}
            aiSummaryError={aiSummaryError}
            onGenerateAiSummary={onGenerateAiSummary}
          />
        )}
      </div>
    </aside>
  );
}
