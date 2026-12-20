import { describe, expect, it } from 'vitest';
import {
  aggregateAccuracy,
  classifyMove,
  cpToWinChance,
  detectPhase,
  moveAccuracyFromWinLoss,
  scoreToWhiteWinChance,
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
    expect(aggregateAccuracy([])).toBe(100);
  });

  it('returns 100 when all moves have 0 win loss', () => {
    expect(aggregateAccuracy([0, 0, 0, 0, 0])).toBe(100);
  });

  it('matches single move accuracy rounded to 1 decimal place', () => {
    const expected = Math.round(moveAccuracyFromWinLoss(10) * 10) / 10;
    expect(aggregateAccuracy([10])).toBe(expected);
  });

  it('penalizes a severe blunder more strongly than plain arithmetic mean', () => {
    const losses = [0, 0, 0, 0, 0, 0, 0, 0, 0, 40];
    const scores = losses.map(moveAccuracyFromWinLoss);
    const plainAvg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const lichessAgg = aggregateAccuracy(losses);
    expect(lichessAgg).toBeLessThan(plainAvg);
    expect(lichessAgg).toBeGreaterThanOrEqual(0);
    expect(lichessAgg).toBeLessThanOrEqual(100);
  });

  it('handles extreme losses without returning NaN or negative values', () => {
    const val = aggregateAccuracy([0, 100, 0, 200]);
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

  it('classifies brilliant moves at threshold boundaries', () => {
    expect(
      classifyMove({
        ...base,
        isSacrifice: true,
        winLoss: 2.5,
        winBefore: 92,
        winAfter: 45,
        secondBestGap: 3,
      })
    ).toBe('brilliant');
    // Exceeding winLoss boundary falls out of brilliant
    expect(
      classifyMove({
        ...base,
        isSacrifice: true,
        winLoss: 2.51,
        winBefore: 60,
        winAfter: 57,
        secondBestGap: 5,
      })
    ).toBe('good');
  });

  it('classifies great moves at threshold boundaries', () => {
    expect(
      classifyMove({
        ...base,
        winLoss: 1.0,
        winBefore: 92,
        winAfter: 35,
        secondBestGap: 11,
        isOnlyMove: false,
      })
    ).toBe('great');
    // Only legal move should not be classified as great
    expect(
      classifyMove({
        ...base,
        winLoss: 0,
        isBest: true,
        winBefore: 60,
        winAfter: 60,
        secondBestGap: 20,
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
