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
import {
  getCachedGameEvals,
  getGameFensKey,
  saveCachedGameEvals,
} from '../lib/analysisCache';
import { parseElo } from '../lib/evalMath';
import { buildAnalyzedMove, buildGameReport } from '../lib/tactics';
import { generateAiGameSummary, generateAiMoveExplanation } from '../lib/aiCoach';
import { playChessSound, soundKindForSan } from '../lib/soundEffects';

const STANDARD_START_PREFIX = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR ';

function assembleGameAnalysis(
  game: LoadedGame,
  evals: Array<PositionAnalysis | undefined>,
  ratingAdjusted: boolean
): {
  startEval: PositionAnalysis | null;
  analyzedMoves: AnalyzedMove[];
  report: GameReport | null;
} {
  const startEval = evals[0] ?? null;
  const allSans = game.moves.map((m) => m.san);
  const deepestOpening = findDeepestOpening(allSans, game.fens);
  const whiteRating = ratingAdjusted ? parseElo(game.meta.whiteElo) : null;
  const blackRating = ratingAdjusted ? parseElo(game.meta.blackElo) : null;
  const builtMoves: AnalyzedMove[] = [];

  for (let i = 0; i < game.moves.length; i++) {
    const evalBefore = evals[i];
    const evalAfter = evals[i + 1];
    if (!evalBefore || !evalAfter) break;

    const move = game.moves[i];
    const sansUpTo = allSans.slice(0, i + 1);
    const bookHit = matchOpeningAtPly(sansUpTo, move.fenAfter);
    const isBook = bookHit !== null && i < 12;
    const openingInfo = bookHit
      ? { eco: bookHit.eco, name: bookHit.name }
      : deepestOpening && i + 1 <= deepestOpening.lastBookPly
      ? { eco: deepestOpening.eco, name: deepestOpening.name }
      : null;

    builtMoves.push(
      buildAnalyzedMove({
        move,
        evalBefore,
        evalAfter,
        isBook,
        openingInfo,
        moverRating: move.side === 'w' ? whiteRating : blackRating,
        prevOpponentWinLoss: i > 0 ? builtMoves[i - 1].winLoss : null,
      })
    );
  }

  return {
    startEval,
    analyzedMoves: builtMoves,
    report: builtMoves.length > 0 ? buildGameReport(game, builtMoves) : null,
  };
}

