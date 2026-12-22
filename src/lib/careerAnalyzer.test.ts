import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AnalyzedGameBundle,
  AnalyzedMove,
  CareerGameSummary,
  GamePhase,
  RemoteGameSummary,
  Side,
  TacticalFact,
} from '../types/chess';
import {
  analyzeEndgameAudit,
  analyzeGameForCareer,
  analyzeOpenings,
  analyzeTacticalMistakes,
  buildCareerReport,
  clearCareerCache,
  detectThrownWins,
  rankWeaknessesAndStrength,
} from './careerAnalyzer';
import { parsePgnToGame } from './importers';
import type { StockfishAnalyzer } from './stockfishEngine';
import { DEMO_GAMES_COUNT, loadDemoCareerReview } from '../data/demoReview';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const MIDDLE_FEN = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8';
const ENDGAME_FEN = '8/5pk1/6p1/8/3R4/6P1/5P1P/3r2K1 w - - 0 40';

function makeMove(overrides: Partial<AnalyzedMove> & { ply: number; side: Side }): AnalyzedMove {
  const { ply, side, ...rest } = overrides;
  const moveNumber = Math.ceil(ply / 2);
  const winBefore = rest.winBefore ?? 50;
  const winAfter = rest.winAfter ?? 50;
  const whiteWinAfter =
    rest.whiteWinAfter ?? (side === 'w' ? winAfter : 100 - winAfter);
  return {
    ply,
    moveNumber,
    side,
    san: 'Nf3',
    uci: 'g1f3',
    from: 'g1',
    to: 'f3',
    fenBefore: MIDDLE_FEN,
    fenAfter: MIDDLE_FEN,
    classification: 'good',
    winBefore,
    winAfter,
    winLoss: rest.winLoss ?? Math.max(0, winBefore - winAfter),
    cpWhiteAfter: 0,
    mateWhiteAfter: null,
    whiteWinAfter,
    bestMoveUci: 'g1f3',
    bestMoveSan: 'Nf3',
    bestLineSan: ['Nf3'],
    bestLineUci: ['g1f3'],
    refutationLineSan: [],
    refutationLineUci: [],
    secondBestGap: 1,
    phase: 'middlegame' as GamePhase,
    facts: [] as TacticalFact[],
    bestFacts: [] as TacticalFact[],
    headline: 'Solid move',
    explanation: 'Keeps balance.',
    arrows: [],
    highlights: [],
    isCritical: false,
    ...rest,
  };
}

function makeGame(params: {
  gameId: string;
  userSide?: Side;
  outcome?: 'win' | 'loss' | 'draw';
  opening?: string;
  eco?: string;
  startWhiteWin?: number;
  moves: AnalyzedMove[];
}): CareerGameSummary {
  const userSide = params.userSide ?? 'w';
  const outcome = params.outcome ?? 'loss';
  const result = outcome === 'win' ? (userSide === 'w' ? '1-0' : '0-1') : outcome === 'draw' ? '1/2-1/2' : userSide === 'w' ? '0-1' : '1-0';
  const opening = params.opening ?? 'Italian Game';
  const eco = params.eco ?? 'C50';

  const bundle: AnalyzedGameBundle = {
    gameId: params.gameId,
    game: {
      pgn: '1. e4 e5',
      startFen: START_FEN,
      meta: {
        white: userSide === 'w' ? 'hero' : 'villain',
        black: userSide === 'b' ? 'hero' : 'villain',
        result,
        date: '2026-12-20',
      },
      fens: [START_FEN],
      moves: [],
    },
    startEval: {
      fen: START_FEN,
      lines: [],
      bestMoveUci: 'e2e4',
      bestMoveSan: 'e4',
      winChanceWhite: params.startWhiteWin ?? 52,
      scoreCpWhite: 20,
      scoreMateWhite: null,
    },
    analyzedMoves: params.moves,
    report: {
      white: {
        accuracy: 78,
        openingAccuracy: 80,
        middlegameAccuracy: 78,
        endgameAccuracy: null,
        counts: {
          brilliant: 0,
          great: 0,
          best: 1,
          excellent: 0,
          good: 1,
          book: 0,
          inaccuracy: 0,
          mistake: 0,
          miss: 0,
          blunder: 0,
        },
        avgWinLoss: 3,
      },
      black: {
        accuracy: 78,
        openingAccuracy: 80,
        middlegameAccuracy: 78,
        endgameAccuracy: null,
        counts: {
          brilliant: 0,
          great: 0,
          best: 1,
          excellent: 0,
          good: 1,
          book: 0,
          inaccuracy: 0,
          mistake: 0,
          miss: 0,
          blunder: 0,
        },
        avgWinLoss: 3,
      },
      opening: { eco, name: opening },
      turningPoints: [],
      tips: { w: [], b: [] },
    },
    scanMode: 'fast',
    analyzedAt: 1700000000000,
  };

  return {
    gameId: params.gameId,
    source: 'chesscom',
    date: '2026-12-20',
    userSide,
    opponent: 'villain',
    result,
    outcome,
    opening,
    eco,
    accuracy: 78,
    blunders: 0,
    misses: 0,
    mistakes: 0,
    inaccuracies: 0,
    threwAwayWin: false,
    decidingProof: null,
    cached: true,
    deepVerified: false,
    bundle,
  };
}

