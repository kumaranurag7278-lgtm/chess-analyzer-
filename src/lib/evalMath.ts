import type { GamePhase, MoveClass, Side } from '../types/chess';

export const CLASSIFICATION_CONFIG = {
  fixedWinChanceCoeff: 0.00368208,
  cpClamp: 1500,
  ratingWinChanceBreakpoints: [
    { rating: 800, coeff: 0.0022 },
    { rating: 1200, coeff: 0.0028 },
    { rating: 1600, coeff: 0.0032 },
    { rating: 2000, coeff: 0.0035 },
    { rating: 2300, coeff: 0.00368208 },
  ] as const,
  brilliant: {
    maxWinLoss: 2.5,
    minWinAfter: 50,
    minSacrificeDeficit: 2,
  },
  great: {
    maxWinLoss: 1.0,
    minSecondBestGap: 15,
    minWinAfter: 35,
    winningBandMin: 65,
    losingBandMax: 35,
  },
  best: {
    maxWinLoss: 0.8,
  },
  excellent: {
    maxWinLoss: 2.5,
  },
  good: {
    maxWinLoss: 5.5,
  },
  inaccuracy: {
    maxWinLoss: 10.5,
  },
  mistake: {
    maxWinLoss: 20.0,
  },
  miss: {
    minOpponentPrevWinLoss: 10,
    minWinBefore: 65,
    minWinLossExclusive: 5.5,
    maxWinLoss: 20.0,
    maxWinAfterExclusive: 60,
  },
} as const;

export function parseElo(elo?: string | number | null): number | null {
  if (elo === undefined || elo === null || elo === '') return null;
  const n = typeof elo === 'number' ? elo : Number(elo);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function getCoeffForRating(rating?: number | null): number {
  if (rating === undefined || rating === null || !Number.isFinite(rating)) {
    return CLASSIFICATION_CONFIG.fixedWinChanceCoeff;
  }
  const points = CLASSIFICATION_CONFIG.ratingWinChanceBreakpoints;
  if (rating <= points[0].rating) return points[0].coeff;
  const last = points[points.length - 1];
  if (rating >= last.rating) return last.coeff;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (rating >= p0.rating && rating <= p1.rating) {
      const t = (rating - p0.rating) / (p1.rating - p0.rating);
      return p0.coeff + t * (p1.coeff - p0.coeff);
    }
  }
  return CLASSIFICATION_CONFIG.fixedWinChanceCoeff;
}

/**
 * Convert Stockfish centipawns (White's perspective) to White's expected Win % (0..100)
 * using a rating-adjusted logistic curve. Falls back to the fixed Lichess curve when
 * rating is missing.
 */
export function winChanceForRating(cp: number, rating?: number | null): number {
  const clamped = Math.max(
    -CLASSIFICATION_CONFIG.cpClamp,
    Math.min(CLASSIFICATION_CONFIG.cpClamp, cp)
  );
  const coeff = getCoeffForRating(rating);
  return 50 + 50 * (2 / (1 + Math.exp(-coeff * clamped)) - 1);
}

/**
 * Convert Stockfish centipawns (White's perspective) to White's expected Win % (0..100).
 * Uses the standard logistic formula documented publicly by Lichess.
 */
export function cpToWinChance(cp: number): number {
  return winChanceForRating(cp);
}

/**
 * Convert Stockfish score (cp or mate) from White's perspective into Win % (0..100).
 * When rating is provided, uses the rating-adjusted logistic curve.
 */
export function scoreToWhiteWinChance(
  cp: number | null,
  mate: number | null,
  rating?: number | null
): number {
  if (mate !== null) {
    if (mate === 0) return 50;
    return mate > 0 ? 100 : 0;
  }
  if (cp !== null) {
    return winChanceForRating(cp, rating);
  }
  return 50;
}

/**
 * Convert White's win% to the perspective of the given side.
 */
export function winChanceForSide(whiteWin: number, side: Side): number {
  return side === 'w' ? whiteWin : 100 - whiteWin;
}

/**
 * Format evaluation score cleanly for UI badges & eval bar.
 */
export function formatEval(cp: number | null, mate: number | null, whiteWin?: number): string {
  if (mate !== null) {
    if (mate === 0) {
      if (whiteWin !== undefined && whiteWin >= 99) return '1-0';
      if (whiteWin !== undefined && whiteWin <= 1) return '0-1';
      return '#';
    }
    const abs = Math.abs(Math.round(mate));
    return mate > 0 ? `M${abs}` : `-M${abs}`;
  }
  if (cp === null) return '0.0';
  const pawns = cp / 100;
  const rounded = Math.abs(pawns) >= 10 ? pawns.toFixed(0) : pawns.toFixed(1);
  return pawns > 0 ? `+${rounded}` : rounded;
}

