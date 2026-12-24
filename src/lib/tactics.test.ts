import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { SAMPLE_GAMES } from '../data/sampleGames';
import { parsePgnToGame } from './importers';
import {
  buildAnalyzedMove,
  classifyTacticalError,
  detectForkFromSquare,
  detectSacrifice,
  findHangingPieces,
} from './tactics';
import type { PositionAnalysis } from '../types/chess';

describe('detectSacrifice (SEE)', () => {
  it('returns false for an even trade (queen for queen, or minor for minor)', () => {
    // White Queen on d1 takes Black Queen on d4 defended by Black Rook on d8: +9 - 9 = 0
    const evenQueenTradeFen = '3rk3/8/8/8/3q4/8/8/3QK3 w - - 0 1';
    expect(detectSacrifice(evenQueenTradeFen, 'd1d4', 'w')).toBe(false);

    // White Bishop on b5 takes Black Knight on c6 defended by b7 pawn: +3 - 3 = 0
    const evenMinorTradeFen = '4k3/1p6/2n5/1B6/8/8/8/4K3 w - - 0 1';
    expect(detectSacrifice(evenMinorTradeFen, 'b5c6', 'w')).toBe(false);
  });

  it('returns true for a knight given for a pawn', () => {
    // White Knight on g5 captures Black pawn on f7 defended by Black King on e8: +1 - 3 = -2
    const knightForPawnFen = '4k3/5p2/8/6N1/8/8/8/4K3 w - - 0 1';
    expect(detectSacrifice(knightForPawnFen, 'g5f7', 'w')).toBe(true);
  });

  it('returns true for a queen sacrifice leading to mate', () => {
    // White Queen on h6 plays Qg7+, Black King must capture (+0 - 9 = -9) before Rd8# or similar
    const queenSacFen = '3r2k1/5p2/6PQ/8/8/8/8/4K2R w - - 0 1';
    expect(detectSacrifice(queenSacFen, 'h6g7', 'w')).toBe(true);
  });
});

describe('Opera Game 16.Qb8+ brilliant detection', () => {
  it('classifies Morphy 16.Qb8+ as brilliant when given forced-mate fixture evals', () => {
    const opera = SAMPLE_GAMES.find((g) => g.id === 'opera-game');
    expect(opera).toBeDefined();
    const game = parsePgnToGame(opera!.pgn);
    const qb8Move = game.moves.find((m) => m.san === 'Qb8+');
    expect(qb8Move).toBeDefined();

    expect(detectSacrifice(qb8Move!.fenBefore, qb8Move!.uci, 'w')).toBe(true);

    const evalBefore: PositionAnalysis = {
      fen: qb8Move!.fenBefore,
      lines: [
        {
          pv: [qb8Move!.uci, 'd7b8', 'd1d8'],
          sanPv: ['Qb8+', 'Nxb8', 'Rd8#'],
          scoreCp: null,
          scoreMate: 2,
          winChance: 100,
          depth: 13,
        },
        {
          pv: ['b3e6'],
          sanPv: ['Qxe6'],
          scoreCp: 320,
          scoreMate: null,
          winChance: 76,
          depth: 13,
        },
      ],
      bestMoveUci: qb8Move!.uci,
      bestMoveSan: 'Qb8+',
      winChanceWhite: 100,
      scoreCpWhite: null,
      scoreMateWhite: 2,
    };

    const evalAfter: PositionAnalysis = {
      fen: qb8Move!.fenAfter,
      lines: [
        {
          pv: ['d7b8', 'd1d8'],
          sanPv: ['Nxb8', 'Rd8#'],
          scoreCp: null,
          scoreMate: 1,
          winChance: 100,
          depth: 13,
        },
      ],
      bestMoveUci: 'd7b8',
      bestMoveSan: 'Nxb8',
      winChanceWhite: 100,
      scoreCpWhite: null,
      scoreMateWhite: 1,
    };

    const analyzed = buildAnalyzedMove({
      move: qb8Move!,
      evalBefore,
      evalAfter,
      isBook: false,
      openingInfo: null,
    });

    expect(analyzed.classification).toBe('brilliant');
  });
});

