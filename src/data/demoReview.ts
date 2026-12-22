import type { CareerGameSummary, CareerReport } from '../types/chess';
import { buildCareerReport } from '../lib/careerAnalyzer';

export const DEMO_PLAYER_USERNAME = 'Alex';
export const DEMO_GAMES_COUNT = 10;

/**
 * Load a complete 10-game Player Review report from bundled sample games and
 * precomputed Stockfish 19 analysis in milliseconds, without running the engine
 * or touching the network.
 */
export async function loadDemoCareerReview(): Promise<CareerReport> {
  const mod = await import('./demoReviewSummaries.json');
  const summaries = (mod.default ?? mod) as CareerGameSummary[];
  return buildCareerReport(DEMO_PLAYER_USERNAME, 'chesscom', 'deep_hybrid', summaries);
}
