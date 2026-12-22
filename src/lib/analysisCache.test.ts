import { beforeEach, describe, expect, it } from 'vitest';
import { parsePgnToGame } from './importers';
import {
  clearGameEvalsCache,
  getCachedGameEvals,
  getGameFensKey,
  saveCachedGameEvals,
} from './analysisCache';
import type { PositionAnalysis } from '../types/chess';

const memoryStorage = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, val: string) => {
      store[key] = val;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(globalThis, 'localStorage', {
  value: memoryStorage,
  configurable: true,
});

describe('analysisCache', () => {
  beforeEach(() => {
    memoryStorage.clear();
    clearGameEvalsCache();
  });

  it('caches raw PositionAnalysis arrays by position sequence and depth', () => {
    const game = parsePgnToGame('1. e4 e5 2. Nf3 Nc6 *', 'pgn');
    const fakeEvals: PositionAnalysis[] = game.fens.map((fen) => ({
      fen,
      lines: [{ pv: ['e2e4'], sanPv: ['e4'], scoreCp: 20, scoreMate: null, winChance: 52, depth: 16 }],
      bestMoveUci: 'e2e4',
      bestMoveSan: 'e4',
      winChanceWhite: 52,
      scoreCpWhite: 20,
      scoreMateWhite: null,
    }));

    expect(getCachedGameEvals(game, 16)).toBeNull();
    saveCachedGameEvals(game, 16, fakeEvals);

    expect(getCachedGameEvals(game, 16)).toEqual(fakeEvals);
    expect(getCachedGameEvals(game, 12)).toBeNull();
    expect(getGameFensKey(game)).toBeTruthy();
  });
});
