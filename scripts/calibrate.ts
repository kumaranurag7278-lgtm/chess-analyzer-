import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import {
  aggregateAccuracy,
  classifyMove,
  scoreToWhiteWinChance,
  winChanceForSide,
} from '../src/lib/evalMath';
import type { MoveClass, Side } from '../src/types/chess';

type TrackedClass = 'blunder' | 'mistake' | 'inaccuracy';
type EvalScore = { cp: number | null; mate: number | null; winWhite: number };
type RefClass = TrackedClass | 'other';

interface ParsedAnnotation {
  evalScore: EvalScore | null;
  nag: TrackedClass | null;
}

interface ParsedGame {
  id: string;
  label: string;
  startFen: string;
  moves: Array<{
    ply: number;
    moveNumber: number;
    side: Side;
    san: string;
    uci: string;
    fenBefore: string;
    fenAfter: string;
    lichessEval: EvalScore | null;
    lichessNag: TrackedClass | null;
  }>;
}

interface CliOptions {
  targetPath: string;
  depth: number;
  maxGames: number;
}

function parseArgs(argv: string[]): CliOptions {
  let targetPath = 'data/calibration';
  let depth = 10;
  let maxGames = 50;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--depth' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 24) {
        depth = parsed;
      }
    } else if (arg === '--max-games' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        maxGames = parsed;
      }
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run calibrate -- [path-to-pgn-or-folder] [--depth 10] [--max-games 50]',
          '',
          'Options:',
          '  --depth <N>      Stockfish search depth per position (default: 10)',
          '  --max-games <N>  Maximum number of games to evaluate (default: 50)',
        ].join('\n')
      );
      process.exit(0);
    } else if (!arg.startsWith('-')) {
      targetPath = arg;
    }
  }

  return { targetPath, depth, maxGames };
}

function collectPgnFiles(targetPath: string): string[] {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) return [];
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    return resolved.toLowerCase().endsWith('.pgn') ? [resolved] : [];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(resolved, { withFileTypes: true })) {
    const full = path.join(resolved, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectPgnFiles(full));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pgn')) {
      results.push(full);
    }
  }
  return results.sort();
}

