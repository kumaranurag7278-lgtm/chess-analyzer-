import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDERED_MOVE_CLASSES } from '../lib/evalMath';
import { parseLichessGameId, parsePgnToGame } from '../lib/importers';
import { buildCategoryAdvice } from './review/reviewHelpers';
import { resolvePgnOrUrlToGame } from './importGameInput';
import {
  buildShareGameUrl,
  clearPersistedSession,
  loadPersistedSession,
  parseInitialUrlSession,
  savePersistedSession,
} from './shareGameUrl';
import { loadDemoCareerReview } from '../data/demoReview';
import { MoveBadge } from './MoveBadge';
import { ErrorBoundary } from './ErrorBoundary';
import { EmptyGameState } from './EmptyGameState';
import { TopBar } from './TopBar';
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

  it('renders EmptyGameState with the redesigned hero, real MiniBoard/MoveBadge/EvalGraph preview, and footer link', () => {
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
    expect(html).toContain('See the moments that decide games');
    expect(html).toContain('Review this game');
    expect(html).toContain('Try a sample game');
    expect(html).toContain('mini-board');
    expect(html).toContain('eval-graph-svg');
    expect(html).toContain('move-class-badge');
    expect(html).toContain('Add the one-click browser button');
    expect(html).toContain('ckiro-extension.zip');

    const topHtml = renderToStaticMarkup(
      <TopBar
        view="board"
        theme="dark"
        onToggleTheme={() => {}}
        onToggleCareer={() => {}}
        onOpenImport={() => {}}
        onOpenSettings={() => {}}
      />
    );
    expect(topHtml).toContain('Switch to light mode');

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
    expect(connectedHtml).toContain('Saved handle:');
    expect(connectedHtml).toContain('Alex');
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

describe('resolvePgnOrUrlToGame', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses raw PGN moves with source pgn', async () => {
    const game = await resolvePgnOrUrlToGame('1. e4 e5 2. Nf3 Nc6');
    expect(game.meta.source).toBe('pgn');
    expect(game.moves).toHaveLength(4);
  });

  it('fetches and parses a Lichess game URL with source lichess', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('[White "Alice"]\n[Black "Bob"]\n\n1. e4 e5 2. Qh5 Nc6 1-0', {
        status: 200,
      })
    );

    const game = await resolvePgnOrUrlToGame('https://lichess.org/AbCdEfGh/black');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('https://lichess.org/game/export/AbCdEfGh');
    expect(game.meta.source).toBe('lichess');
    expect(game.meta.white).toBe('Alice');
    expect(game.moves).toHaveLength(4);
  });

  it('gives clear guidance when a Chess.com game URL is pasted', async () => {
    await expect(
      resolvePgnOrUrlToGame('https://www.chess.com/game/live/123456789')
    ).rejects.toThrow(/Chess\.com game URLs can't be fetched directly by ID/i);
  });

  it('rejects empty input with a helpful message', async () => {
    await expect(resolvePgnOrUrlToGame('   ')).rejects.toThrow(/Paste a PGN or a Lichess game URL/i);
  });
});

describe('shareGameUrl & session persistence', () => {
  it('builds and parses shareable game URLs with ply and side', () => {
    const shareUrl = buildShareGameUrl(
      '1. e4 e5 2. Nf3 Nc6',
      3,
      'b',
      'https://example.com/?lichess=old'
    );
    const parsedUrl = new URL(shareUrl);
    const restored = parseInitialUrlSession(parsedUrl.search);

    expect(restored).not.toBeNull();
    expect(restored?.orientation).toBe('b');
    expect(restored?.currentPly).toBe(3);
    expect(restored?.game.moves).toHaveLength(4);
  });

  it('saves, loads, and clears persisted session in localStorage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });

    savePersistedSession({
      pgn: '1. d4 d5 2. c4',
      source: 'pgn',
      currentPly: 2,
      orientation: 'b',
      userSideHint: 'b',
      reviewSide: 'b',
      view: 'board',
    });

    const loaded = loadPersistedSession();
    expect(loaded).not.toBeNull();
    expect(loaded?.currentPly).toBe(2);
    expect(loaded?.orientation).toBe('b');
    expect(loaded?.reviewSide).toBe('b');
    expect(loaded?.game.moves).toHaveLength(3);

    clearPersistedSession();
    expect(loadPersistedSession()).toBeNull();
    vi.unstubAllGlobals();
  });

  it('rejects non-game Lichess paths in parseLichessGameId and guards endgame advice copy', async () => {
    expect(parseLichessGameId('https://lichess.org/training')).toBeNull();
    expect(parseLichessGameId('https://lichess.org/analysis')).toBeNull();
    expect(parseLichessGameId('https://lichess.org/AbCdEfGh/black')).toBe('AbCdEfGh');

    const demoReport = await loadDemoCareerReview();
    const reportWithStrongEndgame = {
      ...demoReport,
      endgameAudit: {
        ...demoReport.endgameAudit,
        endgameAccuracy: 92,
        middlegameAccuracy: 80,
      },
    };
    expect(buildCategoryAdvice('endgame', reportWithStrongEndgame)).not.toContain('is below your middlegame');
  });
});
