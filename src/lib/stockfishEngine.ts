import { Chess } from 'chess.js';
import type { EngineLine, LoadedGame, PositionAnalysis } from '../types/chess';
import { scoreToWhiteWinChance, winChanceForSide } from './evalMath';
import { uciLineToSan } from './tactics';
import { countPiecesOnBoard, queryLichessTablebase } from './tablebase';

export interface AnalyzeGameOptions {
  bookMask?: boolean[];
  onPositionUpdate?: (
    evals: Array<PositionAnalysis | undefined>,
    meta: { pct: number; label: string; pass: 'preview' | 'refining' }
  ) => void;
}

interface RawPv {
  multipv: number;
  depth: number;
  scoreCp: number | null;
  scoreMate: number | null;
  pv: string[];
}

/**
 * Clean Web Worker wrapper around Stockfish 19 lite-single WASM.
 * Evaluates positions sequentially with MultiPV = 2 and normalizes all scores to White's perspective.
 */
export class StockfishAnalyzer {
  private worker: Worker | null = null;
  private ready = false;
  private currentMultiPv: 1 | 2 | 3 = 2;
  private cancelled = false;
  private currentListener: ((line: string) => void) | null = null;
  private activeSearchId = 0;
  private pendingStopPromise: Promise<void> | null = null;
  private resolvePendingStop: (() => void) | null = null;

  async init(): Promise<void> {
    if (this.worker && this.ready) return;

    this.worker = new Worker(`${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`);

    await new Promise<void>((resolve, reject) => {
      const worker = this.worker!;
      const timeout = setTimeout(() => reject(new Error('Stockfish engine timed out while loading.')), 15000);

      worker.onmessage = (e: MessageEvent) => {
        const line = typeof e.data === 'string' ? e.data : String(e.data ?? '');
        if (line === 'uciok') {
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
        reject(new Error(`Stockfish Worker error: ${err.message || 'failed to load WASM'}`));
      };

      worker.postMessage('uci');
    });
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

  private async waitForPendingStop(): Promise<void> {
    if (!this.pendingStopPromise) return;
    await this.pendingStopPromise;
    await this.syncReady();
  }

  async setMultiPv(count: 1 | 2 | 3): Promise<void> {
    await this.init();
    if (this.currentMultiPv === count) return;
    await this.waitForPendingStop();
    this.worker!.postMessage('stop');
    await this.syncReady();
    this.worker!.postMessage(`setoption name MultiPV value ${count}`);
    this.currentMultiPv = count;
    await this.syncReady();
  }

  resetCancelled(): void {
    this.cancelled = false;
  }

  isCancelled(): boolean {
    return this.cancelled;
  }

  cancel(): void {
    this.cancelled = true;
    this.activeSearchId++;
    if (this.worker && !this.pendingStopPromise) {
      this.pendingStopPromise = new Promise<void>((resolve) => {
        const stopTimeout = setTimeout(() => {
          this.clearPendingStop();
        }, 4000);
        this.resolvePendingStop = () => {
          clearTimeout(stopTimeout);
          resolve();
        };
      });
      this.currentListener = (line: string) => {
        if (line.startsWith('bestmove ')) {
          this.currentListener = null;
          this.clearPendingStop();
        }
      };
      this.worker.postMessage('stop');
    }
  }

  dispose(): void {
    this.cancelled = true;
    this.activeSearchId++;
    this.currentListener = null;
    this.clearPendingStop();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.ready = false;
    }
  }

  /**
   * Pick a move calibrated to `elo` (600..2800) without disturbing full-strength analysis state.
   */
  async getBotMove(fen: string, elo: number): Promise<string | null> {
    await this.init();
    await this.waitForPendingStop();
    if (this.currentMultiPv !== 1) {
      await this.setMultiPv(1);
    }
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

    const searchId = ++this.activeSearchId;
    const goCmd =
      clampedElo >= 1320
        ? 'go movetime 320'
        : `go depth ${Math.max(2, Math.min(6, Math.round(2 + ((clampedElo - 600) / 720) * 4)))}`;

    const bestMove = await new Promise<string | null>((resolve) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled || searchId !== this.activeSearchId) return;
        settled = true;
        worker.postMessage('stop');
        resolve(null);
      }, 6000);