describe('Miss classification integration', () => {
  it('classifies a move after an opponent blunder as miss when winBefore >= 65, winAfter < 60, and winLoss <= 20', () => {
    const game = parsePgnToGame('1. e4 e5 2. Qh5 g6 3. Nf3 Nc6');
    const blackBlunder = game.moves[3]; // 2...g6?
    const whiteMove = game.moves[4]; // 3. Nf3

    // Opponent (Black) blundered from ~50% White win to 75% White win (lost 25% Win%)
    const evalOppBefore: PositionAnalysis = {
      fen: blackBlunder.fenBefore,
      lines: [
        {
          pv: ['b8c6'],
          sanPv: ['Nc6'],
          scoreCp: 0,
          scoreMate: null,
          winChance: 50,
          depth: 13,
        },
      ],
      bestMoveUci: 'b8c6',
      bestMoveSan: 'Nc6',
      winChanceWhite: 50,
      scoreCpWhite: 0,
      scoreMateWhite: null,
    };

    // White has +298 cp (~75.0% Win%) after 2...g6; 3. Nf3 drops to +76 cp (~57.0% Win%, loss 18.0 <= 20)
    const evalBefore: PositionAnalysis = {
      fen: whiteMove.fenBefore,
      lines: [
        {
          pv: ['h5e5'],
          sanPv: ['Qxe5+'],
          scoreCp: 298,
          scoreMate: null,
          winChance: 75,
          depth: 13,
        },
      ],
      bestMoveUci: 'h5e5',
      bestMoveSan: 'Qxe5+',
      winChanceWhite: 75,
      scoreCpWhite: 298,
      scoreMateWhite: null,
    };

    const evalAfter: PositionAnalysis = {
      fen: whiteMove.fenAfter,
      lines: [
        {
          pv: ['g6h5'],
          sanPv: ['gxh5'],
          scoreCp: 76,
          scoreMate: null,
          winChance: 57,
          depth: 13,
        },
      ],
      bestMoveUci: 'g6h5',
      bestMoveSan: 'gxh5',
      winChanceWhite: 57,
      scoreCpWhite: 76,
      scoreMateWhite: null,
    };

    const oppAnalyzed = buildAnalyzedMove({
      move: blackBlunder,
      evalBefore: evalOppBefore,
      evalAfter: evalBefore,
      isBook: false,
      openingInfo: null,
    });
    expect(oppAnalyzed.winLoss).toBeGreaterThanOrEqual(10);

    const whiteAnalyzed = buildAnalyzedMove({
      move: whiteMove,
      evalBefore,
      evalAfter,
      isBook: false,
      openingInfo: null,
      prevOpponentWinLoss: oppAnalyzed.winLoss,
    });
    expect(whiteAnalyzed.winBefore).toBeGreaterThanOrEqual(65);
    expect(whiteAnalyzed.winAfter).toBeLessThan(60);
    expect(whiteAnalyzed.winLoss).toBeGreaterThan(5.5);
    expect(whiteAnalyzed.winLoss).toBeLessThanOrEqual(20);
    expect(whiteAnalyzed.classification).toBe('miss');

    // Dropping from 80 to 55 loses 25 Win% (> 20), so it stays a blunder
    const eval80: PositionAnalysis = {
      ...evalBefore,
      lines: [{ pv: ['h5e5'], sanPv: ['Qxe5+'], scoreCp: 377, scoreMate: null, winChance: 80, depth: 13 }],
      winChanceWhite: 80,
      scoreCpWhite: 377,
    };
    const eval55: PositionAnalysis = {
      ...evalAfter,
      lines: [{ pv: ['g6h5'], sanPv: ['gxh5'], scoreCp: 55, scoreMate: null, winChance: 55, depth: 13 }],
      winChanceWhite: 55,
      scoreCpWhite: 55,
    };
    const over20Analyzed = buildAnalyzedMove({
      move: whiteMove,
      evalBefore: eval80,
      evalAfter: eval55,
      isBook: false,
      openingInfo: null,
      prevOpponentWinLoss: oppAnalyzed.winLoss,
    });
    expect(over20Analyzed.winLoss).toBeGreaterThan(20);
    expect(over20Analyzed.classification).toBe('blunder');
  });
});