export interface VariationMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  side: Side;
  eval: PositionAnalysis | null;
}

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
  const rawEvalsRef = useRef<{ fensKey: string; depth: number; evals: PositionAnalysis[] } | null>(null);
  const prevRatingAdjustedRef = useRef(settings.ratingAdjusted);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [analysisStatus, setAnalysisStatus] = useState('');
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

  // Interactive "What-If" Variation Explorer state
  const [variationAnchorPly, setVariationAnchorPly] = useState<number | null>(null);
  const [variationMoves, setVariationMoves] = useState<VariationMove[]>([]);
  const [variationIndex, setVariationIndex] = useState(-1);
  const [variationEvaluating, setVariationEvaluating] = useState(false);
  const variationSeqRef = useRef(0);

  // Play From Position vs Calibrated Bot state
  const [botActive, setBotActive] = useState(false);
  const [botStartFen, setBotStartFen] = useState('');
  const [botFen, setBotFen] = useState('');
  const [botUserSide, setBotUserSide] = useState<Side>('w');
  const [botElo, setBotElo] = useState(1200);
  const [botLastMove, setBotLastMove] = useState<[string, string] | null>(null);
  const [botMoves, setBotMoves] = useState<string[]>([]);
  const [botThinking, setBotThinking] = useState(false);
  const [botResult, setBotResult] = useState<string | null>(null);
  const botSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  const clearVariation = useCallback(() => {
    variationSeqRef.current++;
    setVariationAnchorPly(null);
    setVariationMoves([]);
    setVariationIndex(-1);
    setVariationEvaluating(false);
  }, []);

  const exitBotMode = useCallback(() => {
    botSeqRef.current++;
    setBotActive(false);
    setBotThinking(false);
    setBotResult(null);
    setBotMoves([]);
    setBotLastMove(null);
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewLineKind(null);
    setPreviewStep(0);
    setAiMoveError(null);
  }, []);

  const resetAnalysisState = useCallback(() => {
    engineRef.current?.cancel();
    rawEvalsRef.current = null;
    setIsAnalyzing(false);
    setProgressDone(0);
    setProgressTotal(0);
    setAnalysisStatus('');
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
    clearVariation();
    exitBotMode();
  }, [clearVariation, exitBotMode]);

  const applyRawEvals = useCallback(
    (targetGame: LoadedGame, depth: number, evals: PositionAnalysis[], ratingAdjusted: boolean) => {
      rawEvalsRef.current = { fensKey: getGameFensKey(targetGame), depth, evals };
      const assembled = assembleGameAnalysis(targetGame, evals, ratingAdjusted);
      setStartEval(assembled.startEval);
      setAnalyzedMoves(assembled.analyzedMoves);
      setReport(assembled.report);
      return assembled;
    },
    []
  );

  const tryRestoreCachedAnalysis = useCallback(
    (targetGame: LoadedGame, depth: number): boolean => {
      const cached = getCachedGameEvals(targetGame, depth);
      if (!cached) return false;
      applyRawEvals(targetGame, depth, cached, settings.ratingAdjusted);
      return true;
    },
    [applyRawEvals, settings.ratingAdjusted]
  );

  useEffect(() => {
    if (prevRatingAdjustedRef.current === settings.ratingAdjusted) return;
    prevRatingAdjustedRef.current = settings.ratingAdjusted;
    const raw = rawEvalsRef.current;
    if (!raw || raw.fensKey !== getGameFensKey(game)) return;
    applyRawEvals(game, raw.depth, raw.evals, settings.ratingAdjusted);
  }, [settings.ratingAdjusted, game, applyRawEvals]);

  const loadAnalyzedBundle = useCallback(
    (
      bundle: AnalyzedGameBundle,
      ply: number,
      userSide: Side,
      enterRetry = false,
      retryPliesOverride?: number[]
    ) => {
      engineRef.current?.cancel();
      const restoredRawEvals: PositionAnalysis[] = [
        bundle.startEval,
        ...bundle.analyzedMoves.map((m) => ({
          fen: m.fenAfter,
          lines:
            m.refutationLineUci.length > 0
              ? [
                  {
                    pv: m.refutationLineUci,
                    sanPv: m.refutationLineSan,
                    scoreCp: m.cpWhiteAfter,
                    scoreMate: m.mateWhiteAfter,
                    winChance: m.whiteWinAfter,
                    depth: 12,
                  },
                ]
              : [],
          bestMoveUci: m.refutationLineUci[0] ?? null,
          bestMoveSan: m.refutationLineSan[0] ?? null,
          winChanceWhite: m.whiteWinAfter,
          scoreCpWhite: m.cpWhiteAfter,
          scoreMateWhite: m.mateWhiteAfter,
        })),
      ];
      rawEvalsRef.current = {
        fensKey: getGameFensKey(bundle.game),
        depth: 16,
        evals: restoredRawEvals,
      };
      setIsAnalyzing(false);
      setAnalysisError(null);
      setAiMoveError(null);
      setAiSummaryError(null);
      setPreviewLineKind(null);
      setPreviewStep(0);
      clearVariation();
      exitBotMode();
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
    [clearVariation, exitBotMode, setGame, setCurrentPly, setOrientation]
  );

  const startAnalyze = useCallback(async () => {
    if (isAnalyzing) return;

    // Serve instantaneously from raw evaluation cache when available for this game + depth
    const cached = getCachedGameEvals(game, settings.depth);
    if (cached) {
      resetAnalysisState();
      const assembled = applyRawEvals(game, settings.depth, cached, settings.ratingAdjusted);
      onAnalysisReady(
        assembled.analyzedMoves.length > 0 ? assembled.report?.turningPoints[0] ?? 1 : null
      );
      showToast(`Loaded cached Depth ${settings.depth} review.`);
      return;
    }

    resetAnalysisState();
    setIsAnalyzing(true);
    setProgressDone(0);
    setProgressTotal(game.fens.length);
    setAnalysisStatus('Starting Stockfish…');

    if (!engineRef.current) {
      engineRef.current = new StockfishAnalyzer();
    }

    try {
      const allSans = game.moves.map((m) => m.san);
      const isStandardStart =
        game.fens.length > 0 && game.fens[0].startsWith(STANDARD_START_PREFIX);
      const bookMask = game.fens.map((_, i) => {
        if (i === 0) return isStandardStart;
        if (i <= 12) return matchOpeningAtPly(allSans.slice(0, i), game.fens[i]) !== null;
        return false;
      });

      let lastReportLen = 0;
      let previewUpdates = 0;
      const evals = await engineRef.current.analyzeGame(
        game,
        settings.depth,
        (done, total) => {
          setProgressDone(done);
          setProgressTotal(total);
        },
        {
          bookMask,
          onPositionUpdate: (partialEvals, meta) => {
            setAnalysisStatus(meta.label);
            previewUpdates++;
            const evaluatedCount = partialEvals.filter(Boolean).length;
            if (
              meta.pass === 'preview' &&
              previewUpdates > 2 &&
              previewUpdates % 4 !== 0 &&
              evaluatedCount < game.fens.length
            ) {
              return;
            }
            const assembled = assembleGameAnalysis(game, partialEvals, settings.ratingAdjusted);
            if (assembled.startEval) {
              setStartEval(assembled.startEval);
            }
            if (assembled.analyzedMoves.length > 0) {
              setAnalyzedMoves(assembled.analyzedMoves);
              const len = assembled.analyzedMoves.length;
              if (
                meta.pass === 'refining' ||
                len === game.moves.length ||
                len - lastReportLen >= 5 ||
                lastReportLen === 0
              ) {
                lastReportLen = len;
                setReport(assembled.report);
              }
            }
          },
        }
      );

      const hasTimedOut = evals.some((ev) => ev?.timedOut);
      if (!hasTimedOut) {
        saveCachedGameEvals(game, settings.depth, evals);
      }
      const finalAssembled = applyRawEvals(game, settings.depth, evals, settings.ratingAdjusted);
      onAnalysisReady(
        finalAssembled.analyzedMoves.length > 0
          ? finalAssembled.report?.turningPoints[0] ?? 1
          : null
      );
      showToast(
        hasTimedOut
          ? 'Game Review complete (some positions hit time limit).'
          : 'Game Review complete.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Analysis failed.';
      if (msg !== 'Analysis cancelled') {
        setAnalysisError(msg);
      }
    } finally {
      setIsAnalyzing(false);
      setAnalysisStatus('');
    }
  }, [
    applyRawEvals,
    game,
    isAnalyzing,
    onAnalysisReady,
    resetAnalysisState,
    settings.depth,
    settings.ratingAdjusted,
    showToast,
  ]);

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

  const activeVariationMove =
    variationIndex >= 0 && variationIndex < variationMoves.length
      ? variationMoves[variationIndex]
      : null;

  const boardViewState = useMemo(() => {
    if (botActive && botFen) {
      return {
        fen: botFen,
        lastMove: botLastMove,
        arrows: [],
        badgeSquare: null,
        badgeMove: null,
      };
    }

    if (activeVariationMove) {
      const bestUci = activeVariationMove.eval?.bestMoveUci ?? null;
      return {
        fen: activeVariationMove.fenAfter,
        lastMove: [activeVariationMove.from, activeVariationMove.to] as [string, string],
        arrows:
          bestUci && bestUci.length >= 4
            ? [
                {
                  orig: bestUci.slice(0, 2),
                  dest: bestUci.slice(2, 4),
                  brush: 'green' as const,
                },
              ]
            : [],
        badgeSquare: null,
        badgeMove: null,
      };
    }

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
                try {
                  const sim = new Chess(retryTargetMove.fenBefore);
                  const u = retryTargetMove.bestMoveUci;
                  if (u && u.length >= 4) {
                    sim.move({
                      from: u.slice(0, 2) as Square,
                      to: u.slice(2, 4) as Square,
                      promotion: (u[4] as PieceSymbol) || undefined,
                    });
                  }
                  return sim.fen();
                } catch {
                  return retryTargetMove.fenBefore;
                }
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
    botActive,
    botFen,
    botLastMove,
    activeVariationMove,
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

  const handleExploreMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (isAnalyzing) return;
      const baseFen = activeVariationMove
        ? activeVariationMove.fenAfter
        : previewLineKind
          ? boardViewState.fen
          : game.fens[currentPly] ?? game.startFen;

      const sim = new Chess(baseFen);
      let res;
      try {
        res = sim.move({
          from: from as Square,
          to: to as Square,
          promotion: (promotion as PieceSymbol) || undefined,
        });
      } catch {
        return;
      }
      if (!res) return;

      const uci = `${res.from}${res.to}${res.promotion ?? ''}`;
      // If not currently in a variation and user played the exact main-game move, step forward
      if (variationMoves.length === 0 && !previewLineKind) {
        const nextMain = game.moves[currentPly];
        if (nextMain && nextMain.uci === uci) {
          setCurrentPly(currentPly + 1);
          return;
        }
      }

      setPreviewLineKind(null);
      setPreviewStep(0);
      if (settings.soundEnabled) {
        playChessSound(soundKindForSan(res.san, sim.isGameOver()));
      }

      const newMove: VariationMove = {
        san: res.san,
        uci,
        from: res.from,
        to: res.to,
        fenBefore: baseFen,
        fenAfter: sim.fen(),
        side: res.color,
        eval: null,
      };

      const prefix = variationIndex >= 0 ? variationMoves.slice(0, variationIndex + 1) : [];
      const nextList = [...prefix, newMove];
      const nextIdx = nextList.length - 1;
      const anchor = variationAnchorPly ?? currentPly;

      setVariationAnchorPly(anchor);
      setVariationMoves(nextList);
      setVariationIndex(nextIdx);
      setVariationEvaluating(true);

      const seq = ++variationSeqRef.current;
      if (!engineRef.current) {
        engineRef.current = new StockfishAnalyzer();
      }
      void engineRef.current
        .evaluatePosition(newMove.fenAfter, Math.min(settings.depth, 12), 3)
        .then((posEval) => {
          if (seq !== variationSeqRef.current) return;
          setVariationMoves((prev) =>
            prev.map((vm, i) => (i === nextIdx && vm.fenAfter === newMove.fenAfter ? { ...vm, eval: posEval } : vm))
          );
          setVariationEvaluating(false);
        })
        .catch(() => {
          if (seq === variationSeqRef.current) setVariationEvaluating(false);
        });
    },
    [
      isAnalyzing,
      activeVariationMove,
      previewLineKind,
      boardViewState.fen,
      game,
      currentPly,
      variationMoves,
      variationIndex,
      variationAnchorPly,
      settings.depth,
      settings.soundEnabled,
      setCurrentPly,
    ]
  );

  const stepVariation = useCallback(
    (idx: number) => {
      if (idx < 0) {
        clearVariation();
        return;
      }
      if (idx < variationMoves.length) {
        setVariationIndex(idx);
      }
    },
    [clearVariation, variationMoves.length]
  );

  const checkBotGameOver = useCallback((chess: Chess, userSide: Side): string | null => {
    if (!chess.isGameOver()) return null;
    if (chess.isCheckmate()) {
      return chess.turn() === userSide ? 'Checkmate — Bot wins.' : 'Checkmate! You converted it.';
    }
    return 'Draw.';
  }, []);

  const triggerBotReply = useCallback(
    (fen: string, userSide: Side, elo: number) => {
      const seq = ++botSeqRef.current;
      setBotThinking(true);
      if (!engineRef.current) {
        engineRef.current = new StockfishAnalyzer();
      }
      void engineRef.current
        .getBotMove(fen, elo)
        .then((uci) => {
          if (seq !== botSeqRef.current || !uci) {
            if (seq === botSeqRef.current) setBotThinking(false);
            return;
          }
          const sim = new Chess(fen);
          const res = sim.move({
            from: uci.slice(0, 2) as Square,
            to: uci.slice(2, 4) as Square,
            promotion: (uci[4] as PieceSymbol) || undefined,
          });
          if (!res) {
            setBotThinking(false);
            return;
          }
          setBotFen(sim.fen());
          setBotLastMove([res.from, res.to]);
          setBotMoves((prev) => [...prev, res.san]);
          const over = checkBotGameOver(sim, userSide);
          setBotResult(over);
          setBotThinking(false);
          if (settings.soundEnabled) {
            playChessSound(soundKindForSan(res.san, Boolean(over)));
          }
        })
        .catch(() => {
          if (seq === botSeqRef.current) setBotThinking(false);
        });
    },
    [checkBotGameOver, settings.soundEnabled]
  );

  const startPlayFromHere = useCallback(
    (fen: string, userSide: Side, targetElo?: number) => {
      const elo = targetElo ?? botElo;
      clearVariation();
      setRetryActive(false);
      setPreviewLineKind(null);
      setPreviewStep(0);
      setOrientation(userSide);
      setBotElo(elo);
      setBotStartFen(fen);
      setBotFen(fen);
      setBotUserSide(userSide);
      setBotMoves([]);
      setBotLastMove(null);
      const sim = new Chess(fen);
      const over = checkBotGameOver(sim, userSide);
      setBotResult(over);
      setBotActive(true);
      if (!over && sim.turn() !== userSide) {
        triggerBotReply(fen, userSide, elo);
      }
    },
    [botElo, checkBotGameOver, clearVariation, setOrientation, triggerBotReply]
  );

  const restartBotPosition = useCallback(() => {
    if (!botStartFen) return;
    startPlayFromHere(botStartFen, botUserSide, botElo);
  }, [botStartFen, botUserSide, botElo, startPlayFromHere]);

  const handleBotUserMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!botActive || botThinking || botResult) return;
      const sim = new Chess(botFen);
      if (sim.turn() !== botUserSide) return;
      let res;
      try {
        res = sim.move({
          from: from as Square,
          to: to as Square,
          promotion: (promotion as PieceSymbol) || undefined,
        });
      } catch {
        return;
      }
      if (!res) return;
      const nextFen = sim.fen();
      setBotFen(nextFen);
      setBotLastMove([res.from, res.to]);
      setBotMoves((prev) => [...prev, res.san]);
      const over = checkBotGameOver(sim, botUserSide);
      setBotResult(over);
      if (settings.soundEnabled) {
        playChessSound(soundKindForSan(res.san, Boolean(over)));
      }
      if (!over) {
        triggerBotReply(nextFen, botUserSide, botElo);
      }
    },
    [botActive, botThinking, botResult, botFen, botUserSide, botElo, checkBotGameOver, settings.soundEnabled, triggerBotReply]
  );

  const startRetry = useCallback(() => {
    const mistakes = analyzedMoves
      .filter(
        (m) =>
          (!reviewSide || m.side === reviewSide) &&
          (m.classification === 'blunder' ||
            m.classification === 'miss' ||
            m.classification === 'mistake')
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

  const revealRetry = useCallback(() => setRetryStatus('revealed'), []);

  return useMemo(
    () => ({
      isAnalyzing,
      progressDone,
      progressTotal,
      analysisStatus,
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
      revealRetry,
      activeMove,
      boardViewState,
      aiMoveLoading,
      aiMoveError,
      aiSummaryLoading,
      aiSummaryError,
      resetAnalysisState,
      tryRestoreCachedAnalysis,
      loadAnalyzedBundle,
      startAnalyze,
      cancelAnalyze,
      startRetry,
      handleRetryUserMove,
      handleRetryNext,
      askAiForMove,
      generateAiSummary,
      variationAnchorPly,
      variationMoves,
      variationIndex,
      variationEvaluating,
      activeVariationMove,
      handleExploreMove,
      stepVariation,
      clearVariation,
      botActive,
      botFen,
      botUserSide,
      botElo,
      setBotElo,
      botMoves,
      botThinking,
      botResult,
      startPlayFromHere,
      restartBotPosition,
      handleBotUserMove,
      exitBotMode,
    }),
    [
      isAnalyzing,
      progressDone,
      progressTotal,
      analysisStatus,
      analysisError,
      startEval,
      analyzedMoves,
      report,
      previewLineKind,
      previewStep,
      clearPreview,
      retryActive,
      retryTargetMove,
      retryIndex,
      retryPlies.length,
      retryStatus,
      retryWrongSan,
      revealRetry,
      activeMove,
      boardViewState,
      aiMoveLoading,
      aiMoveError,
      aiSummaryLoading,
      aiSummaryError,
      resetAnalysisState,
      tryRestoreCachedAnalysis,
      loadAnalyzedBundle,
      startAnalyze,
      cancelAnalyze,
      startRetry,
      handleRetryUserMove,
      handleRetryNext,
      askAiForMove,
      generateAiSummary,
      variationAnchorPly,
      variationMoves,
      variationIndex,
      variationEvaluating,
      activeVariationMove,
      handleExploreMove,
      stepVariation,
      clearVariation,
      botActive,
      botFen,
      botUserSide,
      botElo,
      botMoves,
      botThinking,
      botResult,
      startPlayFromHere,
      restartBotPosition,
      handleBotUserMove,
      exitBotMode,
    ]
  );
}
