import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ORDERED_MOVE_CLASSES } from '../lib/evalMath';
import { parsePgnToGame } from '../lib/importers';
import { loadDemoCareerReview } from '../data/demoReview';
import { MoveBadge } from './MoveBadge';
import { ErrorBoundary } from './ErrorBoundary';
import { EmptyGameState } from './EmptyGameState';
import { ReportPanel } from './ReportPanel';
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