describe('Book move Win% loss & PV-grounded coach text', () => {
  it('keeps the book badge when losing >= 5 Win% and reports engine preference and loss', () => {
    const game = parsePgnToGame('1. e4 e5 2. f4');
    const move = game.moves[2]; // 2. f4 (King's Gambit)

    const evalBefore: PositionAnalysis = {
      fen: move.fenBefore,
      lines: [
        {
          pv: ['g1f3', 'b8c6'],
          sanPv: ['Nf3', 'Nc6'],
          scoreCp: 35,
          scoreMate: null,
          winChance: 53.2,
          depth: 16,
        },
      ],
      bestMoveUci: 'g1f3',
      bestMoveSan: 'Nf3',
      winChanceWhite: 53.2,
      scoreCpWhite: 35,
      scoreMateWhite: null,
    };

    const evalAfter: PositionAnalysis = {
      fen: move.fenAfter,
      lines: [
        {
          pv: ['e5f4'],
          sanPv: ['exf4'],
          scoreCp: -45,
          scoreMate: null,
          winChance: 45.9,
          depth: 16,
        },
      ],
      bestMoveUci: 'e5f4',
      bestMoveSan: 'exf4',
      winChanceWhite: 45.9,
      scoreCpWhite: -45,
      scoreMateWhite: null,
    };

    const analyzed = buildAnalyzedMove({
      move,
      evalBefore,
      evalAfter,
      isBook: true,
      openingInfo: { eco: 'C30', name: "King's Gambit" },
    });

    expect(analyzed.classification).toBe('book');
    expect(analyzed.winLoss).toBeGreaterThanOrEqual(5);
    expect(analyzed.explanation).toContain('Book move');
    expect(analyzed.explanation).toContain('Nf3');
    expect(analyzed.explanation).toContain(`-${analyzed.winLoss.toFixed(1)}%`);
    expect(analyzed.betterExplanation).toContain('Nf3');
    expect(analyzed.arrows.some((a) => a.brush === 'green' && a.dest === 'f3')).toBe(true);
  });
});

