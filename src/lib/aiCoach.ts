import type { AnalyzedMove, CareerReport, GameMeta, GameReport } from '../types/chess';

const DEFAULT_MODEL = 'gemini-2.5-flash';

async function callGemini(apiKey: string, model: string, prompt: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model || DEFAULT_MODEL
  )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 320,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 140)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error('Empty response from Gemini API.');
  return text;
}

/**
 * Ask the optional AI coach to explain a single move strictly using verified Stockfish + Detective facts.
 */
export async function generateAiMoveExplanation(
  apiKey: string,
  model: string,
  move: AnalyzedMove,
  meta: GameMeta
): Promise<string> {
  const sideName = move.side === 'w' ? 'White' : 'Black';
  const prompt = `You are a calm, encouraging chess coach helping an amateur player understand their game in simple, plain English.

CRITICAL RULES:
- Use ONLY the moves and facts verified by Stockfish below. NEVER invent moves or tactics not listed.
- Write 2-3 short, crystal-clear sentences (under 75 words). No markdown headings or bullet clutter.
- Clearly state (1) what their move did or allowed, and (2) why the best move was stronger.

Match: ${meta.white} vs ${meta.black}
Position FEN before move: ${move.fenBefore}
Move played: ${move.moveNumber}. ${sideName} played ${move.san} (${move.classification.toUpperCase()})
Win% change for ${sideName}: ${move.winBefore.toFixed(1)}% -> ${move.winAfter.toFixed(1)}% (lost ${move.winLoss.toFixed(1)}%)
Engine best move: ${move.bestMoveSan ?? 'N/A'}
Opponent's best refutation line after ${move.san}: ${move.refutationLineSan.slice(0, 5).join(' ') || 'N/A'}
Best line if playing ${move.bestMoveSan ?? ''}: ${move.bestLineSan.slice(0, 5).join(' ') || 'N/A'}
Detected facts about played move: ${move.facts.map((f) => `${f.label}: ${f.detail}`).join(' | ') || 'None'}
Detected facts about best move: ${move.bestFacts.map((f) => `${f.label}: ${f.detail}`).join(' | ') || 'None'}
Rule-based baseline explanation: ${move.explanation} ${move.betterExplanation ?? ''}`;

  return callGemini(apiKey, model, prompt);
}

/**
 * Ask the optional AI coach for a concise "How to Rank Up" match summary.
 */
export async function generateAiGameSummary(
  apiKey: string,
  model: string,
  meta: GameMeta,
  report: GameReport,
  moves: AnalyzedMove[]
): Promise<string> {
  const keyMoments = report.turningPoints
    .slice(0, 6)
    .map((ply) => moves[ply - 1])
    .filter(Boolean)
    .map(
      (m) =>
        `Move ${m.moveNumber}${m.side === 'w' ? '.' : '...'} ${m.san} (${m.classification}, lost ${m.winLoss.toFixed(
          0
        )}% win chance; best was ${m.bestMoveSan ?? '?'} — ${m.headline})`
    )
    .join('\n');

  const prompt = `You are a supportive chess coach reviewing a completed game to help the player rank up.

CRITICAL RULES:
- Use ONLY the stats and turning points provided below. Do not invent moves.
- Keep it concise (4-6 sentences max), friendly, practical, and easy to understand for a club player.
- Cover: overall game story, opening/middlegame/endgame takeaway, and the #1 habit to practice next.

Game: ${meta.white} (${meta.whiteElo ?? '?'}) vs ${meta.black} (${meta.blackElo ?? '?'}) | Result: ${meta.result}
Opening: ${report.opening ? `${report.opening.eco} ${report.opening.name}` : 'Unknown'}
White accuracy: ${report.white.accuracy}% (Opening ${report.white.openingAccuracy ?? '-'}%, Middle ${
    report.white.middlegameAccuracy ?? '-'
  }%, Endgame ${report.white.endgameAccuracy ?? '-'}%) | Blunders: ${report.white.counts.blunder}, Mistakes: ${
    report.white.counts.mistake
  }, Inaccuracies: ${report.white.counts.inaccuracy}
Black accuracy: ${report.black.accuracy}% (Opening ${report.black.openingAccuracy ?? '-'}%, Middle ${
    report.black.middlegameAccuracy ?? '-'
  }%, Endgame ${report.black.endgameAccuracy ?? '-'}%) | Blunders: ${report.black.counts.blunder}, Mistakes: ${
    report.black.counts.mistake
  }, Inaccuracies: ${report.black.counts.inaccuracy}

Key turning points:
${keyMoments || 'Very clean game with few major swings.'}`;

  return callGemini(apiKey, model, prompt);
}

/**
 * Ask the optional AI coach to synthesize a 10-game Player Review summary strictly from real stats & proof cards.
 */
export async function generateAiCareerSummary(
  apiKey: string,
  model: string,
  report: CareerReport
): Promise<string> {
  const patternSummary = report.patterns
    .slice(0, 4)
    .map(
      (p) =>
        `- ${p.title}: ${p.totalCount}x across ${p.gameCount} games (worst example: Move ${p.proofs[0]?.moveNumber} ${p.proofs[0]?.san} vs ${p.proofs[0]?.opponent}; fix: ${p.proofs[0]?.bestMoveSan})`
    )
    .join('\n');

  const openingSummary = report.openings
    .slice(0, 4)
    .map((o) => `- ${o.name}: ${o.wins}W-${o.losses}L-${o.draws}D, avg ${o.avgAccuracy}%`)
    .join('\n');

  const prompt = `You are a friendly, direct chess coach reviewing a player's last ${report.totalGames} games.

CRITICAL RULES:
- Use ONLY the facts provided below. Never invent moves or games.
- Keep it super simple, conversational, and practical (5-6 sentences max, no markdown headers).
- Mention their biggest strength, their #1 recurring leak with an exact opponent/move example, and what single habit will help them rank up fastest.

Player: ${report.username} (${report.platform})
Record: ${report.record.wins}W-${report.record.losses}L-${report.record.draws}D | Avg Accuracy: ${report.avgAccuracy}%
White avg: ${report.record.white.avgAccuracy ?? '-'}% | Black avg: ${report.record.black.avgAccuracy ?? '-'}%
Phase Accuracy: Opening ${report.phaseAccuracy.opening ?? '-'}%, Middlegame ${report.phaseAccuracy.middlegame ?? '-'}%, Endgame ${report.phaseAccuracy.endgame ?? '-'}%
Threw away winning games: ${report.threwAwayCount}

Recurring patterns:
${patternSummary || 'Very few recurring errors.'}

Openings:
${openingSummary || 'Mixed openings.'}`;

  return callGemini(apiKey, model, prompt);
}
