import { Chess } from 'chess.js';
import type { GameMeta, LoadedGame, RemoteGameSummary, Side } from '../types/chess';

/**
 * Strip non-essential PGN noise and parse into LoadedGame with full FEN history.
 */
export function parsePgnToGame(
  rawPgn: string,
  source: GameMeta['source'] = 'pgn',
  extraMeta?: Partial<GameMeta>
): LoadedGame {
  const cleaned = rawPgn.trim();
  if (!cleaned) {
    throw new Error('Please paste a valid PGN or move list.');
  }

  const chess = new Chess();
  try {
    chess.loadPgn(cleaned, { strict: false });
  } catch {
    throw new Error('Could not parse this PGN. Make sure it uses standard chess notation (e.g. 1. e4 e5 2. Nf3 Nc6).');
  }

  const headers = chess.header();
  const history = chess.history({ verbose: true });

  if (history.length === 0) {
    throw new Error('No moves found in this PGN.');
  }

  const startFen = headers.FEN || new Chess().fen();
  const replay = new Chess(startFen);
  const fens: string[] = [replay.fen()];
  const moves: LoadedGame['moves'] = [];

  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    const fenBefore = replay.fen();
    const res = replay.move(h.san);
    if (!res) continue;
    const fenAfter = replay.fen();
    fens.push(fenAfter);
    moves.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      side: res.color as Side,
      san: res.san,
      uci: `${res.from}${res.to}${res.promotion ?? ''}`,
      from: res.from,
      to: res.to,
      fenBefore,
      fenAfter,
      captured: res.captured,
      promotion: res.promotion,
      flags: res.flags,
    });
  }

  const meta: GameMeta = {
    white: extraMeta?.white || headers.White || 'White',
    black: extraMeta?.black || headers.Black || 'Black',
    whiteElo: extraMeta?.whiteElo || headers.WhiteElo || undefined,
    blackElo: extraMeta?.blackElo || headers.BlackElo || undefined,
    result: extraMeta?.result || headers.Result || '*',
    date: extraMeta?.date || headers.Date || undefined,
    event: extraMeta?.event || headers.Event || undefined,
    timeControl: extraMeta?.timeControl || headers.TimeControl || undefined,
    source,
    url: extraMeta?.url || headers.Link || headers.Site || undefined,
  };

  return {
    meta,
    pgn: chess.pgn(),
    startFen,
    fens,
    moves,
  };
}

/**
 * Fetch recent games from Chess.com Public API (no API key required).
 */
export async function fetchChessComGames(username: string, limit = 15): Promise<RemoteGameSummary[]> {
  const user = username.trim().toLowerCase();
  if (!user) throw new Error('Enter a Chess.com username.');

  const archivesRes = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`);
  if (archivesRes.status === 404) {
    throw new Error(`Chess.com user "${username}" not found.`);
  }
  if (!archivesRes.ok) {
    throw new Error(`Chess.com API returned ${archivesRes.status}. Please try again.`);
  }

  const archivesData = (await archivesRes.json()) as { archives?: string[] };
  const archives = archivesData.archives ?? [];
  if (archives.length === 0) {
    throw new Error(`No public games found for "${username}".`);
  }

  const summaries: RemoteGameSummary[] = [];
  // Fetch from newest archive backward until we have enough games
  for (let i = archives.length - 1; i >= 0 && summaries.length < limit; i--) {
    const res = await fetch(archives[i]);
    if (!res.ok) continue;
    const data = (await res.json()) as {
      games?: Array<{
        url?: string;
        pgn?: string;
        time_class?: string;
        end_time?: number;
        white?: { username?: string; rating?: number; result?: string };
        black?: { username?: string; rating?: number; result?: string };
      }>;
    };
    const games = (data.games ?? []).slice().reverse();
    for (const g of games) {
      if (!g.pgn || g.pgn.trim().length === 0) continue;
      const whiteResult = g.white?.result;
      const blackResult = g.black?.result;
      let result = '*';
      if (whiteResult === 'win') result = '1-0';
      else if (blackResult === 'win') result = '0-1';
      else if (
        whiteResult === 'agreed' ||
        whiteResult === 'repetition' ||
        whiteResult === 'stalemate' ||
        whiteResult === 'insufficient' ||
        whiteResult === '50move' ||
        whiteResult === 'timevsinsufficient'
      ) {
        result = '½-½';
      }

      const dateStr = g.end_time
        ? new Date(g.end_time * 1000).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : '';

      summaries.push({
        id: g.url || `${i}-${summaries.length}`,
        source: 'chesscom',
        white: g.white?.username || 'White',
        black: g.black?.username || 'Black',
        whiteElo: g.white?.rating?.toString(),
        blackElo: g.black?.rating?.toString(),
        result,
        date: dateStr,
        timeControl: g.time_class,
        pgn: g.pgn,
        url: g.url,
      });

      if (summaries.length >= limit) break;
    }
  }

  return summaries;
}

/**
 * Fetch recent games from Lichess Public API (no API key required).
 */
export async function fetchLichessGames(username: string, limit = 15): Promise<RemoteGameSummary[]> {
  const user = username.trim();
  if (!user) throw new Error('Enter a Lichess username.');

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${limit}&pgnInJson=true&opening=true`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/x-ndjson',
    },
  });

  if (res.status === 404) {
    throw new Error(`Lichess user "${username}" not found.`);
  }
  if (!res.ok) {
    throw new Error(`Lichess API returned ${res.status}. Please try again.`);
  }

  const text = await res.text();
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error(`No public games found for "${username}".`);
  }

  const summaries: RemoteGameSummary[] = [];
  for (const line of lines) {
    try {
      const g = JSON.parse(line) as {
        id: string;
        speed?: string;
        createdAt?: number;
        winner?: 'white' | 'black';
        pgn?: string;
        opening?: { name?: string };
        players?: {
          white?: { user?: { name?: string }; rating?: number };
          black?: { user?: { name?: string }; rating?: number };
        };
      };
      if (!g.pgn) continue;
      const result = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '½-½';
      const dateStr = g.createdAt
        ? new Date(g.createdAt).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : '';

      summaries.push({
        id: g.id,
        source: 'lichess',
        white: g.players?.white?.user?.name || 'Anonymous',
        black: g.players?.black?.user?.name || 'Anonymous',
        whiteElo: g.players?.white?.rating?.toString(),
        blackElo: g.players?.black?.rating?.toString(),
        result,
        date: dateStr,
        timeControl: g.speed,
        opening: g.opening?.name,
        pgn: g.pgn,
        url: `https://lichess.org/${g.id}`,
      });
    } catch {
      // skip malformed NDJSON line
    }
  }

  return summaries;
}

/**
 * If user pastes a Lichess game URL (e.g. https://lichess.org/AbCdEfGh), fetch its PGN.
 */
export async function fetchLichessGameByUrl(urlOrId: string): Promise<string | null> {
  const match = urlOrId.trim().match(/lichess\.org\/([a-zA-Z0-9]{8})/);
  if (!match) return null;
  const gameId = match[1];
  const res = await fetch(`https://lichess.org/game/export/${gameId}?clocks=0&evals=0`, {
    headers: { Accept: 'application/x-chess-pgn' },
  });
  if (!res.ok) {
    throw new Error(`Could not fetch Lichess game ${gameId}.`);
  }
  return res.text();
}
