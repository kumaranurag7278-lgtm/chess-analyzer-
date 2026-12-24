import type { EngineLine, PositionAnalysis } from '../types/chess';
import { scoreToWhiteWinChance } from './evalMath';
import { fenPositionKey } from '../data/openings';
import { uciLineToSan } from './tactics';

const CLOUD_EVAL_ENDPOINT = 'https://lichess.org/api/cloud-eval';
const CLOUD_EVAL_TIMEOUT_MS = 1200;
const CLOUD_EVAL_COOLDOWN_MS = 60_000;

const cloudEvalCache = new Map<string, PositionAnalysis | null>();
let cloudEvalCooldownUntil = 0;
let consecutiveFailures = 0;

export function clearCloudEvalCache(): void {
  cloudEvalCache.clear();
  cloudEvalCooldownUntil = 0;
  consecutiveFailures = 0;
}

export interface CloudEvalPv {
  moves: string;
  cp?: number;
  mate?: number;
}

export interface CloudEvalApiResponse {
  fen: string;
  knodes: number;
  depth: number;
  pvs: CloudEvalPv[];
}

/**
 * Parses a Lichess Cloud Eval JSON response into a PositionAnalysis.
 * Note: Lichess Cloud Eval `cp` and `mate` values are already from White's perspective.
 */
export function parseCloudEvalResponse(
  fen: string,
  data: CloudEvalApiResponse
): PositionAnalysis | null {
  if (!data || !Array.isArray(data.pvs) || data.pvs.length === 0) {
    return null;
  }

  const depth = typeof data.depth === 'number' && data.depth > 0 ? data.depth : 20;
  const lines: EngineLine[] = [];

  for (const pvItem of data.pvs) {
    if (!pvItem || typeof pvItem.moves !== 'string') continue;
    const pv = pvItem.moves.trim().split(/\s+/).filter(Boolean);
    if (pv.length === 0) continue;

    const scoreCp = typeof pvItem.cp === 'number' ? pvItem.cp : null;
    const scoreMate = typeof pvItem.mate === 'number' ? pvItem.mate : null;
    if (scoreCp === null && scoreMate === null) continue;

    const sanPv = uciLineToSan(fen, pv);
    if (sanPv.length === 0) continue;

    lines.push({
      pv,
      sanPv,
      scoreCp,
      scoreMate,
      winChance: scoreToWhiteWinChance(scoreCp, scoreMate),
      depth,
    });
  }

  if (lines.length === 0) {
    return null;
  }

  const top = lines[0];
  return {
    fen,
    lines,
    bestMoveUci: top.pv[0] ?? null,
    bestMoveSan: top.sanPv[0] ?? null,
    winChanceWhite: top.winChance,
    scoreCpWhite: top.scoreCp,
    scoreMateWhite: top.scoreMate,
  };
}

/**
 * Queries the Lichess Cloud Eval API for a cached deep evaluation of a position.
 * Returns null on cache miss (404), timeout, offline, or rate-limit cooldown.
 */
export async function queryLichessCloudEval(
  fen: string,
  multiPv = 2
): Promise<PositionAnalysis | null> {
  const key = fenPositionKey(fen);
  if (cloudEvalCache.has(key)) {
    return cloudEvalCache.get(key) ?? null;
  }

  if (typeof fetch !== 'function') {
    return null;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  if (Date.now() < cloudEvalCooldownUntil) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CLOUD_EVAL_TIMEOUT_MS);

  try {
    const url = `${CLOUD_EVAL_ENDPOINT}?fen=${encodeURIComponent(fen)}&multiPv=${multiPv}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (res.status === 404) {
      // Position not in cloud eval DB — cache the miss, do not trip circuit breaker.
      cloudEvalCache.set(key, null);
      consecutiveFailures = 0;
      return null;
    }

    if (res.status === 429 || res.status >= 500) {
      consecutiveFailures += 1;
      cloudEvalCooldownUntil = Date.now() + CLOUD_EVAL_COOLDOWN_MS;
      return null;
    }

    if (!res.ok) {
      consecutiveFailures += 1;
      if (consecutiveFailures >= 3) {
        cloudEvalCooldownUntil = Date.now() + CLOUD_EVAL_COOLDOWN_MS;
      }
      return null;
    }

    const data = (await res.json()) as CloudEvalApiResponse;
    const parsed = parseCloudEvalResponse(fen, data);
    consecutiveFailures = 0;
    cloudEvalCache.set(key, parsed);
    return parsed;
  } catch {
    consecutiveFailures += 1;
    if (consecutiveFailures >= 3) {
      cloudEvalCooldownUntil = Date.now() + CLOUD_EVAL_COOLDOWN_MS;
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
