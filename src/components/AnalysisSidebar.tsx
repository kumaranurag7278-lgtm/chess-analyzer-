import { BarChart3, MessageSquareText } from 'lucide-react';
import type {
  AnalyzedMove,
  GameReport,
  LoadedGame,
  Side,
} from '../types/chess';
import { CoachPanel } from './CoachPanel';
import { ReportPanel } from './ReportPanel';

export type PanelTab = 'coach' | 'report';

interface AnalysisSidebarProps {
  activeTab: PanelTab;
  onSelectTab: (tab: PanelTab) => void;
  game: LoadedGame;
  analyzedMoves: AnalyzedMove[];
  report: GameReport | null;
  activeMove: AnalyzedMove | null;
  reviewSide?: Side | null;
  isAnalyzing: boolean;
  progressDone: number;
  progressTotal: number;
  progressPct: number;
  analysisError: string | null;
  nextKeyPly: number | null;
  previewLineKind: 'refutation' | 'best' | null;
  previewStep: number;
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
  game,
  analyzedMoves,
  report,
  activeMove,
  reviewSide = null,
  isAnalyzing,
  progressDone,
  progressTotal,
  progressPct,
  analysisError,
  nextKeyPly,
  previewLineKind,
  previewStep,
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
      </div>

      <div className="panel-body scroller">
        {isAnalyzing && (
          <div className="progress-card" role="status" aria-live="polite">
            <div className="progress-row">
              <span>Analyzing game…</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>
                {progressDone}/{progressTotal} ({progressPct}%)
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        {analysisError && <div className="error-banner">{analysisError}</div>}

        {activeTab === 'coach' && (
          <CoachPanel
            move={activeMove}
            reviewSide={reviewSide}
            hasAnalysis={analyzedMoves.length > 0}
            isAnalyzing={isAnalyzing}
            showArrows={showArrows}
            onToggleArrows={onToggleArrows}
            onStartAnalyze={onStartAnalyze}
            onJumpNextKeyMoment={onJumpNextKey}
            hasNextKeyMoment={nextKeyPly !== null}
            previewLineKind={previewLineKind}
            previewStep={previewStep}
            onPreviewMove={onPreviewMove}
            onExitPreview={onExitPreview}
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
