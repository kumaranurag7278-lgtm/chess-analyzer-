import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type {
  AnalyzedMove,
  EngineLine,
  GameReport,
  LoadedGame,
  MoveClass,
  PositionAnalysis,
  RankUpTip,
  Side,
  SideStats,
  TacticalFact,
} from '../types/chess';
import {
  aggregateAccuracy,
  CLASSIFICATION_CONFIG,
  classifyMove,
  detectPhase,
  EMPTY_CLASS_COUNTS,
  scoreToWhiteWinChance,
  winChanceForSide,
} from './evalMath';
import { findDeepestOpening } from '../data/openings';

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const CENTER_SQUARES: Square[] = ['d4', 'd5', 'e4', 'e5'];
const FILES = 'abcdefgh';

function opp(side: Side): Side {
  return side === 'w' ? 'b' : 'w';
}

function sqToCoords(sq: string): [number, number] {
  return [FILES.indexOf(sq[0]), parseInt(sq[1], 10) - 1];
}

function coordsToSq(f: number, r: number): Square | null {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return `${FILES[f]}${r + 1}` as Square;
}

function countMaterial(chess: Chess, side: Side): number {
  let total = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (p && p.color === side) total += PIECE_VALUE[p.type];
    }
  }
  return total;
}

/**
 * Pure geometric attacker finder for a given square & color (ignores pins, fast & version-safe).
 */
function getAttackers(chess: Chess, targetSq: Square, attackerColor: Side): Array<{ square: Square; type: PieceSymbol }> {
  const [tf, tr] = sqToCoords(targetSq);
  const res: Array<{ square: Square; type: PieceSymbol }> = [];

  // Pawn attacks
  const pawnDir = attackerColor === 'w' ? -1 : 1; // pawn sits behind target relative to advance
  for (const df of [-1, 1]) {
    const sq = coordsToSq(tf + df, tr + pawnDir);
    if (sq) {
      const p = chess.get(sq);
      if (p && p.color === attackerColor && p.type === 'p') {
        res.push({ square: sq, type: 'p' });
      }
    }
  }

  // Knight attacks
  const knightMoves = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [df, dr] of knightMoves) {
    const sq = coordsToSq(tf + df, tr + dr);
    if (sq) {
      const p = chess.get(sq);
      if (p && p.color === attackerColor && p.type === 'n') {
        res.push({ square: sq, type: 'n' });
      }
    }
  }

  // King attacks
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (df === 0 && dr === 0) continue;
      const sq = coordsToSq(tf + df, tr + dr);
      if (sq) {
        const p = chess.get(sq);
        if (p && p.color === attackerColor && p.type === 'k') {
          res.push({ square: sq, type: 'k' });
        }
      }
    }
  }

  // Orthogonal sliders (R, Q)
  const ortho = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [df, dr] of ortho) {
    let f = tf + df;
    let r = tr + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const sq = coordsToSq(f, r)!;
      const p = chess.get(sq);
      if (p) {
        if (p.color === attackerColor && (p.type === 'r' || p.type === 'q')) {
          res.push({ square: sq, type: p.type });
        }
        break;
      }
      f += df;
      r += dr;
    }
  }

  // Diagonal sliders (B, Q)
  const diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const [df, dr] of diag) {
    let f = tf + df;
    let r = tr + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const sq = coordsToSq(f, r)!;
      const p = chess.get(sq);
      if (p) {
        if (p.color === attackerColor && (p.type === 'b' || p.type === 'q')) {
          res.push({ square: sq, type: p.type });
        }
        break;
      }
      f += df;
      r += dr;
    }
  }

  return res;
}

/**
 * Find pieces belonging to `color` that are currently hanging or attacked by a lower-value piece.
 */
export function findHangingPieces(chess: Chess, color: Side): Array<{ square: Square; type: PieceSymbol; by: PieceSymbol; bySq: Square; undefended: boolean }> {
  const results: Array<{ square: Square; type: PieceSymbol; by: PieceSymbol; bySq: Square; undefended: boolean }> = [];
  const enemy = opp(color);
  const board = chess.board();

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p || p.color !== color || p.type === 'k') continue;
      // chess.board() row 0 is rank 8 and row 7 is rank 1
      const sq = coordsToSq(f, 7 - r)!;
      const attackers = getAttackers(chess, sq, enemy);
      if (attackers.length === 0) continue;
      const defenders = getAttackers(chess, sq, color);

      attackers.sort((a, b) => (PIECE_VALUE[a.type] || 100) - (PIECE_VALUE[b.type] || 100));
      const cheapest = attackers[0];
      const cheapestVal = cheapest.type === 'k' ? 10 : PIECE_VALUE[cheapest.type];
      const pieceVal = PIECE_VALUE[p.type];

      if (defenders.length === 0 && (pieceVal >= 3 || cheapest.type !== 'k')) {
        results.push({ square: sq, type: p.type, by: cheapest.type, bySq: cheapest.square, undefended: true });
      } else if (cheapestVal < pieceVal) {
        results.push({ square: sq, type: p.type, by: cheapest.type, bySq: cheapest.square, undefended: false });
      }
    }
  }

  results.sort((a, b) => PIECE_VALUE[b.type] - PIECE_VALUE[a.type]);
  return results;
}

/**
 * Check if the piece sitting on `fromSq` attacks 2+ valuable or undefended enemy pieces (a fork!).
 */
export function detectForkFromSquare(chess: Chess, fromSq: Square, attackerColor: Side): Array<{ square: Square; type: PieceSymbol }> {
  const piece = chess.get(fromSq);
  if (!piece || piece.color !== attackerColor) return [];
  const enemy = opp(attackerColor);
  const board = chess.board();
  const targets: Array<{ square: Square; type: PieceSymbol }> = [];

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p || p.color !== enemy) continue;
      // chess.board() row 0 is rank 8 and row 7 is rank 1
      const sq = coordsToSq(f, 7 - r)!;
      const attackers = getAttackers(chess, sq, attackerColor);
      if (!attackers.some((a) => a.square === fromSq)) continue;

      if (p.type === 'k') {
        targets.push({ square: sq, type: p.type });
      } else {
        const defenders = getAttackers(chess, sq, enemy);
        const valuable = PIECE_VALUE[p.type] > PIECE_VALUE[piece.type];
        const undefended = defenders.length === 0 && PIECE_VALUE[p.type] >= 3;
        if (valuable || undefended) {
          targets.push({ square: sq, type: p.type });
        }
      }
    }
  }

  if (targets.length >= 2) {
    targets.sort((a, b) => (a.type === 'k' ? -1 : b.type === 'k' ? 1 : PIECE_VALUE[b.type] - PIECE_VALUE[a.type]));
    return targets;
  }
  return [];
}

