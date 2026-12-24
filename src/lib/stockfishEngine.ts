import { Chess } from 'chess.js';
import type { EngineLine, LoadedGame, PositionAnalysis } from '../types/chess';
import { scoreToWhiteWinChance, winChanceForSide } from './evalMath';
import { uciLineToSan } from './tactics';
import { countPiecesOnBoard, queryLichessTablebase } from './tablebase';
import { queryLichessCloudEval } from './cloudEval';

export interface AnalyzeGameOptions {
  bookMask?: boolean[];
  onPositionUpdate?: (
    evals: Array<PositionAnalysis | undefined>,
    meta: { pct: number; label: string; pass: 'preview' | 'refining' }
  ) => void;
}

export interface StockfishAnalyzerOptions {
  /** Number of parallel Stockfish Web Workers for game analysis (defaults to 2-3 based on CPU cores). */
  poolSize?: number;
}

interface RawPv {
  multipv: number;
  depth: number;
  scoreCp: number | null;
  scoreMate: number | null;
  pv: string[];
}

export function isMultiThreadedSupported(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true &&
    typeof SharedArrayBuffer !== 'undefined'
  );
}

export function getStockfishWorkerConfig(): {
  scriptPath: string;
  threads: number;
  defaultPoolSize: number;
} {
  const multiThreaded = isMultiThreadedSupported();
  const cores =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 4;
  if (multiThreaded) {
    const threads = Math.min(4, Math.max(2, Math.floor(cores / 2)));
    return {
      scriptPath: `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite.js`,
      threads,
      defaultPoolSize: cores >= 6 ? 2 : 1,
    };
  }
  return {
    scriptPath: `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`,
    threads: 1,
    defaultPoolSize: cores >= 6 ? 3 : 2,
  };
}

function getDefaultPoolSize(): number {
  return getStockfishWorkerConfig().defaultPoolSize;
}

/**
 * Single Stockfish 19 lite-single Web Worker slot handling UCI lifecycle and serialized searches.
 */
