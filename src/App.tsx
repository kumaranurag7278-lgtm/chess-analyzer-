import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import {
  BarChart3,
  Crown,
  Eye,
  EyeOff,
  FolderOpen,
  ListOrdered,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Settings,
  Sparkles,
  Square as StopIcon,
} from 'lucide-react';
import type {
  AnalyzedMove,
  AppSettings,
  GameReport,
  LoadedGame,
  PositionAnalysis,
  Side,
} from './types/chess';
import { SAMPLE_GAMES } from './data/sampleGames';
import { findDeepestOpening, matchOpeningAtPly } from './data/openings';
import { parsePgnToGame } from './lib/importers';
import { CLASS_META, formatEval } from './lib/evalMath';
import { StockfishAnalyzer } from './lib/stockfishEngine';
import { buildAnalyzedMove, buildGameReport } from './lib/tactics';
import { generateAiGameSummary, generateAiMoveExplanation } from './lib/aiCoach';
import { ChessBoardView } from './components/ChessBoardView';
import { EvalGraph } from './components/EvalGraph';
import { CoachPanel } from './components/CoachPanel';
import { MoveList } from './components/MoveList';
import { ReportPanel } from './components/ReportPanel';
import { ImportModal } from './components/ImportModal';
import { SettingsModal } from './components/SettingsModal';

const SETTINGS_KEY = 'chesslens.settings.v2';

const DEFAULT_SETTINGS: AppSettings = {
  depth: 13,
  boardTheme: 'green',
  showArrows: true,
  showEvalBar: true,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
};

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

