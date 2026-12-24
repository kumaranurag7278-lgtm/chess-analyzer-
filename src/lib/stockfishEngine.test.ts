import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStockfishWorkerConfig, StockfishAnalyzer } from './stockfishEngine';
import { clearCloudEvalCache } from './cloudEval';
import { parsePgnToGame } from './importers';

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  private searchCount = 0;

  postMessage(msg: string) {
    this.sent.push(msg);
    if (msg === 'uci') {
      queueMicrotask(() => this.emit('uciok'));
    } else if (msg === 'isready') {
      queueMicrotask(() => this.emit('readyok'));
    } else if (msg.startsWith('go depth')) {
      this.searchCount++;
      const current = this.searchCount;
      if (current === 1) {
        // First search hangs until timeout sends 'stop', then emits a delayed bestmove
        // We emit a partial info line so the timed-out search has something
        queueMicrotask(() =>
          this.emit('info depth 4 multipv 1 score cp 20 pv e2e4 e7e5')
        );
      } else if (current === 2) {
        // Second search responds normally with a different move & score
        queueMicrotask(() => {
          this.emit('info depth 6 multipv 1 score cp -150 pv g1f3 b8c6');
          this.emit('bestmove g1f3');
        });
      }
    } else if (msg === 'stop' && this.searchCount === 1) {
      // Simulate a late bestmove arriving shortly after 'stop'
      setTimeout(() => this.emit('bestmove e2e4'), 30);
    }
  }

  terminate() {}

  emit(line: string) {
    this.onmessage?.({ data: line } as MessageEvent);
  }
}

