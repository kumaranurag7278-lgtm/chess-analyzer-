import { describe, expect, it } from 'vitest';
import {
  aggregateAccuracy,
  CLASSIFICATION_CONFIG,
  classifyMove,
  cpToWinChance,
  detectPhase,
  moveAccuracyFromWinLoss,
  parseElo,
  scoreToWhiteWinChance,
  winChanceForRating,
} from './evalMath';

describe('cpToWinChance', () => {
  it('returns 50% at 0 cp', () => {
    expect(cpToWinChance(0)).toBeCloseTo(50, 10);
  });

  it('is symmetric around 50%', () => {
    for (const cp of [50, 125, 300, 750, 1200]) {
      expect(cpToWinChance(cp) + cpToWinChance(-cp)).toBeCloseTo(100, 10);
    }
  });

  it('clamps values at +-1500 cp', () => {
    expect(cpToWinChance(2000)).toBe(cpToWinChance(1500));
    expect(cpToWinChance(9999)).toBe(cpToWinChance(1500));
    expect(cpToWinChance(-2000)).toBe(cpToWinChance(-1500));
    expect(cpToWinChance(-9999)).toBe(cpToWinChance(-1500));
  });
});

describe('scoreToWhiteWinChance', () => {
  it('returns 100 for mate > 0', () => {
    expect(scoreToWhiteWinChance(null, 1)).toBe(100);
    expect(scoreToWhiteWinChance(200, 5)).toBe(100);
  });

  it('returns 0 for mate < 0', () => {
    expect(scoreToWhiteWinChance(null, -1)).toBe(0);
    expect(scoreToWhiteWinChance(-200, -4)).toBe(0);
  });

  it('returns 50 for mate = 0', () => {
    expect(scoreToWhiteWinChance(null, 0)).toBe(50);
  });

  it('delegates to cpToWinChance when mate is null and cp is provided', () => {
    expect(scoreToWhiteWinChance(250, null)).toBeCloseTo(cpToWinChance(250), 10);
    expect(scoreToWhiteWinChance(-250, null)).toBeCloseTo(cpToWinChance(-250), 10);
  });

  it('returns 50 when both cp and mate are null', () => {
    expect(scoreToWhiteWinChance(null, null)).toBe(50);
  });
});

describe('moveAccuracyFromWinLoss', () => {
  it('returns 100 at 0 or negative win loss', () => {
    expect(moveAccuracyFromWinLoss(0)).toBe(100);
    expect(moveAccuracyFromWinLoss(-5)).toBe(100);
  });

  it('decreases monotonically as win loss increases', () => {
    const losses = [0, 0.5, 1, 2.5, 5, 10, 20, 40, 70];
    for (let i = 1; i < losses.length; i++) {
      expect(moveAccuracyFromWinLoss(losses[i])).toBeLessThanOrEqual(
        moveAccuracyFromWinLoss(losses[i - 1])
      );
    }
  });

  it('never drops below 0', () => {
    expect(moveAccuracyFromWinLoss(100)).toBe(0);
    expect(moveAccuracyFromWinLoss(500)).toBe(0);
  });
});

