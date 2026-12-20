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
  classifyMove,
  detectPhase,
  EMPTY_CLASS_COUNTS,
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
function findHangingPieces(chess: Chess, color: Side): Array<{ square: Square; type: PieceSymbol; by: PieceSymbol; bySq: Square; undefended: boolean }> {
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
function detectForkFromSquare(chess: Chess, fromSq: Square, attackerColor: Side): Array<{ square: Square; type: PieceSymbol }> {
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
function simulateMaterialDelta(fenStart: string, uciLine: string[], perspectiveSide: Side, maxPlies = 5): {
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

/**
 * Inspect whether a move leaves material sacrificed (used for Brilliant `!!` detection).
 */
function detectSacrifice(fenBefore: string, moveUci: string, side: Side): boolean {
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
    // Check if the moved piece itself is now hanging or captured by lower value piece
    const hangingBefore = findHangingPieces(before, side);
    const hanging = findHangingPieces(after, side);
    const movedPieceHanging = hanging.some(
      (h) => h.square === to && (h.undefended || PIECE_VALUE[h.by] < PIECE_VALUE[h.type]) && PIECE_VALUE[h.type] >= 3
    );
    if (movedPieceHanging && (!m.captured || PIECE_VALUE[m.captured] < PIECE_VALUE[pieceBefore.type])) {
      return true;
    }
    // Also check if another valuable piece (>=3) was NEWLY left undefended (true sacrifice, not pre-existing)
    const otherSac = hanging.some(
      (h) =>
        h.square !== to &&
        h.undefended &&
        PIECE_VALUE[h.type] >= 3 &&
        !hangingBefore.some((hb) => hb.square === h.square && hb.type === h.type)
    );
    return otherSac && !m.captured;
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
}): AnalyzedMove {
  const { move, evalBefore, evalAfter, isBook, openingInfo } = params;
  const side = move.side;
  const enemy = opp(side);

  const line1: EngineLine | undefined = evalBefore.lines[0];
  const line2: EngineLine | undefined = evalBefore.lines[1];

  const bestMoveUci = evalBefore.bestMoveUci;
  const bestMoveSan = evalBefore.bestMoveSan;
  const isBest = bestMoveUci !== null && move.uci === bestMoveUci;

  // Win% from mover's perspective
  const bestWinForMover = winChanceForSide(evalBefore.winChanceWhite, side);
  const actualWinForMover = winChanceForSide(evalAfter.winChanceWhite, side);
  const rawWinLoss = Math.max(0, bestWinForMover - actualWinForMover);
  const winLoss = isBest ? 0 : Math.round(rawWinLoss * 10) / 10;

  // Gap between #1 and #2 move from mover's perspective
  const secondBestGap =
    line1 && line2
      ? Math.max(0, winChanceForSide(line1.winChance, side) - winChanceForSide(line2.winChance, side))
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
    } else if (classification === 'inaccuracy' || classification === 'mistake' || classification === 'blunder') {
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

  // Analyze refutation material & mate consequences
  const refSim = simulateMaterialDelta(move.fenAfter, refutationLineUci, side, 5);
  const bestSim = bestMoveUci ? simulateMaterialDelta(move.fenBefore, bestLineUci, side, 5) : null;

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

  if (refSim.firstMoveFork.length >= 2 && (classification === 'inaccuracy' || classification === 'mistake' || classification === 'blunder')) {
    const tNames = refSim.firstMoveFork.slice(0, 2).map((t) => `${PIECE_NAME[t.type]} on ${t.square}`);
    facts.unshift({
      kind: 'fork',
      label: 'Walks into a fork',
      detail: `Allows ${refSim.firstMoveSan}, attacking your ${tNames[0]} and ${tNames[1]} at the same time.`,
      squares: refSim.firstMoveTo ? [refSim.firstMoveTo, ...refSim.firstMoveFork.map((t) => t.square)] : undefined,
    });
  } else if (refSim.delta <= -2 && (classification === 'inaccuracy' || classification === 'mistake' || classification === 'blunder')) {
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
        detail: `${bestMoveSan} leads to a clear material advantage.`,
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

  if (bestMoveUci && !isBest && classification !== 'book') {
    arrows.push({
      orig: bestMoveUci.slice(0, 2),
      dest: bestMoveUci.slice(2, 4),
      brush: 'green',
    });
  }
  if (
    (classification === 'blunder' || classification === 'mistake' || classification === 'inaccuracy') &&
    refutationLineUci[0]
  ) {
    arrows.push({
      orig: refutationLineUci[0].slice(0, 2),
      dest: refutationLineUci[0].slice(2, 4),
      brush: classification === 'blunder' ? 'deepRed' : classification === 'mistake' ? 'lightRed' : 'yellow',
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
            classification === 'blunder' || classification === 'mistake'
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
    whiteWinAfter: evalAfter.winChanceWhite,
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
  moverSide: Side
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

    // Check if the reply captures a valuable piece
    if (m.captured && PIECE_VALUE[m.captured] >= 3) {
      return {
        headlineHint: `Loses your ${PIECE_NAME[m.captured]}`,
        phrase: `${oppName} can simply win your ${PIECE_NAME[m.captured]} with ${m.san}`,
      };
    }

    if (sim.isCheck()) {
      return {
        headlineHint: 'Exposes your king',
        phrase: `${oppName} can jump in with ${m.san}, putting your king under pressure`,
      };
    }

    // Check if reply attacks our Queen or Rook directly
    const attackedValuable = findHangingPieces(sim, moverSide).find(
      (h) => h.bySq === m.to && PIECE_VALUE[h.type] >= 5
    );
    if (attackedValuable) {
      return {
        headlineHint: `Leaves your ${PIECE_NAME[attackedValuable.type]} vulnerable`,
        phrase: `${oppName} gains time with ${m.san}, attacking your ${PIECE_NAME[attackedValuable.type]}`,
      };
    }

    // Center pawn break / strike
    if (m.piece === 'p' && (['d4', 'd5', 'e4', 'e5', 'c4', 'c5'] as string[]).includes(m.to)) {
      return {
        headlineHint: 'Gives up the center',
        phrase: `${oppName} strikes back in the center with ${m.san}`,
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
        phrase: `${oppName} gets their king to safety with ${m.san} and prepares to attack`,
      };
    }

    return {
      phrase: `${oppName} gets strong counterplay with ${m.san}`,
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
    bestMoveSan,
    refutationLineUci,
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
  const replyInsight = describeOpponentReply(
    move.fenAfter,
    refutationLineUci[0],
    oppName,
    move.side
  );

  if (classification === 'book') {
    return {
      headline: openingInfo ? openingInfo.name : 'Book move',
      explanation: openingInfo
        ? `A standard opening move in the ${openingInfo.name}. You’re off to a solid start!`
        : `This follows well-known opening theory and keeps the game balanced.`,
    };
  }

  if (classification === 'brilliant') {
    return {
      headline: isSacrifice ? 'Brilliant sacrifice!' : 'Brilliant move!',
      explanation: topFact
        ? `What a find! ${topFact.detail} The attack gives you a huge advantage.`
        : `A brave sacrifice that creates a powerful tactical attack against ${oppName}.`,
    };
  }

  if (classification === 'great') {
    return {
      headline: 'The only winning idea!',
      explanation: positionalFact
        ? `You found the critical move in a tricky position. ${positionalFact.detail}`
        : `Nice vision! This was the one key move that kept you in control of the game.`,
    };
  }

  if (classification === 'best' || isBest) {
    if (evalAfter.scoreMateWhite !== null && evalAfter.scoreMateWhite === 0) {
      return {
        headline: 'Checkmate!',
        explanation: `Game over—well played!`,
      };
    }
    return {
      headline: topFact ? topFact.label : 'Best move',
      explanation: topFact
        ? `${topFact.detail}`
        : `The strongest choice in this position, keeping the game moving in your favor.`,
    };
  }

  if (classification === 'excellent') {
    return {
      headline: 'Strong move',
      explanation: positionalFact
        ? `${positionalFact.detail} Nearly as strong as the very best move.`
        : `A very solid move that keeps your position in great shape.`,
    };
  }

  if (classification === 'good') {
    return {
      headline: 'Playable move',
      explanation: bestMoveSan
        ? `This is a reasonable move, though ${bestMoveSan} would have put a bit more pressure on ${oppName}.`
        : `A solid, playable choice that doesn't hurt your position.`,
    };
  }

  // Inaccuracy, Mistake, or Blunder — simple, natural Chess.com-style coaching prose!
  const swingText = describeGameSwing(winBefore, winAfter, oppName);

  // If player developed/castled/checked, acknowledge the intent briefly before explaining the downside
  const intentPrefix =
    positionalFact?.kind === 'development'
      ? `This brings a piece out, `
      : positionalFact?.kind === 'castle'
      ? `Castling is usually good, `
      : positionalFact?.kind === 'center'
      ? `This puts a piece in the center, `
      : '';

  let headline: string;
  let explanation: string;

  if (negativeFact?.kind === 'mate') {
    headline = negativeFact.label;
    explanation = negativeFact.label.toLowerCase().includes('missed')
      ? `You had a forced checkmate available here! Playing ${bestMoveSan} would have ended the game.`
      : `${oppName} now has a forced checkmate sequence${
          refutationLineUci[0] && replyInsight ? ` — ${replyInsight.phrase.charAt(0).toLowerCase() + replyInsight.phrase.slice(1)}` : ''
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
        : 'Slightly passive');
    explanation = intentPrefix
      ? `${intentPrefix}but ${replyInsight.phrase}, which ${swingText}.`
      : `This ${swingText} because ${replyInsight.phrase}.`;
  } else {
    headline =
      classification === 'blunder'
        ? 'Big turning point'
        : classification === 'mistake'
        ? 'Missed a stronger plan'
        : 'A small slip';
    explanation = intentPrefix
      ? `${intentPrefix}but it ${swingText}.`
      : `This ${swingText}.`;
  }

  let betterExplanation: string | undefined;
  if (bestMoveSan) {
    if (topBestFact?.kind === 'mate') {
      betterExplanation = `${bestMoveSan} wins by forced checkmate.`;
    } else if (topBestFact?.kind === 'material_gain') {
      betterExplanation = `${bestMoveSan} wins material and takes control of the game.`;
    } else if (topBestFact?.kind === 'capture') {
      betterExplanation = `${bestMoveSan} ${topBestFact.detail.charAt(0).toLowerCase() + topBestFact.detail.slice(1)}`;
    } else if (topBestFact?.kind === 'castle') {
      betterExplanation = `${bestMoveSan} gets your king to safety and brings your rook into play.`;
    } else if (topBestFact?.kind === 'development') {
      betterExplanation = `${bestMoveSan} activates a piece safely without giving ${oppName} counterplay.`;
    } else if (topBestFact?.kind === 'center') {
      betterExplanation = `${bestMoveSan} stakes a claim in the center and keeps things solid.`;
    } else if (topBestFact?.kind === 'check') {
      betterExplanation = `${bestMoveSan} puts ${oppName}'s king on the back foot and keeps the attack going.`;
    } else {
      betterExplanation = `${bestMoveSan} keeps your pieces safer and stops ${oppName} from taking over.`;
    }
  }

  return {
    headline,
    explanation,
    betterExplanation,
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
    const openingLoss: number[] = [];
    const middleLoss: number[] = [];
    const endLoss: number[] = [];

    for (const m of sideMoves) {
      counts[m.classification]++;
      allLoss.push(m.winLoss);
      if (m.phase === 'opening') openingLoss.push(m.winLoss);
      else if (m.phase === 'middlegame') middleLoss.push(m.winLoss);
      else endLoss.push(m.winLoss);
    }

    return {
      accuracy: aggregateAccuracy(allLoss),
      openingAccuracy: openingLoss.length > 0 ? aggregateAccuracy(openingLoss) : null,
      middlegameAccuracy: middleLoss.length > 0 ? aggregateAccuracy(middleLoss) : null,
      endgameAccuracy: endLoss.length > 0 ? aggregateAccuracy(endLoss) : null,
      counts,
      avgWinLoss:
        allLoss.length > 0 ? Math.round((allLoss.reduce((a, b) => a + b, 0) / allLoss.length) * 10) / 10 : 0,
    };
  };

  const white = makeStats('w');
  const black = makeStats('b');
  const deepest = findDeepestOpening(loaded.moves.map((m) => m.san));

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
    const forkMissed = sideMoves.filter((m) => m.facts.some((f) => f.kind === 'fork' && m.winLoss >= 8)).length;
    const mateMissed = sideMoves.filter((m) => m.facts.some((f) => f.kind === 'mate' && m.winLoss >= 10));
    const worst = [...sideMoves].sort((a, b) => b.winLoss - a.winLoss)[0];

    if (hangingCount > 0) {
      const ex = sideMoves.find((m) => m.facts.some((f) => f.kind === 'hanging'));
      tips.push({
        title: `Stop leaving pieces undefended (${hangingCount}x)`,
        detail: 'Before pressing a move, run a 2-second blunder check: is the piece you moved—or anything it was guarding—left unprotected?',
        priority: 'high',
        examplePly: ex?.ply,
      });
    }

    if (forkMissed > 0) {
      const ex = sideMoves.find((m) => m.facts.some((f) => f.kind === 'fork' && m.winLoss >= 8));
      tips.push({
        title: 'Watch for opponent forks',
        detail: 'Always scan your opponent’s checks, captures, and knight jumps right after your move before committing.',
        priority: 'high',
        examplePly: ex?.ply,
      });
    }

    if (mateMissed.length > 0) {
      tips.push({
        title: 'Spot forcing checkmate patterns',
        detail: 'When a king is exposed, calculate checks first—you missed or allowed a forced checkmate sequence.',
        priority: 'high',
        examplePly: mateMissed[0].ply,
      });
    }

    if (stats.openingAccuracy !== null && stats.openingAccuracy < 82) {
      tips.push({
        title: 'Tighten your opening fundamentals',
        detail: `Your opening accuracy was ${stats.openingAccuracy}%. Prioritize center pawns, developing knights/bishops once each, and castling early.`,
        priority: 'medium',
      });
    }

    if (stats.endgameAccuracy !== null && stats.endgameAccuracy < 78) {
      tips.push({
        title: 'Review endgame conversions',
        detail: `Your endgame accuracy dipped to ${stats.endgameAccuracy}%. Activate your king and push passed pawns systematically.`,
        priority: 'medium',
      });
    }

    if (tips.length === 0 && worst && worst.winLoss >= 8) {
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
        detail: 'No major tactical habits flagged. Keep pushing accuracy in sharp middlegame positions to climb faster.',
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

  // (a) Leaves a piece worth 3+ hanging
  try {
    const chessAfter = new Chess(move.fenAfter);
    const hanging = findHangingPieces(chessAfter, move.side);
    if (hanging.some((h) => PIECE_VALUE[h.type] >= 3)) {
      return 'hanging';
    }
  } catch {
    // Ignore invalid FENs in minimal test fixtures and fall back to facts
  }
  if (move.facts.some((f) => f.kind === 'hanging' && !/\bpawn\b/i.test(f.label))) {
    return 'hanging';
  }

  // (b) Allows a fork
  if (move.facts.some((f) => f.kind === 'fork')) {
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