describe('careerAnalyzer Step 1 rules', () => {
  it('Rule 1 (THROWN WINS): finds collapse move (< 60%) after >= 75% peak in non-wins', () => {
    const thrownGame = makeGame({
      gameId: 'g-thrown',
      userSide: 'w',
      outcome: 'loss',
      moves: [
        makeMove({ ply: 11, side: 'w', winBefore: 60, winAfter: 78, san: 'Qh5', winLoss: 0 }),
        makeMove({ ply: 12, side: 'b', winBefore: 22, winAfter: 20, whiteWinAfter: 80 }),
        makeMove({
          ply: 13,
          side: 'w',
          winBefore: 80,
          winAfter: 48,
          winLoss: 32,
          san: 'Qxf7+',
          bestMoveSan: 'Bd3',
        }),
      ],
    });

    const wonGame = makeGame({
      gameId: 'g-won',
      userSide: 'w',
      outcome: 'win',
      moves: [
        makeMove({ ply: 11, side: 'w', winBefore: 60, winAfter: 82 }),
        makeMove({ ply: 13, side: 'w', winBefore: 82, winAfter: 55, winLoss: 27 }),
      ],
    });

    const neverPeakGame = makeGame({
      gameId: 'g-nopeak',
      userSide: 'w',
      outcome: 'loss',
      moves: [
        makeMove({ ply: 11, side: 'w', winBefore: 65, winAfter: 72, winLoss: 0 }),
        makeMove({ ply: 13, side: 'w', winBefore: 72, winAfter: 40, winLoss: 32 }),
      ],
    });

    const res = detectThrownWins([thrownGame, wonGame, neverPeakGame]);
    expect(res.thrownWins).toHaveLength(1);
    expect(res.thrownWins[0]).toMatchObject({
      gameId: 'g-thrown',
      collapsePly: 13,
      collapseSan: 'Qxf7+',
      winLoss: 32,
    });
    expect(res.mistakes).toEqual([
      expect.objectContaining({
        gameId: 'g-thrown',
        ply: 13,
        winLoss: 32,
        category: 'thrown_win',
      }),
    ]);
  });

  it('Rule 2 (OPENINGS): flags ECO opening with >= 2 games and avg Win% at ply 24 <= 40, storing first non-book move', () => {
    const sicilian1 = makeGame({
      gameId: 'sic-1',
      userSide: 'b',
      opening: 'Sicilian Defense',
      eco: 'B20',
      moves: [
        makeMove({ ply: 2, side: 'b', classification: 'book', san: 'c5', winBefore: 48, winAfter: 48, winLoss: 0 }),
        makeMove({ ply: 4, side: 'b', classification: 'mistake', san: 'Nc6', bestMoveSan: 'd6', winBefore: 48, winAfter: 34, winLoss: 14 }),
        makeMove({ ply: 24, side: 'b', winBefore: 34, winAfter: 35, whiteWinAfter: 65, winLoss: 0 }),
      ],
    });

    const sicilian2 = makeGame({
      gameId: 'sic-2',
      userSide: 'b',
      opening: 'Sicilian Defense',
      eco: 'B20',
      moves: [
        makeMove({ ply: 2, side: 'b', classification: 'book', san: 'c5', winBefore: 48, winAfter: 48, winLoss: 0 }),
        makeMove({ ply: 6, side: 'b', classification: 'inaccuracy', san: 'e5', bestMoveSan: 'e6', winBefore: 47, winAfter: 39, winLoss: 8 }),
        makeMove({ ply: 24, side: 'b', winBefore: 39, winAfter: 39, whiteWinAfter: 61, winLoss: 0 }),
      ],
    });

    // Only 1 game in French Defense -> should NOT be flagged even if <= 40%
    const french1 = makeGame({
      gameId: 'fre-1',
      userSide: 'w',
      opening: 'French Defense',
      eco: 'C00',
      moves: [makeMove({ ply: 24, side: 'w', winBefore: 30, winAfter: 30, whiteWinAfter: 30, winLoss: 0 })],
    });

    const res = analyzeOpenings([sicilian1, sicilian2, french1]);
    expect(res.flaggedOpenings).toHaveLength(1);
    expect(res.flaggedOpenings[0]).toMatchObject({
      eco: 'B20',
      name: 'Sicilian Defense',
      games: 2,
      avgWinAtPly24: 37,
      firstNonBookMove: {
        gameId: 'sic-1',
        ply: 4,
        san: 'Nc6',
        winLoss: 14,
      },
    });
    expect(res.mistakes).toHaveLength(2);
    expect(res.mistakes.every((m) => m.category === 'opening')).toBe(true);
  });

  it('Rule 3 (TACTICS): detects hanging (>=3), fork, and missed with winLoss > 10 and groups by subtype', () => {
    // White knight on f3 is undefended and attacked by Black pawn on g4
    const hangingKnightFen = 'rnbqkbnr/pppppp1p/8/8/6p1/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 3';
    // White pawn on e4 is undefended and attacked by Black knight on f6 (worth 1 -> NOT >= 3)
    const hangingPawnFen = 'rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

    const gTactics = makeGame({
      gameId: 'g-tac',
      userSide: 'w',
      moves: [
        makeMove({
          ply: 5,
          side: 'w',
          winLoss: 18,
          fenAfter: hangingKnightFen,
        }),
        makeMove({
          ply: 7,
          side: 'w',
          winLoss: 12,
          fenAfter: hangingPawnFen, // only a pawn hanging -> ignored
        }),
        makeMove({
          ply: 9,
          side: 'w',
          winLoss: 15,
          facts: [{ kind: 'fork', label: 'Allowed fork', detail: 'Allows Nd3+' }],
        }),
        makeMove({
          ply: 11,
          side: 'w',
          winLoss: 22,
          bestFacts: [{ kind: 'mate', label: 'Forced mate', detail: 'Missed Qxf7#' }],
        }),
        makeMove({
          ply: 13,
          side: 'w',
          winLoss: 9, // <= 10 -> ignored
          facts: [{ kind: 'fork', label: 'Allowed fork', detail: 'Minor' }],
        }),
      ],
    });

    const res = analyzeTacticalMistakes([gTactics]);
    expect(res.breakdown.hanging).toHaveLength(1);
    expect(res.breakdown.hanging[0].ply).toBe(5);
    expect(res.breakdown.fork).toHaveLength(1);
    expect(res.breakdown.fork[0].ply).toBe(9);
    expect(res.breakdown.missed).toHaveLength(1);
    expect(res.breakdown.missed[0].ply).toBe(11);
    expect(res.mistakes).toHaveLength(3);
  });

  it('Rule 4 (ENDGAMES): counts only endgame games via detectPhase, flags 10+ accuracy drop & unconverted winning endgames', () => {
    const noEndgameGame = makeGame({
      gameId: 'no-eg',
      userSide: 'w',
      outcome: 'loss',
      moves: [
        makeMove({ ply: 15, side: 'w', fenBefore: MIDDLE_FEN, fenAfter: MIDDLE_FEN, winLoss: 2 }),
      ],
    });

    const egGame = makeGame({
      gameId: 'eg-1',
      userSide: 'w',
      outcome: 'loss',
      moves: [
        makeMove({ ply: 25, side: 'w', fenBefore: MIDDLE_FEN, fenAfter: MIDDLE_FEN, winLoss: 0 }),
        makeMove({ ply: 27, side: 'w', fenBefore: MIDDLE_FEN, fenAfter: MIDDLE_FEN, winLoss: 1 }),
        makeMove({
          ply: 61,
          side: 'w',
          fenBefore: ENDGAME_FEN,
          fenAfter: ENDGAME_FEN,
          winBefore: 72,
          winAfter: 35,
          winLoss: 37,
        }),
      ],
    });

    const res = analyzeEndgameAudit([noEndgameGame, egGame]);
    expect(res.audit.gamesReached).toBe(1);
    expect(res.audit.middlegameAccuracy).toBeGreaterThan(80);
    expect(res.audit.endgameAccuracy).toBeLessThan(40);
    expect(res.audit.flagged).toBe(true);
    expect(res.audit.unconvertedWinningEndgames).toEqual([
      expect.objectContaining({
        gameId: 'eg-1',
        winAtEndgameStart: 72,
        outcome: 'loss',
        worstPly: 61,
        worstWinLoss: 37,
      }),
    ]);
    expect(res.mistakes).toHaveLength(1);
    expect(res.mistakes[0].category).toBe('endgame');
  });

  it('Rules 5 & 6 (RANKING & STRENGTH): ranks by total pointsLost (not count), caps topExamples at 3, flags lowConfidence < 2 games, and picks strength', () => {
    const mistakes = [
      // tactics: 4 small mistakes = 20 pts across 2 games
      { gameId: 'g1', ply: 10, winLoss: 5, category: 'tactics' as const },
      { gameId: 'g1', ply: 12, winLoss: 5, category: 'tactics' as const },
      { gameId: 'g2', ply: 14, winLoss: 5, category: 'tactics' as const },
      { gameId: 'g2', ply: 16, winLoss: 5, category: 'tactics' as const },
      // thrown_win: 1 big mistake = 35 pts in 1 game -> ranked #1 despite count=1, lowConfidence=true
      { gameId: 'g1', ply: 30, winLoss: 35, category: 'thrown_win' as const },
      // endgame: 10 pts in 1 game
      { gameId: 'g2', ply: 50, winLoss: 10, category: 'endgame' as const },
      // opening: 0 pts -> strength
    ];

    const { weaknesses, strength } = rankWeaknessesAndStrength(mistakes, 2);
    expect(weaknesses).toHaveLength(3);
    expect(weaknesses[0]).toMatchObject({
      category: 'thrown_win',
      pointsLost: 35,
      gamesAffected: 1,
      totalGames: 2,
      lowConfidence: true,
    });
    expect(weaknesses[1]).toMatchObject({
      category: 'tactics',
      pointsLost: 20,
      gamesAffected: 2,
      totalGames: 2,
      lowConfidence: false,
    });
    expect(weaknesses[1].topExamples).toHaveLength(3);
    expect(weaknesses[2]).toMatchObject({
      category: 'endgame',
      pointsLost: 10,
      gamesAffected: 1,
      lowConfidence: true,
    });
    expect(strength).toMatchObject({
      category: 'opening',
      pointsLost: 0,
      gamesAffected: 0,
      totalGames: 2,
    });
  });

  it('buildCareerReport integrates thrown-win and weakness ranking across fixture games without an engine', () => {
    const g1 = makeGame({
      gameId: 'int-1',
      userSide: 'w',
      outcome: 'loss',
      moves: [
        makeMove({ ply: 11, side: 'w', winBefore: 60, winAfter: 80, winLoss: 0 }),
        makeMove({ ply: 13, side: 'w', winBefore: 80, winAfter: 45, winLoss: 35, san: 'Qh5', bestMoveSan: 'Be3' }),
      ],
    });
    const g2 = makeGame({
      gameId: 'int-2',
      userSide: 'b',
      outcome: 'loss',
      moves: [
        makeMove({ ply: 14, side: 'b', winBefore: 55, winAfter: 78, winLoss: 0 }),
        makeMove({ ply: 16, side: 'b', winBefore: 78, winAfter: 42, winLoss: 36, san: 'Rxc3', bestMoveSan: 'Kg7' }),
      ],
    });
    const g3 = makeGame({
      gameId: 'int-3',
      userSide: 'w',
      outcome: 'loss',
      moves: [
        makeMove({
          ply: 15,
          side: 'w',
          winBefore: 52,
          winAfter: 35,
          winLoss: 17,
          facts: [{ kind: 'fork', label: 'Fork', detail: 'Allows knight fork.' }],
        }),
      ],
    });

    const report = buildCareerReport('hero', 'chesscom', 'fast', [g1, g2, g3]);
    expect(report.thrownWins).toHaveLength(2);
    expect(report.weaknesses[0]).toMatchObject({
      category: 'thrown_win',
      pointsLost: 71,
      gamesAffected: 2,
      totalGames: 3,
      lowConfidence: false,
    });
    expect(report.weaknesses[1]).toMatchObject({
      category: 'tactics',
      pointsLost: 17,
      gamesAffected: 1,
      lowConfidence: true,
    });
    expect(report.strength).toMatchObject({
      category: 'opening',
      pointsLost: 0,
    });
  });

  it('builds a valid precomputed 10-game demo Player Review report without calling Stockfish', async () => {
    const report = await loadDemoCareerReview();
    expect(report.totalGames).toBe(DEMO_GAMES_COUNT);
    expect(report.games).toHaveLength(10);
    expect(report.avgAccuracy).toBeGreaterThan(0);
    expect(report.weaknesses.length).toBeGreaterThan(0);
    expect(report.patterns.length).toBeGreaterThan(0);
    expect(report.strength).not.toBeNull();
  });

  describe('compact careerCache and ratingAdjusted re-grading', () => {
    let store: Record<string, string>;

    beforeEach(() => {
      store = {};
      Object.defineProperty(globalThis, 'localStorage', {
        value: {
          getItem: (k: string) => (k in store ? store[k] : null),
          setItem: (k: string, v: string) => {
            store[k] = v;
          },
          removeItem: (k: string) => {
            delete store[k];
          },
        },
        configurable: true,
      });
      clearCareerCache();
    });

    it('stores compact evals in localStorage and re-grades accurately when ratingAdjusted toggles without engine calls', async () => {
      const pgn = `[Event "Test"]
[White "Novice"]
[Black "Opponent"]
[WhiteElo "800"]
[BlackElo "800"]
[Result "0-1"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxe5+ Nxe5 0-1`;
      const loaded = parsePgnToGame(pgn, 'pgn');
      const remote: RemoteGameSummary = {
        id: 'cache-test-1',
        source: 'chesscom',
        white: 'Novice',
        black: 'Opponent',
        whiteElo: '800',
        blackElo: '800',
        result: '0-1',
        date: '2026.12.22',
        timeControl: '600',
        pgn,
      };

      const fakeEngine = {
        setMultiPv: vi.fn().mockResolvedValue(undefined),
        resetCancelled: vi.fn(),
        isCancelled: vi.fn().mockReturnValue(false),
        evaluatePosition: vi.fn().mockImplementation(async (fen: string) => {
          const isBlunderAfter = fen.includes('4Q');
          const cp = isBlunderAfter ? -500 : 120;
          return {
            fen,
            lines: [{ pv: ['e2e4'], sanPv: ['e4'], scoreCp: cp, scoreMate: null, winChance: 50, depth: 7 }],
            bestMoveUci: 'e2e4',
            bestMoveSan: 'e4',
            winChanceWhite: 50,
            scoreCpWhite: cp,
            scoreMateWhite: null,
          };
        }),
      } as unknown as StockfishAnalyzer;

      store['kairo.careerCache.v2'] = 'legacy-bloat';

      const first = await analyzeGameForCareer({
        engine: fakeEngine,
        remote,
        loaded,
        userSide: 'w',
        mode: 'fast',
        ratingAdjusted: true,
        onStatus: () => {},
      });
      expect(first.cached).toBe(false);
      expect(fakeEngine.evaluatePosition).toHaveBeenCalledTimes(loaded.fens.length);
      expect(store['kairo.careerCache.v2']).toBeUndefined();
      expect(store['kairo.careerEvalsCache.v3']).toBeDefined();
      expect(store['kairo.careerEvalsCache.v3'].length).toBeLessThan(2000);

      // Reset call counter and switch ratingAdjusted to false: must hit compact cache & re-grade with fixed curve
      (fakeEngine.evaluatePosition as ReturnType<typeof vi.fn>).mockClear();
      const secondFixed = await analyzeGameForCareer({
        engine: fakeEngine,
        remote,
        loaded,
        userSide: 'w',
        mode: 'fast',
        ratingAdjusted: false,
        onStatus: () => {},
      });
      expect(secondFixed.cached).toBe(true);
      expect(fakeEngine.evaluatePosition).not.toHaveBeenCalled();

      // 800 Elo (flatter curve) vs fixed 2300+ curve yields noticeably lower winBefore at +120cp
      const ply7Adjusted = first.summary.bundle.analyzedMoves[6].winBefore;
      const ply7Fixed = secondFixed.summary.bundle.analyzedMoves[6].winBefore;
      expect(ply7Adjusted).toBeLessThan(ply7Fixed);
    });
  });
});
