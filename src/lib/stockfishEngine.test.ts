import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StockfishAnalyzer } from './stockfishEngine';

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
});