function splitMultiGamePgn(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  // Split before each [Event "..."] header that starts a new game
  const chunks = normalized
    .split(/\n(?=\[Event\s)/)
    .map((c) => c.trim())
    .filter(Boolean);
  return chunks;
}

function parseEvalComment(comment: string): EvalScore | null {
  const match = comment.match(/\[%eval\s+(#-?\d+|[+-]?\d+(?:\.\d+)?)\]/i);
  if (!match) return null;
  const val = match[1];
  if (val.startsWith('#')) {
    const mate = Number.parseInt(val.slice(1), 10);
    if (Number.isNaN(mate)) return null;
    return {
      cp: null,
      mate,
      winWhite: scoreToWhiteWinChance(null, mate),
    };
  }
  const pawns = Number.parseFloat(val);
  if (Number.isNaN(pawns)) return null;
  const cp = Math.round(pawns * 100);
  return {
    cp,
    mate: null,
    winWhite: scoreToWhiteWinChance(cp, null),
  };
}

/**
 * Walk mainline movetext (skipping headers and nested variations) to extract
 * per-ply [%eval ...] annotations and Lichess NAGs ($6 inaccuracy, $2 mistake, $4 blunder).
 */
function extractMainlineAnnotations(rawPgn: string): ParsedAnnotation[] {
  // Remove header lines
  const movetext = rawPgn.replace(/^\[.*\]\s*$/gm, '').trim();
  const annotations: ParsedAnnotation[] = [];

  let i = 0;
  let parenDepth = 0;
  let inMove = false;
  let current: ParsedAnnotation = { evalScore: null, nag: null };

  const flush = () => {
    if (inMove) {
      annotations.push(current);
      current = { evalScore: null, nag: null };
      inMove = false;
    }
  };

  while (i < movetext.length) {
    const ch = movetext[i];

    if (ch === '{') {
      const end = movetext.indexOf('}', i + 1);
      const comment = end === -1 ? movetext.slice(i + 1) : movetext.slice(i + 1, end);
      if (parenDepth === 0) {
        const evalScore = parseEvalComment(comment);
        if (evalScore) current.evalScore = evalScore;
      }
      i = end === -1 ? movetext.length : end + 1;
      continue;
    }

    if (ch === '(') {
      parenDepth++;
      i++;
      continue;
    }

    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      i++;
      continue;
    }

    if (parenDepth > 0) {
      i++;
      continue;
    }

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Read token
    let j = i;
    while (j < movetext.length && !/[\s{}()]/.test(movetext[j])) j++;
    const token = movetext.slice(i, j);
    i = j;

    // Skip move numbers (e.g. "1.", "12...") and result tokens
    if (/^\d+\.+$/.test(token) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(token)) {
      continue;
    }

    if (/^\$\d+$/.test(token)) {
      if (token === '$4') current.nag = 'blunder';
      else if (token === '$2') current.nag = 'mistake';
      else if (token === '$6') current.nag = 'inaccuracy';
      continue;
    }

    // New mainline SAN move token
    flush();
    inMove = true;
    if (token.endsWith('??')) current.nag = 'blunder';
    else if (token.endsWith('?!')) current.nag = 'inaccuracy';
    else if (token.endsWith('?')) current.nag = 'mistake';
  }

  flush();
  return annotations;
}

function parseCalibGame(rawPgn: string, id: string): ParsedGame | null {
  const chess = new Chess();
  try {
    chess.loadPgn(rawPgn, { strict: false });
  } catch {
    return null;
  }

  const history = chess.history({ verbose: true });
  if (history.length === 0) return null;

  const headers = chess.header();
  const startFen = headers.FEN || new Chess().fen();
  const annotations = extractMainlineAnnotations(rawPgn);
  const hasAnyEval = annotations.some((a) => a.evalScore !== null);
  if (!hasAnyEval) return null;

  const replay = new Chess(startFen);
  const moves: ParsedGame['moves'] = [];

  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    const fenBefore = replay.fen();
    const res = replay.move(h.san);
    if (!res) break;
    const fenAfter = replay.fen();
    const ann = annotations[i];
    moves.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      side: res.color as Side,
      san: res.san,
      uci: `${res.from}${res.to}${res.promotion ?? ''}`,
      fenBefore,
      fenAfter,
      lichessEval: ann?.evalScore ?? null,
      lichessNag: ann?.nag ?? null,
    });
  }

  return {
    id,
    label: `${headers.White || 'White'} vs ${headers.Black || 'Black'} (${headers.Result || '*'})`,
    startFen,
    moves,
  };
}

/**
 * Derive Lichess reference classification:
 * - Uses explicit NAG ($4/$2/$6) if present
 * - Otherwise uses Lichess's public win-chance drop thresholds (0.10 / 0.15 / 0.20)
 */
function lichessRefClass(nag: TrackedClass | null, winLoss: number): RefClass {
  if (nag) return nag;
  if (winLoss >= 20) return 'blunder';
  if (winLoss >= 15) return 'mistake';
  if (winLoss >= 10) return 'inaccuracy';
  return 'other';
}

function toRefClass(cls: MoveClass): RefClass {
  if (cls === 'blunder' || cls === 'mistake' || cls === 'inaccuracy') return cls;
  return 'other';
}

interface EngineResult {
  winWhite: number;
  bestMoveUci: string | null;
  secondBestGapWhiteSide: { w: number; b: number };
}

class NodeStockfish {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = '';
  private listener: ((line: string) => void) | null = null;