describe('aggregateAccuracy', () => {
  it('returns 100 for empty input', () => {
    expect(aggregateAccuracy([], [])).toBe(100);
  });

  it('returns 100 when all moves have 0 win loss', () => {
    expect(aggregateAccuracy([0, 0, 0, 0, 0], [50, 52, 54, 53, 55])).toBe(100);
  });

  it('matches single move accuracy rounded to 1 decimal place', () => {
    const expected = Math.round(moveAccuracyFromWinLoss(10) * 10) / 10;
    expect(aggregateAccuracy([10], [40])).toBe(expected);
  });

  it('penalizes a severe blunder more strongly than plain arithmetic mean', () => {
    const losses = [0, 0, 0, 0, 0, 0, 0, 0, 0, 40];
    const winSeries = [52, 53, 54, 55, 55, 56, 56, 58, 59, 19];
    const scores = losses.map(moveAccuracyFromWinLoss);
    const plainAvg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const lichessAgg = aggregateAccuracy(losses, winSeries);
    expect(lichessAgg).toBeLessThan(plainAvg);
    expect(lichessAgg).toBeGreaterThanOrEqual(0);
    expect(lichessAgg).toBeLessThanOrEqual(100);
  });

  it('weights moves by Win% sequence volatility rather than accuracy-score volatility', () => {
    // Same per-move losses, but in one series the blunder at move 0 sits inside a wild Win% swing
    // while the other keeps a flat Win% near move 0 and swings elsewhere.
    const losses = [
      20, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ];
    const wildAtError = [
      30, 80, 50, 50, 50, 50, 50, 50, 50, 50,
      50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
    ];
    const flatAtError = [
      50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
      50, 50, 50, 50, 50, 50, 50, 50, 20, 80,
    ];
    // Window size = clamp(floor(20/10), 2, 8) = 2: error at index 0 gets max weight (12) in wildAtError vs min weight (0.5) in flatAtError
    expect(aggregateAccuracy(losses, wildAtError)).toBeLessThan(
      aggregateAccuracy(losses, flatAtError)
    );
  });

  it('handles extreme losses without returning NaN or negative values', () => {
    const val = aggregateAccuracy([0, 100, 0, 200], [50, 0, 50, 0]);
    expect(Number.isFinite(val)).toBe(true);
    expect(val).toBeGreaterThanOrEqual(0);
    expect(val).toBeLessThanOrEqual(100);
  });
});

