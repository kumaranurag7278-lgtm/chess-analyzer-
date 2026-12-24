import type { LoadedGame, Side } from '../types/chess';
import { parsePgnToGame } from '../lib/importers';

export const KAIRO_SESSION_KEY = 'kairo-session-v1';

export interface PersistedSession {
  pgn: string;
  source: LoadedGame['meta']['source'];
  currentPly: number;
  orientation: Side;
  userSideHint: Side | null;
  reviewSide: Side | null;
  view: 'board' | 'career';
}

export interface RestoredSession {
  game: LoadedGame;
  currentPly: number;
  orientation: Side;
  userSideHint: Side | null;
  reviewSide: Side | null;
  view: 'board' | 'career';
}

export function buildShareGameUrl(
  pgn: string,
  ply: number,
  orientation: Side,
  baseHref: string
): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = '';
  url.searchParams.set('pgn', pgn);
  url.searchParams.set('side', orientation);
  if (ply > 0) {
    url.searchParams.set('ply', String(ply));
  }
  return url.toString();
}

export function parseInitialUrlSession(
  search: string
): { game: LoadedGame; orientation: Side; currentPly: number } | null {
  const params = new URLSearchParams(search);
  const pgnParam = params.get('pgn');
  if (!pgnParam) return null;

  const sideParam: Side = params.get('side') === 'b' ? 'b' : 'w';
  const rawPly = Number(params.get('ply') ?? '0');

  try {
    const parsed = parsePgnToGame(pgnParam, 'pgn');
    const clampedPly = Number.isFinite(rawPly)
      ? Math.max(0, Math.min(parsed.moves.length, Math.trunc(rawPly)))
      : 0;
    return { game: parsed, orientation: sideParam, currentPly: clampedPly };
  } catch {
    return null;
  }
}

export function savePersistedSession(session: PersistedSession): void {
  try {
    localStorage.setItem(KAIRO_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function clearPersistedSession(): void {
  try {
    localStorage.removeItem(KAIRO_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadPersistedSession(): RestoredSession | null {
  try {
    const raw = localStorage.getItem(KAIRO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    if (!parsed || typeof parsed.pgn !== 'string' || !parsed.pgn.trim()) return null;

    const source: LoadedGame['meta']['source'] =
      parsed.source === 'chesscom' ||
      parsed.source === 'lichess' ||
      parsed.source === 'sample' ||
      parsed.source === 'pgn'
        ? parsed.source
        : 'pgn';
    const game = parsePgnToGame(parsed.pgn, source);
    const currentPly =
      typeof parsed.currentPly === 'number' && Number.isFinite(parsed.currentPly)
        ? Math.max(0, Math.min(game.moves.length, Math.trunc(parsed.currentPly)))
        : 0;
    const orientation: Side = parsed.orientation === 'b' ? 'b' : 'w';
    const userSideHint: Side | null =
      parsed.userSideHint === 'w' || parsed.userSideHint === 'b' ? parsed.userSideHint : null;
    const reviewSide: Side | null =
      parsed.reviewSide === 'w' || parsed.reviewSide === 'b' ? parsed.reviewSide : null;
    const view: 'board' | 'career' = parsed.view === 'career' ? 'career' : 'board';

    return { game, currentPly, orientation, userSideHint, reviewSide, view };
  } catch {
    return null;
  }
}
