import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { OPENING_BOOK, findDeepestOpening, matchOpeningAtPly } from './openings';
import { parsePgnToGame } from '../lib/importers';

describe('opening book & transposition matching', () => {
  it('replays every OPENING_BOOK line legally with chess.js', () => {
    for (const entry of OPENING_BOOK) {
      const chess = new Chess();
      for (const san of entry.moves.split(' ')) {
        const moved = chess.move(san);
        expect(moved, `Illegal move "${san}" in ${entry.eco} ${entry.name}`).toBeTruthy();
      }
    }
  });

  it('recognizes transpositions via FEN even when the SAN move order differs', () => {
    // 1. c4 e6 2. Nc3 d5 3. d4 Nf6 transposes into Queen's Gambit Declined (3...Nf6 / D37 or D31)
    const transposedQgd = parsePgnToGame('1. c4 e6 2. Nc3 d5 3. d4 Nf6 4. Nf3 *', 'pgn');
    const sans = transposedQgd.moves.map((m) => m.san);
    const deepest = findDeepestOpening(sans, transposedQgd.fens);

    expect(deepest).not.toBeNull();
    expect(deepest?.name).toContain("Queen's Gambit Declined");

    // 1. d4 Nf6 2. Bf4 d5 transposes into London System (D02)
    const transposedLondon = parsePgnToGame('1. d4 Nf6 2. Bf4 d5 *', 'pgn');
    const londonSans = transposedLondon.moves.map((m) => m.san);
    const hitAt4 = matchOpeningAtPly(londonSans, transposedLondon.fens[4]);

    expect(hitAt4).not.toBeNull();
    expect(hitAt4?.name).toContain('London System');
    expect(hitAt4?.isExactBook).toBe(true);
  });
});