describe('classifyMove', () => {
  const base = {
    winLoss: 0,
    winBefore: 55,
    winAfter: 55,
    isBest: false,
    isBook: false,
    isSacrifice: false,
    secondBestGap: 0,
    isOnlyMove: false,
    playedUci: 'e2e4',
    bestUci: 'd2d4',
  };

  it('classifies book moves regardless of other flags', () => {
    expect(classifyMove({ ...base, isBook: true, winLoss: 30 })).toBe('book');
  });

  it('classifies brilliant moves at threshold boundaries and without winBefore cap', () => {
    expect(
      classifyMove({
        ...base,
        isSacrifice: true,
        winLoss: 2.5,
        winBefore: 60,
        winAfter: 50,
      })
    ).toBe('brilliant');
    // Forced-mate / already winning sacrifice (winBefore > 92) is still brilliant
    expect(
      classifyMove({
        ...base,
        isBest: true,
        isSacrifice: true,
        winLoss: 0,
        winBefore: 99,
        winAfter: 100,
      })
    ).toBe('brilliant');
    // winAfter below 50 falls out of brilliant (to excellent for winLoss 1.5)
    expect(
      classifyMove({
        ...base,
        isSacrifice: true,
        winLoss: 1.5,
        winBefore: 51.4,
        winAfter: 49.9,
      })
    ).toBe('excellent');
    // Exceeding winLoss boundary falls out of brilliant
    expect(
      classifyMove({
        ...base,
        isSacrifice: true,
        winLoss: 2.51,
        winBefore: 60,
        winAfter: 57,
      })
    ).toBe('good');
  });

  it('classifies great moves when secondBestGap >= 15 and outcome category changes', () => {
    // Winning (70 >= 65) vs Equal (55 < 65), gap = 15 -> great
    expect(
      classifyMove({
        ...base,
        isBest: true,
        winLoss: 0,
        winBefore: 70,
        winAfter: 70,
        secondBestGap: 15,
        isOnlyMove: false,
      })
    ).toBe('great');
    // No winBefore cap when not an only legal move (96 winning vs 60 equal) -> great
    expect(
      classifyMove({
        ...base,
        isBest: true,
        winLoss: 0,
        winBefore: 96,
        winAfter: 96,
        secondBestGap: 36,
        isOnlyMove: false,
      })
    ).toBe('great');
    // Equal (50) vs Losing (35 <= 35), gap = 15 -> great
    expect(
      classifyMove({
        ...base,
        winLoss: 1.0,
        winBefore: 50,
        winAfter: 49,
        secondBestGap: 15,
        isOnlyMove: false,
      })
    ).toBe('great');
    // Gap >= 15 without changing outcome category (85 winning vs 67 winning) -> NOT great
    expect(
      classifyMove({
        ...base,
        isBest: true,
        winLoss: 0,
        winBefore: 85,
        winAfter: 85,
        secondBestGap: 18,
        isOnlyMove: false,
      })
    ).toBe('best');
    // Crossing outcome category with gap < 15 (70 vs 55.1) -> NOT great
    expect(
      classifyMove({
        ...base,
        isBest: true,
        winLoss: 0,
        winBefore: 70,
        winAfter: 70,
        secondBestGap: 14.9,
        isOnlyMove: false,
      })
    ).toBe('best');
    // Only legal move should not be classified as great
    expect(
      classifyMove({
        ...base,
        winLoss: 0,
        isBest: true,
        winBefore: 96,
        winAfter: 96,
        secondBestGap: 36,
        isOnlyMove: true,
      })
    ).toBe('best');
  });

  it('classifies best at threshold boundary (0.8)', () => {
    expect(classifyMove({ ...base, winLoss: 0.8 })).toBe('best');
    expect(classifyMove({ ...base, isBest: true, winLoss: 1.5 })).toBe('best');
  });

  it('classifies excellent at threshold boundary (2.5)', () => {
    expect(classifyMove({ ...base, winLoss: 0.81 })).toBe('excellent');
    expect(classifyMove({ ...base, winLoss: 2.5 })).toBe('excellent');
  });

  it('classifies good at threshold boundary (5.5)', () => {
    expect(classifyMove({ ...base, winLoss: 2.51 })).toBe('good');
    expect(classifyMove({ ...base, winLoss: 5.5 })).toBe('good');
  });

  it('classifies miss only when all conditions hold and never overrides best/excellent/good/blunder', () => {
    const missBase = {
      ...base,
      prevOpponentWinLoss: 10,
      winBefore: 75,
      winAfter: 59,
      winLoss: 16,
    };
    expect(classifyMove(missBase)).toBe('miss');

    // Condition 1: opponent previous move lost < 10 Win%
    expect(classifyMove({ ...missBase, prevOpponentWinLoss: 9.99 })).toBe('mistake');
    expect(classifyMove({ ...missBase, prevOpponentWinLoss: null })).toBe('mistake');

    // Condition 2: winBefore < 65
    expect(classifyMove({ ...missBase, winBefore: 64.99, winLoss: 6, winAfter: 58.99 })).toBe('inaccuracy');
    expect(classifyMove({ ...missBase, winBefore: 65, winLoss: 6, winAfter: 59 })).toBe('miss');

    // Condition 3: winLoss must be > 5.5 and <= 20
    expect(classifyMove({ ...missBase, winBefore: 65.4, winLoss: 5.5, winAfter: 59.9 })).toBe('good');
    expect(classifyMove({ ...missBase, winBefore: 65.5, winLoss: 5.51, winAfter: 59.99 })).toBe('miss');
    expect(classifyMove({ ...missBase, winBefore: 79, winLoss: 20.0, winAfter: 59 })).toBe('miss');
    expect(classifyMove({ ...missBase, winBefore: 80, winLoss: 20.01, winAfter: 59.99 })).toBe('blunder');

    // Condition 4: winAfter must be < 60
    expect(classifyMove({ ...missBase, winBefore: 70, winLoss: 10, winAfter: 60 })).toBe('inaccuracy');
    expect(classifyMove({ ...missBase, winBefore: 70, winLoss: 10.01, winAfter: 59.99 })).toBe('miss');

    // Never replaces best / excellent / good even if opponent blundered
    expect(classifyMove({ ...missBase, isBest: true, winLoss: 0, winAfter: 59 })).toBe('best');
    expect(classifyMove({ ...missBase, winLoss: 2.0, winAfter: 59 })).toBe('excellent');
  });

  it('classifies inaccuracy at threshold boundary (10.5)', () => {
    expect(classifyMove({ ...base, winLoss: 5.51 })).toBe('inaccuracy');
    expect(classifyMove({ ...base, winLoss: 10.5 })).toBe('inaccuracy');
  });

  it('classifies mistake at threshold boundary (20.0)', () => {
    expect(classifyMove({ ...base, winLoss: 10.51 })).toBe('mistake');
    expect(classifyMove({ ...base, winLoss: 20.0 })).toBe('mistake');
  });

  it('classifies blunder above 20.0', () => {
    expect(classifyMove({ ...base, winLoss: 20.01 })).toBe('blunder');
  });
});

