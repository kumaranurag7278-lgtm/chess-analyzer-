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
  EngineLine,
  EndgameAudit,
  FlaggedOpening,
  GamePhase,
  LoadedGame,
  MistakeCategory,
  MoveClass,
  PhaseErrorStat,
  PieceCode,
  PieceErrorStat,
  PositionAnalysis,
  RemoteGameSummary,
  Side,
  StrengthSummary,
  TacticalSubtype,
  TaggedMistake,
  ThrownWinProof,
  WeaknessSummary,
} from '../types/chess';
import { findDeepestOpening, matchOpeningAtPly } from '../data/openings';
import {
  aggregateAccuracy,
  detectPhase,
  EMPTY_CLASS_COUNTS,
  parseElo,
  scoreToWhiteWinChance,
  winChanceForSide,
} from './evalMath';
import { buildAnalyzedMove, buildGameReport, classifyTacticalError, uciLineToSan } from './tactics';
import { StockfishAnalyzer } from './stockfishEngine';

const LEGACY_CACHE_KEY = 'kairo.careerCache.v2';
const CACHE_KEY = 'kairo.careerEvalsCache.v3';
const MAX_CACHED_GAMES = 20;

type CompactLine = [depth: number, scoreCp: number | null, scoreMate: number | null, pvJoined: string];
type CompactEval = [
  scoreCpWhite: number | null,
  scoreMateWhite: number | null,
  winChanceWhite: number,
  lines: CompactLine[],
];

interface CompactCacheEntry {
  gameId: string;
  scanMode: CareerScanMode;
  analyzedAt: number;
  evals: CompactEval[];
}

interface CompactCacheMap {
  [gameId: string]: CompactCacheEntry;
}

const sessionBundleCache = new Map<string, AnalyzedGameBundle>();

function bundleCacheKey(gameId: string, mode: CareerScanMode, ratingAdjusted: boolean): string {
  return `${gameId}::${mode}::${ratingAdjusted ? 'r1' : 'r0'}`;
}

function compactEval(ev: PositionAnalysis): CompactEval {
  return [
    ev.scoreCpWhite,
    ev.scoreMateWhite,
    Math.round(ev.winChanceWhite * 10) / 10,
    ev.lines.slice(0, 2).map((line) => [
      line.depth,
      line.scoreCp,
      line.scoreMate,
      line.pv.slice(0, 5).join(' '),
    ]),
  ];
}

function inflateEval(fen: string, compact: CompactEval): PositionAnalysis {
  const [scoreCpWhite, scoreMateWhite, winChanceWhite, compactLines] = compact;
  const lines: EngineLine[] = compactLines.map(([depth, scoreCp, scoreMate, pvJoined]) => {
    const pv = pvJoined ? pvJoined.split(' ') : [];
    return {
      pv,
      sanPv: pv.length > 0 ? uciLineToSan(fen, pv) : [],
      scoreCp,
      scoreMate,
      winChance: scoreToWhiteWinChance(scoreCp, scoreMate),
      depth,
    };
  });
  const top = lines[0];
  return {
    fen,
    lines,
    bestMoveUci: top?.pv[0] ?? null,
    bestMoveSan: top?.sanPv[0] ?? null,
    winChanceWhite: top?.winChance ?? winChanceWhite,
    scoreCpWhite,
    scoreMateWhite,
  };
}

function readCache(): CompactCacheMap {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as CompactCacheMap;
  } catch {
    return {};
  }
}

