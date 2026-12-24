import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  clearCloudEvalCache,
  parseCloudEvalResponse,
  queryLichessCloudEval,
} from './cloudEval';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('cloudEval', () => {
  beforeEach(() => {
    clearCloudEvalCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses centipawn and mate PVs from White perspective into PositionAnalysis', () => {
    const parsed = parseCloudEvalResponse(AFTER_E4_FEN, {
      fen: AFTER_E4_FEN,
      knodes: 50000,
      depth: 42,
      pvs: [
        { moves: 'e7e5 g1f3 b8c6', cp: 22 },
        { moves: 'c7c5 g1f3 d7d6', cp: 28 },
      ],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.bestMoveUci).toBe('e7e5');
    expect(parsed?.bestMoveSan).toBe('e5');
    expect(parsed?.scoreCpWhite).toBe(22);
    expect(parsed?.scoreMateWhite).toBeNull();
    expect(parsed?.lines).toHaveLength(2);
    expect(parsed?.lines[0].depth).toBe(42);
    expect(parsed?.lines[0].sanPv).toEqual(['e5', 'Nf3', 'Nc6']);
    expect(parsed?.lines[1].sanPv).toEqual(['c5', 'Nf3', 'd6']);
  });

  it('handles mate scores properly', () => {
    const parsed = parseCloudEvalResponse(START_FEN, {
      fen: START_FEN,
      knodes: 1000,
      depth: 30,
      pvs: [{ moves: 'e2e4', mate: 5 }],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.scoreMateWhite).toBe(5);
    expect(parsed?.winChanceWhite).toBe(100);
  });

  it('caches hits and does not re-fetch the same position', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        fen: AFTER_E4_FEN,
        knodes: 12000,
        depth: 40,
        pvs: [{ moves: 'e7e5 g1f3', cp: 20 }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await queryLichessCloudEval(AFTER_E4_FEN);
    const second = await queryLichessCloudEval(AFTER_E4_FEN);

    expect(first?.bestMoveSan).toBe('e5');
    expect(second?.bestMoveSan).toBe('e5');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caches 404 misses as null without tripping the circuit breaker', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await queryLichessCloudEval(AFTER_E4_FEN);
    const second = await queryLichessCloudEval(AFTER_E4_FEN);

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Different FEN should still be queried (404 did not trip cooldown)
    await queryLichessCloudEval(START_FEN);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('trips cooldown on 429 rate-limit responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await queryLichessCloudEval(AFTER_E4_FEN);
    const second = await queryLichessCloudEval(START_FEN);

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