describe('detectPhase', () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  it('detects opening when ply <= 18 and non-pawn material >= 44', () => {
    expect(detectPhase(startFen, 1)).toBe('opening');
    expect(detectPhase(startFen, 18)).toBe('opening');
  });

  it('detects middlegame after ply 18 with full material', () => {
    expect(detectPhase(startFen, 19)).toBe('middlegame');
  });

  it('detects middlegame early when material drops below 44 but stays above endgame', () => {
    // 1 queen each (18) + 1 rook each (10) + 1 minor each (6) = 34
    const fen = 'r2qk3/pppppppp/8/8/8/8/PPPPPPPP/R2QKB2 w Qq - 0 5';
    expect(detectPhase(fen, 10)).toBe('middlegame');
  });

  it('detects endgame when non-pawn material <= 16', () => {
    // 1 rook each (10) + 1 bishop each (6) = 16
    const fen = '4k3/4r3/4b3/8/8/4B3/4R3/4K3 w - - 0 30';
    expect(detectPhase(fen, 40)).toBe('endgame');
  });

  it('detects endgame when no queens remain and non-pawn material <= 22', () => {
    // 2 rooks each (20) -> no queens, <= 22
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 25';
    expect(detectPhase(fen, 20)).toBe('endgame');
  });
});

describe('winChanceForRating', () => {
  it('gives a smaller win chance for +200 cp at 800 than at 2300', () => {
    const win800 = winChanceForRating(200, 800);
    const win1200 = winChanceForRating(200, 1200);
    const win1600 = winChanceForRating(200, 1600);
    const win2000 = winChanceForRating(200, 2000);
    const win2300 = winChanceForRating(200, 2300);

    expect(win800).toBeGreaterThan(50);
    expect(win800).toBeLessThan(win1200);
    expect(win1200).toBeLessThan(win1600);
    expect(win1600).toBeLessThan(win2000);
    expect(win2000).toBeLessThan(win2300);
  });

  it('clamps ratings outside 800-2300', () => {
    expect(winChanceForRating(250, 400)).toBe(winChanceForRating(250, 800));
    expect(winChanceForRating(250, 2900)).toBe(winChanceForRating(250, 2300));
  });

  it('interpolates linearly between breakpoints', () => {
    // At 1000 (midpoint of 800 -> 0.0022 and 1200 -> 0.0028), coeff should be 0.0025
    const expectedCoeff = 0.0025;
    const expected = 50 + 50 * (2 / (1 + Math.exp(-expectedCoeff * 200)) - 1);
    expect(winChanceForRating(200, 1000)).toBeCloseTo(expected, 10);
  });

  it('falls back to the fixed curve when rating is missing (and when toggle is OFF / null)', () => {
    for (const cp of [-600, -150, 0, 150, 600]) {
      expect(winChanceForRating(cp)).toBe(cpToWinChance(cp));
      expect(winChanceForRating(cp, null)).toBe(cpToWinChance(cp));
      expect(winChanceForRating(cp, Number.NaN)).toBe(cpToWinChance(cp));
      expect(scoreToWhiteWinChance(cp, null, null)).toBe(cpToWinChance(cp));
    }
    expect(winChanceForRating(200, 2300)).toBeCloseTo(
      50 + 50 * (2 / (1 + Math.exp(-CLASSIFICATION_CONFIG.fixedWinChanceCoeff * 200)) - 1),
      10
    );
  });

  it('parses ELO strings safely', () => {
    expect(parseElo('1542')).toBe(1542);
    expect(parseElo('?')).toBeNull();
    expect(parseElo('')).toBeNull();
    expect(parseElo(undefined)).toBeNull();
  });
});
