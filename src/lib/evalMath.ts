import type { GamePhase, MoveClass, Side } from '../types/chess';

/**
 * Convert Stockfish centipawns (White's perspective) to White's expected Win % (0..100).
 * Uses the standard logistic formula documented publicly by Lichess.
 */
export function cpToWinChance(cp: number): number {
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Convert Stockfish score (cp or mate) from White's perspective into Win % (0..100).
 */
export function scoreToWhiteWinChance(cp: number | null, mate: number | null): number {
  if (mate !== null) {
    if (mate === 0) return 50;
    return mate > 0 ? 100 : 0;
  }
  if (cp !== null) {
    return cpToWinChance(cp);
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
 */
export function aggregateAccuracy(moveWinLosses: number[]): number {
  if (moveWinLosses.length === 0) return 100;
  const scores = moveWinLosses.map(moveAccuracyFromWinLoss);
  const n = scores.length;

  if (n === 1) {
    return Math.round(scores[0] * 10) / 10;
  }

  // Sliding-window volatility weights based on per-move accuracy std dev, clamped to [0.5, 12]
  const windowSize = Math.min(n, Math.max(2, Math.min(8, Math.round(n / 10))));
  const half = Math.floor(windowSize / 2);

  let weightedSum = 0;
  let weightTotal = 0;

  for (let i = 0; i < n; i++) {
    const start = Math.max(0, Math.min(n - windowSize, i - half));
    const end = start + windowSize;
    let sum = 0;
    for (let j = start; j < end; j++) {
      sum += scores[j];
    }
    const mean = sum / windowSize;
    let varianceSum = 0;
    for (let j = start; j < end; j++) {
      const diff = scores[j] - mean;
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
  } = params;

  if (isBook) return 'book';

  // Brilliant: sacrifices material meaningfully, keeps strong position, and wasn't already completely losing
  if (
    isSacrifice &&
    winLoss <= 2.5 &&
    winAfter >= 45 &&
    winBefore <= 92 &&
    (secondBestGap >= 3 || isBest)
  ) {
    return 'brilliant';
  }

  // Great: found the single standout move when #2 was significantly worse
  if (
    (isBest || winLoss <= 1.0) &&
    !isOnlyMove &&
    secondBestGap >= 11 &&
    winAfter >= 35 &&
    winBefore <= 92
  ) {
    return 'great';
  }

  if (isBest || winLoss <= 0.8) return 'best';
  if (winLoss <= 2.5) return 'excellent';
  if (winLoss <= 5.5) return 'good';
  if (winLoss <= 10.5) return 'inaccuracy';
  if (winLoss <= 20.0) return 'mistake';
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
    color: '#26c2e0',
    bg: 'rgba(38, 194, 224, 0.24)',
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
    color: '#b8bcc4',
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
  blunder: 0,
});
