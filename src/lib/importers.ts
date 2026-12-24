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

  const cleanPlayerName = (val: string | null | undefined, fallback: 'White' | 'Black'): string => {
    const trimmed = val?.trim();
    if (!trimmed || trimmed === '?' || trimmed.toLowerCase() === 'unknown') {
      return fallback;
    }
    return trimmed;
  };

  const meta: GameMeta = {
    white: cleanPlayerName(extraMeta?.white ?? headers.White, 'White'),
    black: cleanPlayerName(extraMeta?.black ?? headers.Black, 'Black'),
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

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_CHESSCOM_ARCHIVES = 12;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(3000, Math.round(secs * 1000));
  }
  return null;
}

export class ApiRateLimitError extends Error {
  constructor(serviceName: string) {
    super(`${serviceName} is temporarily rate-limiting requests. Wait a few seconds and try again.`);
    this.name = 'ApiRateLimitError';
  }
}

async function fetchWithRetry(
  url: string,
  init: RequestInit | undefined,
  options: { serviceName: string; maxRetries?: number; retryDelayMs?: number }
): Promise<Response> {
  const { serviceName, maxRetries = 2, retryDelayMs } = options;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        const waitMs =
          retryDelayMs ??
          parseRetryAfterMs(res.headers.get('Retry-After')) ??
          450 * (attempt + 1);
        await sleep(waitMs);
        continue;
      }
      return res;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (attempt < maxRetries) {
        await sleep(retryDelayMs ?? 450 * (attempt + 1));
        continue;
      }
      throw new Error(
        isAbort
          ? `Request to ${serviceName} timed out. Check your connection and try again.`
          : `Could not reach ${serviceName}. Check your connection and try again.`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`Could not reach ${serviceName}.`);
}

/**
 * Verify that a public Chess.com or Lichess profile exists before saving it.
 */
export async function verifyPublicPlayer(
  platform: 'chesscom' | 'lichess',
  username: string
): Promise<{ displayName: string }> {
  const clean = username.trim();
  if (!clean) {
    throw new Error(`Enter a ${platform === 'chesscom' ? 'Chess.com' : 'Lichess'} username.`);
  }

  if (platform === 'chesscom') {
    const res = await fetchWithRetry(
      `https://api.chess.com/pub/player/${encodeURIComponent(clean.toLowerCase())}`,
      undefined,
      { serviceName: 'Chess.com', maxRetries: 1 }
    );
    if (res.status === 404) {
      throw new Error(`Chess.com user "${clean}" not found.`);
    }
    if (res.status === 429) {
      throw new ApiRateLimitError('Chess.com');
    }
    if (!res.ok) {
      throw new Error(`Chess.com API returned ${res.status}. Please try again.`);
    }
    const profile = (await res.json()) as { username?: string };
    return { displayName: profile.username || clean };
  }

  const res = await fetchWithRetry(
    `https://lichess.org/api/user/${encodeURIComponent(clean)}`,
    { headers: { Accept: 'application/json' } },
    { serviceName: 'Lichess', maxRetries: 1 }
  );
  if (res.status === 404) {
    throw new Error(`Lichess user "${clean}" not found.`);
  }
  if (res.status === 429) {
    throw new ApiRateLimitError('Lichess');
  }
  if (!res.ok) {
    throw new Error(`Lichess API returned ${res.status}. Please try again.`);
  }
  const profile = (await res.json()) as { username?: string };
  return { displayName: profile.username || clean };
}

/**
 * Fetch recent games from Chess.com Public API (no API key required).
 */
export async function fetchChessComGames(
  username: string,
  limit = 15,
  retryDelayMs?: number
): Promise<RemoteGameSummary[]> {
  const user = username.trim().toLowerCase();
  if (!user) throw new Error('Enter a Chess.com username.');

  const archivesRes = await fetchWithRetry(
    `https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`,
    undefined,
    { serviceName: 'Chess.com', retryDelayMs }
  );
  if (archivesRes.status === 404) {
    throw new Error(`Chess.com user "${username}" not found.`);
  }
  if (archivesRes.status === 429) {
    throw new ApiRateLimitError('Chess.com');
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
  const oldestIdx = Math.max(0, archives.length - MAX_CHESSCOM_ARCHIVES);
  // Fetch from newest archive backward until we have enough games
  for (let i = archives.length - 1; i >= oldestIdx && summaries.length < limit; i--) {
    const res = await fetchWithRetry(archives[i], undefined, {
      serviceName: 'Chess.com',
      retryDelayMs,
    });
    if (res.status === 429) {
      if (summaries.length === 0) {
        throw new ApiRateLimitError('Chess.com');
      }
      break;
    }
    if (!res.ok) continue;
      const data = (await res.json()) as {
        games?: Array<{
          url?: string;
          pgn?: string;
          rules?: string;
          time_class?: string;
          end_time?: number;
          white?: { username?: string; rating?: number; result?: string };
          black?: { username?: string; rating?: number; result?: string };
        }>;
      };
      const games = (data.games ?? []).slice().reverse();
      for (const g of games) {
        if (!g.pgn || g.pgn.trim().length === 0) continue;
        if (g.rules && g.rules !== 'chess') continue;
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

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${limit}&pgnInJson=true&opening=true&finished=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`;
  const res = await fetchWithRetry(
    url,
    { headers: { Accept: 'application/x-ndjson' } },
    { serviceName: 'Lichess' }
  );

  if (res.status === 404) {
    throw new Error(`Lichess user "${username}" not found.`);
  }
  if (res.status === 429) {
    throw new ApiRateLimitError('Lichess');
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
        variant?: string;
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
      if (g.variant && g.variant !== 'standard') continue;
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

const LICHESS_RESERVED_PATHS = new Set([
  'training',
  'analysis',
  'broadcast',
  'practice',
  'streamer',
  'insights',
  'timeline',
  'tournament',
]);

export function parseLichessGameId(urlOrId: string): string | null {
  const match = urlOrId
    .trim()
    .match(/lichess\.org\/([a-zA-Z0-9]{8})(?:\/(?:white|black))?(?:$|[?#/])/i);
  if (!match) return null;
  const id = match[1];
  if (LICHESS_RESERVED_PATHS.has(id.toLowerCase())) return null;
  return id;
}

/**
 * If user pastes a Lichess game URL (e.g. https://lichess.org/AbCdEfGh), fetch its PGN.
 */
export async function fetchLichessGameByUrl(urlOrId: string): Promise<string | null> {
  const gameId = parseLichessGameId(urlOrId);
  if (!gameId) return null;
  const res = await fetchWithRetry(
    `https://lichess.org/game/export/${gameId}?clocks=0&evals=0`,
    { headers: { Accept: 'application/x-chess-pgn' } },
    { serviceName: 'Lichess' }
  );
  if (res.status === 429) {
    throw new ApiRateLimitError('Lichess');
  }
  if (!res.ok) {
    throw new Error(`Could not fetch Lichess game ${gameId}.`);
  }
  return res.text();
}