/**
 * Convert a single move's Win% drop into a 0..100 accuracy score (Lichess curve).
 */
export function moveAccuracyFromWinLoss(winLoss: number): number {
  if (winLoss <= 0) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

/**
 * Aggregate per-move accuracy scores using Lichess's method:
 * blend of the sliding-window volatility-weighted mean and the harmonic mean.
 * Volatility weights come from the standard deviation of the player's Win%
 * sequence (`winChances`) in a sliding window of size clamp(floor(n / 10), 2, 8).
 */
export function aggregateAccuracy(
  moveWinLosses: number[],
  winChances?: number[]
): number {
  if (moveWinLosses.length === 0) return 100;
  const scores = moveWinLosses.map(moveAccuracyFromWinLoss);
  const n = scores.length;

  if (n === 1) {
    return Math.round(scores[0] * 10) / 10;
  }

  const volatilitySeries =
    winChances && winChances.length === n ? winChances : scores;

  // Sliding-window volatility weights from Win% std dev, clamped to [0.5, 12]
  const windowSize = Math.min(n, Math.max(2, Math.min(8, Math.floor(n / 10))));
  const half = Math.floor(windowSize / 2);

  let weightedSum = 0;
  let weightTotal = 0;

  for (let i = 0; i < n; i++) {
    const start = Math.max(0, Math.min(n - windowSize, i - half));
    const end = start + windowSize;
    let sum = 0;
    for (let j = start; j < end; j++) {
      sum += volatilitySeries[j];
    }
    const mean = sum / windowSize;
    let varianceSum = 0;
    for (let j = start; j < end; j++) {
      const diff = volatilitySeries[j] - mean;
      varianceSum += diff * diff;
    }
    const stdDev = Math.sqrt(varianceSum / windowSize);
    const weight = Math.max(0.5, Math.min(12, stdDev));

    weightedSum += scores[i] * weight;
    weightTotal += weight;
  }

  const volatilityWeightedMean = weightTotal > 0 ? weightedSum / weightTotal : 0;

  // Harmonic mean penalizes severe single-move blunders more strongly than a plain average
  let invSum = 0;
  for (let i = 0; i < n; i++) {
    invSum += 1 / Math.max(scores[i], 1e-6);
  }
  const harmonicMean = invSum > 0 ? n / invSum : 0;

  const blended = (volatilityWeightedMean + harmonicMean) / 2;
  return Math.round(Math.max(0, Math.min(100, blended)) * 10) / 10;
}

export type OutcomeCategory = 'winning' | 'equal' | 'losing';

export function getOutcomeCategory(winChance: number): OutcomeCategory {
  if (winChance >= CLASSIFICATION_CONFIG.great.winningBandMin) return 'winning';
  if (winChance <= CLASSIFICATION_CONFIG.great.losingBandMax) return 'losing';
  return 'equal';
}

/**
 * Classify a move using Win% lost, MultiPV #2 gap, book status, and sacrifice flag.
 */
export function classifyMove(params: {
  winLoss: number;
  winBefore: number;
  winAfter: number;
  isBest: boolean;
  isBook: boolean;
  isSacrifice: boolean;
  secondBestGap: number;
  isOnlyMove: boolean;
  playedUci: string;
  bestUci: string | null;
  prevOpponentWinLoss?: number | null;
}): MoveClass {
  const {
    winLoss,
    winBefore,
    winAfter,
    isBest,
    isBook,
    isSacrifice,
    secondBestGap,
    isOnlyMove,
    prevOpponentWinLoss = 0,
  } = params;

  if (isBook) return 'book';

  // Brilliant: real piece sacrifice that is best or loses <= 2.5 Win% and maintains >= 50% win chance
  if (
    isSacrifice &&
    (isBest || winLoss <= CLASSIFICATION_CONFIG.brilliant.maxWinLoss) &&
    winAfter >= CLASSIFICATION_CONFIG.brilliant.minWinAfter
  ) {
    return 'brilliant';
  }

  // Great: only good move — large gap to #2 and second-best move drops into a worse outcome category
  const secondBestWin = winBefore - secondBestGap;
  if (
    (isBest || winLoss <= CLASSIFICATION_CONFIG.great.maxWinLoss) &&
    !isOnlyMove &&
    secondBestGap >= CLASSIFICATION_CONFIG.great.minSecondBestGap &&
    winAfter >= CLASSIFICATION_CONFIG.great.minWinAfter &&
    getOutcomeCategory(winBefore) !== getOutcomeCategory(secondBestWin)
  ) {
    return 'great';
  }

  if (isBest || winLoss <= CLASSIFICATION_CONFIG.best.maxWinLoss) return 'best';
  if (winLoss <= CLASSIFICATION_CONFIG.excellent.maxWinLoss) return 'excellent';
  if (winLoss <= CLASSIFICATION_CONFIG.good.maxWinLoss) return 'good';

  // Miss: opponent just lost >= 10 Win%, mover had >= 65% win chance, lost > 5.5 and <= 20, and ended < 60%
  if (
    (prevOpponentWinLoss ?? 0) >= CLASSIFICATION_CONFIG.miss.minOpponentPrevWinLoss &&
    winBefore >= CLASSIFICATION_CONFIG.miss.minWinBefore &&
    winLoss > CLASSIFICATION_CONFIG.miss.minWinLossExclusive &&
    winLoss <= CLASSIFICATION_CONFIG.miss.maxWinLoss &&
    winAfter < CLASSIFICATION_CONFIG.miss.maxWinAfterExclusive
  ) {
    return 'miss';
  }

  if (winLoss <= CLASSIFICATION_CONFIG.inaccuracy.maxWinLoss) return 'inaccuracy';
  if (winLoss <= CLASSIFICATION_CONFIG.mistake.maxWinLoss) return 'mistake';
  return 'blunder';
}

/**
 * Detect game phase from piece count (excluding kings and pawns) and ply number.
 */
export function detectPhase(fen: string, ply: number): GamePhase {
  const boardPart = fen.split(' ')[0];
  let nonPawnMaterial = 0;
  let queens = 0;
  for (const ch of boardPart) {
    const lower = ch.toLowerCase();
    if (lower === 'q') {
      nonPawnMaterial += 9;
      queens++;
    } else if (lower === 'r') {
      nonPawnMaterial += 5;
    } else if (lower === 'b' || lower === 'n') {
      nonPawnMaterial += 3;
    }
  }
  if (nonPawnMaterial <= 16 || (queens === 0 && nonPawnMaterial <= 22)) {
    return 'endgame';
  }
  if (ply <= 18 && nonPawnMaterial >= 44) {
    return 'opening';
  }
  return 'middlegame';
}

export const ORDERED_MOVE_CLASSES: readonly MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export const CLASS_META: Record<
  MoveClass,
  {
    label: string;
    symbol: string;
    color: string;
    bg: string;
    shortLabel: string;
    legend: string;
  }
> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#1baca6',
    bg: 'rgba(27, 172, 166, 0.24)',
    shortLabel: '!!',
    legend: 'A great sacrifice that keeps or improves your advantage.',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#5c8bb0',
    bg: 'rgba(92, 139, 176, 0.24)',
    shortLabel: '!',
    legend: 'Found the only strong move in a critical position.',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#81b64c',
    bg: 'rgba(129, 182, 76, 0.24)',
    shortLabel: '★',
    legend: 'The engine’s top-ranked move in this position.',
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    color: '#B8BCC4',
    bg: 'rgba(184, 188, 196, 0.24)',
    shortLabel: '✓',
    legend: 'Almost as strong as the best move.',
  },
  good: {
    label: 'Good',
    symbol: '✓',
    color: '#8ea576',
    bg: 'rgba(142, 165, 118, 0.22)',
    shortLabel: '✓',
    legend: 'Solid move that keeps the position playable.',
  },
  book: {
    label: 'Book',
    symbol: '📖',
    color: '#d5a47d',
    bg: 'rgba(213, 164, 125, 0.24)',
    shortLabel: '📖',
    legend: 'Standard opening theory move.',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f7c631',
    bg: 'rgba(247, 198, 49, 0.24)',
    shortLabel: '?!',
    legend: 'Slightly weakens your position or misses a better option.',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#e58f2a',
    bg: 'rgba(229, 143, 42, 0.26)',
    shortLabel: '?',
    legend: 'Drops meaningful winning chances.',
  },
  miss: {
    label: 'Miss',
    symbol: 'X',
    color: '#E0719C',
    bg: 'rgba(224, 113, 156, 0.26)',
    shortLabel: 'X',
    legend: "Missed the chance to punish your opponent's mistake.",
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#b01c1c',
    bg: 'rgba(176, 28, 28, 0.30)',
    shortLabel: '??',
    legend: 'Serious error that swings the game or loses material.',
  },
};

export const EMPTY_CLASS_COUNTS = (): Record<MoveClass, number> => ({
  brilliant: 0,
  great: 0,
  best: 0,
  excellent: 0,
  good: 0,
  book: 0,
  inaccuracy: 0,
  mistake: 0,
  miss: 0,
  blunder: 0,
});

/**
 * WCAG AA-compliant text foreground color for move classifications on dark panel surfaces.
 */
export function classTextColor(cls: MoveClass): string {
  if (cls === 'blunder') return '#F87171';
  if (cls === 'great') return '#7BAAD0';
  return CLASS_META[cls].color;
}