type PanelTab = 'coach' | 'moves' | 'report';

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [game, setGame] = useState<LoadedGame>(() => parsePgnToGame(SAMPLE_GAMES[1].pgn, 'sample'));
  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<Side>('w');
  const [activeTab, setActiveTab] = useState<PanelTab>('coach');
  const [isPlaying, setIsPlaying] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Analysis state
  const engineRef = useRef<StockfishAnalyzer | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [startEval, setStartEval] = useState<PositionAnalysis | null>(null);
  const [analyzedMoves, setAnalyzedMoves] = useState<AnalyzedMove[]>([]);
  const [report, setReport] = useState<GameReport | null>(null);

  // Follow-up / Refutation line preview
  const [previewLineKind, setPreviewLineKind] = useState<'refutation' | 'best' | null>(null);
  const [previewStep, setPreviewStep] = useState(0);

  // Retry Mistakes state
  const [retryActive, setRetryActive] = useState(false);
  const [retryPlies, setRetryPlies] = useState<number[]>([]);
  const [retryIndex, setRetryIndex] = useState(0);
  const [retryStatus, setRetryStatus] = useState<'prompt' | 'wrong' | 'correct' | 'revealed'>('prompt');
  const [retryWrongSan, setRetryWrongSan] = useState<string | null>(null);
  const [retryHintShown, setRetryHintShown] = useState(false);

  // Optional AI Coach state
  const [aiMoveLoading, setAiMoveLoading] = useState(false);
  const [aiMoveError, setAiMoveError] = useState<string | null>(null);
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiSummaryError, setAiSummaryError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage errors
    }
  }, [settings]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2200);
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

  const resetAnalysisState = useCallback(() => {
    engineRef.current?.cancel();
    setIsAnalyzing(false);
    setProgressDone(0);
    setProgressTotal(0);
    setAnalysisError(null);
    setStartEval(null);
    setAnalyzedMoves([]);
    setReport(null);
    setPreviewLineKind(null);
    setPreviewStep(0);
    setRetryActive(false);
    setRetryPlies([]);
    setRetryIndex(0);
    setRetryStatus('prompt');
    setRetryWrongSan(null);
    setRetryHintShown(false);
    setAiMoveError(null);
    setAiSummaryError(null);
  }, []);

  const handleLoadGame = useCallback(
    (nextGame: LoadedGame, initialOrientation: Side = 'w') => {
      resetAnalysisState();
      setIsPlaying(false);
      setGame(nextGame);
      setCurrentPly(0);
      setOrientation(initialOrientation);
      setActiveTab('coach');
      showToast('Game loaded — click "Analyze" to review!');
    },
    [resetAnalysisState, showToast]
  );

  const handleStartAnalyze = useCallback(async () => {
    if (isAnalyzing) return;
    resetAnalysisState();
    setIsPlaying(false);
    setIsAnalyzing(true);
    setFocusMode(false);
    setProgressDone(0);
    setProgressTotal(game.fens.length);

    if (!engineRef.current) {
      engineRef.current = new StockfishAnalyzer();
    }

    try {
      const evals = await engineRef.current.analyzeGame(game, settings.depth, (done, total) => {
        setProgressDone(done);
        setProgressTotal(total);
      });

      const allSans = game.moves.map((m) => m.san);
      const deepestOpening = findDeepestOpening(allSans);
      const builtMoves: AnalyzedMove[] = [];

      for (let i = 0; i < game.moves.length; i++) {
        const move = game.moves[i];
        const sansUpTo = allSans.slice(0, i + 1);
        const bookHit = matchOpeningAtPly(sansUpTo);
        const isBook = bookHit !== null && i < 12;
        const openingInfo = bookHit
          ? { eco: bookHit.eco, name: bookHit.name }
          : deepestOpening && i + 1 <= deepestOpening.lastBookPly
          ? { eco: deepestOpening.eco, name: deepestOpening.name }
          : null;

        const analyzed = buildAnalyzedMove({
          move,
          evalBefore: evals[i],
          evalAfter: evals[i + 1],
          isBook,
          openingInfo,
        });
        builtMoves.push(analyzed);
      }

      const builtReport = buildGameReport(game, builtMoves);
      setStartEval(evals[0]);
      setAnalyzedMoves(builtMoves);
      setReport(builtReport);
      setActiveTab('coach');
      if (builtMoves.length > 0 && currentPly === 0) {
        const firstKey = builtReport.turningPoints[0];
        setCurrentPly(firstKey ?? 1);
      }
      showToast('Game Review complete!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Analysis failed.';
      if (msg !== 'Analysis cancelled') {
        setAnalysisError(msg);
      }
    } finally {
      setIsAnalyzing(false);
    }
  }, [game, isAnalyzing, resetAnalysisState, settings.depth, currentPly, showToast]);

  const handleCancelAnalyze = useCallback(() => {
    engineRef.current?.cancel();
    setIsAnalyzing(false);
    showToast('Analysis stopped.');
  }, [showToast]);

  const selectPly = useCallback(
    (ply: number) => {
      setPreviewLineKind(null);
      setPreviewStep(0);
      setAiMoveError(null);
      setCurrentPly(Math.max(0, Math.min(game.moves.length, ply)));
    },
    [game.moves.length]
  );

  // Auto-playback timer
  useEffect(() => {
    if (!isPlaying) return;
    if (currentPly >= game.moves.length) {
      setIsPlaying(false);
      return;
    }
    const id = window.setTimeout(() => {
      setCurrentPly((p) => {
        if (p + 1 >= game.moves.length) setIsPlaying(false);
        return Math.min(game.moves.length, p + 1);
      });
    }, 950);
    return () => window.clearTimeout(id);
  }, [isPlaying, currentPly, game.moves.length]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (importOpen || settingsOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        if (!retryActive) selectPly(currentPly - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        if (!retryActive) selectPly(currentPly + 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        if (!retryActive) selectPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsPlaying(false);
        if (!retryActive) selectPly(game.moves.length);
      } else if (e.key.toLowerCase() === 'f') {
        setOrientation((o) => (o === 'w' ? 'b' : 'w'));
      } else if (e.key.toLowerCase() === 'z') {
        handleToggleFocus();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (!retryActive) setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [importOpen, settingsOpen, retryActive, currentPly, game.moves.length, selectPly, handleToggleFocus]);

  const retryTargetMove = retryActive ? analyzedMoves[retryPlies[retryIndex] - 1] ?? null : null;
  const activeMove = retryActive
    ? retryTargetMove
    : currentPly > 0
    ? analyzedMoves[currentPly - 1] ?? null
    : null;

  const boardViewState = useMemo(() => {
    if (retryActive && retryTargetMove) {
      const arrows: AnalyzedMove['arrows'] = [];
      if (retryStatus === 'correct' || retryStatus === 'revealed') {
        if (retryTargetMove.bestMoveUci) {
          arrows.push({
            orig: retryTargetMove.bestMoveUci.slice(0, 2),
            dest: retryTargetMove.bestMoveUci.slice(2, 4),
            brush: 'green',
          });
        }
      } else if (retryHintShown && retryTargetMove.bestMoveUci) {
        arrows.push({
          orig: retryTargetMove.bestMoveUci.slice(0, 2),
          dest: retryTargetMove.bestMoveUci.slice(2, 4),
          brush: 'yellow',
        });
      }
      const prevMove = retryTargetMove.ply >= 2 ? game.moves[retryTargetMove.ply - 2] : null;
      return {
        fen:
          retryStatus === 'correct' || retryStatus === 'revealed'
            ? (() => {
                const sim = new Chess(retryTargetMove.fenBefore);
                const u = retryTargetMove.bestMoveUci;
                if (u) {
                  sim.move({
                    from: u.slice(0, 2) as Square,
                    to: u.slice(2, 4) as Square,
                    promotion: (u[4] as PieceSymbol) || undefined,
                  });
                }
                return sim.fen();
              })()
            : retryTargetMove.fenBefore,
        lastMove:
          retryStatus === 'correct' || retryStatus === 'revealed'
            ? retryTargetMove.bestMoveUci
              ? ([
                  retryTargetMove.bestMoveUci.slice(0, 2),
                  retryTargetMove.bestMoveUci.slice(2, 4),
                ] as [string, string])
              : null
            : prevMove
            ? ([prevMove.from, prevMove.to] as [string, string])
            : null,
        arrows,
        badgeSquare: null,
        badgeMove: null,
      };
    }

    if (previewLineKind && activeMove) {
      const baseFen = previewLineKind === 'best' ? activeMove.fenBefore : activeMove.fenAfter;
      const lineUci =
        previewLineKind === 'best' ? activeMove.bestLineUci : activeMove.refutationLineUci;
      const sim = new Chess(baseFen);
      let lastM: [string, string] | null = null;
      const limit = Math.min(previewStep + 1, lineUci.length);
      for (let i = 0; i < limit; i++) {
        const u = lineUci[i];
        try {
          const r = sim.move({
            from: u.slice(0, 2) as Square,
            to: u.slice(2, 4) as Square,
            promotion: (u[4] as PieceSymbol) || undefined,
          });
          if (!r) break;
          lastM = [r.from, r.to];
        } catch {
          break;
        }
      }
      return {
        fen: sim.fen(),
        lastMove: lastM,
        arrows: lastM
          ? [
              {
                orig: lastM[0],
                dest: lastM[1],
                brush:
                  previewLineKind === 'best'
                    ? ('green' as const)
                    : activeMove.classification === 'blunder'
                    ? ('deepRed' as const)
                    : ('lightRed' as const),
              },
            ]
          : [],
        badgeSquare: null,
        badgeMove: null,
      };
    }

    const mv = currentPly > 0 ? game.moves[currentPly - 1] : null;
    return {
      fen: game.fens[currentPly] ?? game.startFen,
      lastMove: mv ? ([mv.from, mv.to] as [string, string]) : null,
      arrows: activeMove ? activeMove.arrows : [],
      badgeSquare: activeMove ? activeMove.to : null,
      badgeMove: activeMove,
    };
  }, [
    retryActive,
    retryTargetMove,
    retryStatus,
    retryHintShown,
    previewLineKind,
    previewStep,
    activeMove,
    currentPly,
    game,
  ]);

  const currentWhiteWin = activeMove
    ? activeMove.whiteWinAfter
    : startEval?.winChanceWhite ?? 50;
  const currentCp = activeMove ? activeMove.cpWhiteAfter : startEval?.scoreCpWhite ?? null;
  const currentMate = activeMove ? activeMove.mateWhiteAfter : startEval?.scoreMateWhite ?? null;

  const nextKeyPly = useMemo(() => {
    if (!report) return null;
    return report.turningPoints.find((p) => p > currentPly) ?? null;
  }, [report, currentPly]);

  const handleJumpNextKey = useCallback(() => {
    if (nextKeyPly !== null) {
      selectPly(nextKeyPly);
      setActiveTab('coach');
    }
  }, [nextKeyPly, selectPly]);

  const handleStartRetry = useCallback(() => {
    const mistakes = analyzedMoves
      .filter((m) => m.classification === 'blunder' || m.classification === 'mistake')
      .map((m) => m.ply);
    if (mistakes.length === 0) {
      showToast('No mistakes or blunders to retry in this game!');
      return;
    }
    setIsPlaying(false);
    setFocusMode(false);
    setPreviewLineKind(null);
    setRetryPlies(mistakes);
    setRetryIndex(0);
    setRetryStatus('prompt');
    setRetryWrongSan(null);
    setRetryHintShown(false);
    setRetryActive(true);
    setActiveTab('coach');
    const firstTarget = analyzedMoves[mistakes[0] - 1];
    if (firstTarget) setOrientation(firstTarget.side);
  }, [analyzedMoves, showToast]);

  const handleRetryUserMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!retryTargetMove || retryStatus === 'correct' || retryStatus === 'revealed') return;
      const sim = new Chess(retryTargetMove.fenBefore);
      try {
        const res = sim.move({
          from: from as Square,
          to: to as Square,
          promotion: (promotion as PieceSymbol) || undefined,
        });
        if (!res) return;
        const uci = `${res.from}${res.to}${res.promotion ?? ''}`;
        if (uci === retryTargetMove.bestMoveUci) {
          setRetryStatus('correct');
          setRetryWrongSan(null);
        } else {
          setRetryStatus('wrong');
          setRetryWrongSan(res.san);
        }
      } catch {
        // invalid move ignored
      }
    },
    [retryTargetMove, retryStatus]
  );

  const handleRetryNext = useCallback(() => {
    if (retryIndex + 1 < retryPlies.length) {
      const nextIdx = retryIndex + 1;
      setRetryIndex(nextIdx);
      setRetryStatus('prompt');
      setRetryWrongSan(null);
      setRetryHintShown(false);
      const nextTarget = analyzedMoves[retryPlies[nextIdx] - 1];
      if (nextTarget) setOrientation(nextTarget.side);
    } else {
      setRetryActive(false);
      showToast('Retry drill finished — great practice!');
    }
  }, [retryIndex, retryPlies, analyzedMoves, showToast]);

  const handleAskAiMove = useCallback(
    async (mv: AnalyzedMove) => {
      if (!settings.geminiApiKey) return;
      setAiMoveLoading(true);
      setAiMoveError(null);
      try {
        const text = await generateAiMoveExplanation(
          settings.geminiApiKey,
          settings.geminiModel,
          mv,
          game.meta
        );
        setAnalyzedMoves((prev) =>
          prev.map((m) => (m.ply === mv.ply ? { ...m, aiExplanation: text } : m))
        );
      } catch (err) {
        setAiMoveError(err instanceof Error ? err.message : 'AI explanation failed.');
      } finally {
        setAiMoveLoading(false);
      }
    },
    [settings.geminiApiKey, settings.geminiModel, game.meta]
  );

  const handleGenerateAiSummary = useCallback(async () => {
    if (!settings.geminiApiKey || !report) return;
    setAiSummaryLoading(true);
    setAiSummaryError(null);
    try {
      const text = await generateAiGameSummary(
        settings.geminiApiKey,
        settings.geminiModel,
        game.meta,
        report,
        analyzedMoves
      );
      setReport((prev) => (prev ? { ...prev, aiSummary: text } : prev));
    } catch (err) {
      setAiSummaryError(err instanceof Error ? err.message : 'AI summary failed.');
    } finally {
      setAiSummaryLoading(false);
    }
  }, [settings.geminiApiKey, settings.geminiModel, game.meta, report, analyzedMoves]);

  const handleCopyPgn = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(game.pgn);
      showToast('PGN copied to clipboard!');
    } catch {
      showToast('Could not copy PGN.');
    }
  }, [game.pgn, showToast]);

  const progressPct = progressTotal > 0 ? Math.round((progressDone / progressTotal) * 100) : 0;

  return (
    <div className="app-shell">
      {/* Slim Chess.com-style Top Header */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Crown size={16} strokeWidth={2.5} />
          </div>
          <span>ChessLens</span>
          <span className="brand-sub">Free</span>
        </div>

        <div className="topbar-center">
          <div className="game-title">
            <span>{game.meta.white}</span>
            <span style={{ color: 'var(--text-muted)' }}>vs</span>
            <span>{game.meta.black}</span>
            <span className="eval-pill" style={{ fontSize: '0.7rem' }}>
              {game.meta.result}
            </span>
          </div>
          <span className="game-subtitle">
            {report?.opening
              ? `${report.opening.eco} · ${report.opening.name}`
              : `${game.moves.length} half-moves`}
          </span>
        </div>

        <div className="topbar-actions">
          <button type="button" className="btn" onClick={() => setImportOpen(true)}>
            <FolderOpen size={14} />
            <span className="btn-label-hide-md">Import</span>
          </button>

          {!isAnalyzing ? (
            <button type="button" className="btn btn-primary" onClick={handleStartAnalyze}>
              <Sparkles size={14} />
              <span>{analyzedMoves.length > 0 ? 'Re-Analyze' : 'Analyze'}</span>
            </button>
          ) : (
            <button type="button" className="btn btn-danger" onClick={handleCancelAnalyze}>
              <StopIcon size={12} fill="currentColor" />
              Stop ({progressPct}%)
            </button>
          )}

          <button
            type="button"
            className={`btn btn-icon ${focusMode ? 'btn-active' : ''}`}
            onClick={handleToggleFocus}
            title={focusMode ? 'Exit Focus Mode (Z)' : 'Focus Mode (Z)'}
            aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
          >
            {focusMode ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>

          <button
            type="button"
            className={`btn btn-icon ${isFullscreen ? 'btn-active' : ''}`}
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>

          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
            title="Settings"
          >
            <Settings size={15} />
          </button>
        </div>
      </header>

      {/* Main Full-Viewport Workspace */}
      <main className={`workspace ${focusMode ? 'focus-mode' : ''}`}>
        {/* Left: Dominant Large Board */}
        <section className="board-stage">
          <ChessBoardView
            fen={boardViewState.fen}
            lastMove={boardViewState.lastMove}
            orientation={orientation}
            theme={settings.boardTheme}
            showEvalBar={settings.showEvalBar}
            showArrows={settings.showArrows}
            whiteWinPercent={currentWhiteWin}
            evalCp={currentCp}
            evalMate={currentMate}
            arrows={boardViewState.arrows}
            badgeSquare={boardViewState.badgeSquare}
            badgeMove={boardViewState.badgeMove}
            whiteName={game.meta.white}
            whiteElo={game.meta.whiteElo}
            whiteAcc={report?.white.accuracy}
            blackName={game.meta.black}
            blackElo={game.meta.blackElo}
            blackAcc={report?.black.accuracy}
            interactiveMode={
              retryActive && (retryStatus === 'prompt' || retryStatus === 'wrong')
            }
            onUserMove={handleRetryUserMove}
            canGoBack={!retryActive && currentPly > 0}
            canGoForward={!retryActive && currentPly < game.moves.length}
            isPlaying={isPlaying}
            focusMode={focusMode}
            isFullscreen={isFullscreen}
            onFirst={() => selectPly(0)}
            onPrev={() => selectPly(currentPly - 1)}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onNext={() => selectPly(currentPly + 1)}
            onLast={() => selectPly(game.moves.length)}
            onFlip={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
            onToggleArrows={() => setSettings((s) => ({ ...s, showArrows: !s.showArrows }))}
            onToggleFocus={handleToggleFocus}
            onToggleFullscreen={handleToggleFullscreen}
            onCopyPgn={handleCopyPgn}
          />

          {/* In Focus Mode, show a clean one-line verdict pill under the board */}
          {focusMode && activeMove && (
            <div className="focus-coach-strip">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  className="move-dot"
                  style={{
                    backgroundColor: CLASS_META[activeMove.classification].color,
                    color: '#ffffff',
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {CLASS_META[activeMove.classification].shortLabel}
                </span>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{activeMove.san}</strong>
                <span
                  style={{
                    color: 'var(--text-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {activeMove.headline}
                  {activeMove.bestMoveSan && activeMove.bestMoveSan !== activeMove.san
                    ? ` · Best: ${activeMove.bestMoveSan}`
                    : ''}
                </span>
              </span>
              <span className="eval-pill">
                {formatEval(activeMove.cpWhiteAfter, activeMove.mateWhiteAfter, activeMove.whiteWinAfter)}
              </span>
            </div>
          )}
        </section>

        {/* Right: Docked Chess.com Game Review Panel (hidden in Focus Mode) */}
        {!focusMode && (
          <aside className="side-panel">
            <div className="panel-tabs" role="tablist" aria-label="Analysis views">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'coach'}
                className={`panel-tab ${activeTab === 'coach' ? 'active' : ''}`}
                onClick={() => setActiveTab('coach')}
              >
                <MessageSquareText size={14} />
                Review
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'moves'}
                className={`panel-tab ${activeTab === 'moves' ? 'active' : ''}`}
                onClick={() => setActiveTab('moves')}
              >
                <ListOrdered size={14} />
                Moves
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'report'}
                className={`panel-tab ${activeTab === 'report' ? 'active' : ''}`}
                onClick={() => setActiveTab('report')}
              >
                <BarChart3 size={14} />
                Report
              </button>
            </div>

            {analyzedMoves.length > 0 && (
              <div className="panel-graph-slot">
                <EvalGraph
                  analyzedMoves={analyzedMoves}
                  currentPly={retryActive && retryTargetMove ? retryTargetMove.ply : currentPly}
                  startWinWhite={startEval?.winChanceWhite ?? 50}
                  onSelectPly={(ply) => {
                    setRetryActive(false);
                    selectPly(ply);
                  }}
                />
              </div>
            )}

            <div className="panel-body scroller">
              {isAnalyzing && (
                <div className="progress-card" role="status" aria-live="polite">
                  <div className="progress-row">
                    <span>Stockfish 19 (Depth {settings.depth})…</span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>
                      {progressDone}/{progressTotal} ({progressPct}%)
                    </span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                  </div>
                  <span className="hint-text">
                    Grading moves with MultiPV = 2 to find best moves &amp; tactics.
                  </span>
                </div>
              )}

              {analysisError && <div className="error-banner">{analysisError}</div>}

              {activeTab === 'coach' && (
                <CoachPanel
                  move={activeMove}
                  hasAnalysis={analyzedMoves.length > 0}
                  isAnalyzing={isAnalyzing}
                  onStartAnalyze={handleStartAnalyze}
                  onJumpNextKeyMoment={handleJumpNextKey}
                  hasNextKeyMoment={nextKeyPly !== null}
                  previewLineKind={previewLineKind}
                  previewStep={previewStep}
                  onPreviewMove={(kind, step) => {
                    setPreviewLineKind(kind);
                    setPreviewStep(step);
                  }}
                  onExitPreview={() => {
                    setPreviewLineKind(null);
                    setPreviewStep(0);
                  }}
                  retryActive={retryActive}
                  retryIndex={retryIndex}
                  retryTotal={retryPlies.length}
                  retryStatus={retryStatus}
                  retryWrongSan={retryWrongSan}
                  onStartRetry={handleStartRetry}
                  onRetryHint={() => setRetryHintShown(true)}
                  onRetryReveal={() => setRetryStatus('revealed')}
                  onRetryNext={handleRetryNext}
                  onRetryExit={() => setRetryActive(false)}
                  hasGeminiKey={Boolean(settings.geminiApiKey.trim())}
                  aiLoading={aiMoveLoading}
                  aiError={aiMoveError}
                  onAskAiForMove={handleAskAiMove}
                />
              )}

              {activeTab === 'moves' && (
                <MoveList
                  game={game}
                  analyzedMoves={analyzedMoves}
                  currentPly={currentPly}
                  onSelectPly={(ply) => {
                    setRetryActive(false);
                    selectPly(ply);
                  }}
                />
              )}

              {activeTab === 'report' && (
                <ReportPanel
                  meta={game.meta}
                  report={report}
                  analyzedMoves={analyzedMoves}
                  onJumpToPly={(ply) => {
                    setRetryActive(false);
                    selectPly(ply);
                    setActiveTab('coach');
                  }}
                  onStartRetry={handleStartRetry}
                  hasGeminiKey={Boolean(settings.geminiApiKey.trim())}
                  aiSummaryLoading={aiSummaryLoading}
                  aiSummaryError={aiSummaryError}
                  onGenerateAiSummary={handleGenerateAiSummary}
                />
              )}
            </div>
          </aside>
        )}
      </main>

      {/* Modals */}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onLoadGame={handleLoadGame}
      />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={setSettings}
      />

      {/* Lightweight Toast */}
      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#1e1c19',
            color: '#ffffff',
            border: '1px solid rgba(129, 182, 76, 0.55)',
            padding: '8px 15px',
            borderRadius: 999,
            fontSize: '0.82rem',
            fontWeight: 700,
            boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
            zIndex: 100,
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
