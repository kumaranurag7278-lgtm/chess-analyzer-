import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearTablebaseCache,
  countPiecesOnBoard,
  parseTablebaseResponse,
  queryLichessTablebase,
} from './tablebase';

describe('tablebase', () => {
  it('counts pieces on the board accurately', () => {
    expect(countPiecesOnBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(32);
    expect(countPiecesOnBoard('8/8/8/8/8/4K3/4R3/4k3 w - - 0 1')).toBe(3);
    expect(countPiecesOnBoard('8/5pk1/6p1/8/3R4/6P1/5P2/3r2K1 w - - 0 40')).toBe(8);
    expect(countPiecesOnBoard('8/5pk1/6p1/8/3R4/6P1/5P2/6K1 w - - 0 40')).toBe(7);
  });

  it('parses winning White tablebase response (opponent category loss)', () => {
    const fen = '8/8/8/8/8/4K3/4R3/4k3 w - - 0 1';
    const parsed = parseTablebaseResponse(fen, {
      category: 'win',
      dtm: 11,
      moves: [
        { uci: 'e2f2', san: 'Rf2', category: 'loss', dtm: -10 },
        { uci: 'e2d2', san: 'Rd2', category: 'draw', dtm: null },
      ],
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.bestMoveSan).toBe('Rf2');
    expect(parsed!.scoreMateWhite).toBe(5);
    expect(parsed!.winChanceWhite).toBe(100);
    expect(parsed!.lines).toHaveLength(2);
  });

  it('parses winning Black tablebase response (Black to move, opponent loss)', () => {
    const fen = '4K3/4r3/4k3/8/8/8/8/8 b - - 0 1';
    const parsed = parseTablebaseResponse(fen, {
      category: 'win',
      dtm: 7,
      moves: [{ uci: 'e7f7', san: 'Rf7', category: 'loss', dtm: -6 }],
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.scoreMateWhite).toBe(-3);
    expect(parsed!.winChanceWhite).toBe(0);
  });

  it('parses drawn tablebase response', () => {
    const fen = '8/8/8/8/8/4K3/8/4k3 w - - 0 1';
    const parsed = parseTablebaseResponse(fen, {
      category: 'draw',
      dtm: null,
      moves: [{ uci: 'e3d3', san: 'Kd3', category: 'draw', dtm: null }],
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.scoreCpWhite).toBe(0);
    expect(parsed!.scoreMateWhite).toBeNull();
    expect(parsed!.winChanceWhite).toBe(50);
  });

  it('returns null when moves array is empty', () => {
    const fen = '8/8/8/8/8/4K3/8/4k3 w - - 0 1';
    expect(parseTablebaseResponse(fen, { category: 'draw', dtm: null, moves: [] })).toBeNull();
  });

  describe('cache and offline circuit breaker', () => {
    beforeEach(() => {
      clearTablebaseCache();
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('caches valid responses by position key without refetching', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          category: 'win',
          dtm: 11,
          moves: [{ uci: 'e2f2', san: 'Rf2', category: 'loss', dtm: -10 }],
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const fen1 = '8/8/8/8/8/4K3/4R3/4k3 w - - 0 1';
      const fen2SamePosDiffClocks = '8/8/8/8/8/4K3/4R3/4k3 w - - 4 22';

      const first = await queryLichessTablebase(fen1);
      const second = await queryLichessTablebase(fen2SamePosDiffClocks);
      expect(first?.bestMoveSan).toBe('Rf2');
      expect(second?.bestMoveSan).toBe('Rf2');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('trips the cooldown breaker on network failure or 429 so Stockfish is not stalled', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
      });
      vi.stubGlobal('fetch', fetchMock);

      const fenA = '8/8/8/8/8/4K3/4R3/4k3 w - - 0 1';
      const fenB = '8/8/8/8/8/4K3/3R4/4k3 w - - 0 1';

      expect(await queryLichessTablebase(fenA)).toBeNull();
      expect(await queryLichessTablebase(fenB)).toBeNull();
      // Second distinct position skipped immediately while circuit breaker is open
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('treats checkmate category and dtm 0 losses as immediate mate rather than draw', () => {
      const fen = '6k1/5ppp/8/8/8/8/5R2/6K1 w - - 0 1';
      const parsed = parseTablebaseResponse(fen, {
        category: 'win',
        dtm: 1,
        moves: [{ uci: 'f2f8', san: 'Rf8#', category: 'checkmate', dtm: 0 }],
      });
      expect(parsed?.scoreMateWhite).toBe(1);
      expect(parsed?.winChanceWhite).toBe(100);
    });

    it('does not trip global 60s cooldown on a single transient timeout', async () => {
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new Error('timeout'))
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            category: 'win',
            dtm: 11,
            moves: [{ uci: 'e2f2', san: 'Rf2', category: 'loss', dtm: -10 }],
          }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const fenA = '8/8/8/8/8/4K3/4R3/4k3 w - - 0 1';
      const fenB = '8/8/8/8/8/4K3/3R4/4k3 w - - 0 1';

      expect(await queryLichessTablebase(fenA)).toBeNull();
      const second = await queryLichessTablebase(fenB);
      expect(second?.bestMoveSan).toBe('Rf2');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
