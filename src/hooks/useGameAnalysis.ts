import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type {
  AnalyzedGameBundle,
  AnalyzedMove,
  AppSettings,
  GameReport,
  LoadedGame,
  PositionAnalysis,
  Side,
} from '../types/chess';
import { findDeepestOpening, matchOpeningAtPly } from '../data/openings';
import { StockfishAnalyzer } from '../lib/stockfishEngine';
import { buildAnalyzedMove, buildGameReport } from '../lib/tactics';
import { generateAiGameSummary, generateAiMoveExplanation } from '../lib/aiCoach';

interface UseGameAnalysisParams {
  game: LoadedGame;
  currentPly: number;
  reviewSide?: Side | null;
  settings: AppSettings;
  setGame: (next: LoadedGame) => void;
  setCurrentPly: (ply: number) => void;
  setOrientation: (side: Side) => void;
  onAnalysisReady: (firstKeyPly: number | null) => void;
  onEnterRetry: () => void;
  showToast: (msg: string) => void;
}

export function useGameAnalysis({
  game,
  currentPly,
  reviewSide = null,
  settings,
  setGame,
  setCurrentPly,
  setOrientation,
  onAnalysisReady,
  onEnterRetry,
  showToast,
}: UseGameAnalysisParams) {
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
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewLineKind(null);
    setPreviewStep(0);
    setAiMoveError(null);
  }, []);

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

  const loadAnalyzedBundle = useCallback(
    (
      bundle: AnalyzedGameBundle,
      ply: number,
      userSide: Side,
      enterRetry = false,
      retryPliesOverride?: number[]
    ) => {
      engineRef.current?.cancel();
      setIsAnalyzing(false);
      setAnalysisError(null);
      setAiMoveError(null);
      setAiSummaryError(null);
      setPreviewLineKind(null);
      setPreviewStep(0);
      setGame(bundle.game);
      setStartEval(bundle.startEval);
      setAnalyzedMoves(bundle.analyzedMoves);
      setReport(bundle.report);
      setOrientation(userSide);

      if (enterRetry) {
        const clampedPlies = (retryPliesOverride && retryPliesOverride.length > 0
          ? retryPliesOverride
          : [ply]
        ).map((p) => Math.max(1, Math.min(bundle.analyzedMoves.length, p)));
        setRetryPlies(clampedPlies);
        setRetryIndex(0);
        setRetryStatus('prompt');
        setRetryWrongSan(null);
        setRetryHintShown(false);
        setRetryActive(true);
        setCurrentPly(clampedPlies[0] - 1);
      } else {
        setRetryActive(false);
        setCurrentPly(Math.max(0, Math.min(bundle.game.moves.length, ply)));
      }
    },
    [setGame, setCurrentPly, setOrientation]
  );

  const startAnalyze = useCallback(async () => {
    if (isAnalyzing) return;
    resetAnalysisState();
    setIsAnalyzing(true);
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

        builtMoves.push(
          buildAnalyzedMove({
            move,
            evalBefore: evals[i],
            evalAfter: evals[i + 1],
            isBook,
            openingInfo,
          })
        );
      }

      const builtReport = buildGameReport(game, builtMoves);
      setStartEval(evals[0]);
      setAnalyzedMoves(builtMoves);
      setReport(builtReport);
      onAnalysisReady(builtMoves.length > 0 ? builtReport.turningPoints[0] ?? 1 : null);
      showToast('Game Review complete.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Analysis failed.';
      if (msg !== 'Analysis cancelled') {
        setAnalysisError(msg);
      }
    } finally {
      setIsAnalyzing(false);
    }
  }, [game, isAnalyzing, resetAnalysisState, settings.depth, onAnalysisReady, showToast]);

  const cancelAnalyze = useCallback(() => {
    engineRef.current?.cancel();
    setIsAnalyzing(false);
    showToast('Analysis stopped.');
  }, [showToast]);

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
    const isOpponentMove = Boolean(activeMove && reviewSide && activeMove.side !== reviewSide);
    return {
      fen: game.fens[currentPly] ?? game.startFen,
      lastMove: mv ? ([mv.from, mv.to] as [string, string]) : null,
      arrows: activeMove && !isOpponentMove ? activeMove.arrows : [],
      badgeSquare: activeMove && !isOpponentMove ? activeMove.to : null,
      badgeMove: activeMove && !isOpponentMove ? activeMove : null,
    };
  }, [
    retryActive,
    retryTargetMove,
    retryStatus,
    retryHintShown,
    previewLineKind,
    previewStep,
    activeMove,
    reviewSide,
    currentPly,
    game,
  ]);

  const startRetry = useCallback(() => {
    const mistakes = analyzedMoves
      .filter(
        (m) =>
          (!reviewSide || m.side === reviewSide) &&
          (m.classification === 'blunder' || m.classification === 'mistake')
      )
      .map((m) => m.ply);
    if (mistakes.length === 0) {
      showToast('No mistakes or blunders to retry in this game.');
      return;
    }
    onEnterRetry();
    setPreviewLineKind(null);
    setRetryPlies(mistakes);
    setRetryIndex(0);
    setRetryStatus('prompt');
    setRetryWrongSan(null);
    setRetryHintShown(false);
    setRetryActive(true);
    const firstTarget = analyzedMoves[mistakes[0] - 1];
    if (firstTarget) setOrientation(firstTarget.side);
  }, [analyzedMoves, reviewSide, onEnterRetry, setOrientation, showToast]);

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
      showToast('Retry drill finished.');
    }
  }, [retryIndex, retryPlies, analyzedMoves, setOrientation, showToast]);

  const askAiForMove = useCallback(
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

  const generateAiSummary = useCallback(async () => {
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

  return {
    isAnalyzing,
    progressDone,
    progressTotal,
    analysisError,
    startEval,
    analyzedMoves,
    report,
    previewLineKind,
    previewStep,
    setPreviewLineKind,
    setPreviewStep,
    clearPreview,
    retryActive,
    setRetryActive,
    retryTargetMove,
    retryIndex,
    retryTotal: retryPlies.length,
    retryStatus,
    retryWrongSan,
    setRetryHintShown,
    revealRetry: () => setRetryStatus('revealed'),
    activeMove,
    boardViewState,
    aiMoveLoading,
    aiMoveError,
    aiSummaryLoading,
    aiSummaryError,
    resetAnalysisState,
    loadAnalyzedBundle,
    startAnalyze,
    cancelAnalyze,
    startRetry,
    handleRetryUserMove,
    handleRetryNext,
    askAiForMove,
    generateAiSummary,
  };
}
