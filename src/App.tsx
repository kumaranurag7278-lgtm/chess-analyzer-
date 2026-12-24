import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { AnalyzedGameBundle, LoadedGame, Side } from './types/chess';
import { SAMPLE_GAMES } from './data/sampleGames';
import { fetchLichessGameByUrl, parsePgnToGame } from './lib/importers';
import { CLASS_META, formatEval, parseElo, scoreToWhiteWinChance } from './lib/evalMath';
import { playChessSound, soundKindForSan } from './lib/soundEffects';
import { useSettings } from './hooks/useSettings';
import { useGameAnalysis } from './hooks/useGameAnalysis';
import { useImport } from './hooks/useImport';
import { TopBar } from './components/TopBar';
import type { PanelTab } from './components/AnalysisSidebar';
import { EvalGraph } from './components/EvalGraph';
import { EmptyGameState } from './components/EmptyGameState';

const ChessBoardView = lazy(() =>
  import('./components/ChessBoardView').then((m) => ({ default: m.ChessBoardView }))
);
const AnalysisSidebar = lazy(() =>
  import('./components/AnalysisSidebar').then((m) => ({ default: m.AnalysisSidebar }))
);
const MoveList = lazy(() =>
  import('./components/MoveList').then((m) => ({ default: m.MoveList }))
);
const ImportModal = lazy(() =>
  import('./components/ImportModal').then((m) => ({ default: m.ImportModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const PlayerReviewView = lazy(() =>
  import('./components/PlayerReviewView').then((m) => ({ default: m.PlayerReviewView }))
);
const WalkthroughReel = lazy(() =>
  import('./components/WalkthroughReel').then((m) => ({ default: m.WalkthroughReel }))
);
import {
  buildShareGameUrl,
  clearPersistedSession,
  loadPersistedSession,
  parseInitialUrlSession,
  savePersistedSession,
} from './components/shareGameUrl';

type AppView = 'board' | 'career' | 'reel';

export default function App() {
  const initialSession = useMemo(() => {
    const fromUrl = parseInitialUrlSession(window.location.search);
    if (fromUrl) {
      return {
        game: fromUrl.game,
        currentPly: fromUrl.currentPly,
        orientation: fromUrl.orientation,
        userSideHint: fromUrl.orientation,
        reviewSide: null as Side | null,
        view: 'board' as const,
      };
    }
    return loadPersistedSession();
  }, []);

  const [view, setView] = useState<AppView>(() => initialSession?.view ?? 'board');
  const [hasLoadedGame, setHasLoadedGame] = useState(() => Boolean(initialSession));
  const [game, setGame] = useState<LoadedGame>(
    () => initialSession?.game ?? parsePgnToGame(SAMPLE_GAMES[1].pgn, 'sample')
  );
  const [currentPly, setCurrentPly] = useState(() => initialSession?.currentPly ?? 0);
  const [orientation, setOrientation] = useState<Side>(() => initialSession?.orientation ?? 'w');
  const [userSideHint, setUserSideHint] = useState<Side | null>(
    () => initialSession?.userSideHint ?? null
  );
  const [reviewSide, setReviewSide] = useState<Side | null>(
    () => initialSession?.reviewSide ?? null
  );
  const [activeTab, setActiveTab] = useState<PanelTab>('coach');
  const [isPlaying, setIsPlaying] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('kairo-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'dark';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('kairo-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2200);
  }, []);

  const {
    settings,
    setSettings,
    toggleArrows,
    account,
    lastPlayer,
    connectAccount,
    signOutAccount,
    rememberPlayer,
  } = useSettings(showToast);

  const handleAnalysisReady = useCallback(
    (firstKeyPly: number | null) => {
      setActiveTab('coach');
      setCurrentPly((prev) => (prev === 0 && firstKeyPly !== null ? firstKeyPly : prev));
    },
    []
  );

  const handleEnterRetry = useCallback(() => {
    setIsPlaying(false);
    setFocusMode(false);
    setActiveTab('coach');
  }, []);

  const analysis = useGameAnalysis({
    game,
    currentPly,
    reviewSide,
    settings,
    setGame,
    setCurrentPly,
    setOrientation,
    onAnalysisReady: handleAnalysisReady,
    onEnterRetry: handleEnterRetry,
    showToast,
  });

  const handleScanComplete = useCallback(() => {
    setView('career');
  }, []);

  const importer = useImport({
    settings,
    rememberPlayer,
    onScanComplete: handleScanComplete,
    showToast,
  });

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Fullscreen was blocked by your browser.');
    }
  }, [showToast]);

  const handleToggleFocus = useCallback(() => {
    setFocusMode((prev) => {
      const next = !prev;
      showToast(next ? 'Focus Mode on (press Z to exit)' : 'Sidebar restored');
      return next;
    });
  }, [showToast]);

  const handleLoadGame = useCallback(
    (nextGame: LoadedGame, initialOrientation: Side = 'w') => {
      analysis.resetAnalysisState();
      const restored = analysis.tryRestoreCachedAnalysis(nextGame, settings.depth);
      setIsPlaying(false);
      setHasLoadedGame(true);
      setGame(nextGame);
      setCurrentPly(0);
      setOrientation(initialOrientation);
      const isAccountGame =
        nextGame.meta.source === 'chesscom' || nextGame.meta.source === 'lichess';
      const acctLower = (account?.username || lastPlayer.username || '').trim().toLowerCase();
      const matchedAcctSide: Side | null =
        acctLower && nextGame.meta.black.trim().toLowerCase() === acctLower
          ? 'b'
          : acctLower && nextGame.meta.white.trim().toLowerCase() === acctLower
            ? 'w'
            : null;
      const detected = matchedAcctSide ?? (isAccountGame ? initialOrientation : null);
      setUserSideHint(detected);
      setReviewSide(detected);
      setActiveTab('coach');
      setView('board');
      showToast(
        restored
          ? `Loaded cached Depth ${settings.depth} review.`
          : 'Game loaded — click Analyze to review.'
      );
    },
    [analysis, account?.username, lastPlayer.username, settings.depth, showToast]
  );

  const handleOpenBundleAtPly = useCallback(
    (
      bundle: AnalyzedGameBundle,
      ply: number,
      userSide: Side,
      enterRetry = false,
      retryPliesOverride?: number[]
    ) => {
      setIsPlaying(false);
      setHasLoadedGame(true);
      setFocusMode(false);
      setUserSideHint(userSide);
      setReviewSide(userSide);
      setActiveTab('coach');
      setView('board');
      analysis.loadAnalyzedBundle(bundle, ply, userSide, enterRetry, retryPliesOverride);
    },
    [analysis]
  );

  const handlePlayFromHere = useCallback(
    (bundle: AnalyzedGameBundle, ply: number, userSide: Side, elo?: number) => {
      const startPly = Math.max(0, ply - 1);
      const fen = bundle.game.fens[startPly] ?? bundle.game.startFen;
      setIsPlaying(false);
      setHasLoadedGame(true);
      setFocusMode(false);
      setUserSideHint(userSide);
      setReviewSide(userSide);
      setActiveTab('coach');
      setView('board');
      analysis.loadAnalyzedBundle(bundle, startPly, userSide, false);
      analysis.startPlayFromHere(fen, userSide, elo);
    },
    [analysis]
  );

  // Restore cached analysis on initial mount for URL-imported or persisted session games,
  // and support 1-click import from the Kairo Chrome extension (?pgn=... or ?lichess=...)
  useEffect(() => {
    if (initialSession) {
      void Promise.resolve().then(() => {
        analysis.tryRestoreCachedAnalysis(initialSession.game, settings.depth);
      });
    }

    const params = new URLSearchParams(window.location.search);
    const pgnParam = params.get('pgn');
    const lichessParam = params.get('lichess');
    const sideParam: Side = params.get('side') === 'b' ? 'b' : 'w';
    if (!pgnParam && !lichessParam) return;

    window.history.replaceState({}, '', window.location.pathname);

    if (lichessParam) {
      void (async () => {
        try {
          const pgn = await fetchLichessGameByUrl(lichessParam);
          if (!pgn) throw new Error('No PGN');
          const loaded = parsePgnToGame(pgn, 'lichess');
          handleLoadGame(loaded, sideParam);
        } catch {
          showToast('Could not load Lichess game.');
        }
      })();
    }
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist active game, ply, orientation, and view across page refreshes
  useEffect(() => {
    if (!hasLoadedGame) {
      clearPersistedSession();
      return;
    }
    savePersistedSession({
      pgn: game.pgn,
      source: game.meta.source,
      currentPly,
      orientation,
      userSideHint,
      reviewSide,
      view: view === 'reel' ? 'board' : view,
    });
  }, [hasLoadedGame, game.pgn, game.meta.source, currentPly, orientation, userSideHint, reviewSide, view]);

  const handleCopyShareLink = useCallback(async () => {
    try {
      const url = buildShareGameUrl(game.pgn, currentPly, orientation, window.location.href);
      await navigator.clipboard.writeText(url);
      showToast('Share link copied!');
    } catch {
      showToast('Could not copy share link.');
    }
  }, [game.pgn, currentPly, orientation, showToast]);

  const handleStartAnalyze = useCallback(() => {
    setIsPlaying(false);
    setFocusMode(false);
    setView('board');
    void analysis.startAnalyze();
  }, [analysis]);

  const selectPly = useCallback(
    (ply: number) => {
      analysis.clearPreview();
      analysis.clearVariation();
      analysis.exitBotMode();
      const clamped = Math.max(0, Math.min(game.moves.length, ply));
      if (settings.soundEnabled && clamped > currentPly && clamped <= game.moves.length) {
        const mv = game.moves[clamped - 1];
        if (mv) {
          playChessSound(soundKindForSan(mv.san, clamped === game.moves.length && game.meta.result !== '*'));
        }
      }
      setCurrentPly(clamped);
    },
    [analysis, currentPly, game.meta.result, game.moves, settings.soundEnabled]
  );

  // Auto-playback timer (only updates state asynchronously inside setTimeout)
  const effectivePlaying = isPlaying && currentPly < game.moves.length;
  useEffect(() => {
    if (!effectivePlaying) return;
    const id = window.setTimeout(() => {
      setCurrentPly((p) => {
        const next = Math.min(game.moves.length, p + 1);
        if (next > p && settings.soundEnabled) {
          const mv = game.moves[next - 1];
          if (mv) {
            playChessSound(soundKindForSan(mv.san, next === game.moves.length && game.meta.result !== '*'));
          }
        }
        if (next >= game.moves.length) setIsPlaying(false);
        return next;
      });
    }, 950);
    return () => window.clearTimeout(id);
  }, [effectivePlaying, currentPly, game.moves, game.meta.result, settings.soundEnabled]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (importer.importOpen || settingsOpen || view !== 'board') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        if (analysis.botActive || analysis.retryActive) return;
        if (analysis.activeVariationMove) {
          if (analysis.variationIndex > 0) {
            analysis.stepVariation(analysis.variationIndex - 1);
          } else {
            analysis.clearVariation();
          }
        } else {
          selectPly(currentPly - 1);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        if (analysis.botActive || analysis.retryActive) return;
        if (analysis.activeVariationMove) {
          if (analysis.variationIndex < analysis.variationMoves.length - 1) {
            analysis.stepVariation(analysis.variationIndex + 1);
          }
        } else {
          selectPly(currentPly + 1);
        }
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        if (analysis.botActive || analysis.retryActive) return;
        if (analysis.activeVariationMove) {
          analysis.stepVariation(0);
        } else {
          selectPly(0);
        }
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsPlaying(false);
        if (analysis.botActive || analysis.retryActive) return;
        if (analysis.activeVariationMove) {
          analysis.stepVariation(analysis.variationMoves.length - 1);
        } else {
          selectPly(game.moves.length);
        }
      } else if (e.key.toLowerCase() === 'f') {
        setOrientation((o) => (o === 'w' ? 'b' : 'w'));
      } else if (e.key.toLowerCase() === 'z') {
        handleToggleFocus();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (!analysis.retryActive && !analysis.botActive && !analysis.activeVariationMove) {
          setIsPlaying((p) => (currentPly >= game.moves.length ? false : !p));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    importer.importOpen,
    settingsOpen,
    view,
    analysis,
    currentPly,
    game.moves.length,
    selectPly,
    handleToggleFocus,
  ]);

  const varEval = analysis.activeVariationMove?.eval;
  const retryPrevMove =
    analysis.retryActive && analysis.retryTargetMove && analysis.retryTargetMove.ply >= 2
      ? analysis.analyzedMoves[analysis.retryTargetMove.ply - 2]
      : null;
  const currentWhiteWin = analysis.botActive
    ? 50
    : analysis.retryActive && analysis.retryTargetMove
      ? analysis.retryTargetMove.side === 'w'
        ? analysis.retryTargetMove.winBefore
        : 100 - analysis.retryTargetMove.winBefore
      : varEval
        ? varEval.winChanceWhite
        : analysis.activeMove
          ? analysis.activeMove.whiteWinAfter
          : analysis.startEval?.winChanceWhite ?? 50;
  const currentCp = analysis.botActive
    ? null
    : analysis.retryActive && analysis.retryTargetMove
      ? retryPrevMove
        ? retryPrevMove.cpWhiteAfter
        : analysis.startEval?.scoreCpWhite ?? null
      : varEval
        ? varEval.scoreCpWhite
        : analysis.activeMove
          ? analysis.activeMove.cpWhiteAfter
          : analysis.startEval?.scoreCpWhite ?? null;
  const currentMate = analysis.botActive
    ? null
    : analysis.retryActive && analysis.retryTargetMove
      ? retryPrevMove
        ? retryPrevMove.mateWhiteAfter
        : analysis.startEval?.scoreMateWhite ?? null
      : varEval
        ? varEval.scoreMateWhite
        : analysis.activeMove
          ? analysis.activeMove.mateWhiteAfter
          : analysis.startEval?.scoreMateWhite ?? null;

  const nextKeyPly = useMemo(() => {
    if (!analysis.report) return null;
    return (
      analysis.report.turningPoints.find(
        (p) => p > currentPly && (!reviewSide || analysis.analyzedMoves[p - 1]?.side === reviewSide)
      ) ?? null
    );
  }, [analysis.report, analysis.analyzedMoves, currentPly, reviewSide]);

  const handleJumpNextKey = useCallback(() => {
    if (nextKeyPly !== null) {
      selectPly(nextKeyPly);
      setActiveTab('coach');
    }
  }, [nextKeyPly, selectPly]);

  const progressPct =
    analysis.progressTotal > 0
      ? Math.round((analysis.progressDone / analysis.progressTotal) * 100)
      : 0;

  return (
    <div className="app-shell">
      <TopBar
        view={view}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onToggleCareer={() => setView((v) => (v === 'board' ? 'career' : 'board'))}
        onOpenImport={() => importer.openImportModal(Boolean(account))}
        onOpenSettings={() => setSettingsOpen(true)}
        onGoHome={() => {
          setView('board');
          setHasLoadedGame(false);
        }}
      />

      {view === 'reel' && importer.careerReport ? (
        <Suspense
          fallback={
            <div style={{ padding: '48px 24px', textAlign: 'center', color: 'var(--text-2)' }}>
              Loading walkthrough…
            </div>
          }
        >
          <WalkthroughReel
            report={importer.careerReport}
            boardTheme={settings.boardTheme}
            showEvalBar={settings.showEvalBar}
            onExit={() => setView('career')}
            onOpenFullGame={(bundle, ply, userSide) =>
              handleOpenBundleAtPly(bundle, ply, userSide, false)
            }
            onRetryClip={(bundle, ply, userSide) =>
              handleOpenBundleAtPly(bundle, ply, userSide, true)
            }
          />
        </Suspense>
      ) : view === 'career' ? (
        <Suspense
          fallback={
            <div style={{ padding: '48px 24px', textAlign: 'center', color: 'var(--text-2)' }}>
              Loading Player Review…
            </div>
          }
        >
          <PlayerReviewView
            report={importer.careerReport}
          isScanning={importer.careerScanning}
          scanStatus={importer.careerStatus}
          scanGameIndex={importer.careerGameIndex}
          scanGameTotal={importer.careerGameTotal}
          scanGameFraction={importer.careerGameFraction}
          scanError={importer.careerError}
          defaultUsername={account?.username || lastPlayer.username}
          defaultPlatform={account?.platform || lastPlayer.platform}
          hasGeminiKey={Boolean(settings.geminiApiKey.trim())}
          aiSummaryLoading={importer.careerAiLoading}
          aiSummaryError={importer.careerAiError}
          onStartScan={importer.startCareerScan}
          onLoadDemoReview={importer.loadDemoReview}
          onStopScan={importer.stopCareerScan}
          onBackToBoard={() => setView('board')}
          onOpenGameAtPly={(bundle, ply, userSide) =>
            handleOpenBundleAtPly(bundle, ply, userSide, false)
          }
          onPlayFromHere={handlePlayFromHere}
          onRetryProof={(bundle, ply, userSide, retryPlies) =>
            handleOpenBundleAtPly(bundle, ply, userSide, true, retryPlies)
          }
          onStartReel={() => setView('reel')}
          onGenerateAiSummary={importer.generateCareerAiSummary}
        />
        </Suspense>
      ) : !hasLoadedGame ? (
        <EmptyGameState
          account={account}
          defaultPlatform={lastPlayer.platform}
          defaultUsername={lastPlayer.username}
          onConnectAccount={connectAccount}
          onSignOutAccount={signOutAccount}
          onOpenMyGames={() => importer.openImportModal(true)}
          onStartPlayerReview={(acct) => {
            setView('career');
            void importer.startCareerScan({
              platform: acct.platform,
              username: acct.username,
              count: 10,
              mode: 'deep_hybrid',
            });
          }}
          onLoadGame={(parsed) => handleLoadGame(parsed, 'w')}
        />
      ) : (
        <Suspense
          fallback={
            <div style={{ padding: '48px 24px', textAlign: 'center', color: 'var(--text-2)' }}>
              Loading workspace…
            </div>
          }
        >
          <main
            className={[
              'workspace',
              focusMode ? 'focus-mode' : '',
              leftCollapsed ? 'left-collapsed' : '',
              rightCollapsed ? 'right-collapsed' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
          {!focusMode && (
            <aside
              className={`scoresheet-panel ${leftCollapsed ? 'collapsed' : ''}`}
              aria-label={leftCollapsed ? 'Move scoresheet (minimized)' : 'Move scoresheet'}
            >
              {leftCollapsed ? (
                <button
                  type="button"
                  className="panel-rail-btn"
                  onClick={() => setLeftCollapsed(false)}
                  aria-label="Expand Moves panel"
                  title="Show Moves"
                >
                  <PanelLeftOpen size={15} />
                  <span className="panel-rail-label">Moves</span>
                </button>
              ) : (
                <>
                  <div className="scoresheet-header">
                    <span>Moves</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="hint-text" style={{ fontFamily: 'var(--font-mono)' }}>
                        {game.meta.result}
                      </span>
                      <button
                        type="button"
                        className="panel-collapse-btn"
                        onClick={() => setLeftCollapsed(true)}
                        aria-label="Minimize Moves panel"
                        title="Minimize Moves"
                      >
                        <PanelLeftClose size={15} />
                      </button>
                    </div>
                  </div>
                  <div className="scoresheet-body scroller">
                    <MoveList
                      game={game}
                      analyzedMoves={analysis.analyzedMoves}
                      currentPly={currentPly}
                      reviewSide={reviewSide}
                      onSelectPly={(ply) => {
                        analysis.setRetryActive(false);
                        selectPly(ply);
                      }}
                    />
                  </div>
                </>
              )}
            </aside>
          )}

          <section className="board-stage">
            <ChessBoardView
              fen={analysis.boardViewState.fen}
              lastMove={analysis.boardViewState.lastMove}
              orientation={orientation}
              theme={settings.boardTheme}
              showEvalBar={settings.showEvalBar}
              showArrows={settings.showArrows}
              whiteWinPercent={currentWhiteWin}
              evalCp={currentCp}
              evalMate={currentMate}
              arrows={analysis.boardViewState.arrows}
              badgeSquare={analysis.boardViewState.badgeSquare}
              badgeMove={analysis.boardViewState.badgeMove}
              whiteName={game.meta.white}
              whiteElo={game.meta.whiteElo}
              whiteAcc={analysis.report?.white.accuracy}
              blackName={game.meta.black}
              blackElo={game.meta.blackElo}
              blackAcc={analysis.report?.black.accuracy}
              interactiveMode={
                !analysis.isAnalyzing &&
                (analysis.botActive
                  ? !analysis.botThinking && !analysis.botResult
                  : !analysis.retryActive ||
                    analysis.retryStatus === 'prompt' ||
                    analysis.retryStatus === 'wrong')
              }
              onUserMove={
                analysis.botActive
                  ? analysis.handleBotUserMove
                  : analysis.retryActive
                    ? analysis.handleRetryUserMove
                    : analysis.handleExploreMove
              }
              canGoBack={
                analysis.activeVariationMove
                  ? true
                  : !analysis.retryActive && currentPly > 0
              }
              canGoForward={
                analysis.activeVariationMove
                  ? analysis.variationIndex < analysis.variationMoves.length - 1
                  : !analysis.retryActive && currentPly < game.moves.length
              }
              isPlaying={effectivePlaying}
              focusMode={focusMode}
              isFullscreen={isFullscreen}
              onFirst={() =>
                analysis.activeVariationMove ? analysis.stepVariation(0) : selectPly(0)
              }
              onPrev={() =>
                analysis.activeVariationMove
                  ? analysis.stepVariation(analysis.variationIndex - 1)
                  : selectPly(currentPly - 1)
              }
              onTogglePlay={() =>
                setIsPlaying((p) => (currentPly >= game.moves.length ? false : !p))
              }
              onNext={() =>
                analysis.activeVariationMove
                  ? analysis.stepVariation(analysis.variationIndex + 1)
                  : selectPly(currentPly + 1)
              }
              onLast={() =>
                analysis.activeVariationMove
                  ? analysis.stepVariation(analysis.variationMoves.length - 1)
                  : selectPly(game.moves.length)
              }
              onFlip={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              onToggleArrows={toggleArrows}
              onToggleFocus={handleToggleFocus}
              onToggleFullscreen={handleToggleFullscreen}
              onCopyShareLink={() => void handleCopyShareLink()}
            />

            {analysis.analyzedMoves.length > 0 && (() => {
              const wElo = settings.ratingAdjusted ? parseElo(game?.meta.whiteElo) : null;
              const bElo = settings.ratingAdjusted ? parseElo(game?.meta.blackElo) : null;
              const avgRating = wElo !== null && bElo !== null ? (wElo + bElo) / 2 : null;
              const startWinWhite =
                analysis.startEval &&
                (analysis.startEval.scoreCpWhite !== null || analysis.startEval.scoreMateWhite !== null)
                  ? scoreToWhiteWinChance(
                      analysis.startEval.scoreCpWhite,
                      analysis.startEval.scoreMateWhite,
                      avgRating
                    )
                  : analysis.startEval?.winChanceWhite ?? 50;
              return (
                <div className="board-eval-graph-wrap">
                  <EvalGraph
                    analyzedMoves={analysis.analyzedMoves}
                    currentPly={
                      analysis.retryActive && analysis.retryTargetMove
                        ? analysis.retryTargetMove.ply
                        : currentPly
                    }
                    startWinWhite={startWinWhite}
                    avgRating={avgRating}
                    reviewSide={reviewSide}
                    onSelectPly={(ply) => {
                      analysis.setRetryActive(false);
                      selectPly(ply);
                    }}
                  />
                </div>
              );
            })()}

            {focusMode && analysis.activeMove && !analysis.retryActive && (
              <div className="focus-coach-strip">
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span
                    className="move-dot"
                    style={{
                      backgroundColor: CLASS_META[analysis.activeMove.classification].color,
                      color: '#ffffff',
                      fontFamily: 'var(--font-mono)',
                    }}
                  >
                    {CLASS_META[analysis.activeMove.classification].shortLabel}
                  </span>
                  <strong style={{ fontFamily: 'var(--font-mono)' }}>
                    {analysis.activeMove.san}
                  </strong>
                  <span
                    style={{
                      color: 'var(--text-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {analysis.activeMove.headline}
                    {analysis.activeMove.bestMoveSan &&
                    analysis.activeMove.bestMoveSan !== analysis.activeMove.san
                      ? ` · Best: ${analysis.activeMove.bestMoveSan}`
                      : ''}
                  </span>
                </span>
                <span className="eval-pill">
                  {formatEval(
                    analysis.activeMove.cpWhiteAfter,
                    analysis.activeMove.mateWhiteAfter,
                    analysis.activeMove.whiteWinAfter
                  )}
                </span>
              </div>
            )}
          </section>

          {!focusMode && (
            <AnalysisSidebar
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              collapsed={rightCollapsed}
              onToggleCollapse={() => setRightCollapsed((c) => !c)}
              game={game}
              analyzedMoves={analysis.analyzedMoves}
              report={analysis.report}
              activeMove={analysis.activeMove}
              reviewSide={reviewSide}
              mySide={userSideHint ?? orientation}
              onToggleIncludeOpponent={(includeOpp) =>
                setReviewSide(includeOpp ? null : (userSideHint ?? orientation))
              }
              isAnalyzing={analysis.isAnalyzing}
              progressPct={progressPct}
              analysisStatus={analysis.analysisStatus}
              analysisError={analysis.analysisError}
              nextKeyPly={nextKeyPly}
              previewLineKind={analysis.previewLineKind}
              previewStep={analysis.previewStep}
              variationAnchorPly={analysis.variationAnchorPly}
              variationMoves={analysis.variationMoves}
              variationIndex={analysis.variationIndex}
              variationEvaluating={analysis.variationEvaluating}
              onSelectVariationStep={analysis.stepVariation}
              onExitVariation={analysis.clearVariation}
              botActive={analysis.botActive}
              botElo={analysis.botElo}
              botMoves={analysis.botMoves}
              botThinking={analysis.botThinking}
              botResult={analysis.botResult}
              onChangeBotElo={analysis.setBotElo}
              onStartPlayFromHere={analysis.startPlayFromHere}
              onRestartBot={analysis.restartBotPosition}
              onExitBot={analysis.exitBotMode}
              showArrows={settings.showArrows}
              onToggleArrows={toggleArrows}
              retryActive={analysis.retryActive}
              retryIndex={analysis.retryIndex}
              retryTotal={analysis.retryTotal}
              retryStatus={analysis.retryStatus}
              retryWrongSan={analysis.retryWrongSan}
              hasGeminiKey={Boolean(settings.geminiApiKey.trim())}
              aiMoveLoading={analysis.aiMoveLoading}
              aiMoveError={analysis.aiMoveError}
              aiSummaryLoading={analysis.aiSummaryLoading}
              aiSummaryError={analysis.aiSummaryError}
              onSelectPly={(ply) => {
                analysis.setRetryActive(false);
                selectPly(ply);
              }}
              onStartAnalyze={handleStartAnalyze}
              onCancelAnalyze={analysis.cancelAnalyze}
              onJumpNextKey={handleJumpNextKey}
              onPreviewMove={(kind, step) => {
                analysis.setPreviewLineKind(kind);
                analysis.setPreviewStep(step);
              }}
              onExitPreview={analysis.clearPreview}
              onStartRetry={analysis.startRetry}
              onRetryHint={() => analysis.setRetryHintShown(true)}
              onRetryReveal={analysis.revealRetry}
              onRetryNext={analysis.handleRetryNext}
              onRetryExit={() => analysis.setRetryActive(false)}
              onAskAiForMove={analysis.askAiForMove}
              onGenerateAiSummary={analysis.generateAiSummary}
            />
          )}
        </main>
        </Suspense>
      )}

      {importer.importOpen && (
        <Suspense fallback={null}>
          <ImportModal
            key={`imp-${account?.platform ?? 'none'}-${account?.username ?? ''}-${importer.importAutoFetch}-${importer.importOpen}`}
            open={importer.importOpen}
            account={account}
            autoFetchAccount={importer.importAutoFetch}
            onClose={importer.closeImportModal}
            onLoadGame={handleLoadGame}
          />
        </Suspense>
      )}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            settings={settings}
            onChange={setSettings}
          />
        </Suspense>
      )}

      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: 58,
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#16161b',
            color: '#f4f4f6',
            border: '1px solid rgba(129, 182, 76, 0.5)',
            padding: '8px 15px',
            borderRadius: 999,
            fontSize: '0.82rem',
            fontWeight: 600,
            boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
            zIndex: 100,
            pointerEvents: 'none',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