      this.currentListener = (line: string) => {
        if (settled || searchId !== this.activeSearchId) return;
        if (line.startsWith('bestmove ')) {
          settled = true;
          clearTimeout(timeout);
          this.currentListener = null;
          this.clearPendingStop();
          const bm = line.split(/\s+/)[1];
          resolve(bm && bm !== '(none)' ? bm : null);
        }
      };

      worker.postMessage(`position fen ${fen}`);
      worker.postMessage(goCmd);
    });

    // Restore full-strength settings for subsequent analysis
    worker.postMessage('setoption name UCI_LimitStrength value false');
    worker.postMessage('setoption name Skill Level value 20');
    await this.syncReady();

    return bestMove;
  }

  /**
   * Evaluate a single FEN position at the given depth (and optional MultiPV / timeout override).
   */
  async evaluatePosition(
    fen: string,
    depth: number,
    multiPv: 1 | 2 | 3 = 2,
    maxTimeMs = 25000
  ): Promise<PositionAnalysis> {
    await this.init();
    await this.waitForPendingStop();
    if (this.currentMultiPv !== multiPv) {
      await this.setMultiPv(multiPv);
    }
    const worker = this.worker!;
    const chess = new Chess(fen);
    const turn = chess.turn(); // 'w' or 'b'

    // Handle terminal positions (checkmate / stalemate / draw) instantly without querying Stockfish
    if (chess.isGameOver()) {
      let scoreCpWhite: number | null = 0;
      let scoreMateWhite: number | null = null;
      if (chess.isCheckmate()) {
        // White was checkmated if turn === 'w' (Black wins -> winWhite = 0), else White wins -> winWhite = 100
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
        scoreCpWhite,
        scoreMateWhite,
      };
    }

    // Use Lichess 7-piece Syzygy tablebase when <= 7 pieces remain on the board
    if (countPiecesOnBoard(fen) <= 7) {
      const tb = await queryLichessTablebase(fen);
      if (tb) return tb;
    }

    const pvMap = new Map<number, RawPv>();
    const searchId = ++this.activeSearchId;

    const bestMoveFromEngine = await new Promise<string | null>((resolve) => {
      let settled = false;

      const timeout = setTimeout(() => {
        if (settled || searchId !== this.activeSearchId) return;
        settled = true;
        // Wait for the stopped search's late 'bestmove' before any subsequent search begins
        this.pendingStopPromise = new Promise<void>((resolveStop) => {
          const stopTimeout = setTimeout(() => {
            this.clearPendingStop();
          }, 4000);
          this.resolvePendingStop = () => {
            clearTimeout(stopTimeout);
            resolveStop();
          };
        });
        this.currentListener = (line: string) => {
          if (line.startsWith('bestmove ')) {
            this.currentListener = null;
            this.clearPendingStop();
          }
        };
        worker.postMessage('stop');
        resolve(null);
      }, maxTimeMs);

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
              // Convert engine side-to-move score to White's perspective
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
          settled = true;
          clearTimeout(timeout);
          this.currentListener = null;
          this.clearPendingStop();
          const bm = line.split(/\s+/)[1];
          resolve(bm && bm !== '(none)' ? bm : null);
        }
      };

      worker.postMessage(`position fen ${fen}`);
      worker.postMessage(`go depth ${depth}`);
    });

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
    const bestMoveSan = top?.sanPv[0] ?? (bestMoveUci ? uciLineToSan(fen, [bestMoveUci])[0] ?? null : null);

    return {
      fen,
      lines,
      bestMoveUci,
      bestMoveSan,
      winChanceWhite: top ? top.winChance : 50,
      scoreCpWhite: top ? top.scoreCp : 0,
      scoreMateWhite: top ? top.scoreMate : null,
    };
  }

  /**
   * Two-pass progressive game analysis:
   *  1. Forward quick scan (MultiPV = 1, depth <= 10) streaming live move-by-move results.
   *  2. Targeted refinement at target depth with MultiPV = 2 only on near-best candidate moves
   *     (needed for Great/Brilliant/alternate lines), skipping full depth on early book lines.
   */
  async analyzeGame(
    game: LoadedGame,
    depth: number,
    onProgress: (done: number, total: number, lastEval?: PositionAnalysis) => void,
    options?: AnalyzeGameOptions
  ): Promise<PositionAnalysis[]> {
    this.cancelled = false;
    await this.init();

    const worker = this.worker!;
    worker.postMessage('ucinewgame');

    const total = game.fens.length;
    const results: PositionAnalysis[] = new Array(total);
    const { bookMask, onPositionUpdate } = options ?? {};

    const pass1Depth = depth <= 12 ? depth : 10;
    const pass1Weight = depth > 12 ? 40 : 80;

    // Pass 1: Fast forward scan (MultiPV = 1) so moves stream into the UI immediately
    for (let i = 0; i < total; i++) {
      if (this.cancelled) {
        throw new Error('Analysis cancelled');
      }
      const d = bookMask?.[i] ? Math.min(pass1Depth, 10) : pass1Depth;
      const ev = await this.evaluatePosition(game.fens[i], d, 1, 1500);
      results[i] = ev;
      const pct = Math.round(((i + 1) / total) * pass1Weight);
      const label = `Quick scan (${Math.min(i + 1, game.moves.length)}/${game.moves.length})`;
      onPositionUpdate?.([...results], { pct, label, pass: 'preview' });
      onProgress(Math.round((pct / 100) * total), total, ev);
    }

    // Helper: skip forced 1-move positions and already-decided (>97% / <3%) non-mate positions
    const canRefinePos = (idx: number): boolean => {
      if (idx < 0 || idx >= total) return false;
      if (bookMask?.[idx]) return false;
      const ev = results[idx];
      if (!ev || ev.lines.length === 0) return false;
      if (ev.scoreMateWhite === null && (ev.winChanceWhite >= 97 || ev.winChanceWhite <= 3)) {
        return false;
      }
      try {
        if (new Chess(game.fens[idx]).moves().length <= 1) return false;
      } catch {
        return false;
      }
      return true;
    };

    // Estimate per-move loss from Pass 1 and focus Pass 2 on critical/turning-point windows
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
        // Standard (16): refine critical turning-point windows (before & after) + sharp near-best moves
        if (isCriticalSwing) {
          markTarget(i, 1);
          markTarget(i + 1, 1);
        } else if (isSharpCandidate) {
          markTarget(i, 2);
        }
      } else if (isSharpCandidate) {
        // Fast (12): upgrade sharp/contested top moves to MultiPV = 2
        markTarget(i, 2);
      }
    }

    const refineTargets = Array.from(multiPvMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([idx, multiPv]) => ({ idx, multiPv }));

    // Pass 2: Refine selected critical positions with tighter movetime cap (1200ms at Depth 16)
    const refineTimeout = depth >= 20 ? 2400 : 1200;
    for (let k = 0; k < refineTargets.length; k++) {
      if (this.cancelled) {
        throw new Error('Analysis cancelled');
      }
      const { idx, multiPv } = refineTargets[k];
      const ev = await this.evaluatePosition(game.fens[idx], depth, multiPv, refineTimeout);
      results[idx] = ev;
      const pct = Math.min(
        100,
        pass1Weight + Math.round(((k + 1) / Math.max(1, refineTargets.length)) * (100 - pass1Weight))
      );
      const label = `Depth ${depth} review (${k + 1}/${refineTargets.length})`;
      onPositionUpdate?.([...results], { pct, label, pass: 'refining' });
      onProgress(Math.round((pct / 100) * total), total, ev);
    }

    if (refineTargets.length === 0) {
      onProgress(total, total, results[total - 1]);
    }

    return results;
  }
}
