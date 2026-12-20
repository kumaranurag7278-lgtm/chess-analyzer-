import type {
  AnalyzedGameBundle,
  AnalyzedMove,
  CareerEndgameStat,
  CareerFixTip,
  CareerGameSummary,
  CareerOpeningStat,
  CareerPattern,
  CareerProofCard,
  CareerReport,
  CareerScanMode,
  LoadedGame,
  PositionAnalysis,
  RemoteGameSummary,
  Side,
} from '../types/chess';
import { findDeepestOpening, matchOpeningAtPly } from '../data/openings';
import { buildAnalyzedMove, buildGameReport } from './tactics';
import { StockfishAnalyzer } from './stockfishEngine';

const CACHE_KEY = 'chesslens.careerCache.v2';
const MAX_CACHED_GAMES = 20;

interface CacheMap {
  [gameId: string]: AnalyzedGameBundle;
}

function readCache(): CacheMap {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as CacheMap;
  } catch {
    return {};
  }
}

function writeCache(map: CacheMap): void {
  try {
    const entries = Object.values(map)
      .sort((a, b) => b.analyzedAt - a.analyzedAt)
      .slice(0, MAX_CACHED_GAMES);
    const trimmed: CacheMap = {};
    for (const e of entries) trimmed[e.gameId] = e;
    localStorage.setItem(CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function getCachedGame(gameId: string, requiredMode: CareerScanMode): AnalyzedGameBundle | null {
  const map = readCache();
  const hit = map[gameId];
  if (!hit) return null;
  if (requiredMode === 'deep_hybrid' && hit.scanMode === 'fast') return null;
  return hit;
}

export function saveCachedGame(bundle: AnalyzedGameBundle): void {
  const map = readCache();
  map[bundle.gameId] = bundle;
  writeCache(map);
}

export function getUserOutcome(
  result: string,
  userSide: Side
): 'win' | 'loss' | 'draw' {
  if (result === '½-½' || result === '1/2-1/2') return 'draw';
  if (result === '1-0') return userSide === 'w' ? 'win' : 'loss';
  if (result === '0-1') return userSide === 'b' ? 'win' : 'loss';
  return 'draw';
}

function assembleBundle(
  gameId: string,
  game: LoadedGame,
  evals: PositionAnalysis[],
  scanMode: CareerScanMode
): AnalyzedGameBundle {
  const allSans = game.moves.map((m) => m.san);
  const deepestOpening = findDeepestOpening(allSans);
  const analyzedMoves: AnalyzedMove[] = [];

  for (let i = 0; i < game.moves.length; i++) {
    const move = game.moves[i];
    const sansUpTo = allSans.slice(0, i + 1);
    const bookHit = matchOpeningAtPly(sansUpTo);
    const isBook = bookHit !== null && i < 12;
    const openingInfo = bookHit
      ? { eco: bookHit.eco, name: bookHit.name }
      : deepestOpening && i + 1 <= deepestOpening.lastBookPly
      ? { eco: deepestOpening.eco, name: deepestOpening.name }
      : null;

    analyzedMoves.push(
      buildAnalyzedMove({
        move,
        evalBefore: evals[i],
        evalAfter: evals[i + 1],
        isBook,
        openingInfo,
      })
    );
  }

  const report = buildGameReport(game, analyzedMoves);
  return {
    gameId,
    game,
    startEval: evals[0],
    analyzedMoves,
    report,
    scanMode,
    analyzedAt: Date.now(),
  };
}

/**
 * Analyze a single game using either:
 * - fast: Pass 1 only (Depth 7, MultiPV 1)
 * - deep_hybrid: Pass 1 (Depth 7, MultiPV 1) + Pass 2 (Depth 11, MultiPV 2) on top critical user moments
 */
export async function analyzeGameForCareer(params: {
  engine: StockfishAnalyzer;
  remote: RemoteGameSummary;
  loaded: LoadedGame;
  userSide: Side;
  mode: CareerScanMode;
  onStatus: (label: string, fraction: number) => void;
}): Promise<{ summary: CareerGameSummary; cached: boolean }> {
  const { engine, remote, loaded, userSide, mode, onStatus } = params;
  const cached = getCachedGame(remote.id, mode);

  const outcome = getUserOutcome(remote.result, userSide);
  const opponent = userSide === 'w' ? remote.black : remote.white;
  const opponentElo = userSide === 'w' ? remote.blackElo : remote.whiteElo;
  const userElo = userSide === 'w' ? remote.whiteElo : remote.blackElo;

  if (cached) {
    onStatus('Loaded from cache', 1);
    return {
      summary: buildGameSummary(remote, cached, userSide, opponent, opponentElo, userElo, outcome, true),
      cached: true,
    };
  }

  // Pass 1: Fast full-game scan (Depth 7, MultiPV 1 — super fast!)
  const totalFens = loaded.fens.length;
  const evals: PositionAnalysis[] = [];
  await engine.setMultiPv(1);
  engine.resetCancelled();

  for (let i = 0; i < totalFens; i++) {
    if (engine.isCancelled()) {
      throw new Error('Career review cancelled');
    }
    const ev = await engine.evaluatePosition(loaded.fens[i], 7, 1);
    evals.push(ev);
    const passWeight = mode === 'deep_hybrid' ? 0.68 : 1.0;
    onStatus(`Pass 1 scan (${i + 1}/${totalFens})`, ((i + 1) / totalFens) * passWeight);
  }

  // Build initial bundle to identify top critical user moments
  let bundle = assembleBundle(remote.id, loaded, evals, mode);

  // Pass 2: Deep verification (Depth 11, MultiPV 2) on top 3 critical user mistakes/blunders
  if (mode === 'deep_hybrid') {
    const candidates = bundle.analyzedMoves
      .filter(
        (m) =>
          m.side === userSide &&
          (m.classification === 'blunder' || m.classification === 'mistake' || m.winLoss >= 10)
      )
      .sort((a, b) => b.winLoss - a.winLoss)
      .slice(0, 3);

    const posIndices = new Set<number>();
    for (const c of candidates) {
      posIndices.add(c.ply - 1); // evalBefore
      posIndices.add(c.ply); // evalAfter
    }

    const toVerify = Array.from(posIndices).filter((idx) => idx >= 0 && idx < totalFens);
    if (toVerify.length > 0) {
      await engine.setMultiPv(2);
      for (let j = 0; j < toVerify.length; j++) {
        if (engine.isCancelled()) {
          throw new Error('Career review cancelled');
        }
        const idx = toVerify[j];
        onStatus(`Deep verifying key moment (${j + 1}/${toVerify.length})`, 0.68 + ((j + 1) / toVerify.length) * 0.32);
        evals[idx] = await engine.evaluatePosition(loaded.fens[idx], 11, 2);
      }
      bundle = assembleBundle(remote.id, loaded, evals, mode);
    }
  }

  saveCachedGame(bundle);
  onStatus('Done', 1);

  return {
    summary: buildGameSummary(remote, bundle, userSide, opponent, opponentElo, userElo, outcome, false),
    cached: false,
  };
}

function classifyPatternKind(m: AnalyzedMove): CareerProofCard['patternKind'] {
  if (m.facts.some((f) => f.kind === 'mate')) return 'mate';
  if (m.facts.some((f) => f.kind === 'fork')) return 'fork';
  if (m.facts.some((f) => f.kind === 'hanging')) return 'hanging';
  if (m.facts.some((f) => f.kind === 'material_loss')) return 'material';
  if (m.phase === 'endgame') return 'endgame';
  if (m.phase === 'opening' || m.moveNumber <= 10) return 'opening';
  return 'general';
}

function makeProofCard(
  remote: RemoteGameSummary,
  m: AnalyzedMove,
  userSide: Side,
  opponent: string,
  opponentElo: string | undefined,
  outcome: 'win' | 'loss' | 'draw',
  deepVerified: boolean
): CareerProofCard {
  return {
    gameId: remote.id,
    gameTitle: `${remote.white} vs ${remote.black}`,
    opponent,
    opponentElo,
    date: remote.date,
    outcome,
    userSide,
    ply: m.ply,
    moveNumber: m.moveNumber,
    san: m.san,
    bestMoveSan: m.bestMoveSan,
    bestMoveUci: m.bestMoveUci,
    refutationFirstUci: m.refutationLineUci[0] ?? null,
    from: m.from,
    to: m.to,
    fenBefore: m.fenBefore,
    fenAfter: m.fenAfter,
    classification: m.classification,
    headline: m.headline,
    explanation: m.explanation,
    fixText:
      m.betterExplanation ??
      (m.bestMoveSan ? `Play ${m.bestMoveSan} to keep things safe.` : 'Double-check threats before moving.'),
    winLoss: m.winLoss,
    deepVerified,
    patternKind: classifyPatternKind(m),
  };
}

function buildGameSummary(
  remote: RemoteGameSummary,
  bundle: AnalyzedGameBundle,
  userSide: Side,
  opponent: string,
  opponentElo: string | undefined,
  userElo: string | undefined,
  outcome: 'win' | 'loss' | 'draw',
  cached: boolean
): CareerGameSummary {
  const stats = userSide === 'w' ? bundle.report.white : bundle.report.black;
  const userMoves = bundle.analyzedMoves.filter((m) => m.side === userSide);
  const deepVerified = bundle.scanMode === 'deep_hybrid';

  // Detect if user reached a clearly winning position (>=72%) and failed to win
  const reachedWinning = userMoves.some((m) => m.winBefore >= 72 || m.winAfter >= 75);
  const threwAwayWin = reachedWinning && outcome !== 'win';

  // Pick the deciding moment proof (worst blunder/mistake for user, else best turning point)
  const worstUserMove = [...userMoves]
    .filter((m) => m.classification === 'blunder' || m.classification === 'mistake' || m.classification === 'inaccuracy')
    .sort((a, b) => b.winLoss - a.winLoss)[0];

  const fallbackMove = [...userMoves].sort((a, b) => b.winLoss - a.winLoss)[0] ?? null;
  const chosenMove = worstUserMove ?? fallbackMove;

  return {
    gameId: remote.id,
    source: remote.source,
    url: remote.url,
    date: remote.date,
    timeControl: remote.timeControl,
    userSide,
    opponent,
    opponentElo,
    userElo,
    result: remote.result,
    outcome,
    opening: bundle.report.opening?.name ?? remote.opening ?? 'Unknown Opening',
    eco: bundle.report.opening?.eco ?? '',
    accuracy: stats.accuracy,
    blunders: stats.counts.blunder,
    mistakes: stats.counts.mistake,
    inaccuracies: stats.counts.inaccuracy,
    threwAwayWin,
    decidingProof: chosenMove
      ? makeProofCard(remote, chosenMove, userSide, opponent, opponentElo, outcome, deepVerified)
      : null,
    cached,
    deepVerified,
    bundle,
  };
}

function avg(nums: Array<number | null | undefined>): number | null {
  const valid = nums.filter((n): n is number => typeof n === 'number' && !Number.isNaN(n));
  if (valid.length === 0) return null;
  return Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10;
}

/**
 * Aggregate all analyzed games into a fact-backed CareerReport with live proof cards.
 */
export function buildCareerReport(
  username: string,
  platform: 'chesscom' | 'lichess',
  scanMode: CareerScanMode,
  games: CareerGameSummary[]
): CareerReport {
  const wins = games.filter((g) => g.outcome === 'win').length;
  const losses = games.filter((g) => g.outcome === 'loss').length;
  const draws = games.filter((g) => g.outcome === 'draw').length;

  const whiteGames = games.filter((g) => g.userSide === 'w');
  const blackGames = games.filter((g) => g.userSide === 'b');

  const openingAccs: Array<number | null> = [];
  const middleAccs: Array<number | null> = [];
  const endAccs: Array<number | null> = [];

  const buckets = [
    { label: 'Early', range: '1–10', count: 0 },
    { label: 'Mid', range: '11–20', count: 0 },
    { label: 'Late', range: '21–30', count: 0 },
    { label: 'Deep', range: '31+', count: 0 },
  ];

  // Collect all user proofs by pattern kind
  const patternProofs: Record<CareerProofCard['patternKind'], CareerProofCard[]> = {
    hanging: [],
    fork: [],
    material: [],
    mate: [],
    opening: [],
    endgame: [],
    general: [],
  };

  let endgamesReached = 0;
  let winningEndgames = 0;
  let convertedEndgames = 0;
  let worstEndgameProof: CareerProofCard | null = null;

  for (const g of games) {
    const s = g.userSide === 'w' ? g.bundle.report.white : g.bundle.report.black;
    openingAccs.push(s.openingAccuracy);
    middleAccs.push(s.middlegameAccuracy);
    endAccs.push(s.endgameAccuracy);

    const userMoves = g.bundle.analyzedMoves.filter((m) => m.side === g.userSide);

    // Blunder timing buckets
    for (const m of userMoves) {
      if (m.classification === 'blunder' || m.classification === 'mistake') {
        if (m.moveNumber <= 10) buckets[0].count++;
        else if (m.moveNumber <= 20) buckets[1].count++;
        else if (m.moveNumber <= 30) buckets[2].count++;
        else buckets[3].count++;

        const card = makeProofCard(
          {
            id: g.gameId,
            source: g.source,
            white: g.bundle.game.meta.white,
            black: g.bundle.game.meta.black,
            result: g.result,
            date: g.date,
            pgn: g.bundle.game.pgn,
          },
          m,
          g.userSide,
          g.opponent,
          g.opponentElo,
          g.outcome,
          g.deepVerified
        );
        patternProofs[card.patternKind].push(card);
      }
    }

    // Endgame audit
    const endgameMoves = userMoves.filter((m) => m.phase === 'endgame');
    if (endgameMoves.length > 0) {
      endgamesReached++;
      const enteredWinning = endgameMoves.some((m) => m.winBefore >= 68);
      if (enteredWinning) {
        winningEndgames++;
        if (g.outcome === 'win') convertedEndgames++;
      }
      const worstEg = [...endgameMoves]
        .filter((m) => m.winLoss >= 8)
        .sort((a, b) => b.winLoss - a.winLoss)[0];
      if (worstEg && (!worstEndgameProof || worstEg.winLoss > worstEndgameProof.winLoss)) {
        worstEndgameProof = makeProofCard(
          {
            id: g.gameId,
            source: g.source,
            white: g.bundle.game.meta.white,
            black: g.bundle.game.meta.black,
            result: g.result,
            date: g.date,
            pgn: g.bundle.game.pgn,
          },
          worstEg,
          g.userSide,
          g.opponent,
          g.opponentElo,
          g.outcome,
          g.deepVerified
        );
      }
    }
  }

  // Pattern metadata
  const patternMeta: Array<{
    kind: CareerProofCard['patternKind'];
    title: string;
    summary: string;
  }> = [
    {
      kind: 'hanging',
      title: 'Leaving Pieces Undefended',
      summary: 'Pieces left free to capture or pushed into losing trades.',
    },
    {
      kind: 'mate',
      title: 'Checkmate Blind Spots',
      summary: 'Missed forced checkmates or walked into mating attacks.',
    },
    {
      kind: 'fork',
      title: 'Walking Into Forks',
      summary: 'Allowing one enemy move to attack two of your pieces at once.',
    },
    {
      kind: 'material',
      title: 'Dropping Material',
      summary: 'Tactical slips that cost a pawn or piece within a few moves.',
    },
    {
      kind: 'opening',
      title: 'Opening Mistakes (Moves 1–10)',
      summary: 'Giving away control early before finishing development.',
    },
    {
      kind: 'endgame',
      title: 'Endgame Slips',
      summary: 'Losing advantage or precision once queens/pieces are traded down.',
    },
    {
      kind: 'general',
      title: 'Middlegame Misjudgments',
      summary: 'Positional errors that handed the initiative to your opponent.',
    },
  ];

  const patterns: CareerPattern[] = patternMeta
    .map((pm) => {
      const sorted = patternProofs[pm.kind].sort((a, b) => b.winLoss - a.winLoss);
      const uniqueGames = new Set(sorted.map((p) => p.gameId)).size;
      const severity: CareerPattern['severity'] =
        sorted.length >= 4 || (pm.kind === 'mate' && sorted.length >= 2)
          ? 'high'
          : sorted.length >= 2
          ? 'medium'
          : 'low';
      return {
        kind: pm.kind,
        title: pm.title,
        summary: pm.summary,
        totalCount: sorted.length,
        gameCount: uniqueGames,
        severity,
        proofs: sorted.slice(0, 4),
      };
    })
    .filter((p) => p.totalCount > 0)
    .sort((a, b) => b.gameCount - a.gameCount || b.totalCount - a.totalCount);

  // Opening table
  const openingMap = new Map<string, CareerGameSummary[]>();
  for (const g of games) {
    const key = g.opening;
    const arr = openingMap.get(key) ?? [];
    arr.push(g);
    openingMap.set(key, arr);
  }

  const openings: CareerOpeningStat[] = Array.from(openingMap.entries())
    .map(([name, list]) => {
      const ow = list.filter((x) => x.outcome === 'win').length;
      const ol = list.filter((x) => x.outcome === 'loss').length;
      const od = list.filter((x) => x.outcome === 'draw').length;
      const worstGame = [...list].sort((a, b) => a.accuracy - b.accuracy)[0];
      return {
        key: name,
        eco: list[0].eco,
        name,
        games: list.length,
        wins: ow,
        losses: ol,
        draws: od,
        winRate: Math.round((ow / list.length) * 100),
        avgAccuracy: avg(list.map((x) => x.accuracy)) ?? 0,
        worstGameId: worstGame.gameId,
        worstProof: worstGame.decidingProof,
      };
    })
    .sort((a, b) => b.games - a.games || a.winRate - b.winRate);

  const endgame: CareerEndgameStat = {
    gamesReached: endgamesReached,
    winningReached: winningEndgames,
    converted: convertedEndgames,
    conversionRate: winningEndgames > 0 ? Math.round((convertedEndgames / winningEndgames) * 100) : null,
    avgAccuracy: avg(endAccs),
    worstProof: worstEndgameProof,
  };

  const threwAwayCount = games.filter((g) => g.threwAwayWin).length;

  // Build prioritized Top 3 Fixes backed by real game proof
  const topFixes: CareerFixTip[] = [];
  for (const p of patterns) {
    if (topFixes.length >= 3) break;
    const first = p.proofs[0];
    let action = 'Review the proof positions and check opponent threats before moving.';
    if (p.kind === 'hanging') {
      action = 'Use a 2-second check before every move: is my piece—or anything behind it—undefended?';
    } else if (p.kind === 'fork') {
      action = 'Scan all enemy knight jumps and checks before pushing pawns or moving your queen.';
    } else if (p.kind === 'mate') {
      action = 'When kings are open, calculate checks first every single move.';
    } else if (p.kind === 'opening') {
      action = 'Focus on center pawns, developing knights/bishops once each, and castling early.';
    } else if (p.kind === 'endgame') {
      action = 'Activate your king in endgames and trade down cleanly only when winning.';
    }
    topFixes.push({
      priority: (topFixes.length + 1) as 1 | 2 | 3,
      title: `Fix: ${p.title}`,
      reason: `Happened ${p.totalCount} time${p.totalCount === 1 ? '' : 's'} across ${p.gameCount} of your ${games.length} games.`,
      action,
      patternKind: p.kind,
      targetGameId: first?.gameId,
      targetPly: first?.ply,
    });
  }

  if (topFixes.length < 3 && threwAwayCount > 0) {
    const thrown = games.find((g) => g.threwAwayWin);
    topFixes.push({
      priority: (topFixes.length + 1) as 1 | 2 | 3,
      title: 'Convert your winning positions',
      reason: `You had a winning position in ${threwAwayCount} game${threwAwayCount === 1 ? '' : 's'} that slipped away.`,
      action: 'When ahead, stop rushing risky attacks—simplify pieces and stay safe.',
      targetGameId: thrown?.gameId,
      targetPly: thrown?.decidingProof?.ply,
    });
  }

  return {
    username,
    platform,
    scanMode,
    totalGames: games.length,
    record: {
      wins,
      losses,
      draws,
      white: {
        wins: whiteGames.filter((g) => g.outcome === 'win').length,
        losses: whiteGames.filter((g) => g.outcome === 'loss').length,
        draws: whiteGames.filter((g) => g.outcome === 'draw').length,
        avgAccuracy: avg(whiteGames.map((g) => g.accuracy)),
      },
      black: {
        wins: blackGames.filter((g) => g.outcome === 'win').length,
        losses: blackGames.filter((g) => g.outcome === 'loss').length,
        draws: blackGames.filter((g) => g.outcome === 'draw').length,
        avgAccuracy: avg(blackGames.map((g) => g.accuracy)),
      },
    },
    avgAccuracy: avg(games.map((g) => g.accuracy)) ?? 0,
    phaseAccuracy: {
      opening: avg(openingAccs),
      middlegame: avg(middleAccs),
      endgame: avg(endAccs),
    },
    blunderBuckets: buckets,
    threwAwayCount,
    patterns,
    openings,
    endgame,
    games,
    topFixes: topFixes.slice(0, 3),
  };
}
