import type { LoadedGame, PositionAnalysis } from '../types/chess';

const STORAGE_KEY = 'kairo.gameEvalsCache.v1';
const MAX_CACHED_GAMES = 6;

interface StoredGameCache {
  key: string;
  cachedAt: number;
  depth: number;
  evals: PositionAnalysis[];
}

const memoryCache = new Map<string, PositionAnalysis[]>();

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Stable identifier for the exact sequence of board positions in a game. */
export function getGameFensKey(game: LoadedGame): string {
  return `${game.fens.length}:${fnv1aHash(game.fens.join('|'))}`;
}

export function getGameCacheKey(game: LoadedGame, depth: number): string {
  return `${getGameFensKey(game)}::d${depth}`;
}

function readStoredEntries(): StoredGameCache[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredGameCache[]) : [];
  } catch {
    return [];
  }
}

function writeStoredEntries(entries: StoredGameCache[]): void {
  const ordered = [...entries]
    .sort((a, b) => b.cachedAt - a.cachedAt)
    .slice(0, MAX_CACHED_GAMES);

  while (ordered.length > 0) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ordered));
      return;
    } catch {
      // Drop oldest entry if localStorage quota is tight
      ordered.pop();
    }
  }
}

export function getCachedGameEvals(game: LoadedGame, depth: number): PositionAnalysis[] | null {
  const key = getGameCacheKey(game, depth);
  const memHit = memoryCache.get(key);
  if (memHit && memHit.length === game.fens.length) {
    return memHit;
  }

  const stored = readStoredEntries();
  const hit = stored.find((entry) => entry.key === key && entry.evals.length === game.fens.length);
  if (!hit) return null;

  memoryCache.set(key, hit.evals);
  return hit.evals;
}

export function saveCachedGameEvals(
  game: LoadedGame,
  depth: number,
  evals: PositionAnalysis[]
): void {
  if (evals.length !== game.fens.length) return;
  const key = getGameCacheKey(game, depth);
  memoryCache.set(key, evals);

  const filtered = readStoredEntries().filter((e) => e.key !== key);
  filtered.unshift({
    key,
    cachedAt: Date.now(),
    depth,
    evals,
  });
  writeStoredEntries(filtered);
}

export function clearGameEvalsCache(): void {
  memoryCache.clear();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore when localStorage is unavailable
  }
}
