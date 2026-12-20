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
 * Aggregate per-move accuracy scores cleanly.
 */
export function aggregateAccuracy(moveWinLosses: number[]): number {
  if (moveWinLosses.length === 0) return 100;
  const scores = moveWinLosses.map(moveAccuracyFromWinLoss);
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  return Math.round(avg * 10) / 10;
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
  }
> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#22d3ee',
    bg: 'rgba(34, 211, 238, 0.16)',
    shortLabel: '!!',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#60a5fa',
    bg: 'rgba(96, 165, 250, 0.16)',
    shortLabel: '!',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#34d399',
    bg: 'rgba(52, 211, 153, 0.16)',
    shortLabel: '★',
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    color: '#6ee7b7',
    bg: 'rgba(110, 231, 183, 0.12)',
    shortLabel: '✓',
  },
  good: {
    label: 'Good',
    symbol: '·',
    color: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.12)',
    shortLabel: 'Good',
  },
  book: {
    label: 'Book',
    symbol: 'B',
    color: '#d4a373',
    bg: 'rgba(212, 163, 115, 0.16)',
    shortLabel: 'B',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#facc15',
    bg: 'rgba(250, 204, 21, 0.16)',
    shortLabel: '?!',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.16)',
    shortLabel: '?',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#f87171',
    bg: 'rgba(248, 113, 113, 0.18)',
    shortLabel: '??',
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
