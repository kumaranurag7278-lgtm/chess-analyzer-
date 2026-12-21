export type ChessSoundKind = 'move' | 'capture' | 'check' | 'castle' | 'game_over';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function triggerTone(
  ctx: AudioContext,
  freq: number,
  endFreq: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'triangle',
  delay = 0
): void {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.01);
}

export function playChessSound(kind: ChessSoundKind): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (kind === 'move') {
      triggerTone(ctx, 210, 95, 0.065, 0.14, 'triangle');
    } else if (kind === 'capture') {
      triggerTone(ctx, 320, 110, 0.08, 0.18, 'sawtooth');
      triggerTone(ctx, 160, 70, 0.06, 0.12, 'triangle', 0.015);
    } else if (kind === 'castle') {
      triggerTone(ctx, 210, 95, 0.06, 0.13, 'triangle', 0);
      triggerTone(ctx, 240, 110, 0.06, 0.13, 'triangle', 0.075);
    } else if (kind === 'check') {
      triggerTone(ctx, 520, 420, 0.09, 0.13, 'sine', 0);
      triggerTone(ctx, 680, 560, 0.1, 0.11, 'sine', 0.045);
    } else if (kind === 'game_over') {
      triggerTone(ctx, 440, 440, 0.14, 0.12, 'sine', 0);
      triggerTone(ctx, 554, 554, 0.22, 0.12, 'sine', 0.09);
    }
  } catch {
    // Ignore audio errors when blocked by autoplay policy
  }
}

export function soundKindForSan(san: string, isGameOver = false): ChessSoundKind {
  if (isGameOver || san.includes('#')) return 'game_over';
  if (san.includes('+')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('x')) return 'capture';
  return 'move';
}
