import type { AnalyzedMove, CareerReport, GameMeta, GameReport } from '../types/chess';

const DEFAULT_MODEL = 'gemini-2.5-flash';
const GEMINI_TIMEOUT_MS = 20_000;

async function callGemini(apiKey: string, model: string, prompt: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model || DEFAULT_MODEL
  )}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey.trim(),
      },
      signal: controller.signal,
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
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Gemini API request timed out. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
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
  }%, Endgame ${report.white.endgameAccuracy ?? '-'}%) | Blunders: ${report.white.counts.blunder}, Misses: ${
    report.white.counts.miss
  }, Mistakes: ${
    report.white.counts.mistake
  }, Inaccuracies: ${report.white.counts.inaccuracy}
Black accuracy: ${report.black.accuracy}% (Opening ${report.black.openingAccuracy ?? '-'}%, Middle ${
    report.black.middlegameAccuracy ?? '-'
  }%, Endgame ${report.black.endgameAccuracy ?? '-'}%) | Blunders: ${report.black.counts.blunder}, Misses: ${
    report.black.counts.miss
  }, Mistakes: ${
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
  const gameLookup = new Map(report.games.map((g) => [g.gameId, g]));

  const weaknessSummary = report.weaknesses
    .map((w, idx) => {
      const ex = w.topExamples[0];
      const opp = ex ? gameLookup.get(ex.gameId)?.opponent ?? ex.gameId : 'N/A';
      const exText = ex
        ? `Top proof: vs ${opp}, Move ${ex.moveNumber ?? Math.ceil(ex.ply / 2)} ${ex.san ?? ''} (-${ex.winLoss.toFixed(1)}% Win%, best: ${ex.bestMoveSan ?? 'N/A'})`
        : 'No proof move';
      return `${idx + 1}. ${w.category}: ${w.pointsLost.toFixed(1)} Win% pts lost in ${w.gamesAffected}/${w.totalGames} games${w.lowConfidence ? ' [low confidence]' : ''}. ${exText}`;
    })
    .join('\n');

  const openingSummary = report.flaggedOpenings
    .map(
      (o) =>
        `- ${o.name} (${o.eco}): ${o.games} games, avg ${o.avgWinAtPly24}% Win% at ply 24` +
        (o.firstNonBookMove
          ? ` (left book: Move ${o.firstNonBookMove.moveNumber} ${o.firstNonBookMove.san}, -${o.firstNonBookMove.winLoss}% Win%)`
          : '')
    )
    .join('\n');

  const prompt = `You are a friendly, direct chess coach reviewing a player's last ${report.totalGames} games.

CRITICAL RULES:
- Use ONLY the computed numbers and proof moves provided below.
- Do NOT invent any moves, openings, games, or statistics.
- Keep it simple, conversational, and practical (5-6 sentences max, no markdown headers).
- Mention their strength, their #1 weakness with an exact proof move from below, and one concrete next step.

Player: ${report.username} (${report.platform})
Games analyzed: ${report.totalGames}
Record: ${report.record.wins}W-${report.record.losses}L-${report.record.draws}D | Avg Accuracy: ${report.avgAccuracy}%
Thrown wins (>=75% Win% peak, non-win): ${report.thrownWins.length}
Tactics breakdown: ${report.tacticalBreakdown.hanging.length} hanging, ${report.tacticalBreakdown.fork.length} forks, ${report.tacticalBreakdown.missed.length} missed shots
Endgame audit: ${report.endgameAudit.gamesReached} endgames reached, middlegame acc ${report.endgameAudit.middlegameAccuracy ?? 'N/A'}%, endgame acc ${report.endgameAudit.endgameAccuracy ?? 'N/A'}%, unconverted winning endgames: ${report.endgameAudit.unconvertedWinningEndgames.length}
Strength (fewest pts lost): ${report.strength ? `${report.strength.category} (${report.strength.pointsLost.toFixed(1)} Win% pts lost)` : 'N/A'}

Top weaknesses (ranked by Win% points lost):
${weaknessSummary || 'None flagged.'}

Flagged openings:
${openingSummary || 'None flagged.'}`;

  return callGemini(apiKey, model, prompt);
}