function writeCache(map: CompactCacheMap): void {
  const entries = Object.values(map)
    .sort((a, b) => b.analyzedAt - a.analyzedAt)
    .slice(0, MAX_CACHED_GAMES);

  try {
    localStorage.removeItem(LEGACY_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }

  while (entries.length > 0) {
    try {
      const trimmed: CompactCacheMap = {};
      for (const e of entries) trimmed[e.gameId] = e;
      localStorage.setItem(CACHE_KEY, JSON.stringify(trimmed));
      return;
    } catch {
      // Evict oldest entry on QuotaExceededError instead of dropping the newest scan
      entries.pop();
    }
  }
}

export function clearCareerCache(): void {
  sessionBundleCache.clear();
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(LEGACY_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function getCachedBundle(
  remoteId: string,
  loaded: LoadedGame,
  requiredMode: CareerScanMode,
  ratingAdjusted: boolean
): AnalyzedGameBundle | null {
  const exactKey = bundleCacheKey(remoteId, requiredMode, ratingAdjusted);
  const direct = sessionBundleCache.get(exactKey);
  if (direct) return direct;

  if (requiredMode === 'fast') {
    const deepDirect = sessionBundleCache.get(bundleCacheKey(remoteId, 'deep_hybrid', ratingAdjusted));
    if (deepDirect) return deepDirect;
  }

  const map = readCache();
  const hit = map[remoteId];
  if (!hit) return null;
  if (requiredMode === 'deep_hybrid' && hit.scanMode === 'fast') return null;
  if (hit.evals.length !== loaded.fens.length) return null;

  const evals = hit.evals.map((c, idx) => inflateEval(loaded.fens[idx], c));
  const bundle = assembleBundle(remoteId, loaded, evals, hit.scanMode, ratingAdjusted);
  sessionBundleCache.set(bundleCacheKey(remoteId, hit.scanMode, ratingAdjusted), bundle);
  return bundle;
}

function saveCareerCacheEntry(
  gameId: string,
  scanMode: CareerScanMode,
  evals: PositionAnalysis[],
  bundle: AnalyzedGameBundle,
  ratingAdjusted: boolean
): void {
  sessionBundleCache.set(bundleCacheKey(gameId, scanMode, ratingAdjusted), bundle);
  const map = readCache();
  map[gameId] = {
    gameId,
    scanMode,
    analyzedAt: bundle.analyzedAt,
    evals: evals.map(compactEval),
  };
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
  scanMode: CareerScanMode,
  ratingAdjusted = true
): AnalyzedGameBundle {
  const allSans = game.moves.map((m) => m.san);
  const deepestOpening = findDeepestOpening(allSans, game.fens);
  const whiteRating = ratingAdjusted ? parseElo(game.meta.whiteElo) : null;
  const blackRating = ratingAdjusted ? parseElo(game.meta.blackElo) : null;
  const analyzedMoves: AnalyzedMove[] = [];

  for (let i = 0; i < game.moves.length; i++) {
    const move = game.moves[i];
    const sansUpTo = allSans.slice(0, i + 1);
    const bookHit = matchOpeningAtPly(sansUpTo, move.fenAfter);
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
        moverRating: move.side === 'w' ? whiteRating : blackRating,
        prevOpponentWinLoss: i > 0 ? analyzedMoves[i - 1].winLoss : null,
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
  ratingAdjusted?: boolean;
  onStatus: (label: string, fraction: number) => void;
}): Promise<{ summary: CareerGameSummary; cached: boolean }> {
  const { engine, remote, loaded, userSide, mode, ratingAdjusted = true, onStatus } = params;
  const cached = getCachedBundle(remote.id, loaded, mode, ratingAdjusted);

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

  // Pass 1: Fast full-game scan (Depth 7, MultiPV 1) across the parallel worker pool
  const totalFens = loaded.fens.length;
  const passWeight = mode === 'deep_hybrid' ? 0.68 : 1.0;
  let evals: PositionAnalysis[];

  const evaluateBatch = (
    engine as StockfishAnalyzer & {
      evaluateBatch?: StockfishAnalyzer['evaluateBatch'];
    }
  ).evaluateBatch;

  try {
    if (typeof evaluateBatch === 'function') {
      evals = await engine.evaluateBatch(
        loaded.fens,
        7,
        1,
        3500,
        (completed, total) => {
          onStatus(`Pass 1 scan (${completed}/${total})`, (completed / total) * passWeight);
        }
      );
    } else {
      evals = [];
      await engine.setMultiPv(1);
      engine.resetCancelled();
      for (let i = 0; i < totalFens; i++) {
        if (engine.isCancelled()) {
          throw new Error('Career review cancelled');
        }
        const ev = await engine.evaluatePosition(loaded.fens[i], 7, 1, 3500);
        evals.push(ev);
        onStatus(`Pass 1 scan (${i + 1}/${totalFens})`, ((i + 1) / totalFens) * passWeight);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'Analysis cancelled') {
      throw new Error('Career review cancelled');
    }
    throw err;
  }

  // Build initial bundle to identify top critical user moments
  let bundle = assembleBundle(remote.id, loaded, evals, mode, ratingAdjusted);

  // Pass 2: Deep verification (Depth 11, MultiPV 2) on top 3 critical user mistakes/blunders
  if (mode === 'deep_hybrid') {
    const candidates = bundle.analyzedMoves
      .filter(
        (m) =>
          m.side === userSide &&
          (m.classification === 'blunder' ||
            m.classification === 'miss' ||
            m.classification === 'mistake' ||
            m.winLoss >= 10)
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
      if (typeof evaluateBatch === 'function') {
        const verifyFens = toVerify.map((idx) => loaded.fens[idx]);
        try {
          const verified = await engine.evaluateBatch(
            verifyFens,
            11,
            2,
            5000,
            (completed, total) => {
              onStatus(
                `Deep verifying key moment (${completed}/${total})`,
                0.68 + (completed / total) * 0.32
              );
            }
          );
          for (let j = 0; j < toVerify.length; j++) {
            evals[toVerify[j]] = verified[j];
          }
        } catch (err) {
          if (err instanceof Error && err.message === 'Analysis cancelled') {
            throw new Error('Career review cancelled');
          }
          throw err;
        }
      } else {
        await engine.setMultiPv(2);
        for (let j = 0; j < toVerify.length; j++) {
          if (engine.isCancelled()) {
            throw new Error('Career review cancelled');
          }
          const idx = toVerify[j];
          onStatus(
            `Deep verifying key moment (${j + 1}/${toVerify.length})`,
            0.68 + ((j + 1) / toVerify.length) * 0.32
          );
          evals[idx] = await engine.evaluatePosition(loaded.fens[idx], 11, 2, 5000);
        }
      }
      bundle = assembleBundle(remote.id, loaded, evals, mode, ratingAdjusted);
    }
  }

  if (!evals.some((ev) => ev?.timedOut)) {
    saveCareerCacheEntry(remote.id, mode, evals, bundle, ratingAdjusted);
  }
  onStatus('Done', 1);

  return {
    summary: buildGameSummary(remote, bundle, userSide, opponent, opponentElo, userElo, outcome, false),
    cached: false,
  };
}

/**
 * Assemble a `CareerGameSummary` directly from precomputed position evaluations
 * (for example bundled demo reviews) without running Stockfish in the browser.
 */
export function buildCareerGameSummaryFromEvals(params: {
  remote: RemoteGameSummary;
  loaded: LoadedGame;
  userSide: Side;
  evals: PositionAnalysis[];
  mode?: CareerScanMode;
  ratingAdjusted?: boolean;
}): CareerGameSummary {
  const { remote, loaded, userSide, evals, mode = 'deep_hybrid', ratingAdjusted = true } = params;
  const bundle = assembleBundle(remote.id, loaded, evals, mode, ratingAdjusted);
  const outcome = getUserOutcome(remote.result, userSide);
  const opponent = userSide === 'w' ? remote.black : remote.white;
  const opponentElo = userSide === 'w' ? remote.blackElo : remote.whiteElo;
  const userElo = userSide === 'w' ? remote.whiteElo : remote.blackElo;
  return buildGameSummary(remote, bundle, userSide, opponent, opponentElo, userElo, outcome, true);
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

  // Pick the deciding moment proof (worst blunder/miss/mistake for user, else best turning point)
  const worstUserMove = [...userMoves]
    .filter(
      (m) =>
        m.classification === 'blunder' ||
        m.classification === 'miss' ||
        m.classification === 'mistake' ||
        m.classification === 'inaccuracy'
    )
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
    misses: stats.counts.miss,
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

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function pieceFromSan(san: string): PieceCode {
  if (san.startsWith('N')) return 'n';
  if (san.startsWith('B')) return 'b';
  if (san.startsWith('R')) return 'r';
  if (san.startsWith('Q')) return 'q';
  if (san.startsWith('K') || san.startsWith('O-O')) return 'k';
  return 'p';
}

const PIECE_LABELS: Record<PieceCode, string> = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn',
  k: 'King',
};

const PHASE_LABELS: Record<GamePhase, string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

function computeDetailedMoveStats(games: CareerGameSummary[]): {
  totalUserMoves: number;
  moveQualityTotals: Record<MoveClass, number>;
  pieceErrorStats: PieceErrorStat[];
  phaseErrorStats: PhaseErrorStat[];
} {
  const moveQualityTotals = EMPTY_CLASS_COUNTS();
  let totalUserMoves = 0;

  const pieceMap = new Map<
    PieceCode,
    { totalMoves: number; inaccuracies: number; mistakes: number; misses: number; blunders: number; totalWinLoss: number }
  >();
  for (const p of ['q', 'r', 'b', 'n', 'p', 'k'] as PieceCode[]) {
    pieceMap.set(p, { totalMoves: 0, inaccuracies: 0, mistakes: 0, misses: 0, blunders: 0, totalWinLoss: 0 });
  }

  const phaseMap = new Map<
    GamePhase,
    { moves: number; inaccuracies: number; mistakes: number; misses: number; blunders: number; totalWinLoss: number }
  >();
  for (const ph of ['opening', 'middlegame', 'endgame'] as GamePhase[]) {
    phaseMap.set(ph, { moves: 0, inaccuracies: 0, mistakes: 0, misses: 0, blunders: 0, totalWinLoss: 0 });
  }

  for (const g of games) {
    for (const m of g.bundle.analyzedMoves) {
      if (m.side !== g.userSide) continue;
      totalUserMoves++;
      moveQualityTotals[m.classification] = (moveQualityTotals[m.classification] ?? 0) + 1;

      const pc = pieceFromSan(m.san);
      const pEntry = pieceMap.get(pc)!;
      pEntry.totalMoves++;
      pEntry.totalWinLoss += m.winLoss;
      if (m.classification === 'inaccuracy') pEntry.inaccuracies++;
      else if (m.classification === 'mistake') pEntry.mistakes++;
      else if (m.classification === 'miss') pEntry.misses++;
      else if (m.classification === 'blunder') pEntry.blunders++;

      const phEntry = phaseMap.get(m.phase)!;
      phEntry.moves++;
      phEntry.totalWinLoss += m.winLoss;
      if (m.classification === 'inaccuracy') phEntry.inaccuracies++;
      else if (m.classification === 'mistake') phEntry.mistakes++;
      else if (m.classification === 'miss') phEntry.misses++;
      else if (m.classification === 'blunder') phEntry.blunders++;
    }
  }

  const pieceErrorStats: PieceErrorStat[] = Array.from(pieceMap.entries())
    .map(([piece, s]) => {
      const errors = s.inaccuracies + s.mistakes + s.misses + s.blunders;
      return {
        piece,
        label: PIECE_LABELS[piece],
        totalMoves: s.totalMoves,
        inaccuracies: s.inaccuracies,
        mistakes: s.mistakes,
        misses: s.misses,
        blunders: s.blunders,
        errorRate: s.totalMoves > 0 ? round1((errors / s.totalMoves) * 100) : 0,
        totalWinLoss: round1(s.totalWinLoss),
        avgWinLoss: s.totalMoves > 0 ? round1(s.totalWinLoss / s.totalMoves) : 0,
      };
    })
    .sort((a, b) => b.totalWinLoss - a.totalWinLoss || b.blunders - a.blunders);

  const phaseErrorStats: PhaseErrorStat[] = (['opening', 'middlegame', 'endgame'] as GamePhase[]).map(
    (phase) => {
      const s = phaseMap.get(phase)!;
      return {
        phase,
        label: PHASE_LABELS[phase],
        moves: s.moves,
        inaccuracies: s.inaccuracies,
        mistakes: s.mistakes,
        misses: s.misses,
        blunders: s.blunders,
        avgWinLoss: s.moves > 0 ? round1(s.totalWinLoss / s.moves) : 0,
      };
    }
  );

  return { totalUserMoves, moveQualityTotals, pieceErrorStats, phaseErrorStats };
}

/**
 * Rule 1: THROWN WINS
 * A game counts if the user reached >= 75% Win% at any point and did not win.
 * Collapse move = first user move after that peak where Win% dropped below 60%.
 */
export function detectThrownWins(games: CareerGameSummary[]): {
  thrownWins: ThrownWinProof[];
  mistakes: TaggedMistake[];
} {
  const thrownWins: ThrownWinProof[] = [];
  const mistakes: TaggedMistake[] = [];

  for (const g of games) {
    if (g.outcome === 'win') continue;
    const moves = g.bundle.analyzedMoves;
    const startWin = winChanceForSide(g.bundle.startEval.winChanceWhite, g.userSide);
    let peakWin = startWin;
    let reachedPeak = startWin >= 75;

    for (const m of moves) {
      if (m.side === g.userSide) {
        if (m.winBefore >= 75) {
          reachedPeak = true;
          if (m.winBefore > peakWin) peakWin = m.winBefore;
        }
        if (reachedPeak && m.winAfter < 60) {
          thrownWins.push({
            gameId: g.gameId,
            peakWin: round1(peakWin),
            collapsePly: m.ply,
            collapseMoveNumber: m.moveNumber,
            collapseSan: m.san,
            bestMoveSan: m.bestMoveSan,
            winAfterCollapse: round1(m.winAfter),
            winLoss: round1(m.winLoss),
          });
          mistakes.push({
            gameId: g.gameId,
            ply: m.ply,
            winLoss: round1(m.winLoss),
            category: 'thrown_win',
            san: m.san,
            bestMoveSan: m.bestMoveSan,
            moveNumber: m.moveNumber,
            headline: m.headline,
          });
          break;
        }
      }
      const userWinAfter = winChanceForSide(m.whiteWinAfter, g.userSide);
      if (userWinAfter >= 75) {
        reachedPeak = true;
        if (userWinAfter > peakWin) peakWin = userWinAfter;
      }
    }
  }

  return { thrownWins, mistakes };
}

/**
 * Rule 2: OPENINGS
 * Group games by ECO opening name, compute average Win% at ply 24,
 * flag when games >= 2 and avgWinAtPly24 <= 40 (10+ points below 50),
 * and store the first non-book move and its winLoss.
 */
export function analyzeOpenings(games: CareerGameSummary[]): {
  flaggedOpenings: FlaggedOpening[];
  mistakes: TaggedMistake[];
} {
  const byName = new Map<string, CareerGameSummary[]>();
  for (const g of games) {
    const arr = byName.get(g.opening) ?? [];
    arr.push(g);
    byName.set(g.opening, arr);
  }

  const flaggedOpenings: FlaggedOpening[] = [];
  const mistakes: TaggedMistake[] = [];

  for (const [name, group] of byName.entries()) {
    if (group.length < 2) continue;

    const ply24Wins: number[] = [];
    const nonBookEntries: Array<{
      game: CareerGameSummary;
      firstNonBook: AnalyzedMove | null;
      taggedMove: AnalyzedMove | null;
    }> = [];

    for (const g of group) {
      const moves = g.bundle.analyzedMoves;
      if (moves.length > 0) {
        const at24 = moves.find((m) => m.ply === 24) ?? moves[moves.length - 1];
        ply24Wins.push(winChanceForSide(at24.whiteWinAfter, g.userSide));
      }

      const userMoves = moves.filter((m) => m.side === g.userSide);
      const firstNonBook =
        userMoves.find(
          (m) => m.classification !== 'book' && !m.facts.some((f) => f.kind === 'book')
        ) ?? null;

      // Prefer firstNonBook when it lost meaningful Win%, otherwise largest opening mistake <= ply 24
      const openingMoves = userMoves.filter((m) => m.ply <= 24 && m.winLoss > 0);
      const worstOpening = [...openingMoves].sort((a, b) => b.winLoss - a.winLoss)[0] ?? null;
      const taggedMove =
        firstNonBook && firstNonBook.winLoss >= 5
          ? firstNonBook
          : worstOpening ?? firstNonBook;

      nonBookEntries.push({ game: g, firstNonBook, taggedMove });
    }

    const avgWinAtPly24 = avg(ply24Wins);
    if (avgWinAtPly24 === null || avgWinAtPly24 > 40) continue;

    // Pick the most costly first non-book move in this opening as the representative proof
    const withNonBook = nonBookEntries
      .filter((e): e is { game: CareerGameSummary; firstNonBook: AnalyzedMove; taggedMove: AnalyzedMove | null } => e.firstNonBook !== null)
      .sort((a, b) => b.firstNonBook.winLoss - a.firstNonBook.winLoss);

    const rep = withNonBook[0] ?? null;

    flaggedOpenings.push({
      eco: group[0].eco,
      name,
      games: group.length,
      avgWinAtPly24,
      firstNonBookMove: rep
        ? {
            gameId: rep.game.gameId,
            ply: rep.firstNonBook.ply,
            moveNumber: rep.firstNonBook.moveNumber,
            san: rep.firstNonBook.san,
            bestMoveSan: rep.firstNonBook.bestMoveSan,
            winLoss: round1(rep.firstNonBook.winLoss),
          }
        : null,
    });

    for (const entry of nonBookEntries) {
      if (!entry.taggedMove) continue;
      mistakes.push({
        gameId: entry.game.gameId,
        ply: entry.taggedMove.ply,
        winLoss: round1(entry.taggedMove.winLoss),
        category: 'opening',
        san: entry.taggedMove.san,
        bestMoveSan: entry.taggedMove.bestMoveSan,
        moveNumber: entry.taggedMove.moveNumber,
        headline: entry.taggedMove.headline,
      });
    }
  }

  return { flaggedOpenings, mistakes };
}

/**
 * Rule 3: TACTICS
 * User moves with winLoss > 10 classified via tactics.ts detectors into
 * hanging / fork / missed.
 */
export function analyzeTacticalMistakes(games: CareerGameSummary[]): {
  breakdown: Record<TacticalSubtype, TaggedMistake[]>;
  mistakes: TaggedMistake[];
} {
  const breakdown: Record<TacticalSubtype, TaggedMistake[]> = {
    hanging: [],
    fork: [],
    missed: [],
  };
  const mistakes: TaggedMistake[] = [];

  for (const g of games) {
    const userMoves = g.bundle.analyzedMoves.filter((m) => m.side === g.userSide);
    for (const m of userMoves) {
      const subtype = classifyTacticalError(m);
      if (!subtype) continue;
      const tagged: TaggedMistake = {
        gameId: g.gameId,
        ply: m.ply,
        winLoss: round1(m.winLoss),
        category: 'tactics',
        tacticalSubtype: subtype,
        san: m.san,
        bestMoveSan: m.bestMoveSan,
        moveNumber: m.moveNumber,
        headline: m.headline,
      };
      breakdown[subtype].push(tagged);
      mistakes.push(tagged);
    }
  }

  return { breakdown, mistakes };
}

/**
 * Rule 4: ENDGAMES
 * Only count games that reached an endgame phase (via detectPhase).
 * Compare endgame accuracy vs middlegame accuracy across those games (flag if 10+ lower),
 * and report winning endgames (Win% >= 65 at endgame start) not converted.
 */
export function analyzeEndgameAudit(games: CareerGameSummary[]): {
  audit: EndgameAudit;
  mistakes: TaggedMistake[];
} {
  const middlegameLosses: number[] = [];
  const middlegameWins: number[] = [];
  const endgameLosses: number[] = [];
  const endgameWins: number[] = [];
  const unconvertedWinningEndgames: EndgameAudit['unconvertedWinningEndgames'] = [];
  const mistakes: TaggedMistake[] = [];
  let gamesReached = 0;

  for (const g of games) {
    const moves = g.bundle.analyzedMoves;
    const firstEndgameIdx = moves.findIndex(
      (m) => detectPhase(m.fenBefore, m.ply) === 'endgame' || detectPhase(m.fenAfter, m.ply) === 'endgame'
    );
    if (firstEndgameIdx === -1) continue;

    gamesReached++;
    const userMoves = moves.filter((m) => m.side === g.userSide);

    for (const m of userMoves) {
      const phase = detectPhase(m.fenBefore, m.ply);
      if (phase === 'middlegame') {
        middlegameLosses.push(m.winLoss);
        middlegameWins.push(m.winAfter);
      } else if (phase === 'endgame') {
        endgameLosses.push(m.winLoss);
        endgameWins.push(m.winAfter);
      }
    }

    const startMove = moves[firstEndgameIdx];
    const startedBeforeMove = detectPhase(startMove.fenBefore, startMove.ply) === 'endgame';
    const winAtEndgameStart = startedBeforeMove
      ? startMove.side === g.userSide
        ? startMove.winBefore
        : 100 - startMove.winBefore
      : winChanceForSide(startMove.whiteWinAfter, g.userSide);

    const userEndgameMoves = userMoves.filter(
      (m) => detectPhase(m.fenBefore, m.ply) === 'endgame'
    );
    const worstEndgameMove =
      [...userEndgameMoves].sort((a, b) => b.winLoss - a.winLoss)[0] ?? null;

    if (winAtEndgameStart >= 65 && g.outcome !== 'win') {
      unconvertedWinningEndgames.push({
        gameId: g.gameId,
        winAtEndgameStart: round1(winAtEndgameStart),
        outcome: g.outcome,
        worstPly: worstEndgameMove ? worstEndgameMove.ply : null,
        worstWinLoss: worstEndgameMove ? round1(worstEndgameMove.winLoss) : 0,
      });
    }

    const significantEndgameMistakes = userEndgameMoves.filter((m) => m.winLoss > 10);
    if (significantEndgameMistakes.length > 0) {
      for (const m of significantEndgameMistakes) {
        mistakes.push({
          gameId: g.gameId,
          ply: m.ply,
          winLoss: round1(m.winLoss),
          category: 'endgame',
          san: m.san,
          bestMoveSan: m.bestMoveSan,
          moveNumber: m.moveNumber,
          headline: m.headline,
        });
      }
    } else if (winAtEndgameStart >= 65 && g.outcome !== 'win' && worstEndgameMove && worstEndgameMove.winLoss > 0) {
      mistakes.push({
        gameId: g.gameId,
        ply: worstEndgameMove.ply,
        winLoss: round1(worstEndgameMove.winLoss),
        category: 'endgame',
        san: worstEndgameMove.san,
        bestMoveSan: worstEndgameMove.bestMoveSan,
        moveNumber: worstEndgameMove.moveNumber,
        headline: worstEndgameMove.headline,
      });
    }
  }

  const middlegameAccuracy =
    middlegameLosses.length > 0 ? aggregateAccuracy(middlegameLosses, middlegameWins) : null;
  const endgameAccuracy =
    endgameLosses.length > 0 ? aggregateAccuracy(endgameLosses, endgameWins) : null;
  const accuracyDrop =
    middlegameAccuracy !== null && endgameAccuracy !== null
      ? round1(middlegameAccuracy - endgameAccuracy)
      : null;

  return {
    audit: {
      gamesReached,
      middlegameAccuracy,
      endgameAccuracy,
      accuracyDrop,
      flagged: accuracyDrop !== null && accuracyDrop >= 10,
      unconvertedWinningEndgames,
    },
    mistakes,
  };
}

/**
 * Rules 5 & 6: RANKING & STRENGTHS
 * Rank categories by total winLoss points lost (not frequency), output top 3 weaknesses
 * with lowConfidence when gamesAffected < 2, and compute strength (fewest points lost).
 */
export function rankWeaknessesAndStrength(
  allMistakes: TaggedMistake[],
  totalGames: number
): { weaknesses: WeaknessSummary[]; strength: StrengthSummary | null } {
  const categories: MistakeCategory[] = ['thrown_win', 'opening', 'tactics', 'endgame'];

  const summaries: WeaknessSummary[] = categories.map((category) => {
    const items = allMistakes
      .filter((m) => m.category === category)
      .sort((a, b) => b.winLoss - a.winLoss);
    const pointsLost = round1(items.reduce((sum, m) => sum + m.winLoss, 0));
    const gamesAffected = new Set(items.map((m) => m.gameId)).size;
    return {
      category,
      pointsLost,
      gamesAffected,
      totalGames,
      topExamples: items.slice(0, 3),
      lowConfidence: gamesAffected < 2,
    };
  });

  const weaknesses = [...summaries]
    .filter((s) => s.pointsLost > 0)
    .sort((a, b) => b.pointsLost - a.pointsLost || b.gamesAffected - a.gamesAffected)
    .slice(0, 3);

  const strengthCandidate =
    totalGames > 0
      ? [...summaries].sort((a, b) => a.pointsLost - b.pointsLost || a.gamesAffected - b.gamesAffected)[0]
      : null;

  const strength: StrengthSummary | null = strengthCandidate
    ? {
        category: strengthCandidate.category,
        pointsLost: strengthCandidate.pointsLost,
        gamesAffected: strengthCandidate.gamesAffected,
        totalGames,
      }
    : null;

  return { weaknesses, strength };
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
      if (
        m.classification === 'blunder' ||
        m.classification === 'miss' ||
        m.classification === 'mistake'
      ) {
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

  const thrownWinResult = detectThrownWins(games);
  const openingResult = analyzeOpenings(games);
  const tacticsResult = analyzeTacticalMistakes(games);
  const endgameResult = analyzeEndgameAudit(games);
  const taggedMistakes: TaggedMistake[] = [
    ...thrownWinResult.mistakes,
    ...openingResult.mistakes,
    ...tacticsResult.mistakes,
    ...endgameResult.mistakes,
  ];
  const { weaknesses, strength } = rankWeaknessesAndStrength(taggedMistakes, games.length);
  const detailed = computeDetailedMoveStats(games);

  return {
    username,
    platform,
    scanMode,
    totalGames: games.length,
    totalUserMoves: detailed.totalUserMoves,
    moveQualityTotals: detailed.moveQualityTotals,
    pieceErrorStats: detailed.pieceErrorStats,
    phaseErrorStats: detailed.phaseErrorStats,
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
    taggedMistakes,
    thrownWins: thrownWinResult.thrownWins,
    flaggedOpenings: openingResult.flaggedOpenings,
    tacticalBreakdown: tacticsResult.breakdown,
    endgameAudit: endgameResult.audit,
    weaknesses,
    strength,
  };
}
