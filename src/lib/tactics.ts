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
  formatEval,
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
    winLoss,
    bestMoveSan,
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
      brush: 'red',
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

function composeCoachingText(params: {
  move: LoadedGame['moves'][number];
  classification: MoveClass;
  winLoss: number;
  bestMoveSan: string | null;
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
    winLoss,
    bestMoveSan,
    refutationLineSan,
    facts,
    bestFacts,
    openingInfo,
    isBest,
    isSacrifice,
    secondBestGap,
    evalBefore,
    evalAfter,
  } = params;

  const sideName = move.side === 'w' ? 'White' : 'Black';
  const oppName = move.side === 'w' ? 'Black' : 'White';
  const topFact = facts[0];
  const topBestFact = bestFacts[0];
  const refReply = refutationLineSan[0];
  const evalStr = formatEval(evalAfter.scoreCpWhite, evalAfter.scoreMateWhite, evalAfter.winChanceWhite);

  if (classification === 'book') {
    return {
      headline: openingInfo ? `${openingInfo.name}` : 'Book opening move',
      explanation: openingInfo
        ? `${move.san} is a well-known theory move in the ${openingInfo.name} (${openingInfo.eco}). Good opening fundamentals!`
        : `${move.san} follows standard opening theory.`,
    };
  }

  if (classification === 'brilliant') {
    return {
      headline: isSacrifice ? 'Brilliant sacrifice!' : 'Brilliant find!',
      explanation: topFact
        ? `${move.san} is a brilliant move! ${topFact.detail} Even after giving up material, Stockfish confirms ${sideName} stays ahead (${evalStr}).`
        : `${move.san} sacrifices material for a winning tactical attack. Evaluation is now ${evalStr}.`,
    };
  }

  if (classification === 'great') {
    return {
      headline: 'The only strong move!',
      explanation: `Great vision! ${move.san} was the key move here—every alternative was roughly ${Math.round(
        secondBestGap
      )}% worse in win probability.${topFact ? ` ${topFact.detail}` : ''}`,
    };
  }

  if (classification === 'best' || isBest) {
    return {
      headline: topFact ? topFact.label : 'Engine’s #1 choice',
      explanation: topFact
        ? `${move.san} is the best move. ${topFact.detail}`
        : `${move.san} is Stockfish's top choice, keeping the position at ${evalStr}.`,
    };
  }

  if (classification === 'excellent') {
    return {
      headline: 'Very strong move',
      explanation: `${move.san} is nearly as strong as the top choice (${bestMoveSan ?? 'engine best'}).${
        topFact ? ` ${topFact.detail}` : ' Your position remains rock solid.'
      }`,
    };
  }

  if (classification === 'good') {
    return {
      headline: 'Solid move',
      explanation: `${move.san} is a playable move (only ${winLoss.toFixed(1)}% win chance difference).${
        bestMoveSan ? ` ${bestMoveSan} was slightly sharper.` : ''
      }`,
    };
  }

  // Inaccuracy, Mistake, or Blunder
  const severityWord =
    classification === 'blunder'
      ? 'is a blunder'
      : classification === 'mistake'
      ? 'is a mistake'
      : 'is a small inaccuracy';

  const headlineMap: Record<'inaccuracy' | 'mistake' | 'blunder', string> = {
    inaccuracy: topFact ? topFact.label : 'Slightly imprecise',
    mistake: topFact ? topFact.label : 'Missed a better plan',
    blunder: topFact ? topFact.label : 'Big evaluation swing',
  };

  let explanation = `${move.san} ${severityWord}, dropping ${winLoss.toFixed(1)}% win chance (eval ${formatEval(
    evalBefore.scoreCpWhite,
    evalBefore.scoreMateWhite,
    evalBefore.winChanceWhite
  )} → ${evalStr}). `;

  if (topFact && (topFact.kind === 'mate' || topFact.kind === 'hanging' || topFact.kind === 'fork' || topFact.kind === 'material_loss')) {
    explanation += topFact.detail;
  } else if (refReply) {
    explanation += `It gives ${oppName} a strong reply with ${refReply}${
      refutationLineSan[1] ? ` (followed by ${refutationLineSan.slice(1, 3).join(' ')})` : ''
    }.`;
  } else {
    explanation += `There was a much stronger continuation available in this position.`;
  }

  let betterExplanation: string | undefined;
  if (bestMoveSan) {
    betterExplanation = `${bestMoveSan} was better`;
    if (topBestFact) {
      betterExplanation += `: ${topBestFact.detail.charAt(0).toLowerCase() + topBestFact.detail.slice(1)}`;
    } else {
      betterExplanation += ` because it keeps the position under control and denies ${oppName}'s counterplay.`;
    }
  }

  return {
    headline: headlineMap[classification],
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