/**
 * Convert UCI PV array into SAN array safely using chess.js.
 */
export function uciLineToSan(startFen: string, uciPv: string[]): string[] {
  const sim = new Chess(startFen);
  const sans: string[] = [];
  for (const uci of uciPv) {
    if (uci.length < 4) break;
    try {
      const m = sim.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: (uci[4] as PieceSymbol) || undefined,
      });
      if (!m) break;
      sans.push(m.san);
    } catch {
      break;
    }
  }
  return sans;
}

/**
 * Simulate the first few moves of a line and inspect material delta for `perspectiveSide`.
 */
function simulateMaterialDelta(fenStart: string, uciLine: string[], perspectiveSide: Side, maxPlies = 6): {
  delta: number;
  capturedPieces: PieceSymbol[];
  firstMoveSan: string | null;
  firstMoveCapture: PieceSymbol | null;
  firstMoveFork: Array<{ square: Square; type: PieceSymbol }>;
  firstMoveTo: Square | null;
  endsInMate: boolean;
} {
  const sim = new Chess(fenStart);
  const startMat = countMaterial(sim, perspectiveSide) - countMaterial(sim, opp(perspectiveSide));
  const capturedPieces: PieceSymbol[] = [];
  let firstMoveSan: string | null = null;
  let firstMoveCapture: PieceSymbol | null = null;
  let firstMoveFork: Array<{ square: Square; type: PieceSymbol }> = [];
  let firstMoveTo: Square | null = null;

  const limit = Math.min(uciLine.length, maxPlies);
  for (let i = 0; i < limit; i++) {
    const uci = uciLine[i];
    if (uci.length < 4) break;
    try {
      const mover = sim.turn();
      const m = sim.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: (uci[4] as PieceSymbol) || undefined,
      });
      if (!m) break;
      if (i === 0) {
        firstMoveSan = m.san;
        firstMoveCapture = m.captured ?? null;
        firstMoveTo = m.to;
        firstMoveFork = detectForkFromSquare(sim, m.to, mover as Side);
      }
      if (m.captured && mover !== perspectiveSide) {
        capturedPieces.push(m.captured);
      }
    } catch {
      break;
    }
  }

  const endMat = countMaterial(sim, perspectiveSide) - countMaterial(sim, opp(perspectiveSide));
  return {
    delta: endMat - startMat,
    capturedPieces,
    firstMoveSan,
    firstMoveCapture,
    firstMoveFork,
    firstMoveTo,
    endsInMate: sim.isCheckmate(),
  };
}

const SEE_PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

/**
 * Compute maximum material (in pawn units) `turn` can gain by initiating captures on `sq`
 * using iterative swap-list Static Exchange Evaluation (SEE).
 */
function seeCaptureGain(
  chess: Chess,
  sq: Square,
  turn: Side,
  useLegalFirstPly = false
): number {
  const target = chess.get(sq);
  if (!target || target.color === turn) return 0;

  const sim = new Chess(chess.fen());
  const gains: number[] = [];
  let sideToMove: Side = turn;
  let victimType: PieceSymbol = target.type;

  const getPlyAttackers = (isFirstPly: boolean): Array<{ square: Square; type: PieceSymbol }> => {
    if (isFirstPly && useLegalFirstPly) {
      const seenFrom = new Set<Square>();
      const legal: Array<{ square: Square; type: PieceSymbol }> = [];
      for (const mv of sim.moves({ verbose: true })) {
        if (mv.to === sq && !seenFrom.has(mv.from)) {
          seenFrom.add(mv.from);
          legal.push({ square: mv.from, type: mv.piece });
        }
      }
      return legal;
    }
    return getAttackers(sim, sq, sideToMove);
  };

  for (let ply = 0; ply < 16; ply++) {
    const attackers = getPlyAttackers(ply === 0);
    if (attackers.length === 0) break;

    attackers.sort((a, b) => SEE_PIECE_VALUE[a.type] - SEE_PIECE_VALUE[b.type]);
    const chosen = attackers[0];

    // King cannot legally capture on a square defended by the opponent
    if (chosen.type === 'k' && getAttackers(sim, sq, opp(sideToMove)).length > 0) {
      break;
    }

    gains.push(PIECE_VALUE[victimType]);
    if (chosen.type === 'k') {
      break;
    }

    sim.remove(chosen.square);
    sim.remove(sq);
    sim.put({ type: chosen.type, color: sideToMove }, sq);

    victimType = chosen.type;
    sideToMove = opp(sideToMove);
  }

  let bestAfter = 0;
  for (let k = gains.length - 1; k >= 0; k--) {
    bestAfter = Math.max(0, gains[k] - bestAfter);
  }
  return bestAfter;
}

/**
 * Inspect whether a move leaves material sacrificed (used for Brilliant `!!` detection).
 * Uses Static Exchange Evaluation (SEE): after the best capture sequence, the mover ends up
 * at least 2 points of material down.
 */