class StockfishWorkerSlot {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private currentMultiPv: 1 | 2 | 3 = 2;
  private cancelled = false;
  private isSearching = false;
  private currentListener: ((line: string) => void) | null = null;
  private settleActive: (() => void) | null = null;
  private activeSearchId = 0;
  private pendingStopPromise: Promise<void> | null = null;
  private resolvePendingStop: (() => void) | null = null;
  private mutexTail: Promise<void> = Promise.resolve();

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.mutexTail.then(fn, fn);
    this.mutexTail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  init(): Promise<void> {
    if (this.worker && this.ready) return Promise.resolve();
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      const { scriptPath, threads } = getStockfishWorkerConfig();
      const worker = new Worker(scriptPath);
      this.worker = worker;

      const cleanupOnFail = () => {
        worker.terminate();
        if (this.worker === worker) {
          this.worker = null;
          this.ready = false;
        }
        this.initPromise = null;
      };

      const timeout = setTimeout(() => {
        cleanupOnFail();
        reject(new Error('Stockfish engine timed out while loading.'));
      }, 15000);

      worker.onmessage = (e: MessageEvent) => {
        const line = typeof e.data === 'string' ? e.data : String(e.data ?? '');
        if (line === 'uciok') {
          if (threads > 1) {
            worker.postMessage(`setoption name Threads value ${threads}`);
          }
          worker.postMessage('setoption name MultiPV value 2');
          worker.postMessage('setoption name Hash value 32');
          this.currentMultiPv = 2;
          worker.postMessage('isready');
        } else if (line === 'readyok' && !this.ready) {
          clearTimeout(timeout);
          this.ready = true;
          resolve();
        } else if (this.currentListener) {
          this.currentListener(line);
        }
      };

      worker.onerror = (err) => {
        clearTimeout(timeout);
        cleanupOnFail();
        reject(new Error(`Stockfish Worker error: ${err.message || 'failed to load WASM'}`));
      };

      worker.postMessage('uci');
    });

    return this.initPromise;
  }

  newGame(): void {
    this.worker?.postMessage('ucinewgame');
  }

  resetCancelled(): void {
    this.cancelled = false;
  }

  private syncReady(): Promise<void> {
    const worker = this.worker;
    if (!worker) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        this.currentListener = null;
        resolve();
      }, 4000);
      this.currentListener = (line: string) => {
        if (line === 'readyok') {
          clearTimeout(timeout);
          this.currentListener = null;
          resolve();
        }
      };
      worker.postMessage('isready');
    });
  }

  private clearPendingStop(): void {
    const resolve = this.resolvePendingStop;
    this.resolvePendingStop = null;
    this.pendingStopPromise = null;
    resolve?.();
  }

  private armStopWaiter(worker: Worker): void {
    if (!this.pendingStopPromise) {
      this.pendingStopPromise = new Promise<void>((resolve) => {
        const stopTimeout = setTimeout(() => {
          this.clearPendingStop();
        }, 4000);
        this.resolvePendingStop = () => {
          clearTimeout(stopTimeout);
          resolve();
        };
      });
    }
    this.currentListener = (line: string) => {
      if (line.startsWith('bestmove ')) {
        this.currentListener = null;
        this.clearPendingStop();
      }
    };
    worker.postMessage('stop');
  }

  private async waitForPendingStop(): Promise<void> {
    if (!this.pendingStopPromise) return;
    await this.pendingStopPromise;
    await this.syncReady();
  }

  private async applyMultiPv(count: 1 | 2 | 3): Promise<void> {
    await this.init();
    await this.waitForPendingStop();
    if (this.currentMultiPv === count) return;
    this.worker!.postMessage('stop');
    await this.syncReady();
    this.worker!.postMessage(`setoption name MultiPV value ${count}`);
    this.currentMultiPv = count;
    await this.syncReady();
  }

  setMultiPv(count: 1 | 2 | 3): Promise<void> {
    return this.enqueue(() => this.applyMultiPv(count));
  }

  cancel(): void {
    this.cancelled = true;
    this.activeSearchId++;
    if (this.worker && this.isSearching) {
      this.settleActive?.();
      this.armStopWaiter(this.worker);
    }
  }

  dispose(): void {
    this.cancelled = true;
    this.activeSearchId++;
    this.settleActive?.();
    this.currentListener = null;
    this.clearPendingStop();
    this.initPromise = null;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.ready = false;
    }
  }

  getBotMove(fen: string, elo: number): Promise<string | null> {
    return this.enqueue(async () => {
      this.cancelled = false;
      await this.applyMultiPv(1);
      if (this.cancelled) return null;

      const worker = this.worker!;
      const chess = new Chess(fen);
      if (chess.isGameOver()) return null;

      const clampedElo = Math.max(600, Math.min(2800, Math.round(elo)));
      if (clampedElo >= 1320) {
        worker.postMessage('setoption name UCI_LimitStrength value true');
        worker.postMessage(`setoption name UCI_Elo value ${Math.min(3190, clampedElo)}`);
      } else {
        const skill = Math.max(0, Math.min(6, Math.round(((clampedElo - 600) / 720) * 6)));
        worker.postMessage('setoption name UCI_LimitStrength value false');
        worker.postMessage(`setoption name Skill Level value ${skill}`);
      }
      await this.syncReady();
      if (this.cancelled) return null;

      const searchId = ++this.activeSearchId;
      const goCmd =
        clampedElo >= 1320
          ? 'go movetime 320'
          : `go depth ${Math.max(2, Math.min(6, Math.round(2 + ((clampedElo - 600) / 720) * 4)))}`;

      const bestMove = await new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (val: string | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          this.isSearching = false;
          this.settleActive = null;
          this.currentListener = null;
          resolve(val);
        };

        const timeout = setTimeout(() => {
          if (settled || searchId !== this.activeSearchId) return;
          finish(null);
          this.armStopWaiter(worker);
        }, 6000);

        this.isSearching = true;
        this.settleActive = () => finish(null);

        this.currentListener = (line: string) => {
          if (settled || searchId !== this.activeSearchId) return;
          if (line.startsWith('bestmove ')) {
            this.clearPendingStop();
            const bm = line.split(/\s+/)[1];
            finish(bm && bm !== '(none)' ? bm : null);
          }
        };

        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(goCmd);
      });

      if (!this.cancelled && this.worker === worker) {
        worker.postMessage('setoption name UCI_LimitStrength value false');
        worker.postMessage('setoption name Skill Level value 20');
        await this.syncReady();
      }

      return bestMove;
    });
  }

  evaluatePosition(
    fen: string,
    depth: number,
    multiPv: 1 | 2 | 3 = 2,
    maxTimeMs = 25000
  ): Promise<PositionAnalysis> {
    return this.enqueue(async () => {
      await this.applyMultiPv(multiPv);
      if (this.cancelled) {
        throw new Error('Analysis cancelled');
      }

      const worker = this.worker!;
      const chess = new Chess(fen);
      const turn = chess.turn();

      // Handle terminal positions (checkmate / stalemate / draw) instantly without querying Stockfish
      if (chess.isGameOver()) {
        if (chess.isCheckmate()) {
          const winWhite = turn === 'w' ? 0 : 100;
          return {
            fen,
            lines: [],
            bestMoveUci: null,
            bestMoveSan: null,
            winChanceWhite: winWhite,
            scoreCpWhite: null,
            scoreMateWhite: 0,
          };
        }
        return {
          fen,
          lines: [],
          bestMoveUci: null,
          bestMoveSan: null,
          winChanceWhite: 50,
          scoreCpWhite: 0,
          scoreMateWhite: null,
        };
      }

      // Use Lichess 7-piece Syzygy tablebase when <= 7 pieces remain on the board
      if (countPiecesOnBoard(fen) <= 7) {
        const tb = await queryLichessTablebase(fen);
        if (this.cancelled) {
          throw new Error('Analysis cancelled');
        }
        if (tb) return tb;
      }

      const pvMap = new Map<number, RawPv>();
      const searchId = ++this.activeSearchId;
      let timedOut = false;

      const bestMoveFromEngine = await new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (val: string | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          this.isSearching = false;
          this.settleActive = null;
          this.currentListener = null;
          resolve(val);
        };

        const timeout = setTimeout(() => {
          if (settled || searchId !== this.activeSearchId) return;
          timedOut = true;
          finish(null);
          this.armStopWaiter(worker);
        }, maxTimeMs);

        this.isSearching = true;
        this.settleActive = () => finish(null);

        this.currentListener = (line: string) => {
          if (settled || searchId !== this.activeSearchId) return;
          if (line.startsWith('info ') && line.includes(' pv ') && line.includes(' score ')) {
            const depthMatch = line.match(/\bdepth (\d+)/);
            const multipvMatch = line.match(/\bmultipv (\d+)/);
            const cpMatch = line.match(/\bscore cp (-?\d+)/);
            const mateMatch = line.match(/\bscore mate (-?\d+)/);
            const pvMatch = line.match(/\bpv (.+)$/);

            if (pvMatch) {
              const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;
              const d = depthMatch ? parseInt(depthMatch[1], 10) : 0;
              const existing = pvMap.get(multipv);
              if (!existing || d >= existing.depth) {
                const rawCp = cpMatch ? parseInt(cpMatch[1], 10) : null;
                const rawMate = mateMatch ? parseInt(mateMatch[1], 10) : null;
                const scoreCp = rawCp !== null ? (turn === 'w' ? rawCp : -rawCp) : null;
                const scoreMate = rawMate !== null ? (turn === 'w' ? rawMate : -rawMate) : null;

                pvMap.set(multipv, {
                  multipv,
                  depth: d,
                  scoreCp,
                  scoreMate,
                  pv: pvMatch[1].trim().split(/\s+/).slice(0, 8),
                });
              }
            }
          } else if (line.startsWith('bestmove ')) {
            this.clearPendingStop();
            const bm = line.split(/\s+/)[1];
            finish(bm && bm !== '(none)' ? bm : null);
          }
        };

        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go depth ${depth}`);
      });

      if (this.cancelled) {
        throw new Error('Analysis cancelled');
      }

      const lines: EngineLine[] = Array.from(pvMap.values())
        .sort((a, b) => a.multipv - b.multipv)
        .map((raw) => ({
          pv: raw.pv,
          sanPv: uciLineToSan(fen, raw.pv),
          scoreCp: raw.scoreCp,
          scoreMate: raw.scoreMate,
          winChance: scoreToWhiteWinChance(raw.scoreCp, raw.scoreMate),
          depth: raw.depth,
        }));

      const top = lines[0];
      const bestMoveUci = top?.pv[0] ?? bestMoveFromEngine;
      const bestMoveSan =
        top?.sanPv[0] ?? (bestMoveUci ? uciLineToSan(fen, [bestMoveUci])[0] ?? null : null);

      return {
        fen,
        lines,
        bestMoveUci,
        bestMoveSan,
        winChanceWhite: top ? top.winChance : 50,
        scoreCpWhite: top ? top.scoreCp : 0,
        scoreMateWhite: top ? top.scoreMate : null,
        ...(timedOut ? { timedOut: true } : {}),
      };
    });
  }
}

async function runParallelQueue(
  slots: StockfishWorkerSlot[],
  count: number,
  isCancelled: () => boolean,
  task: (slot: StockfishWorkerSlot, index: number) => Promise<void>
): Promise<void> {
  if (count <= 0) return;
  let nextIndex = 0;
  const workerCount = Math.min(slots.length, count);
  const runners = Array.from({ length: workerCount }, async (_, runnerIdx) => {
    const slot = slots[runnerIdx];
    while (!isCancelled()) {
      const idx = nextIndex++;
      if (idx >= count) return;
      await task(slot, idx);
    }
  });
  await Promise.all(runners);
}

/**
 * Parallel Web Worker pool around Stockfish 19 lite-single WASM.
 * Single-position calls run on the primary worker; batch/full-game analysis fans out across 2-3 workers.
 */
export class StockfishAnalyzer {
  private readonly poolSize: number;
  private readonly primary = new StockfishWorkerSlot();
  private extraSlots: StockfishWorkerSlot[] = [];
  private cancelled = false;

  constructor(options?: StockfishAnalyzerOptions) {
    const requested = options?.poolSize ?? getDefaultPoolSize();
    this.poolSize = Math.max(1, Math.min(4, Math.floor(requested)));
  }

  async init(): Promise<void> {
    await this.primary.init();
  }

  private async ensurePool(): Promise<StockfishWorkerSlot[]> {
    await this.primary.init();
    if (this.poolSize <= 1) return [this.primary];

    while (this.extraSlots.length < this.poolSize - 1) {
      this.extraSlots.push(new StockfishWorkerSlot());
    }

    const readyExtras: StockfishWorkerSlot[] = [];
    await Promise.all(
      this.extraSlots.map(async (slot) => {
        try {
          await slot.init();
          readyExtras.push(slot);
        } catch {
          slot.dispose();
        }
      })
    );

    this.extraSlots = readyExtras;
    return [this.primary, ...readyExtras];
  }

  async setMultiPv(count: 1 | 2 | 3): Promise<void> {
    await this.primary.setMultiPv(count);
  }

  resetCancelled(): void {
    this.cancelled = false;
    this.primary.resetCancelled();
    for (const slot of this.extraSlots) {
      slot.resetCancelled();
    }
  }

  isCancelled(): boolean {
    return this.cancelled;
  }

  cancel(): void {
    this.cancelled = true;
    this.primary.cancel();
    for (const slot of this.extraSlots) {
      slot.cancel();
    }
  }

  dispose(): void {
    this.cancelled = true;
    this.primary.dispose();
    for (const slot of this.extraSlots) {
      slot.dispose();
    }
    this.extraSlots = [];
  }

  async getBotMove(fen: string, elo: number): Promise<string | null> {
    return this.primary.getBotMove(fen, elo);
  }

  async evaluatePosition(
    fen: string,
    depth: number,
    multiPv: 1 | 2 | 3 = 2,
    maxTimeMs = 25000
  ): Promise<PositionAnalysis> {
    this.primary.resetCancelled();
    return this.primary.evaluatePosition(fen, depth, multiPv, maxTimeMs);
  }

  /**
   * Evaluate a batch of FEN positions in parallel across the Stockfish worker pool.
   */
  async evaluateBatch(
    fens: string[],
    depth: number,
    multiPv: 1 | 2 | 3 = 1,
    maxTimeMs = 8000,
    onItemDone?: (completed: number, total: number, index: number, ev: PositionAnalysis) => void
  ): Promise<PositionAnalysis[]> {
    this.resetCancelled();
    const activeSlots = await this.ensurePool();
    const results: PositionAnalysis[] = new Array(fens.length);
    let completed = 0;

    await runParallelQueue(activeSlots, fens.length, () => this.cancelled, async (slot, idx) => {
      try {
        const ev = await slot.evaluatePosition(fens[idx], depth, multiPv, maxTimeMs);
        if (this.cancelled) return;
        results[idx] = ev;
        completed++;
        onItemDone?.(completed, fens.length, idx, ev);
      } catch (err) {
        if (err instanceof Error && err.message === 'Analysis cancelled') return;
        throw err;
      }
    });

    if (this.cancelled) {
      throw new Error('Analysis cancelled');
    }

    return results;
  }

  /**
   * Two-pass progressive game analysis using the parallel Stockfish worker pool:
   *  1. Forward quick scan (MultiPV = 1, depth <= 10) across parallel workers.
   *  2. Targeted refinement at target depth with MultiPV = 2 on critical/sharp/timed-out positions.
   */
  async analyzeGame(
    game: LoadedGame,
    depth: number,
    onProgress: (done: number, total: number, lastEval?: PositionAnalysis) => void,
    options?: AnalyzeGameOptions
  ): Promise<PositionAnalysis[]> {
    this.resetCancelled();
    const activeSlots = await this.ensurePool();
    for (const slot of activeSlots) {
      slot.newGame();
    }

    const total = game.fens.length;
    const results: PositionAnalysis[] = new Array(total);
    const { bookMask, onPositionUpdate } = options ?? {};

    const pass1Depth = depth <= 12 ? depth : 10;
    const pass1Weight = depth > 12 ? 40 : 80;
    let pass1Completed = 0;

    // Pass 1: Parallel quick scan (Lichess Cloud Eval for opening/common plies, then MultiPV = 1)
    await runParallelQueue(activeSlots, total, () => this.cancelled, async (slot, i) => {
      try {
        let ev: PositionAnalysis | null = null;
        if (i <= 20 || bookMask?.[i]) {
          ev = await queryLichessCloudEval(game.fens[i], 2);
        }
        if (this.cancelled) return;
        if (!ev) {
          const d = bookMask?.[i] ? Math.min(pass1Depth, 10) : pass1Depth;
          ev = await slot.evaluatePosition(game.fens[i], d, 1, 2000);
        }
        if (this.cancelled) return;
        results[i] = ev;
        pass1Completed++;
        const pct = Math.round((pass1Completed / total) * pass1Weight);
        const label = `Quick scan (${Math.min(pass1Completed, game.moves.length)}/${game.moves.length})`;
        onPositionUpdate?.([...results], { pct, label, pass: 'preview' });
        onProgress(Math.round((pct / 100) * total), total, ev);
      } catch (err) {
        if (err instanceof Error && err.message === 'Analysis cancelled') return;
        throw err;
      }
    });

    if (this.cancelled) {
      throw new Error('Analysis cancelled');
    }

    // Helper: skip forced 1-move positions and genuinely decided (>97% / <3%) non-mate positions,
    // while rescuing any non-terminal position where Pass 1 timed out.
    const canRefinePos = (idx: number): boolean => {
      if (idx < 0 || idx >= total) return false;
      if (bookMask?.[idx]) return false;
      const ev = results[idx];
      if (!ev) return false;
      try {
        const chess = new Chess(game.fens[idx]);
        if (chess.isGameOver() || chess.moves().length <= 1) return false;
      } catch {
        return false;
      }
      if (ev.timedOut || ev.lines.length === 0) return true;
      if (
        ev.lines[0].depth >= depth &&
        (ev.lines.length >= 2 || ev.scoreMateWhite !== null)
      ) {
        return false;
      }
      if (ev.scoreMateWhite === null && (ev.winChanceWhite >= 97 || ev.winChanceWhite <= 3)) {
        return false;
      }
      return true;
    };

    const multiPvMap = new Map<number, 1 | 2>();
    const markTarget = (idx: number, multiPv: 1 | 2) => {
      if (!canRefinePos(idx)) return;
      const prev = multiPvMap.get(idx);
      if (!prev || multiPv > prev) {
        multiPvMap.set(idx, multiPv);
      }
    };

    for (let i = 0; i < game.moves.length; i++) {
      const move = game.moves[i];
      const evBefore = results[i];
      const evAfter = results[i + 1];
      if (evBefore?.timedOut || evBefore?.lines.length === 0) {
        markTarget(i, depth > 12 ? 2 : 1);
      }
      const isBest = evBefore.bestMoveUci !== null && evBefore.bestMoveUci === move.uci;
      const winBefore = winChanceForSide(evBefore.winChanceWhite, move.side);
      const winAfter = winChanceForSide(evAfter.winChanceWhite, move.side);
      const estLoss = isBest ? 0 : Math.max(0, winBefore - winAfter);

      const isCriticalSwing = estLoss >= 4.0;
      const isSharpCandidate =
        estLoss <= 2.5 &&
        (Boolean(move.captured || move.promotion) ||
          /[+#]/.test(move.san) ||
          evBefore.scoreMateWhite !== null ||
          (evBefore.winChanceWhite >= 15 && evBefore.winChanceWhite <= 85));

      if (depth >= 20) {
        markTarget(i, estLoss <= 2.5 ? 2 : 1);
      } else if (depth > 12) {
        if (isCriticalSwing) {
          markTarget(i, 1);
          markTarget(i + 1, 1);
        } else if (isSharpCandidate) {
          markTarget(i, 2);
        }
      } else if (isSharpCandidate) {
        markTarget(i, 2);
      }
    }

    const refineTargets = Array.from(multiPvMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([idx, multiPv]) => ({ idx, multiPv }));

    // Pass 2: Parallel refinement on selected critical positions
    const refineTimeout = depth >= 20 ? 6000 : 3500;
    let refineCompleted = 0;
    await runParallelQueue(
      activeSlots,
      refineTargets.length,
      () => this.cancelled,
      async (slot, k) => {
        const { idx, multiPv } = refineTargets[k];
        try {
          const ev = await slot.evaluatePosition(game.fens[idx], depth, multiPv, refineTimeout);
          if (this.cancelled) return;
          results[idx] = ev;
          refineCompleted++;
          const pct = Math.min(
            100,
            pass1Weight +
              Math.round((refineCompleted / Math.max(1, refineTargets.length)) * (100 - pass1Weight))
          );
          const label = `Depth ${depth} review (${refineCompleted}/${refineTargets.length})`;
          onPositionUpdate?.([...results], { pct, label, pass: 'refining' });
          onProgress(Math.round((pct / 100) * total), total, ev);
        } catch (err) {
          if (err instanceof Error && err.message === 'Analysis cancelled') return;
          throw err;
        }
      }
    );

    if (this.cancelled) {
      throw new Error('Analysis cancelled');
    }

    if (refineTargets.length === 0) {
      onProgress(total, total, results[total - 1]);
    }

    return results;
  }
}
