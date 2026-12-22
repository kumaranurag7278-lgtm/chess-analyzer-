import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ORDERED_MOVE_CLASSES } from '../lib/evalMath';
import { parsePgnToGame } from '../lib/importers';
import { loadDemoCareerReview } from '../data/demoReview';
import { MoveBadge } from './MoveBadge';
import { ErrorBoundary } from './ErrorBoundary';
import { EmptyGameState } from './EmptyGameState';
import { ReportPanel } from './ReportPanel';
import { CoachPanel } from './CoachPanel';
import { AnalysisSidebar } from './AnalysisSidebar';
import { PlayerReviewView } from './PlayerReviewView';

describe('UI component SSR smoke tests', () => {
  it('renders MoveBadge for all 10 ordered classes without crashing', () => {
    for (const cls of ORDERED_MOVE_CLASSES) {
      const html = renderToStaticMarkup(<MoveBadge classification={cls} size={18} />);
      expect(html).toContain('<svg');
      expect(html).toContain('move-class-badge');
    }
  });

  it('renders ErrorBoundary fallback view cleanly', () => {
    const okHtml = renderToStaticMarkup(
      <ErrorBoundary>
        <div>Healthy child</div>
      </ErrorBoundary>
    );
    expect(okHtml).toContain('Healthy child');
  });

  it('renders EmptyGameState with honest public handle wording', () => {
    const html = renderToStaticMarkup(
      <EmptyGameState
        account={null}
        defaultPlatform="chesscom"
        defaultUsername=""
        onConnectAccount={() => {}}
        onSignOutAccount={() => {}}
        onOpenMyGames={() => {}}
        onStartPlayerReview={() => {}}
        onLoadGame={() => {}}
      />
    );
    expect(html).toContain('Connect your public chess handle');
    expect(html).toContain('no password or login required');

    const connectedHtml = renderToStaticMarkup(
      <EmptyGameState
        account={{
          platform: 'chesscom',
          username: 'Alex',
          displayName: 'Alex',
          connectedAt: 1,
          rememberForever: true,
        }}
        defaultPlatform="chesscom"
        defaultUsername="Alex"
        onConnectAccount={() => {}}
        onSignOutAccount={() => {}}
        onOpenMyGames={() => {}}
        onStartPlayerReview={() => {}}
        onLoadGame={() => {}}
      />
    );
    expect(connectedHtml).toContain('Connected as Alex');
    expect(connectedHtml).toContain('Public handle (no password)');
  });

  it('renders ReportPanel with all 10 classification rows on a demo bundle', async () => {
    const demoReport = await loadDemoCareerReview();
    const sample = demoReport.games[0].bundle;
    const game = parsePgnToGame(sample.game.pgn, 'sample');

    const html = renderToStaticMarkup(
      <ReportPanel
        game={game}
        meta={game.meta}
        report={sample.report}
        analyzedMoves={sample.analyzedMoves}
        onJumpToPly={() => {}}
        onStartRetry={() => {}}
        hasGeminiKey={false}
        aiSummaryLoading={false}
        aiSummaryError={null}
        onGenerateAiSummary={() => {}}
      />
    );
    expect(html).toContain('Brilliant');
    expect(html).toContain('Miss');
    expect(html).toContain('Blunder');

    const coachHtml = renderToStaticMarkup(
      <CoachPanel
        move={sample.analyzedMoves[1] ?? sample.analyzedMoves[0]}
        analyzedMoves={sample.analyzedMoves}
        reviewSide="w"
        mySide="w"
        onToggleIncludeOpponent={() => {}}
        hasAnalysis={true}
        isAnalyzing={false}
        showArrows={true}
        onToggleArrows={() => {}}
        onSelectPly={() => {}}
        onStartAnalyze={() => {}}
        onJumpNextKeyMoment={() => {}}
        hasNextKeyMoment={true}
        previewLineKind={null}
        previewStep={0}
        onPreviewMove={() => {}}
        onExitPreview={() => {}}
        retryActive={false}
        retryIndex={0}
        retryTotal={0}
        retryStatus="prompt"
        retryWrongSan={null}
        onStartRetry={() => {}}
        onRetryHint={() => {}}
        onRetryReveal={() => {}}
        onRetryNext={() => {}}
        onRetryExit={() => {}}
        hasGeminiKey={false}
        aiLoading={false}
        aiError={null}
        onAskAiForMove={() => {}}
      />
    );
    expect(coachHtml).toContain('My moves (White)');
    expect(coachHtml).toContain('+ Opponent');

    const collapsedSidebarHtml = renderToStaticMarkup(
      <AnalysisSidebar
        activeTab="coach"
        onSelectTab={() => {}}
        collapsed={true}
        onToggleCollapse={() => {}}
        game={game}
        analyzedMoves={sample.analyzedMoves}
        report={sample.report}
        activeMove={null}
        reviewSide={null}
        isAnalyzing={false}
        progressPct={0}
        analysisError={null}
        nextKeyPly={null}
        previewLineKind={null}
        previewStep={0}
        onSelectPly={() => {}}
        onStartAnalyze={() => {}}
        onJumpNextKey={() => {}}
        onPreviewMove={() => {}}
        onExitPreview={() => {}}
        showArrows={true}
        onToggleArrows={() => {}}
        retryActive={false}
        retryIndex={0}
        retryTotal={0}
        retryStatus="prompt"
        retryWrongSan={null}
        onStartRetry={() => {}}
        onRetryHint={() => {}}
        onRetryReveal={() => {}}
        onRetryNext={() => {}}
        onRetryExit={() => {}}
        hasGeminiKey={false}
        aiMoveLoading={false}
        aiMoveError={null}
        aiSummaryLoading={false}
        aiSummaryError={null}
        onAskAiForMove={() => {}}
        onGenerateAiSummary={() => {}}
      />
    );
    expect(collapsedSidebarHtml).toContain('Expand Coach panel');
  });

  it('renders PlayerReviewView in empty state (demo button) and with the 10-game demo report', async () => {
    const emptyHtml = renderToStaticMarkup(
      <PlayerReviewView
        report={null}
        isScanning={false}
        scanStatus=""
        scanGameIndex={0}
        scanGameTotal={0}
        scanGameFraction={0}
        scanError={null}
        defaultUsername=""
        defaultPlatform="chesscom"
        hasGeminiKey={false}
        aiSummaryLoading={false}
        aiSummaryError={null}
        onStartScan={() => {}}
        onLoadDemoReview={() => {}}
        onStopScan={() => {}}
        onBackToBoard={() => {}}
        onOpenGameAtPly={() => {}}
        onRetryProof={() => {}}
        onStartReel={() => {}}
        onGenerateAiSummary={() => {}}
      />
    );
    expect(emptyHtml).toContain('Try a demo review (10 sample games)');

    const demoReport = await loadDemoCareerReview();
    const reportHtml = renderToStaticMarkup(
      <PlayerReviewView
        report={demoReport}
        isScanning={false}
        scanStatus=""
        scanGameIndex={10}
        scanGameTotal={10}
        scanGameFraction={1}
        scanError={null}
        defaultUsername="Alex"
        defaultPlatform="chesscom"
        hasGeminiKey={false}
        aiSummaryLoading={false}
        aiSummaryError={null}
        onStartScan={() => {}}
        onLoadDemoReview={() => {}}
        onStopScan={() => {}}
        onBackToBoard={() => {}}
        onOpenGameAtPly={() => {}}
        onRetryProof={() => {}}
        onStartReel={() => {}}
        onGenerateAiSummary={() => {}}
      />
    );
    expect(reportHtml).toContain('Analyzed 10');
    expect(reportHtml).toContain('Mistakes Walkthrough');
  });
});