describe('StockfishAnalyzer race condition', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    clearCloudEvalCache();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('ignores a late bestmove from a timed-out search and waits before starting the next search', async () => {
    const analyzer = new StockfishAnalyzer();
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const secondFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

    // Initialize first so search 1's 25s timeout is actually registered before advancing timers
    await analyzer.init();

    const p1 = analyzer.evaluatePosition(startFen, 10, 2);
    await vi.advanceTimersByTimeAsync(0);
    // Advance past the 25s search timeout so 'stop' is sent
    await vi.advanceTimersByTimeAsync(25000);
    const res1 = await p1;
    expect(res1.bestMoveUci).toBe('e2e4');

    // Start second search immediately while the late 'bestmove' from search 1 hasn't fired yet
    const p2 = analyzer.evaluatePosition(secondFen, 10, 2);
    // Advance past the 30ms late bestmove from search 1 + microtasks for search 2
    await vi.advanceTimersByTimeAsync(50);
    const res2 = await p2;

    // Second search must NOT have resolved early with search 1's 'e2e4'
    expect(res2.bestMoveUci).toBe('g1f3');
    expect(res2.scoreCpWhite).toBe(150); // Black to move: -(-150) = +150
    analyzer.dispose();
  });

  it('streams forward Pass 1 results and only upgrades non-book positions in Pass 2', async () => {
    class StreamWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      multiPvCommands: string[] = [];
      postMessage(msg: string) {
        if (msg === 'uci') queueMicrotask(() => this.emit('uciok'));
        else if (msg === 'isready') queueMicrotask(() => this.emit('readyok'));
        else if (msg.startsWith('setoption name MultiPV')) this.multiPvCommands.push(msg);
        else if (msg.startsWith('go depth')) {
          queueMicrotask(() => {
            this.emit('info depth 10 multipv 1 score cp 25 pv e2e4 e7e5');
            this.emit('bestmove e2e4');
          });
        }
      }
      terminate() {}
      emit(line: string) {
        this.onmessage?.({ data: line } as MessageEvent);
      }
    }

    vi.useRealTimers();
    vi.stubGlobal('Worker', StreamWorker);

    const analyzer = new StockfishAnalyzer();
    const game = parsePgnToGame('1. e4 e5 2. Nf3 *', 'pgn'); // 4 FENs
    const seenPasses: Array<'preview' | 'refining'> = [];
    const seenPreviewLengths: number[] = [];

    const results = await analyzer.analyzeGame(
      game,
      16,
      () => {},
      {
        bookMask: [true, true, false, false],
        onPositionUpdate: (evals, meta) => {
          seenPasses.push(meta.pass);
          if (meta.pass === 'preview') {
            seenPreviewLengths.push(evals.filter(Boolean).length);
          }
        },
      }
    );

    expect(results).toHaveLength(4);
    expect(seenPreviewLengths).toEqual([1, 2, 3, 4]); // strictly forward streaming
    expect(seenPasses).toContain('preview');
    expect(seenPasses).toContain('refining');
    analyzer.dispose();
  });

  it('skips Pass 2 on forced 1-legal-move positions and already-decided (>= 97%) non-mate positions', async () => {
    class ForcedDecidedWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      searchedFens: string[] = [];
      private currentFen = '';

      postMessage(msg: string) {
        if (msg === 'uci') queueMicrotask(() => this.emit('uciok'));
        else if (msg === 'isready') queueMicrotask(() => this.emit('readyok'));
        else if (msg.startsWith('position fen ')) {
          this.currentFen = msg.slice('position fen '.length).trim();
        } else if (msg.startsWith('go depth')) {
          this.searchedFens.push(this.currentFen);
          const fen = this.currentFen;
          queueMicrotask(() => {
            // Side to move evaluates as winning completely (+1500cp -> >= 99% White winChance when White to move)
            this.emit('info depth 10 multipv 1 score cp 1500 pv h7h8q');
            this.emit(`bestmove ${fen.includes(' w ') ? 'a1a2' : 'h8g8'}`);
          });
        }
      }
      terminate() {}
      emit(line: string) {
        this.onmessage?.({ data: line } as MessageEvent);
      }
    }

    vi.useRealTimers();
    const workerRef: ForcedDecidedWorker[] = [];
    vi.stubGlobal(
      'Worker',
      class extends ForcedDecidedWorker {
        constructor() {
          super();
          workerRef.push(this);
        }
      }
    );

    const analyzer = new StockfishAnalyzer();
    // Forced 1-move check escape (h8 -> g8 is the only legal move) and decided >= 99% cp position
    const pgn = `[SetUp "1"]\n[FEN "7k/R7/6K1/8/8/8/8/8 b - - 0 1"]\n\n1... Kg8 *`;
    const game = parsePgnToGame(pgn, 'pgn');
    const passes: string[] = [];

    await analyzer.analyzeGame(game, 16, () => {}, {
      onPositionUpdate: (_evals, meta) => passes.push(meta.pass),
    });

    // Only Pass 1 preview ran (Pass 2 skipped forced 1-move + decided positions)
    expect(passes).not.toContain('refining');
    analyzer.dispose();
  });

  it('fans out full-game analysis across a parallel worker pool and terminates all workers on dispose', async () => {
    const terminated: number[] = [];
    let nextWorkerId = 0;

    class PoolWorker {
      id = ++nextWorkerId;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      searchCount = 0;

      postMessage(msg: string) {
        if (msg === 'uci') queueMicrotask(() => this.emit('uciok'));
        else if (msg === 'isready') queueMicrotask(() => this.emit('readyok'));
        else if (msg.startsWith('go depth')) {
          this.searchCount++;
          setTimeout(() => {
            this.emit('info depth 10 multipv 1 score cp 20 pv e2e4 e7e5');
            this.emit('bestmove e2e4');
          }, 5);
        }
      }

      terminate() {
        terminated.push(this.id);
      }

      emit(line: string) {
        this.onmessage?.({ data: line } as MessageEvent);
      }
    }

    vi.useRealTimers();
    const workers: PoolWorker[] = [];
    vi.stubGlobal(
      'Worker',
      class extends PoolWorker {
        constructor() {
          super();
          workers.push(this);
        }
      }
    );

    const analyzer = new StockfishAnalyzer({ poolSize: 3 });
    const game = parsePgnToGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *', 'pgn'); // 7 FENs
    const results = await analyzer.analyzeGame(game, 12, () => {});

    expect(results).toHaveLength(7);
    expect(workers).toHaveLength(3);
    expect(workers.every((w) => w.searchCount > 0)).toBe(true);

    analyzer.dispose();
    expect(terminated).toHaveLength(3);
  });

  it('serializes concurrent evaluatePosition calls without clobbering and marks timedOut when deadline hits', async () => {
    class ConcurrentTimeoutWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      activeGo = 0;

      postMessage(msg: string) {
        if (msg === 'uci') queueMicrotask(() => this.emit('uciok'));
        else if (msg === 'isready') queueMicrotask(() => this.emit('readyok'));
        else if (msg.startsWith('go depth')) {
          this.activeGo++;
          const call = this.activeGo;
          if (call === 1) {
            // Hang first call so it times out
            return;
          }
          setTimeout(() => {
            this.emit('info depth 12 multipv 1 score cp 75 pv d2d4 d7d5');
            this.emit('bestmove d2d4');
          }, 15);
        } else if (msg === 'stop' && this.activeGo > 0) {
          setTimeout(() => this.emit('bestmove e2e4'), 5);
        }
      }

      terminate() {}
      emit(line: string) {
        this.onmessage?.({ data: line } as MessageEvent);
      }
    }

    vi.useRealTimers();
    vi.stubGlobal('Worker', ConcurrentTimeoutWorker);

    const analyzer = new StockfishAnalyzer({ poolSize: 1 });
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const [r1, r2] = await Promise.all([
      analyzer.evaluatePosition(startFen, 16, 1, 25),
      analyzer.evaluatePosition(startFen, 16, 1, 500),
    ]);

    expect(r1.timedOut).toBe(true);
    expect(r2.timedOut).toBeUndefined();
    expect(r2.bestMoveUci).toBe('d2d4');
    expect(r2.scoreCpWhite).toBe(75);
    analyzer.dispose();
  });

  it('rescues timed-out Pass 1 positions during Pass 2 refinement', async () => {
    class RescueWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      private fen = '';

      postMessage(msg: string) {
        if (msg === 'uci') queueMicrotask(() => this.emit('uciok'));
        else if (msg === 'isready') queueMicrotask(() => this.emit('readyok'));
        else if (msg.startsWith('position fen ')) {
          this.fen = msg.slice('position fen '.length).trim();
        } else if (msg.startsWith('go depth 10')) {
          // Hang Pass 1 on move 1 (white's 2nd position before e5) -> 0 lines & timedOut
          if (this.fen.includes('4P3')) return;
          queueMicrotask(() => {
            this.emit('info depth 10 multipv 1 score cp 20 pv e2e4 e7e5');
            this.emit('bestmove e2e4');
          });
        } else if (msg.startsWith('go depth 16')) {
          queueMicrotask(() => {
            this.emit('info depth 16 multipv 1 score cp -35 pv e7e5 g1f3');
            this.emit('bestmove e7e5');
          });
        } else if (msg === 'stop') {
          setTimeout(() => this.emit('bestmove e7e5'), 5);
        }
      }
      terminate() {}
      emit(line: string) {
        this.onmessage?.({ data: line } as MessageEvent);
      }
    }

    vi.useRealTimers();
    vi.stubGlobal('Worker', RescueWorker);

    const analyzer = new StockfishAnalyzer({ poolSize: 1 });
    const game = parsePgnToGame('1. e4 e5 *', 'pgn');
    const results = await analyzer.analyzeGame(game, 16, () => {});

    // Index 1 (after 1. e4) timed out in Pass 1 with 0 lines and was rescued at depth 16 in Pass 2
    expect(results[1].lines.length).toBeGreaterThan(0);
    expect(results[1].lines[0].depth).toBe(16);
    expect(results[1].timedOut).toBeUndefined();
    analyzer.dispose();
  });

  it('does not deadlock the mutex when cancel() is called mid-search, and does not stall when idle', async () => {
    class CancelSafeWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      sent: string[] = [];
      searching = false;

      postMessage(msg: string) {
        this.sent.push(msg);
        if (msg === 'uci') queueMicrotask(() => this.emit('uciok'));
        else if (msg === 'isready') queueMicrotask(() => this.emit('readyok'));
        else if (msg.startsWith('go depth')) {
          this.searching = true;
          // Hang search 1 until stop arrives; complete search 2 normally
          if (this.sent.filter((m) => m.startsWith('go depth')).length >= 2) {
            queueMicrotask(() => {
              this.searching = false;
              this.emit('info depth 12 multipv 1 score cp 45 pv e2e4 e7e5');
              this.emit('bestmove e2e4');
            });
          }
        } else if (msg === 'stop' && this.searching) {
          this.searching = false;
          setTimeout(() => this.emit('bestmove e2e4'), 5);
        }
      }

      terminate() {}
      emit(line: string) {
        this.onmessage?.({ data: line } as MessageEvent);
      }
    }

    vi.useRealTimers();
    const workers: CancelSafeWorker[] = [];
    vi.stubGlobal(
      'Worker',
      class extends CancelSafeWorker {
        constructor() {
          super();
          workers.push(this);
        }
      }
    );

    const analyzer = new StockfishAnalyzer({ poolSize: 1 });
    await analyzer.init();

    // Idle cancel must NOT send 'stop'
    analyzer.cancel();
    expect(workers[0].sent).not.toContain('stop');

    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const pCancelled = analyzer.evaluatePosition(startFen, 16, 1, 25000);
    await new Promise((r) => setTimeout(r, 10));
    analyzer.cancel();
    await expect(pCancelled).rejects.toThrow('Analysis cancelled');

    // Subsequent search on the same analyzer must NOT deadlock and must succeed immediately
    const res = await analyzer.evaluatePosition(startFen, 12, 1, 500);
    expect(res.bestMoveUci).toBe('e2e4');
    expect(res.scoreCpWhite).toBe(45);
    analyzer.dispose();
  });

  it('skips Stockfish search for positions answered by Lichess Cloud Eval', async () => {
    clearCloudEvalCache();
    vi.useRealTimers();

    const searchCommands: string[] = [];
    class CloudTestWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      postMessage(msg: string) {
        if (msg === 'uci') queueMicrotask(() => this.emit('uciok'));
        else if (msg === 'isready') queueMicrotask(() => this.emit('readyok'));
        else if (msg.startsWith('go depth')) {
          searchCommands.push(msg);
          queueMicrotask(() => {
            this.emit('info depth 10 multipv 1 score cp 15 pv e7e5 g1f3');
            this.emit('bestmove e7e5');
          });
        }
      }
      terminate() {}
      emit(line: string) {
        this.onmessage?.({ data: line } as MessageEvent);
      }
    }

    vi.stubGlobal('Worker', CloudTestWorker);
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const isAfterE4 = url.includes('4P3');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          fen: '',
          knodes: 10000,
          depth: 40,
          pvs: isAfterE4
            ? [
                { moves: 'e7e5 g1f3', cp: 24 },
                { moves: 'c7c5 g1f3', cp: 28 },
              ]
            : [
                { moves: 'e2e4 e7e5', cp: 24 },
                { moves: 'd2d4 d7d5', cp: 20 },
              ],
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const game = parsePgnToGame('1. e4 *');
    const analyzer = new StockfishAnalyzer({ poolSize: 1 });
    const evals = await analyzer.analyzeGame(game, 16, () => {});

    expect(evals).toHaveLength(2);
    expect(evals[0].lines[0].depth).toBe(40);
    expect(evals[0].bestMoveUci).toBe('e2e4');
    // Both positions resolved via cloud eval -> Stockfish did 0 searches
    expect(searchCommands).toHaveLength(0);
    analyzer.dispose();
  });

  it('selects multi-threaded Stockfish when crossOriginIsolated and SharedArrayBuffer are available', () => {
    const singleConfig = getStockfishWorkerConfig();
    expect(singleConfig.scriptPath).toContain('stockfish-19-lite-single.js');
    expect(singleConfig.threads).toBe(1);

    vi.stubGlobal('crossOriginIsolated', true);
    if (typeof SharedArrayBuffer === 'undefined') {
      vi.stubGlobal('SharedArrayBuffer', ArrayBuffer);
    }

    const mtConfig = getStockfishWorkerConfig();
    expect(mtConfig.scriptPath).toContain('stockfish-19-lite.js');
    expect(mtConfig.threads).toBeGreaterThanOrEqual(2);
  });
});
