import { Chess } from 'chess.js';
import type { EngineLine, PositionAnalysis, Side } from '../types/chess';
import { scoreToWhiteWinChance } from './evalMath';

export interface TablebaseMoveEntry {
  uci: string;
  san: string;
  category: 'win' | 'loss' | 'draw' | 'cursed-win' | 'blessed-loss' | 'maybe-win' | 'maybe-loss' | 'unknown';
  dtm: number | null;
  dtz?: number | null;
}

export interface TablebaseApiResponse {
  category: TablebaseMoveEntry['category'];
  dtm: number | null;
  dtz?: number | null;
  moves: TablebaseMoveEntry[];
}

export function countPiecesOnBoard(fen: string): number {
  const boardPart = fen.split(' ')[0] ?? '';
  let count = 0;
  for (const ch of boardPart) {
    if ('pnbrqkPNBRQK'.includes(ch)) count++;
  }
  return count;
}

function categoryToWhiteScore(
  category: TablebaseMoveEntry['category'],
  dtm: number | null,
  sideToMove: Side
): { scoreCp: number | null; scoreMate: number | null } {
  const sign = sideToMove === 'w' ? 1 : -1;
  if (category === 'win' || category === 'maybe-win') {
    if (dtm !== null && dtm !== 0) {
      const mateMoves = Math.max(1, Math.ceil(Math.abs(dtm) / 2));
      return { scoreCp: null, scoreMate: sign * mateMoves };
    }
    return { scoreCp: sign * 1500, scoreMate: null };
  }
  if (category === 'loss' || category === 'maybe-loss') {
    if (dtm !== null && dtm !== 0) {
      const mateMoves = Math.max(1, Math.ceil(Math.abs(dtm) / 2));
      return { scoreCp: null, scoreMate: -sign * mateMoves };
    }
    return { scoreCp: -sign * 1500, scoreMate: null };
  }
  return { scoreCp: 0, scoreMate: null };
}

/**
 * Convert a Lichess 7-piece Syzygy tablebase JSON payload into PositionAnalysis.
 * Note: in Lichess tablebase API, each move's `category` is from the *opponent's*
 * perspective after that move is played (so a move with `category: 'loss'` wins for `sideToMove`).
 */
export function parseTablebaseResponse(
  fen: string,
  data: TablebaseApiResponse
): PositionAnalysis | null {
  if (!data || !Array.isArray(data.moves) || data.moves.length === 0) {
    return null;
  }

  let turn: Side = 'w';
  try {
    turn = new Chess(fen).turn();
  } catch {
    return null;
  }

  const oppTurn: Side = turn === 'w' ? 'b' : 'w';
  const lines: EngineLine[] = data.moves.slice(0, 2).map((mv) => {
    const { scoreCp, scoreMate } = categoryToWhiteScore(mv.category, mv.dtm, oppTurn);
    return {
      pv: [mv.uci],
      sanPv: [mv.san],
      scoreCp,
      scoreMate,
      winChance: scoreToWhiteWinChance(scoreCp, scoreMate),
      depth: 99,
    };
  });

  const top = lines[0];
  return {
    fen,
    lines,
    bestMoveUci: top.pv[0] ?? null,
    bestMoveSan: top.sanPv[0] ?? null,
    winChanceWhite: top.winChance,
    scoreCpWhite: top.scoreCp,
    scoreMateWhite: top.scoreMate,
  };
}

export async function queryLichessTablebase(fen: string): Promise<PositionAnalysis | null> {
  if (countPiecesOnBoard(fen) > 7) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);

  try {
    const res = await fetch(
      `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as TablebaseApiResponse;
    return parseTablebaseResponse(fen, data);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
