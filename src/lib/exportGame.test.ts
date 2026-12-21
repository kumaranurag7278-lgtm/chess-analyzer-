import { describe, expect, it } from 'vitest';
import type { AnalyzedMove, GameReport, LoadedGame } from '../types/chess';
import { buildAnnotatedPgn } from './exportGame';
import { EMPTY_CLASS_COUNTS } from './evalMath';

describe('exportGame buildAnnotatedPgn', () => {
  it('outputs headers, [%eval ...], NAGs, and coach comments', () => {
    const game: LoadedGame = {
      pgn: '1. e4 e5 2. Qh5 Nc6',
      startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      meta: {
        white: 'Alice',
        black: 'Bob',
        result: '1-0',
        date: '2026.12.21',
        event: 'Rapid Match',
      },
      fens: [],
      moves: [
        {
          ply: 1,
          moveNumber: 1,
          side: 'w',
          san: 'e4',
          uci: 'e2e4',
          from: 'e2',
          to: 'e4',
          fenBefore: '',
          fenAfter: '',
          flags: 'b',
        },
        {
          ply: 2,
          moveNumber: 1,
          side: 'b',
          san: 'e5',
          uci: 'e7e5',
          from: 'e7',
          to: 'e5',
          fenBefore: '',
          fenAfter: '',
          flags: 'b',
        },
      ],
    };

    const analyzedMoves: AnalyzedMove[] = [
      {
        ply: 1,
        moveNumber: 1,
        side: 'w',
        san: 'e4',
        uci: 'e2e4',
        from: 'e2',
        to: 'e4',
        fenBefore: '',
        fenAfter: '',
        classification: 'best',
        winBefore: 52,
        winAfter: 52,
        winLoss: 0,
        cpWhiteAfter: 25,
        mateWhiteAfter: null,
        whiteWinAfter: 52,
        bestMoveUci: 'e2e4',
        bestMoveSan: 'e4',
        bestLineSan: ['e4'],
        bestLineUci: ['e2e4'],
        refutationLineSan: [],
        refutationLineUci: [],
        secondBestGap: 0,
        phase: 'opening',
        facts: [],
        bestFacts: [],
        headline: 'Strong center',
        explanation: 'Controls the center.',
        arrows: [],
        highlights: [],
        isCritical: false,
      },
      {
        ply: 2,
        moveNumber: 1,
        side: 'b',
        san: 'e5',
        uci: 'e7e5',
        from: 'e7',
        to: 'e5',
        fenBefore: '',
        fenAfter: '',
        classification: 'blunder',
        winBefore: 48,
        winAfter: 10,
        winLoss: 38,
        cpWhiteAfter: null,
        mateWhiteAfter: 3,
        whiteWinAfter: 90,
        bestMoveUci: 'c7c5',
        bestMoveSan: 'c5',
        bestLineSan: ['c5'],
        bestLineUci: ['c7c5'],
        refutationLineSan: [],
        refutationLineUci: [],
        secondBestGap: 15,
        phase: 'opening',
        facts: [],
        bestFacts: [],
        headline: 'Blunder',
        explanation: 'Allows forced mate.',
        arrows: [],
        highlights: [],
        isCritical: true,
      },
    ];

    const report: GameReport = {
      white: {
        accuracy: 95.4,
        openingAccuracy: 95.4,
        middlegameAccuracy: null,
        endgameAccuracy: null,
        counts: EMPTY_CLASS_COUNTS(),
        avgWinLoss: 1,
      },
      black: {
        accuracy: 61.2,
        openingAccuracy: 61.2,
        middlegameAccuracy: null,
        endgameAccuracy: null,
        counts: EMPTY_CLASS_COUNTS(),
        avgWinLoss: 18,
      },
      opening: { eco: 'C20', name: "King's Pawn Game" },
      turningPoints: [2],
      tips: { w: [], b: [] },
    };

    const pgn = buildAnnotatedPgn(game, analyzedMoves, report);
    expect(pgn).toContain('[White "Alice"]');
    expect(pgn).toContain('[ECO "C20"]');
    expect(pgn).toContain('[%eval 0.25]');
    expect(pgn).toContain('e5 $4 { [%eval #3] Allows forced mate. Best: c5 }');
    expect(pgn.trim().endsWith('1-0')).toBe(true);
  });
});
