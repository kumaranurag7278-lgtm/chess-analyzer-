import type { AnalyzedGameBundle, AnalyzedMove, CareerGameSummary } from '../types/chess';

export interface ReelClip {
  id: string;
  gameId: string;
  bundle: AnalyzedGameBundle;
  gameIndex: number;
  opponent: string;
  opponentElo?: string;
  outcome: 'win' | 'loss' | 'draw';
  opening: string;
  userSide: 'w' | 'b';
  move: AnalyzedMove;
  beatPunishText: string;
  beatFixText: string;
}

/**
 * Extract ONLY the biggest mistakes & blunders across all scanned games,
 * ordered by game number for a punchy guided video walkthrough.
 */
export function buildMistakeReelClips(games: CareerGameSummary[], maxClips = 12): ReelClip[] {
  const candidates: ReelClip[] = [];

  games.forEach((g, idx) => {
    const userBigMistakes = g.bundle.analyzedMoves
      .filter(
        (m) =>
          m.side === g.userSide &&
          (m.classification === 'blunder' ||
            m.classification === 'miss' ||
            m.classification === 'mistake')
      )
      .sort((a, b) => b.winLoss - a.winLoss)
      .slice(0, 2);

    for (const m of userBigMistakes) {
      const oppName = g.userSide === 'w' ? 'Black' : 'White';
      const punishMoves = m.refutationLineSan.slice(0, 2).join(' then ');
      const beatPunishText = punishMoves
        ? `Watch how ${oppName} punishes it with ${punishMoves}.`
        : `${oppName} immediately takes over the game.`;
      const beatFixText = m.betterExplanation
        ? `Instead, play ${m.betterExplanation}`
        : m.bestMoveSan
        ? `Instead, ${m.bestMoveSan} keeps you safe and in control.`
        : `Taking a moment to check threats saves this position.`;

      candidates.push({
        id: `${g.gameId}-${m.ply}`,
        gameId: g.gameId,
        bundle: g.bundle,
        gameIndex: idx + 1,
        opponent: g.opponent,
        opponentElo: g.opponentElo,
        outcome: g.outcome,
        opening: g.opening,
        userSide: g.userSide,
        move: m,
        beatPunishText,
        beatFixText,
      });
    }
  });

  return candidates
    .sort((a, b) => b.move.winLoss - a.move.winLoss)
    .slice(0, maxClips)
    .sort((a, b) => a.gameIndex - b.gameIndex || a.move.ply - b.move.ply);
}