  constructor(enginePath: string) {
    this.proc = spawn(process.execPath, [enginePath]);
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line && this.listener) this.listener(line);
      }
    });
  }

  private waitFor(predicate: (line: string) => boolean, command: string): Promise<string> {
    return new Promise((resolve) => {
      this.listener = (line) => {
        if (predicate(line)) {
          this.listener = null;
          resolve(line);
        }
      };
      this.proc.stdin.write(`${command}\n`);
    });
  }

  async init(): Promise<void> {
    await this.waitFor((l) => l === 'uciok', 'uci');
    this.proc.stdin.write('setoption name MultiPV value 2\n');
    this.proc.stdin.write('setoption name Hash value 32\n');
    await this.waitFor((l) => l === 'readyok', 'isready');
  }

  async evaluate(fen: string, depth: number): Promise<EngineResult> {
    const chess = new Chess(fen);
    const turn = chess.turn() as Side;
    if (chess.isGameOver()) {
      const winWhite = chess.isCheckmate() ? (turn === 'w' ? 0 : 100) : 50;
      return {
        winWhite,
        bestMoveUci: null,
        secondBestGapWhiteSide: { w: 0, b: 0 },
      };
    }

    const pvs = new Map<number, { depth: number; winWhite: number; firstMove: string | null }>();

    const bestLine = await new Promise<string>((resolve) => {
      this.listener = (line) => {
        if (line.startsWith('info ') && line.includes(' pv ') && line.includes(' score ')) {
          const depthMatch = line.match(/\bdepth (\d+)/);
          const multipvMatch = line.match(/\bmultipv (\d+)/);
          const cpMatch = line.match(/\bscore cp (-?\d+)/);
          const mateMatch = line.match(/\bscore mate (-?\d+)/);
          const pvMatch = line.match(/\bpv (\S+)/);
          if (pvMatch) {
            const mpv = multipvMatch ? Number.parseInt(multipvMatch[1], 10) : 1;
            const d = depthMatch ? Number.parseInt(depthMatch[1], 10) : 0;
            const prev = pvs.get(mpv);
            if (!prev || d >= prev.depth) {
              const rawCp = cpMatch ? Number.parseInt(cpMatch[1], 10) : null;
              const rawMate = mateMatch ? Number.parseInt(mateMatch[1], 10) : null;
              const cpW = rawCp !== null ? (turn === 'w' ? rawCp : -rawCp) : null;
              const mateW = rawMate !== null ? (turn === 'w' ? rawMate : -rawMate) : null;
              pvs.set(mpv, {
                depth: d,
                winWhite: scoreToWhiteWinChance(cpW, mateW),
                firstMove: pvMatch[1],
              });
            }
          }
        } else if (line.startsWith('bestmove ')) {
          this.listener = null;
          resolve(line);
        }
      };
      this.proc.stdin.write(`position fen ${fen}\n`);
      this.proc.stdin.write(`go depth ${depth}\n`);
    });

    const bm = bestLine.split(/\s+/)[1];
    const pv1 = pvs.get(1);
    const pv2 = pvs.get(2);
    const winWhite = pv1?.winWhite ?? 50;
    const gapW = pv1 && pv2 ? Math.max(0, pv1.winWhite - pv2.winWhite) : 0;
    const gapB = pv1 && pv2 ? Math.max(0, (100 - pv1.winWhite) - (100 - pv2.winWhite)) : 0;

    return {
      winWhite,
      bestMoveUci: pv1?.firstMove ?? (bm && bm !== '(none)' ? bm : null),
      secondBestGapWhiteSide: { w: gapW, b: gapB },
    };
  }

  close(): void {
    this.proc.stdin.write('quit\n');
    this.proc.kill();
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const files = collectPgnFiles(opts.targetPath);

  if (files.length === 0) {
    console.log(
      [
        `No .pgn files found at: ${path.resolve(opts.targetPath)}`,
        '',
        'Usage: npm run calibrate -- <folder-or-file.pgn> [--depth 10] [--max-games 50]',
        'Export games with [%eval ...] annotations from Lichess and place them in data/calibration/ or pass the path.',
      ].join('\n')
    );
    return;
  }

  const games: ParsedGame[] = [];
  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const chunks = splitMultiGamePgn(raw);
    chunks.forEach((chunk, idx) => {
      if (games.length >= opts.maxGames) return;
      const parsed = parseCalibGame(chunk, `${path.basename(file)}#${idx + 1}`);
      if (parsed) games.push(parsed);
    });
    if (games.length >= opts.maxGames) break;
  }

  if (games.length === 0) {
    console.log(
      `Found ${files.length} PGN file(s), but none contained Lichess "[%eval ...]" annotations.`
    );
    return;
  }

  const enginePath = path.resolve('node_modules/stockfish/bin/stockfish-19-lite-single.js');
  if (!fs.existsSync(enginePath)) {
    throw new Error(`Stockfish WASM runner not found at ${enginePath}`);
  }

  console.log(
    `Calibrating on ${games.length} game(s) from ${files.length} file(s) at Stockfish depth ${opts.depth}...\n`
  );

  const engine = new NodeStockfish(enginePath);
  await engine.init();

  const tracked: TrackedClass[] = ['blunder', 'mistake', 'inaccuracy'];
  const allClasses: RefClass[] = ['blunder', 'mistake', 'inaccuracy', 'other'];
  const confusion: Record<RefClass, Record<RefClass, number>> = {
    blunder: { blunder: 0, mistake: 0, inaccuracy: 0, other: 0 },
    mistake: { blunder: 0, mistake: 0, inaccuracy: 0, other: 0 },
    inaccuracy: { blunder: 0, mistake: 0, inaccuracy: 0, other: 0 },
    other: { blunder: 0, mistake: 0, inaccuracy: 0, other: 0 },
  };

  let totalComparedMoves = 0;
  const whiteAccDiffs: number[] = [];
  const blackAccDiffs: number[] = [];

  try {
    for (let gIdx = 0; gIdx < games.length; gIdx++) {
      const game = games[gIdx];
      const startEval = await engine.evaluate(game.startFen, opts.depth);
      const ourEvals: EngineResult[] = [startEval];

      for (const m of game.moves) {
        ourEvals.push(await engine.evaluate(m.fenAfter, opts.depth));
      }

      const ourLosses: Record<Side, number[]> = { w: [], b: [] };
      const ourWins: Record<Side, number[]> = { w: [], b: [] };
      const lichessLosses: Record<Side, number[]> = { w: [], b: [] };
      const lichessWins: Record<Side, number[]> = { w: [], b: [] };

      let prevOurWinLoss: number | null = null;
      for (let i = 0; i < game.moves.length; i++) {
        const m = game.moves[i];
        const side = m.side;
        const evalBefore = ourEvals[i];
        const evalAfter = ourEvals[i + 1];

        const ourWinBefore = winChanceForSide(evalBefore.winWhite, side);
        const ourWinAfter = winChanceForSide(evalAfter.winWhite, side);
        const isBest = evalBefore.bestMoveUci !== null && m.uci === evalBefore.bestMoveUci;
        const ourWinLoss = isBest ? 0 : Math.max(0, ourWinBefore - ourWinAfter);

        const ourClass = classifyMove({
          winLoss: ourWinLoss,
          winBefore: ourWinBefore,
          winAfter: ourWinAfter,
          isBest,
          isBook: false,
          isSacrifice: false,
          secondBestGap: evalBefore.secondBestGapWhiteSide[side],
          isOnlyMove: new Chess(m.fenBefore).moves().length === 1,
          playedUci: m.uci,
          bestUci: evalBefore.bestMoveUci,
          prevOpponentWinLoss: prevOurWinLoss,
        });
        prevOurWinLoss = ourWinLoss;

        ourLosses[side].push(ourWinLoss);
        ourWins[side].push(ourWinAfter);

        // Compare against Lichess [%eval] when available for both before & after
        const lichessBefore = i === 0 ? { winWhite: scoreToWhiteWinChance(0, null) } : game.moves[i - 1].lichessEval;
        const lichessAfter = m.lichessEval;
        if (lichessBefore && lichessAfter) {
          const lWinBefore = winChanceForSide(lichessBefore.winWhite, side);
          const lWinAfter = winChanceForSide(lichessAfter.winWhite, side);
          const lWinLoss = Math.max(0, lWinBefore - lWinAfter);
          lichessLosses[side].push(lWinLoss);
          lichessWins[side].push(lWinAfter);

          const refCls = lichessRefClass(m.lichessNag, lWinLoss);
          const ourRefCls = toRefClass(ourClass);
          confusion[refCls][ourRefCls]++;
          totalComparedMoves++;
        }
      }

      const wOur = aggregateAccuracy(ourLosses.w, ourWins.w);
      const bOur = aggregateAccuracy(ourLosses.b, ourWins.b);
      const wLic = aggregateAccuracy(lichessLosses.w, lichessWins.w);
      const bLic = aggregateAccuracy(lichessLosses.b, lichessWins.b);

      if (lichessLosses.w.length > 0) whiteAccDiffs.push(Math.abs(wOur - wLic));
      if (lichessLosses.b.length > 0) blackAccDiffs.push(Math.abs(bOur - bLic));

      console.log(
        `[${gIdx + 1}/${games.length}] ${game.label} | White: ours ${wOur.toFixed(1)}% vs Lichess ${wLic.toFixed(
          1
        )}% (Δ ${(wOur - wLic).toFixed(1)}) | Black: ours ${bOur.toFixed(1)}% vs Lichess ${bLic.toFixed(
          1
        )}% (Δ ${(bOur - bLic).toFixed(1)})`
      );
    }
  } finally {
    engine.close();
  }

  console.log('\n=== Agreement Rate per Class (vs Lichess) ===');
  console.log(`Compared moves: ${totalComparedMoves}`);
  for (const cls of tracked) {
    const lichessTotal = allClasses.reduce((s, c) => s + confusion[cls][c], 0);
    const oursTotal = allClasses.reduce((s, r) => s + confusion[r][cls], 0);
    const matches = confusion[cls][cls];
    const recall = lichessTotal > 0 ? `${((matches / lichessTotal) * 100).toFixed(1)}%` : 'N/A';
    const precision = oursTotal > 0 ? `${((matches / oursTotal) * 100).toFixed(1)}%` : 'N/A';
    console.log(
      `  ${cls.padEnd(11)} | Lichess: ${String(lichessTotal).padStart(4)} | Ours: ${String(oursTotal).padStart(
        4
      )} | Matches: ${String(matches).padStart(4)} | Agreement (recall): ${recall.padStart(
        6
      )} | Precision: ${precision.padStart(6)}`
    );
  }

  console.log('\n=== Confusion Matrix (rows = Lichess, cols = Ours) ===');
  console.log(
    `  ${''.padEnd(11)} ${allClasses.map((c) => c.padStart(11)).join('')}`
  );
  for (const r of allClasses) {
    console.log(
      `  ${r.padEnd(11)} ${allClasses.map((c) => String(confusion[r][c]).padStart(11)).join('')}`
    );
  }

  const mean = (arr: number[]) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const allDiffs = [...whiteAccDiffs, ...blackAccDiffs];

  console.log('\n=== Mean Absolute Accuracy Difference ===');
  console.log(`  White   : ${mean(whiteAccDiffs).toFixed(2)} pts (${whiteAccDiffs.length} sides)`);
  console.log(`  Black   : ${mean(blackAccDiffs).toFixed(2)} pts (${blackAccDiffs.length} sides)`);
  console.log(`  Overall : ${mean(allDiffs).toFixed(2)} pts (${allDiffs.length} sides)`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
