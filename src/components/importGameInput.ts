import type { LoadedGame } from '../types/chess';
import { fetchLichessGameByUrl, parseLichessGameId, parsePgnToGame } from '../lib/importers';

const CHESSCOM_GAME_URL_RE = /chess\.com\/(?:[a-z]{2}\/)?game\/(?:live|daily)\/\d+/i;

/**
 * Resolve pasted PGN text or a supported game URL into a LoadedGame.
 */
export async function resolvePgnOrUrlToGame(rawInput: string): Promise<LoadedGame> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Paste a PGN or a Lichess game URL first.');
  }

  if (CHESSCOM_GAME_URL_RE.test(trimmed)) {
    throw new Error(
      "Chess.com game URLs can't be fetched directly by ID. Enter your Chess.com username below to load your recent games, or paste the PGN."
    );
  }

  if (parseLichessGameId(trimmed)) {
    const fetched = await fetchLichessGameByUrl(trimmed);
    if (!fetched) {
      throw new Error('Could not fetch that Lichess game.');
    }
    return parsePgnToGame(fetched, 'lichess');
  }

  return parsePgnToGame(trimmed, 'pgn');
}
