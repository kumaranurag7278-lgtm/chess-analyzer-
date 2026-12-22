import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiRateLimitError,
  fetchChessComGames,
  parsePgnToGame,
  verifyPublicPlayer,
} from './importers';

describe('parsePgnToGame', () => {
  it('parses a valid PGN into LoadedGame with metadata and full FEN history', () => {
    const pgn = `[Event "Test Match"]
[Site "Online"]
[Date "2026.12.20"]
[White "Alice"]
[Black "Bob"]
[WhiteElo "1500"]
[BlackElo "1480"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0`;

    const game = parsePgnToGame(pgn, 'pgn');

    expect(game.meta.white).toBe('Alice');
    expect(game.meta.black).toBe('Bob');
    expect(game.meta.whiteElo).toBe('1500');
    expect(game.meta.blackElo).toBe('1480');
    expect(game.meta.result).toBe('1-0');
    expect(game.meta.event).toBe('Test Match');
    expect(game.meta.source).toBe('pgn');

    expect(game.moves).toHaveLength(6);
    expect(game.fens).toHaveLength(7);
    expect(game.moves[0]).toMatchObject({
      ply: 1,
      moveNumber: 1,
      side: 'w',
      san: 'e4',
      uci: 'e2e4',
      from: 'e2',
      to: 'e4',
    });
    expect(game.moves[5]).toMatchObject({
      ply: 6,
      moveNumber: 3,
      side: 'b',
      san: 'a6',
      uci: 'a7a6',
      from: 'a7',
      to: 'a6',
    });
  });

  it('parses a PGN with a custom FEN header', () => {
    const customFen = 'k7/4P3/8/8/8/8/8/4K3 w - - 0 1';
    const pgn = `[SetUp "1"]
[FEN "${customFen}"]
[White "W"]
[Black "B"]
[Result "*"]

1. e8=Q+ Ka7 *`;

    const game = parsePgnToGame(pgn);
    expect(game.startFen).toBe(customFen);
    expect(game.fens[0]).toBe(customFen);
    expect(game.moves).toHaveLength(2);
    expect(game.moves[0].san).toBe('e8=Q+');
    expect(game.moves[0].promotion).toBe('q');
    expect(game.moves[0].uci).toBe('e7e8q');
  });

  it('handles pawn promotion moves properly', () => {
    const customFen = '3qk3/4P3/8/8/8/8/8/4K3 w - - 0 1';
    const pgn = `[SetUp "1"]
[FEN "${customFen}"]
[Result "*"]

1. exd8=N *`;

    const game = parsePgnToGame(pgn);
    expect(game.moves[0]).toMatchObject({
      san: 'exd8=N',
      uci: 'e7d8n',
      from: 'e7',
      to: 'd8',
      captured: 'q',
      promotion: 'n',
    });
  });

  it('handles kingside and queenside castling', () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 d6 4. O-O Bg4 5. d3 Qd7 6. Be3 O-O-O';
    const game = parsePgnToGame(pgn);

    const whiteCastle = game.moves.find((m) => m.san === 'O-O');
    const blackCastle = game.moves.find((m) => m.san === 'O-O-O');

    expect(whiteCastle).toMatchObject({
      side: 'w',
      from: 'e1',
      to: 'g1',
      uci: 'e1g1',
    });
    expect(blackCastle).toMatchObject({
      side: 'b',
      from: 'e8',
      to: 'c8',
      uci: 'e8c8',
    });
  });

  it('defaults missing or "?" player headers to White and Black', () => {
    const pgn = `[Event "Casual"]
[White "?"]
[Black ""]
[Result "*"]

1. e4 e5 *`;

    const game = parsePgnToGame(pgn);
    expect(game.meta.white).toBe('White');
    expect(game.meta.black).toBe('Black');

    const bareGame = parsePgnToGame('1. d4 d5 *');
    expect(bareGame.meta.white).toBe('White');
    expect(bareGame.meta.black).toBe('Black');
  });

  it('throws on empty or whitespace-only input', () => {
    expect(() => parsePgnToGame('')).toThrow();
    expect(() => parsePgnToGame('   \n\t  ')).toThrow();
  });

  it('throws on garbage input', () => {
    expect(() => parsePgnToGame('not a valid pgn at all 12345 xyz')).toThrow();
    expect(() => parsePgnToGame('[Event "Empty Only"]\n\n*')).toThrow();
  });
});

describe('public API importers & handle verification', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('retries Chess.com 429 and throws ApiRateLimitError instead of silently returning empty', async () => {
    const rateLimitedFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/games/archives')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ archives: ['https://api.chess.com/pub/player/alex/games/2026/12'] }),
        };
      }
      return {
        ok: false,
        status: 429,
        headers: new Headers(),
      };
    });
    vi.stubGlobal('fetch', rateLimitedFetch);

    await expect(fetchChessComGames('alex', 10, 0)).rejects.toThrow(ApiRateLimitError);
    // 1 archives call + 3 attempts (initial + 2 retries) on archive URL
    expect(rateLimitedFetch).toHaveBeenCalledTimes(4);
  });

  it('verifies public Chess.com and Lichess handles and rejects 404', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/player/magnuscarlsen')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ username: 'MagnusCarlsen' }),
        };
      }
      return {
        ok: false,
        status: 404,
        headers: new Headers(),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(verifyPublicPlayer('chesscom', 'magnuscarlsen')).resolves.toEqual({
      displayName: 'MagnusCarlsen',
    });
    await expect(verifyPublicPlayer('lichess', 'no_such_user_xyz')).rejects.toThrow(
      /Lichess user "no_such_user_xyz" not found/
    );
  });
});