describe('Tactical detectors (small FEN positions)', () => {
  it('detects a hanging piece on a small FEN position', () => {
    const fenAfter = '4k3/8/8/1b6/R7/8/8/4K3 b - - 0 1';
    const hanging = findHangingPieces(new Chess(fenAfter), 'w');
    expect(hanging).toEqual([
      { square: 'a4', type: 'r', by: 'b', bySq: 'b5', undefended: true },
    ]);

    const fenBefore = '4k3/8/8/1b6/8/8/8/R3K3 w - - 0 1';
    const game = parsePgnToGame(`[SetUp "1"]\n[FEN "${fenBefore}"]\n\n1. Ra4 *`);
    const analyzed = buildAnalyzedMove({
      move: game.moves[0],
      evalBefore: {
        fen: fenBefore,
        lines: [{ pv: ['a1b1'], sanPv: ['Rb1'], scoreCp: 0, scoreMate: null, winChance: 50, depth: 12 }],
        bestMoveUci: 'a1b1',
        bestMoveSan: 'Rb1',
        winChanceWhite: 50,
        scoreCpWhite: 0,
        scoreMateWhite: null,
      },
      evalAfter: {
        fen: game.moves[0].fenAfter,
        lines: [{ pv: ['b5a4'], sanPv: ['Bxa4'], scoreCp: -500, scoreMate: null, winChance: 14, depth: 12 }],
        bestMoveUci: 'b5a4',
        bestMoveSan: 'Bxa4',
        winChanceWhite: 14,
        scoreCpWhite: -500,
        scoreMateWhite: null,
      },
      isBook: false,
      openingInfo: null,
    });
    expect(analyzed.facts.some((f) => f.kind === 'hanging')).toBe(true);
    expect(classifyTacticalError(analyzed)).toBe('hanging');
  });

  it('detects a knight fork from a small FEN position and when allowing a fork', () => {
    const forkFen = 'r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1';
    const targets = detectForkFromSquare(new Chess(forkFen), 'c7', 'w');
    expect(targets).toEqual([
      { square: 'e8', type: 'k' },
      { square: 'a8', type: 'r' },
    ]);

    const fenBefore = '4k3/8/8/8/1n6/8/4P3/R2K4 w - - 0 1';
    const game = parsePgnToGame(`[SetUp "1"]\n[FEN "${fenBefore}"]\n\n1. Ke1 *`);
    const analyzed = buildAnalyzedMove({
      move: game.moves[0],
      evalBefore: {
        fen: fenBefore,
        lines: [{ pv: ['d1d2'], sanPv: ['Kd2'], scoreCp: 50, scoreMate: null, winChance: 55, depth: 12 }],
        bestMoveUci: 'd1d2',
        bestMoveSan: 'Kd2',
        winChanceWhite: 55,
        scoreCpWhite: 50,
        scoreMateWhite: null,
      },
      evalAfter: {
        fen: game.moves[0].fenAfter,
        lines: [{ pv: ['b4c2', 'e1d2', 'c2a1'], sanPv: ['Nc2+', 'Kd2', 'Nxa1'], scoreCp: -450, scoreMate: null, winChance: 16, depth: 12 }],
        bestMoveUci: 'b4c2',
        bestMoveSan: 'Nc2+',
        winChanceWhite: 16,
        scoreCpWhite: -450,
        scoreMateWhite: null,
      },
      isBook: false,
      openingInfo: null,
    });
    expect(analyzed.facts.some((f) => f.kind === 'fork')).toBe(true);
    expect(classifyTacticalError(analyzed)).toBe('fork');
  });

  it('detects missing a free undefended piece', () => {
    const fenBefore = '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1';
    const game = parsePgnToGame(`[SetUp "1"]\n[FEN "${fenBefore}"]\n\n1. Kf1 *`);
    const analyzed = buildAnalyzedMove({
      move: game.moves[0],
      evalBefore: {
        fen: fenBefore,
        lines: [{ pv: ['d1d5'], sanPv: ['Rxd5'], scoreCp: 850, scoreMate: null, winChance: 95, depth: 12 }],
        bestMoveUci: 'd1d5',
        bestMoveSan: 'Rxd5',
        winChanceWhite: 95,
        scoreCpWhite: 850,
        scoreMateWhite: null,
      },
      evalAfter: {
        fen: game.moves[0].fenAfter,
        lines: [{ pv: ['d5c3'], sanPv: ['Nc3'], scoreCp: 450, scoreMate: null, winChance: 78, depth: 12 }],
        bestMoveUci: 'd5c3',
        bestMoveSan: 'Nc3',
        winChanceWhite: 78,
        scoreCpWhite: 450,
        scoreMateWhite: null,
      },
      isBook: false,
      openingInfo: null,
    });
    expect(classifyTacticalError(analyzed)).toBe('missed');
  });

  it('detects missed forced mate and allowing forced mate', () => {
    const fenBefore = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
    const game = parsePgnToGame(`[SetUp "1"]\n[FEN "${fenBefore}"]\n\n1. Kf1 *`);
    const missedMate = buildAnalyzedMove({
      move: game.moves[0],
      evalBefore: {
        fen: fenBefore,
        lines: [{ pv: ['e1e8'], sanPv: ['Re8#'], scoreCp: null, scoreMate: 1, winChance: 100, depth: 12 }],
        bestMoveUci: 'e1e8',
        bestMoveSan: 'Re8#',
        winChanceWhite: 100,
        scoreCpWhite: null,
        scoreMateWhite: 1,
      },
      evalAfter: {
        fen: game.moves[0].fenAfter,
        lines: [{ pv: ['g8f8'], sanPv: ['Kf8'], scoreCp: 200, scoreMate: null, winChance: 67, depth: 12 }],
        bestMoveUci: 'g8f8',
        bestMoveSan: 'Kf8',
        winChanceWhite: 67,
        scoreCpWhite: 200,
        scoreMateWhite: null,
      },
      isBook: false,
      openingInfo: null,
    });
    expect(missedMate.facts.some((f) => f.kind === 'mate' && f.label === 'Missed forced mate')).toBe(true);
    expect(classifyTacticalError(missedMate)).toBe('missed');

    const allowMateBefore = '6k1/5ppp/8/8/8/8/5PPP/3r2K1 w - - 0 1';
    // Opponent mate-in-1 allowed after a neutral move in a small fixture
    const game2 = parsePgnToGame(`[SetUp "1"]\n[FEN "4r1k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1"]\n\n1. Kf1 *`);
    const allowedMate = buildAnalyzedMove({
      move: game2.moves[0],
      evalBefore: {
        fen: allowMateBefore,
        lines: [{ pv: ['e1e8'], sanPv: ['Rxe8#'], scoreCp: 0, scoreMate: null, winChance: 50, depth: 12 }],
        bestMoveUci: 'e1e8',
        bestMoveSan: 'Rxe8#',
        winChanceWhite: 50,
        scoreCpWhite: 0,
        scoreMateWhite: null,
      },
      evalAfter: {
        fen: game2.moves[0].fenAfter,
        lines: [{ pv: ['e8e1'], sanPv: ['Rxe1#'], scoreCp: null, scoreMate: -1, winChance: 0, depth: 12 }],
        bestMoveUci: 'e8e1',
        bestMoveSan: 'Rxe1#',
        winChanceWhite: 0,
        scoreCpWhite: null,
        scoreMateWhite: -1,
      },
      isBook: false,
      openingInfo: null,
    });
    expect(allowedMate.facts.some((f) => f.kind === 'mate' && f.label === 'Allows mate in 1')).toBe(true);
  });

  it('classifyTacticalError does not misclassify pre-existing hanging pieces or the mover own fork', () => {
    // White has a pre-existing hanging rook on a4 in both fenBefore and fenAfter; moves Kh2 -> not newly hanging
    const preHangingBefore = '4k3/8/8/1b6/R7/8/8/4K3 w - - 0 1';
    const preHangingGame = parsePgnToGame(`[SetUp "1"]\n[FEN "${preHangingBefore}"]\n\n1. Kf2 *`);
    const analyzedPre = buildAnalyzedMove({
      move: preHangingGame.moves[0],
      evalBefore: {
        fen: preHangingBefore,
        lines: [{ pv: ['a4a8'], sanPv: ['Ra8+'], scoreCp: 100, scoreMate: null, winChance: 59, depth: 12 }],
        bestMoveUci: 'a4a8',
        bestMoveSan: 'Ra8+',
        winChanceWhite: 59,
        scoreCpWhite: 100,
        scoreMateWhite: null,
      },
      evalAfter: {
        fen: preHangingGame.moves[0].fenAfter,
        lines: [{ pv: ['b5a4'], sanPv: ['Bxa4'], scoreCp: -400, scoreMate: null, winChance: 19, depth: 12 }],
        bestMoveUci: 'b5a4',
        bestMoveSan: 'Bxa4',
        winChanceWhite: 19,
        scoreCpWhite: -400,
        scoreMateWhite: null,
      },
      isBook: false,
      openingInfo: null,
    });
    expect(classifyTacticalError(analyzedPre)).not.toBe('hanging');

    // Mover's own fork fact ('Simultaneously attacks...') with winLoss > 10 is NOT classified as walking into a fork
    const ownForkAnalyzed = {
      ...analyzedPre,
      winLoss: 15,
      refutationLineUci: [],
      facts: [
        {
          kind: 'fork' as const,
          label: 'Fork',
          detail: 'Simultaneously attacks the king on e8 and the rook on a8.',
        },
      ],
      bestFacts: [],
    };
    expect(classifyTacticalError(ownForkAnalyzed)).toBeNull();
  });
});