export function detectSacrifice(fenBefore: string, moveUci: string, side: Side): boolean {
  const before = new Chess(fenBefore);
  const from = moveUci.slice(0, 2) as Square;
  const to = moveUci.slice(2, 4) as Square;
  const pieceBefore = before.get(from);
  if (!pieceBefore || PIECE_VALUE[pieceBefore.type] < 3) return false;

  const after = new Chess(fenBefore);
  try {
    const m = after.move({
      from,
      to,
      promotion: (moveUci[4] as PieceSymbol) || undefined,
    });
    if (!m) return false;

    const enemy = opp(side);
    const minDeficit = CLASSIFICATION_CONFIG.brilliant.minSacrificeDeficit;

    // 1. Direct SEE on destination square `to`: initial gain minus opponent's SEE reply
    const initialGain = m.captured ? PIECE_VALUE[m.captured] : 0;
    const replyGain = seeCaptureGain(after, to, enemy, true);
    if (initialGain - replyGain <= -minDeficit) {
      return true;
    }

    // 2. Non-capture move that newly leaves another valuable piece (>= 3) en prise by >= minDeficit
    if (!m.captured) {
      const board = after.board();
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const p = board[r][f];
          if (!p || p.color !== side || PIECE_VALUE[p.type] < 3) continue;
          const sq = coordsToSq(f, 7 - r)!;
          if (sq === to) continue;
          const afterLoss = seeCaptureGain(after, sq, enemy, true);
          if (afterLoss >= minDeficit) {
            const beforeLoss = seeCaptureGain(before, sq, enemy, false);
            if (beforeLoss < minDeficit) {
              return true;
            }
          }
        }
      }
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Detect simple positional facts about a move (development, castling, center, passed pawn, etc.).
 */
function detectPositionalFacts(fenBefore: string, fenAfter: string, uci: string, san: string, side: Side, phase: string): TacticalFact[] {
  const facts: TacticalFact[] = [];
  const before = new Chess(fenBefore);
  const after = new Chess(fenAfter);
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const movedPiece = before.get(from);

  if (san === 'O-O' || san === 'O-O-O') {
    facts.push({
      kind: 'castle',
      label: 'King safety',
      detail: san === 'O-O' ? 'Castles kingside, tucking the king to safety and activating the rook.' : 'Castles queenside, protecting the king and bringing the rook to the center.',
      squares: [to],
    });
    return facts;
  }

  if (movedPiece?.type === 'p' && uci.length === 5) {
    facts.push({
      kind: 'promotion',
      label: 'Promotion',
      detail: `Promotes the pawn into a ${PIECE_NAME[uci[4] as PieceSymbol]}.`,
      squares: [to],
    });
  }

  if (after.isCheckmate()) {
    facts.push({
      kind: 'mate',
      label: 'Checkmate',
      detail: `Delivers checkmate with ${san}!`,
      squares: [to],
    });
    return facts;
  }

  if (after.isCheck()) {
    facts.push({
      kind: 'check',
      label: 'Check',
      detail: `Forces the ${opp(side) === 'w' ? 'White' : 'Black'} king to respond to check.`,
      squares: [to],
    });
  }

  // Opening development
  if (phase === 'opening' && movedPiece && (movedPiece.type === 'n' || movedPiece.type === 'b')) {
    const startRank = side === 'w' ? '1' : '8';
    if (from[1] === startRank && to[1] !== startRank) {
      facts.push({
        kind: 'development',
        label: 'Develops a piece',
        detail: `Brings the ${PIECE_NAME[movedPiece.type]} off the back rank into the game.`,
        squares: [to],
      });
    }
  }

  // Center control
  if (CENTER_SQUARES.includes(to)) {
    facts.push({
      kind: 'center',
      label: 'Controls the center',
      detail: `Places a ${movedPiece ? PIECE_NAME[movedPiece.type] : 'piece'} directly on the central square ${to}.`,
      squares: [to],
    });
  }

  // Fork detection
  const forkTargets = detectForkFromSquare(after, to, side);
  if (forkTargets.length >= 2) {
    const targetNames = forkTargets.slice(0, 2).map((t) => `${PIECE_NAME[t.type]} on ${t.square}`);
    facts.push({
      kind: 'fork',
      label: 'Fork',
      detail: `Simultaneously attacks the ${targetNames[0]} and the ${targetNames[1]}.`,
      squares: [to, ...forkTargets.map((t) => t.square)],
    });
  }

  return facts;
}

/**
 * Analyze a single move using before & after Stockfish evaluations to produce full coaching data.
 */
export function buildAnalyzedMove(params: {
  move: LoadedGame['moves'][number];
  evalBefore: PositionAnalysis;
  evalAfter: PositionAnalysis;
  isBook: boolean;
  openingInfo: { eco: string; name: string } | null;
  moverRating?: number | null;
  prevOpponentWinLoss?: number | null;
}): AnalyzedMove {
  const {
    move,
    evalBefore,
    evalAfter,
    isBook,
    openingInfo,
    moverRating = null,
    prevOpponentWinLoss = null,
  } = params;
  const side = move.side;
  const enemy = opp(side);

  const line1: EngineLine | undefined = evalBefore.lines[0];
  const line2: EngineLine | undefined = evalBefore.lines[1];

  const bestMoveUci = evalBefore.bestMoveUci;
  const bestMoveSan = evalBefore.bestMoveSan;
  const isBest = bestMoveUci !== null && move.uci === bestMoveUci;

  // Win% from mover's perspective (rating-adjusted when moverRating is provided)
  const winBeforeWhite =
    evalBefore.scoreCpWhite !== null || evalBefore.scoreMateWhite !== null
      ? scoreToWhiteWinChance(evalBefore.scoreCpWhite, evalBefore.scoreMateWhite, moverRating)
      : evalBefore.winChanceWhite;
  const winAfterWhite =
    evalAfter.scoreCpWhite !== null || evalAfter.scoreMateWhite !== null
      ? scoreToWhiteWinChance(evalAfter.scoreCpWhite, evalAfter.scoreMateWhite, moverRating)
      : evalAfter.winChanceWhite;

  const bestWinForMover = winChanceForSide(winBeforeWhite, side);
  const actualWinForMover = winChanceForSide(winAfterWhite, side);
  const rawWinLoss = Math.max(0, bestWinForMover - actualWinForMover);
  const winLoss = isBest ? 0 : Math.round(rawWinLoss * 10) / 10;

  // Gap between #1 and #2 move from mover's perspective
  const line1WinWhite = line1
    ? line1.scoreCp !== null || line1.scoreMate !== null
      ? scoreToWhiteWinChance(line1.scoreCp, line1.scoreMate, moverRating)
      : line1.winChance
    : 50;
  const line2WinWhite = line2
    ? line2.scoreCp !== null || line2.scoreMate !== null
      ? scoreToWhiteWinChance(line2.scoreCp, line2.scoreMate, moverRating)
      : line2.winChance
    : 50;
  const secondBestGap =
    line1 && line2
      ? Math.max(0, winChanceForSide(line1WinWhite, side) - winChanceForSide(line2WinWhite, side))
      : 0;

  // Only legal move check
  const beforeChess = new Chess(move.fenBefore);
  const isOnlyMove = beforeChess.moves().length === 1;

  // Sacrifice check for Brilliant detection
  const isSacrifice = detectSacrifice(move.fenBefore, move.uci, side);

  const classification: MoveClass = classifyMove({
    winLoss,
    winBefore: bestWinForMover,
    winAfter: actualWinForMover,
    isBest,
    isBook,
    isSacrifice,
    secondBestGap,
    isOnlyMove,
    playedUci: move.uci,
    bestUci: bestMoveUci,
    prevOpponentWinLoss,
  });

  const phase = detectPhase(move.fenBefore, move.ply);

  // Extract refutation line (opponent's best reply after user's move)
  const refutationLineUci = evalAfter.lines[0]?.pv ?? [];
  const refutationLineSan = evalAfter.lines[0]?.sanPv ?? [];
  const bestLineUci = line1?.pv ?? [];
  const bestLineSan = line1?.sanPv ?? [];

  // Run Detective on played move & best move
  const facts: TacticalFact[] = detectPositionalFacts(move.fenBefore, move.fenAfter, move.uci, move.san, side, phase);
  const bestFacts: TacticalFact[] = [];

  if (isBook && openingInfo) {
    facts.unshift({
      kind: 'book',
      label: 'Theory move',
      detail: `Standard line in the ${openingInfo.name} (${openingInfo.eco}).`,
    });
  }

  // Hanging pieces created by played move
  const afterChess = new Chess(move.fenAfter);
  const hangingBefore = findHangingPieces(beforeChess, side);
  const hangingAfter = findHangingPieces(afterChess, side);
  const newlyHanging = hangingAfter.filter(
    (h) => !hangingBefore.some((b) => b.square === h.square && b.type === h.type)
  );

  if (newlyHanging.length > 0 && !isBook) {
    const top = newlyHanging[0];
    if (classification === 'brilliant') {
      facts.unshift({
        kind: 'sacrifice',
        label: 'Brilliant sacrifice',
        detail: `Leaves the ${PIECE_NAME[top.type]} on ${top.square} offered for tactical compensation.`,
        squares: [top.square],
      });
    } else if (
      classification === 'inaccuracy' ||
      classification === 'mistake' ||
      classification === 'miss' ||
      classification === 'blunder'
    ) {
      facts.unshift({
        kind: 'hanging',
        label: top.undefended ? 'Hanging piece' : 'Bad trade',
        detail: top.undefended
          ? `Leaves the ${PIECE_NAME[top.type]} on ${top.square} undefended against the ${PIECE_NAME[top.by]} on ${top.bySq}.`
          : `Lets the enemy ${PIECE_NAME[top.by]} on ${top.bySq} attack the higher-value ${PIECE_NAME[top.type]} on ${top.square}.`,
        squares: [top.square, top.bySq],
        arrow: [top.bySq, top.square, 'red'],
      });
    }
  }

  // Analyze refutation material & mate consequences (even 6-ply horizon so captures include opponent recapture)
  const refSim = simulateMaterialDelta(move.fenAfter, refutationLineUci, side, 6);
  const bestSim = bestMoveUci ? simulateMaterialDelta(move.fenBefore, bestLineUci, side, 6) : null;

  if (evalAfter.scoreMateWhite !== null && !afterChess.isCheckmate()) {
    const mateForMover = side === 'w' ? evalAfter.scoreMateWhite : -evalAfter.scoreMateWhite;
    if (mateForMover < 0) {
      facts.unshift({
        kind: 'mate',
        label: `Allows mate in ${Math.abs(mateForMover)}`,
        detail: `${enemy === 'w' ? 'White' : 'Black'} now has a forced checkmate in ${Math.abs(mateForMover)} move${Math.abs(mateForMover) === 1 ? '' : 's'} starting with ${refutationLineSan[0] ?? 'a forcing check'}.`,
      });
    } else if (mateForMover > 0) {
      facts.unshift({
        kind: 'mate',
        label: `Mate in ${mateForMover}`,
        detail: `Keeps a forced checkmate in ${mateForMover} move${mateForMover === 1 ? '' : 's'}!`,
      });
    }
  } else if (evalBefore.scoreMateWhite !== null && evalBefore.scoreMateWhite !== 0 && evalAfter.scoreMateWhite === null) {
    const oldMateForMover = side === 'w' ? evalBefore.scoreMateWhite : -evalBefore.scoreMateWhite;
    if (oldMateForMover > 0) {
      facts.unshift({
        kind: 'mate',
        label: 'Missed forced mate',
        detail: `There was a forced checkmate in ${oldMateForMover} starting with ${bestMoveSan}.`,
      });
    }
  }

  const isErrorClass =
    classification === 'inaccuracy' ||
    classification === 'mistake' ||
    classification === 'miss' ||
    classification === 'blunder';

  if (refSim.firstMoveFork.length >= 2 && isErrorClass) {
    const tNames = refSim.firstMoveFork.slice(0, 2).map((t) => `${PIECE_NAME[t.type]} on ${t.square}`);
    facts.unshift({
      kind: 'fork',
      label: 'Walks into a fork',
      detail: `Allows ${refSim.firstMoveSan}, attacking your ${tNames[0]} and ${tNames[1]} at the same time.`,
      squares: refSim.firstMoveTo ? [refSim.firstMoveTo, ...refSim.firstMoveFork.map((t) => t.square)] : undefined,
    });
  } else if (refSim.delta <= -2 && isErrorClass) {
    const lostPiece = refSim.capturedPieces[0] ? PIECE_NAME[refSim.capturedPieces[0]] : 'material';
    facts.unshift({
      kind: 'material_loss',
      label: `Loses ~${Math.abs(refSim.delta)} points`,
      detail: `After ${refutationLineSan.slice(0, 3).join(' ')}, you lose a ${lostPiece} (about ${Math.abs(refSim.delta)} points of material).`,
    });
  }

  // Analyze why the best move was better
  if (bestMoveUci && bestMoveSan && !isBest) {
    const bestAfter = new Chess(move.fenBefore);
    try {
      const bm = bestAfter.move({
        from: bestMoveUci.slice(0, 2) as Square,
        to: bestMoveUci.slice(2, 4) as Square,
        promotion: (bestMoveUci[4] as PieceSymbol) || undefined,
      });
      if (bm) {
        bestFacts.push(...detectPositionalFacts(move.fenBefore, bestAfter.fen(), bestMoveUci, bestMoveSan, side, phase));
        if (bm.captured) {
          bestFacts.unshift({
            kind: 'capture',
            label: `Captures ${PIECE_NAME[bm.captured]}`,
            detail: `Takes the ${PIECE_NAME[bm.captured]} on ${bm.to}.`,
            squares: [bm.to],
          });
        }
      }
    } catch {
      // ignore
    }
    if (bestSim && bestSim.delta >= 2) {
      bestFacts.unshift({
        kind: 'material_gain',
        label: `Wins ~${bestSim.delta} points`,
        detail: `${bestMoveSan} wins about ${bestSim.delta} points of material.`,
      });
    }
    const bestMateForMover =
      evalBefore.scoreMateWhite !== null && evalBefore.scoreMateWhite !== 0
        ? side === 'w'
          ? evalBefore.scoreMateWhite
          : -evalBefore.scoreMateWhite
        : null;
    if ((bestMateForMover !== null && bestMateForMover > 0) || bestSim?.endsInMate) {
      bestFacts.unshift({
        kind: 'mate',
        label:
          bestMateForMover && bestMateForMover > 0
            ? `Mate in ${bestMateForMover}`
            : 'Forced checkmate',
        detail: `${bestMoveSan} starts a forced checkmate${bestLineSan.length > 1 ? ` (${bestLineSan.slice(0, 4).join(' ')})` : ''}.`,
      });
    }
  }

  // Compose simple, human-readable Headline + Explanation + Better Explanation
  const { headline, explanation, betterExplanation } = composeCoachingText({
    move,
    classification,
    winBefore: bestWinForMover,
    winAfter: actualWinForMover,
    winLoss,
    bestMoveSan,
    bestLineSan,
    refutationLineUci,
    refutationLineSan,
    facts,
    bestFacts,
    openingInfo,
    isBest,
    isSacrifice,
    secondBestGap,
    evalBefore,
    evalAfter,
  });

  // Visual arrows & highlights
  const arrows: AnalyzedMove['arrows'] = [];
  const highlights: AnalyzedMove['highlights'] = [];

  if (bestMoveUci && !isBest && (classification !== 'book' || winLoss >= 5)) {
    arrows.push({
      orig: bestMoveUci.slice(0, 2),
      dest: bestMoveUci.slice(2, 4),
      brush: 'green',
    });
  }
  if (isErrorClass && refutationLineUci[0]) {
    arrows.push({
      orig: refutationLineUci[0].slice(0, 2),
      dest: refutationLineUci[0].slice(2, 4),
      brush:
        classification === 'blunder'
          ? 'deepRed'
          : classification === 'mistake' || classification === 'miss'
          ? 'lightRed'
          : 'yellow',
    });
  } else if (classification === 'brilliant' || classification === 'great' || classification === 'best') {
    arrows.push({
      orig: move.from,
      dest: move.to,
      brush: classification === 'brilliant' ? 'blue' : 'green',
    });
  }

  for (const f of facts.slice(0, 2)) {
    if (f.squares) {
      for (const sq of f.squares.slice(0, 2)) {
        highlights.push({
          square: sq,
          brush:
            classification === 'blunder' || classification === 'mistake' || classification === 'miss'
              ? 'red'
              : classification === 'brilliant'
              ? 'blue'
              : 'yellow',
        });
      }
    }
  }

  const isCritical =
    classification === 'blunder' ||
    classification === 'miss' ||
    classification === 'mistake' ||
    classification === 'brilliant' ||
    classification === 'great';

  return {
    ply: move.ply,
    moveNumber: move.moveNumber,
    side,
    san: move.san,
    uci: move.uci,
    from: move.from,
    to: move.to,
    fenBefore: move.fenBefore,
    fenAfter: move.fenAfter,
    classification,
    winBefore: bestWinForMover,
    winAfter: actualWinForMover,
    winLoss,
    cpWhiteAfter: evalAfter.scoreCpWhite,
    mateWhiteAfter: evalAfter.scoreMateWhite,
    whiteWinAfter: winAfterWhite,
    bestMoveUci,
    bestMoveSan,
    bestLineSan,
    bestLineUci,
    refutationLineSan,
    refutationLineUci,
    secondBestGap,
    phase,
    openingName: openingInfo?.name,
    eco: openingInfo?.eco,
    facts,
    bestFacts,
    headline,
    explanation,
    betterExplanation,
    arrows,
    highlights,
    isCritical,
  };
}

function describeGameSwing(winBefore: number, winAfter: number, oppName: string): string {
  if (winBefore >= 68 && winAfter <= 35) {
    return `throws away a winning game and lets ${oppName} turn the tables`;
  }
  if (winBefore >= 65 && winAfter <= 55) {
    return `lets a strong advantage slip away`;
  }
  if (winBefore >= 55 && winAfter <= 42) {
    return `hands the upper hand over to ${oppName}`;
  }
  if (winBefore >= 40 && winAfter <= 28) {
    return `puts you in serious trouble`;
  }
  if (winBefore <= 32 && winAfter <= 18) {
    return `makes a difficult position even harder to defend`;
  }
  return `gives ${oppName} the initiative`;
}

function describeOpponentReply(
  fenAfter: string,
  refUci: string | undefined,
  oppName: string,
  moverSide: Side,
  playedCapture?: PieceSymbol | null,
  playedTo?: Square
): { headlineHint?: string; phrase: string } | null {
  if (!refUci || refUci.length < 4) return null;
  const sim = new Chess(fenAfter);
  const from = refUci.slice(0, 2) as Square;
  const to = refUci.slice(2, 4) as Square;
  const promotion = (refUci[4] as PieceSymbol) || undefined;
  const enemyPiece = sim.get(from);
  if (!enemyPiece) return null;

  try {
    const m = sim.move({ from, to, promotion });
    if (!m) return null;

    if (sim.isCheckmate()) {
      return {
        headlineHint: 'Allows checkmate',
        phrase: `${oppName} can checkmate you immediately with ${m.san}`,
      };
    }

    // Check if the reply delivers a fork
    const forkTargets = detectForkFromSquare(sim, m.to, opp(moverSide));
    if (forkTargets.length >= 2) {
      const a = PIECE_NAME[forkTargets[0].type];
      const b = PIECE_NAME[forkTargets[1].type];
      return {
        headlineHint: 'Walks into a fork',
        phrase: `${oppName} can play ${m.san}, attacking your ${a} and ${b} at the same time`,
      };
    }

    // Check if the reply captures a valuable piece (skip routine equal/lesser recapture on the same square)
    const isSimpleRecapture =
      Boolean(playedCapture && playedTo) &&
      m.to === playedTo &&
      m.captured !== undefined &&
      PIECE_VALUE[m.captured] <= PIECE_VALUE[playedCapture!];
    if (m.captured && PIECE_VALUE[m.captured] >= 3 && !isSimpleRecapture) {
      return {
        headlineHint: `Loses your ${PIECE_NAME[m.captured]}`,
        phrase: `${oppName} can simply win your ${PIECE_NAME[m.captured]} with ${m.san}`,
      };
    }

    if (sim.isCheck()) {
      return {
        headlineHint: 'Allows check',
        phrase: `${oppName} can play ${m.san}, putting your king in check`,
      };
    }

    // Check if reply attacks our Queen or Rook directly
    const attackedValuable = findHangingPieces(sim, moverSide).find(
      (h) => h.bySq === m.to && PIECE_VALUE[h.type] >= 5
    );
    if (attackedValuable) {
      return {
        headlineHint: `Leaves your ${PIECE_NAME[attackedValuable.type]} vulnerable`,
        phrase: `${oppName} can play ${m.san}, attacking your ${PIECE_NAME[attackedValuable.type]}`,
      };
    }

    // Center pawn break / strike
    if (m.piece === 'p' && (['d4', 'd5', 'e4', 'e5', 'c4', 'c5'] as string[]).includes(m.to)) {
      return {
        headlineHint: 'Concedes the center',
        phrase: `${oppName} can play ${m.san} in the center`,
      };
    }

    if (m.captured === 'p') {
      return {
        headlineHint: 'Drops a pawn',
        phrase: `${oppName} can pick up your pawn on ${m.to} with ${m.san}`,
      };
    }

    if (m.san === 'O-O' || m.san === 'O-O-O') {
      return {
        phrase: `${oppName} can castle with ${m.san}`,
      };
    }

    return {
      phrase: `${oppName} can reply with ${m.san}`,
    };
  } catch {
    return null;
  }
}

function composeCoachingText(params: {
  move: LoadedGame['moves'][number];
  classification: MoveClass;
  winBefore: number;
  winAfter: number;
  winLoss: number;
  bestMoveSan: string | null;
  bestLineSan: string[];
  refutationLineUci: string[];
  refutationLineSan: string[];
  facts: TacticalFact[];
  bestFacts: TacticalFact[];
  openingInfo: { eco: string; name: string } | null;
  isBest: boolean;
  isSacrifice: boolean;
  secondBestGap: number;
  evalBefore: PositionAnalysis;
  evalAfter: PositionAnalysis;
}): { headline: string; explanation: string; betterExplanation?: string } {
  const {
    move,
    classification,
    winBefore,
    winAfter,
    winLoss,
    bestMoveSan,
    bestLineSan,
    refutationLineUci,
    refutationLineSan,
    facts,
    bestFacts,
    openingInfo,
    isBest,
    isSacrifice,
    evalAfter,
  } = params;

  const oppName = move.side === 'w' ? 'Black' : 'White';
  const topFact = facts[0];
  const negativeFact = facts.find(
    (f) =>
      f.kind === 'mate' ||
      f.kind === 'hanging' ||
      f.kind === 'fork' ||
      f.kind === 'material_loss'
  );
  const positionalFact = facts.find(
    (f) =>
      f.kind === 'development' ||
      f.kind === 'center' ||
      f.kind === 'castle' ||
      f.kind === 'check' ||
      f.kind === 'promotion' ||
      f.kind === 'fork'
  );
  const topBestFact = bestFacts[0];
  const pvSnippet = bestLineSan.length > 0 ? bestLineSan.slice(0, 6).join(' ') : null;
  const refSnippet = refutationLineSan.length > 0 ? refutationLineSan.slice(0, 6).join(' ') : null;
  const replyInsight = describeOpponentReply(
    move.fenAfter,
    refutationLineUci[0],
    oppName,
    move.side,
    (move.captured as PieceSymbol | undefined) ?? null,
    move.to as Square
  );

  const buildBetterExplanation = (): string | undefined => {
    if (!bestMoveSan) return undefined;
    const pvSuffix = pvSnippet && bestLineSan.length > 1 ? ` (${pvSnippet})` : '';
    if (topBestFact?.kind === 'mate') {
      return `${bestMoveSan} starts a forced checkmate${pvSuffix}.`;
    }
    if (topBestFact?.kind === 'material_gain') {
      return `${topBestFact.detail}${pvSuffix ? ` Best line: ${pvSnippet}.` : ''}`;
    }
    if (topBestFact?.kind === 'capture') {
      return `${bestMoveSan} ${topBestFact.detail.charAt(0).toLowerCase() + topBestFact.detail.slice(1)}${pvSuffix}`;
    }
    if (topBestFact?.kind === 'castle') {
      return `${bestMoveSan} castles the king${pvSuffix}.`;
    }
    if (topBestFact?.kind === 'development') {
      return `${bestMoveSan} develops a piece${pvSuffix}.`;
    }
    if (topBestFact?.kind === 'center') {
      return `${bestMoveSan} occupies the center${pvSuffix}.`;
    }
    if (topBestFact?.kind === 'check') {
      return `${bestMoveSan} gives check${pvSuffix}.`;
    }
    return `${bestMoveSan}${pvSnippet && bestLineSan.length > 1 ? ` continues ${pvSnippet}` : ''} (${winBefore.toFixed(0)}% vs ${winAfter.toFixed(0)}% win chance).`;
  };

  if (classification === 'book') {
    if (winLoss >= 5) {
      return {
        headline: openingInfo ? openingInfo.name : 'Book move',
        explanation: bestMoveSan
          ? `Book move, but the engine prefers ${bestMoveSan} (-${winLoss.toFixed(1)}%).`
          : `Book move, losing ${winLoss.toFixed(1)}% win chance.`,
        betterExplanation: !isBest ? buildBetterExplanation() : undefined,
      };
    }
    return {
      headline: openingInfo ? openingInfo.name : 'Book move',
      explanation: openingInfo
        ? `Standard opening theory in the ${openingInfo.name}.`
        : `Standard opening theory move.`,
    };
  }

  if (classification === 'brilliant') {
    return {
      headline: isSacrifice ? 'Brilliant sacrifice!' : 'Brilliant move!',
      explanation: topFact
        ? `${topFact.detail}${pvSnippet && bestLineSan.length > 1 ? ` Best line: ${pvSnippet}.` : ''}`
        : `Sound material sacrifice keeping ${winAfter.toFixed(0)}% win chance${pvSnippet && bestLineSan.length > 1 ? ` (${pvSnippet})` : ''}.`,
    };
  }

  if (classification === 'great') {
    return {
      headline: 'Only strong move',
      explanation: positionalFact
        ? `${positionalFact.detail} Only move holding ${winAfter.toFixed(0)}% win chance${pvSnippet && bestLineSan.length > 1 ? ` (${pvSnippet})` : ''}.`
        : `The only strong move here${pvSnippet && bestLineSan.length > 1 ? ` (${pvSnippet})` : ''}.`,
    };
  }

  if (classification === 'best' || isBest) {
    if (evalAfter.scoreMateWhite !== null && evalAfter.scoreMateWhite === 0) {
      return {
        headline: 'Checkmate!',
        explanation: `Delivers checkmate with ${move.san}.`,
      };
    }
    return {
      headline: topFact ? topFact.label : 'Best move',
      explanation: topFact
        ? topFact.detail
        : `Engine's top choice${pvSnippet && bestLineSan.length > 1 ? ` (${pvSnippet})` : ''}.`,
    };
  }

  if (classification === 'excellent') {
    return {
      headline: 'Strong move',
      explanation: positionalFact
        ? `${positionalFact.detail} Close to the top engine move${bestMoveSan ? ` (${bestMoveSan})` : ''}.`
        : `Close to the engine's top choice${bestMoveSan ? ` (${bestMoveSan})` : ''}.`,
    };
  }

  if (classification === 'good') {
    return {
      headline: 'Playable move',
      explanation: bestMoveSan
        ? `Playable choice; the engine prefers ${bestMoveSan} (-${winLoss.toFixed(1)}%).`
        : `Playable choice (-${winLoss.toFixed(1)}% win chance).`,
    };
  }

  // Inaccuracy, Mistake, Miss, or Blunder — strictly derived from tactics, eval swing, and PV
  const swingText = describeGameSwing(winBefore, winAfter, oppName);

  const intentPrefix =
    positionalFact?.kind === 'development'
      ? `This brings a piece out, `
      : positionalFact?.kind === 'castle'
      ? `This castles, `
      : positionalFact?.kind === 'center'
      ? `This moves into the center, `
      : '';

  let headline: string;
  let explanation: string;

  if (classification === 'miss' && bestMoveSan) {
    headline = 'Missed opportunity';
    explanation = `${oppName} gave you an opening, and ${bestMoveSan}${pvSnippet && bestLineSan.length > 1 ? ` (${pvSnippet})` : ''} was the top reply—after ${move.san}, win chance drops from ${winBefore.toFixed(0)}% to ${winAfter.toFixed(0)}%.`;
  } else if (negativeFact?.kind === 'mate') {
    headline = negativeFact.label;
    explanation = negativeFact.label.toLowerCase().includes('missed')
      ? `Missed forced checkmate starting with ${bestMoveSan ?? 'the top engine move'}${pvSnippet && bestLineSan.length > 1 ? ` (${pvSnippet})` : ''}.`
      : `${oppName} has a forced checkmate${
          refSnippet ? ` (${refSnippet})` : ''
        }.`;
  } else if (negativeFact?.kind === 'fork') {
    headline = 'Walks into a fork';
    explanation = `${intentPrefix ? `${intentPrefix}but it ` : 'This '}${swingText}. ${
      replyInsight ? `${replyInsight.phrase}.` : negativeFact.detail
    }`;
  } else if (negativeFact?.kind === 'hanging') {
    headline = negativeFact.label === 'Hanging piece' ? 'Leaves a piece undefended' : 'Walks into a bad trade';
    explanation = `${intentPrefix ? `${intentPrefix}but it ` : 'This '}${negativeFact.detail.charAt(0).toLowerCase() + negativeFact.detail.slice(1)}`;
  } else if (negativeFact?.kind === 'material_loss') {
    headline = 'Drops material';
    explanation = `${intentPrefix ? `${intentPrefix}but it ` : 'This '}${swingText}. ${
      replyInsight ? `${replyInsight.phrase}.` : negativeFact.detail
    }`;
  } else if (replyInsight) {
    headline =
      replyInsight.headlineHint ??
      (classification === 'blunder'
        ? 'Big turning point'
        : classification === 'mistake'
        ? 'Gives away control'
        : 'Small inaccuracy');
    const pvReply = refSnippet && refutationLineSan.length > 1 ? ` (${refSnippet})` : '';
    explanation = intentPrefix
      ? `${intentPrefix}but ${replyInsight.phrase}${pvReply}, which ${swingText}.`
      : `This ${swingText}: ${replyInsight.phrase}${pvReply}.`;
  } else {
    headline =
      classification === 'blunder'
        ? 'Big turning point'
        : classification === 'mistake'
        ? 'Missed a stronger move'
        : 'Small inaccuracy';
    explanation = intentPrefix
      ? `${intentPrefix}but it ${swingText}.`
      : `This ${swingText}.`;
  }

  return {
    headline,
    explanation,
    betterExplanation: buildBetterExplanation(),
  };
}

/**
 * Compute full game report, phase accuracies, turning points, and actionable Rank-Up tips.
 */
export function buildGameReport(loaded: LoadedGame, moves: AnalyzedMove[]): GameReport {
  const makeStats = (side: Side): SideStats => {
    const sideMoves = moves.filter((m) => m.side === side);
    const counts = EMPTY_CLASS_COUNTS();
    const allLoss: number[] = [];
    const allWin: number[] = [];
    const openingLoss: number[] = [];
    const openingWin: number[] = [];
    const middleLoss: number[] = [];
    const middleWin: number[] = [];
    const endLoss: number[] = [];
    const endWin: number[] = [];

    for (const m of sideMoves) {
      counts[m.classification]++;
      allLoss.push(m.winLoss);
      allWin.push(m.winAfter);
      if (m.phase === 'opening') {
        openingLoss.push(m.winLoss);
        openingWin.push(m.winAfter);
      } else if (m.phase === 'middlegame') {
        middleLoss.push(m.winLoss);
        middleWin.push(m.winAfter);
      } else {
        endLoss.push(m.winLoss);
        endWin.push(m.winAfter);
      }
    }

    return {
      accuracy: aggregateAccuracy(allLoss, allWin),
      openingAccuracy: openingLoss.length > 0 ? aggregateAccuracy(openingLoss, openingWin) : null,
      middlegameAccuracy: middleLoss.length > 0 ? aggregateAccuracy(middleLoss, middleWin) : null,
      endgameAccuracy: endLoss.length > 0 ? aggregateAccuracy(endLoss, endWin) : null,
      counts,
      avgWinLoss:
        allLoss.length > 0 ? Math.round((allLoss.reduce((a, b) => a + b, 0) / allLoss.length) * 10) / 10 : 0,
    };
  };

  const white = makeStats('w');
  const black = makeStats('b');
  const deepest = findDeepestOpening(
    loaded.moves.map((m) => m.san),
    loaded.fens
  );

  const turningPoints = moves
    .filter((m) => m.isCritical || m.winLoss >= 10)
    .sort((a, b) => b.winLoss - a.winLoss)
    .slice(0, 8)
    .sort((a, b) => a.ply - b.ply)
    .map((m) => m.ply);

  const buildTips = (side: Side, stats: SideStats): RankUpTip[] => {
    const tips: RankUpTip[] = [];
    const sideMoves = moves.filter((m) => m.side === side);
    const hangingCount = sideMoves.filter((m) => m.facts.some((f) => f.kind === 'hanging')).length;
    const forkMissed = sideMoves.filter((m) => classifyTacticalError(m) === 'fork').length;
    const mateMissed = sideMoves.filter((m) => m.facts.some((f) => f.kind === 'mate' && m.winLoss >= 10));
    const worst = [...sideMoves].sort((a, b) => b.winLoss - a.winLoss)[0];
    const worstOpening = [...sideMoves.filter((m) => m.phase === 'opening')].sort((a, b) => b.winLoss - a.winLoss)[0];
    const worstEndgame = [...sideMoves.filter((m) => m.phase === 'endgame')].sort((a, b) => b.winLoss - a.winLoss)[0];

    if (hangingCount > 0) {
      const ex = sideMoves.find((m) => m.facts.some((f) => f.kind === 'hanging'));
      tips.push({
        title: `Stop leaving pieces undefended (${hangingCount}x)`,
        detail: `${hangingCount} move${hangingCount === 1 ? '' : 's'} left a piece undefended or in an unfavorable trade.`,
        priority: 'high',
        examplePly: ex?.ply,
      });
    }

    if (forkMissed > 0) {
      const ex = sideMoves.find((m) => classifyTacticalError(m) === 'fork');
      tips.push({
        title: 'Watch for opponent forks',
        detail: `${forkMissed} move${forkMissed === 1 ? '' : 's'} walked into a detected tactical fork.`,
        priority: 'high',
        examplePly: ex?.ply,
      });
    }

    if (mateMissed.length > 0) {
      tips.push({
        title: 'Spot forcing checkmate patterns',
        detail: `${mateMissed.length} move${mateMissed.length === 1 ? '' : 's'} missed or allowed a forced checkmate sequence.`,
        priority: 'high',
        examplePly: mateMissed[0].ply,
      });
    }

    if (stats.openingAccuracy !== null && stats.openingAccuracy < 82 && worstOpening?.bestMoveSan) {
      tips.push({
        title: 'Review opening mistakes',
        detail: `Opening accuracy was ${stats.openingAccuracy}%. On move ${worstOpening.moveNumber}, the engine preferred ${worstOpening.bestMoveSan} over ${worstOpening.san} (-${worstOpening.winLoss.toFixed(1)}%).`,
        priority: 'medium',
        examplePly: worstOpening.ply,
      });
    }

    if (stats.endgameAccuracy !== null && stats.endgameAccuracy < 78 && worstEndgame?.bestMoveSan) {
      tips.push({
        title: 'Review endgame conversions',
        detail: `Endgame accuracy dipped to ${stats.endgameAccuracy}%. On move ${worstEndgame.moveNumber}, the engine preferred ${worstEndgame.bestMoveSan} over ${worstEndgame.san} (-${worstEndgame.winLoss.toFixed(1)}%).`,
        priority: 'medium',
        examplePly: worstEndgame.ply,
      });
    }

    if (tips.length === 0 && worst && worst.winLoss >= 8 && worst.bestMoveSan) {
      tips.push({
        title: `Revisit your biggest turning point (Move ${worst.moveNumber})`,
        detail: `${worst.san} lost ${worst.winLoss.toFixed(0)}% win chance. Use Retry Mistakes to find ${worst.bestMoveSan} yourself.`,
        priority: 'medium',
        examplePly: worst.ply,
      });
    }

    if (tips.length === 0) {
      tips.push({
        title: 'Very clean game!',
        detail: 'No major tactical errors or large Win% drops were detected.',
        priority: 'low',
      });
    }

    return tips.slice(0, 3);
  };

  return {
    white,
    black,
    opening: deepest ? { eco: deepest.eco, name: deepest.name } : null,
    turningPoints,
    tips: {
      w: buildTips('w', white),
      b: buildTips('b', black),
    },
  };
}

/**
 * Classify a tactical error on a user move with winLoss > 10 using the board
 * detectors (`findHangingPieces`) and tactical facts from `tactics.ts`:
 *  - 'hanging': leaves a piece worth >= 3 hanging
 *  - 'fork': allows a fork
 *  - 'missed': misses a forced mate or a free piece for the user
 */
export function classifyTacticalError(move: AnalyzedMove): 'hanging' | 'fork' | 'missed' | null {
  if (move.winLoss <= 10) return null;

  // (a) Leaves a piece worth 3+ newly hanging
  try {
    const chessBefore = new Chess(move.fenBefore);
    const chessAfter = new Chess(move.fenAfter);
    const hangingBefore = findHangingPieces(chessBefore, move.side);
    const hangingAfter = findHangingPieces(chessAfter, move.side);
    const newlyHanging = hangingAfter.filter(
      (h) => !hangingBefore.some((b) => b.square === h.square && b.type === h.type)
    );
    if (newlyHanging.some((h) => PIECE_VALUE[h.type] >= 3)) {
      return 'hanging';
    }
  } catch {
    // Ignore invalid FENs in minimal test fixtures and fall back to facts
  }
  if (move.facts.some((f) => f.kind === 'hanging' && !/\bpawn\b/i.test(f.detail))) {
    return 'hanging';
  }

  // (b) Allows a fork for the opponent via refutation line (do not count player's own fork)
  try {
    const refUci = move.refutationLineUci?.[0];
    if (refUci && refUci.length >= 4) {
      const afterChess = new Chess(move.fenAfter);
      const enemy: Side = move.side === 'w' ? 'b' : 'w';
      const moved = afterChess.move({
        from: refUci.slice(0, 2) as Square,
        to: refUci.slice(2, 4) as Square,
        promotion: (refUci[4] as PieceSymbol) || undefined,
      });
      if (moved && detectForkFromSquare(afterChess, moved.to, enemy).length >= 2) {
        return 'fork';
      }
    }
  } catch {
    // Ignore invalid FEN/refutation in minimal test fixtures
  }
  if (move.facts.some((f) => f.kind === 'fork' && !/^Simultaneously attacks/i.test(f.detail))) {
    return 'fork';
  }

  // (c) Misses a forced mate or a free piece for the user
  if (move.facts.some((f) => f.kind === 'mate' && /missed/i.test(f.label))) {
    return 'missed';
  }
  if (move.bestFacts.some((f) => f.kind === 'mate' || f.kind === 'material_gain')) {
    return 'missed';
  }
  try {
    if (move.bestMoveUci && move.bestMoveUci.length >= 4) {
      const chessBefore = new Chess(move.fenBefore);
      const opponent: Side = move.side === 'w' ? 'b' : 'w';
      const oppHanging = findHangingPieces(chessBefore, opponent);
      const bestTo = move.bestMoveUci.slice(2, 4);
      if (oppHanging.some((h) => h.square === bestTo && h.undefended && PIECE_VALUE[h.type] >= 1)) {
        return 'missed';
      }
    }
  } catch {
    // Ignore invalid FENs
  }

  return null;
}
