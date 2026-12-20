import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AnalyzedGameBundle, AnalyzedMove, CareerGameSummary, CareerReport } from '../types/chess';
import { CLASS_META, formatEval } from '../lib/evalMath';
import { ChessBoardView } from './ChessBoardView';

export interface ReelClip {
  id: string;
  gameId: string;
  bundle: AnalyzedGameBundle;
  gameIndex: number;
  opponent: string;
  opponentElo?: string;
  outcome: 'win' | 'loss' | 'draw';
  opening: string;
  userSide: 'w' | 'b';
  move: AnalyzedMove;
  beatPunishText: string;
  beatFixText: string;
}

type Beat = 0 | 1 | 2; // 0 = Your Mistake, 1 = Punishment, 2 = The Fix

interface WalkthroughReelProps {
  report: CareerReport;
  boardTheme: 'green' | 'wood' | 'slate';
  showEvalBar: boolean;
  onExit: () => void;
  onOpenFullGame: (bundle: AnalyzedGameBundle, ply: number, userSide: 'w' | 'b') => void;
  onRetryClip: (bundle: AnalyzedGameBundle, ply: number, userSide: 'w' | 'b') => void;
}

/**
 * Extract ONLY the biggest mistakes & blunders across all scanned games,
 * ordered by game number (or biggest impact) for a punchy guided video walkthrough.
 */
export function buildMistakeReelClips(games: CareerGameSummary[], maxClips = 12): ReelClip[] {
  const candidates: ReelClip[] = [];

  games.forEach((g, idx) => {
    const userBigMistakes = g.bundle.analyzedMoves
      .filter(
        (m) =>
          m.side === g.userSide &&
          (m.classification === 'blunder' || m.classification === 'mistake')
      )
      .sort((a, b) => b.winLoss - a.winLoss)
      .slice(0, 2); // Top 2 biggest mistakes per game — keeps the reel tight & high-impact!

    for (const m of userBigMistakes) {
      const oppName = g.userSide === 'w' ? 'Black' : 'White';
      const punishMoves = m.refutationLineSan.slice(0, 2).join(' then ');
      const beatPunishText = punishMoves
        ? `Watch how ${oppName} punishes it with ${punishMoves}.`
        : `${oppName} immediately takes over the game.`;
      const beatFixText = m.betterExplanation
        ? `Instead, play ${m.betterExplanation}`
        : m.bestMoveSan
        ? `Instead, ${m.bestMoveSan} keeps you safe and in control.`
        : `Taking a moment to check threats saves this position.`;

      candidates.push({
        id: `${g.gameId}-${m.ply}`,
        gameId: g.gameId,
        bundle: g.bundle,
        gameIndex: idx + 1,
        opponent: g.opponent,
        opponentElo: g.opponentElo,
        outcome: g.outcome,
        opening: g.opening,
        userSide: g.userSide,
        move: m,
        beatPunishText,
        beatFixText,
      });
    }
  });

  // Sort by biggest game impact first, capped at maxClips so the reel watches smoothly in ~2 mins
  return candidates
    .sort((a, b) => b.move.winLoss - a.move.winLoss)
    .slice(0, maxClips)
    .sort((a, b) => a.gameIndex - b.gameIndex || a.move.ply - b.move.ply);
}

const BEAT_DURATION_MS: Record<Beat, number> = {
  0: 3600,
  1: 3000,
  2: 3800,
};

export function WalkthroughReel({
  report,
  boardTheme,
  showEvalBar,
  onExit,
  onOpenFullGame,
  onRetryClip,
}: WalkthroughReelProps) {
  const clips = useMemo(() => buildMistakeReelClips(report.games, 12), [report.games]);
  const [clipIdx, setClipIdx] = useState(0);
  const [beat, setBeat] = useState<Beat>(0);
  const [playing, setPlaying] = useState(true);
  const [finished, setFinished] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [beatProgress, setBeatProgress] = useState(0);
  const rafRef = useRef<number | null>(null);
  const beatStartRef = useRef<number>(Date.now());

  const clip = clips[clipIdx] ?? null;

  const stopSpeech = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore speech errors
    }
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!voiceOn) return;
      try {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.02;
        utter.pitch = 1.0;
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore speech errors
      }
    },
    [voiceOn]
  );

  useEffect(() => {
    return () => stopSpeech();
  }, [stopSpeech]);

  // Speak narration whenever clip/beat changes
  useEffect(() => {
    if (!clip || finished || !voiceOn) return;
    if (beat === 0) {
      speak(
        `Game ${clip.gameIndex} against ${clip.opponent}, move ${clip.move.moveNumber}. You played ${clip.move.san}, which is a ${clip.move.classification}. ${clip.move.explanation}`
      );
    } else if (beat === 1) {
      speak(clip.beatPunishText);
    } else {
      speak(clip.beatFixText);
    }
  }, [clip, beat, finished, voiceOn, speak]);

  const advance = useCallback(() => {
    if (clips.length === 0) return;
    if (beat < 2) {
      setBeat((b) => (b + 1) as Beat);
    } else if (clipIdx + 1 < clips.length) {
      setClipIdx((i) => i + 1);
      setBeat(0);
    } else {
      setPlaying(false);
      setFinished(true);
      stopSpeech();
    }
  }, [beat, clipIdx, clips.length, stopSpeech]);

  // Smooth video-style progress bar + auto-advance timer
  useEffect(() => {
    if (!playing || finished || !clip) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    const duration = BEAT_DURATION_MS[beat];
    beatStartRef.current = Date.now();
    setBeatProgress(0);

    const tick = () => {
      const elapsed = Date.now() - beatStartRef.current;
      const pct = Math.min(100, (elapsed / duration) * 100);
      setBeatProgress(pct);
      if (elapsed >= duration) {
        advance();
      } else {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, finished, clip, beat, advance]);

  const jumpToClip = (idx: number, targetBeat: Beat = 0) => {
    stopSpeech();
    setFinished(false);
    setClipIdx(Math.max(0, Math.min(clips.length - 1, idx)));
    setBeat(targetBeat);
    setBeatProgress(0);
  };

  // Compute live board position, arrows & highlights for current video beat
  const stage = useMemo(() => {
    if (!clip) return null;
    const m = clip.move;

    if (beat === 0) {
      return {
        fen: m.fenAfter,
        lastMove: [m.from, m.to] as [string, string],
        arrows: m.refutationLineUci[0]
          ? [
              {
                orig: m.refutationLineUci[0].slice(0, 2),
                dest: m.refutationLineUci[0].slice(2, 4),
                brush: m.classification === 'blunder' ? ('deepRed' as const) : ('lightRed' as const),
              },
            ]
          : [],
        badgeSquare: m.to,
        badgeMove: m,
        whiteWin: m.whiteWinAfter,
        cp: m.cpWhiteAfter,
        mate: m.mateWhiteAfter,
      };
    }

    if (beat === 1) {
      // Animate up to 2 plies of opponent's punishment right on the board!
      const sim = new Chess(m.fenAfter);
      let lastM: [string, string] = [m.from, m.to];
      const punishMoves = m.refutationLineUci.slice(0, 2);
      for (const u of punishMoves) {
        try {
          const r = sim.move({
            from: u.slice(0, 2) as Square,
            to: u.slice(2, 4) as Square,
            promotion: (u[4] as PieceSymbol) || undefined,
          });
          if (!r) break;
          lastM = [r.from, r.to];
        } catch {
          break;
        }
      }
      return {
        fen: sim.fen(),
        lastMove: lastM,
        arrows: [
          {
            orig: lastM[0],
            dest: lastM[1],
            brush: m.classification === 'blunder' ? ('deepRed' as const) : ('lightRed' as const),
          },
        ],
        badgeSquare: null,
        badgeMove: m,
        whiteWin: m.whiteWinAfter,
        cp: m.cpWhiteAfter,
        mate: m.mateWhiteAfter,
      };
    }

    // Beat 2: Rewind to before the mistake and SHOW the green Best Move!
    const sim = new Chess(m.fenBefore);
    let lastM: [string, string] | null = null;
    if (m.bestMoveUci) {
      try {
        const r = sim.move({
          from: m.bestMoveUci.slice(0, 2) as Square,
          to: m.bestMoveUci.slice(2, 4) as Square,
          promotion: (m.bestMoveUci[4] as PieceSymbol) || undefined,
        });
        if (r) lastM = [r.from, r.to];
      } catch {
        // ignore
      }
    }
    const fakeBestBadge: AnalyzedMove = { ...m, classification: 'best' };
    const prevMove = m.ply >= 2 ? clip.bundle.analyzedMoves[m.ply - 2] : null;
    const beforeCp = prevMove ? prevMove.cpWhiteAfter : clip.bundle.startEval.scoreCpWhite;
    const beforeMate = prevMove ? prevMove.mateWhiteAfter : clip.bundle.startEval.scoreMateWhite;
    return {
      fen: sim.fen(),
      lastMove: lastM,
      arrows: lastM ? [{ orig: lastM[0], dest: lastM[1], brush: 'green' as const }] : [],
      badgeSquare: lastM ? lastM[1] : null,
      badgeMove: fakeBestBadge,
      whiteWin: m.side === 'w' ? m.winBefore : 100 - m.winBefore,
      cp: beforeCp,
      mate: beforeMate,
    };
  }, [clip, beat]);

  if (clips.length === 0 || !clip || !stage) {
    return (
      <div className="career-shell scroller">
        <div className="career-empty" style={{ maxWidth: 560, margin: '40px auto' }}>
          <h2>No Big Mistakes Found!</h2>
          <p>Your scanned games were super clean—no major blunders or mistakes to walk through.</p>
          <button type="button" className="btn btn-primary" onClick={onExit}>
            <ArrowLeft size={14} />
            Back to Summary
          </button>
        </div>
      </div>
    );
  }

  const m = clip.move;
  const meta = CLASS_META[m.classification];
  const verdictColor = m.classification === 'blunder' ? '#b91c1c' : '#f87171';

  return (
    <div className="reel-shell">
      {/* Left: BIG Full-Size Board */}
      <section className="board-stage">
        <ChessBoardView
          fen={stage.fen}
          lastMove={stage.lastMove}
          orientation={clip.userSide}
          theme={boardTheme}
          showEvalBar={showEvalBar}
          showArrows={true}
          whiteWinPercent={stage.whiteWin}
          evalCp={stage.cp}
          evalMate={stage.mate}
          arrows={stage.arrows}
          badgeSquare={stage.badgeSquare}
          badgeMove={stage.badgeMove}
          whiteName={clip.bundle.game.meta.white}
          whiteElo={clip.bundle.game.meta.whiteElo}
          blackName={clip.bundle.game.meta.black}
          blackElo={clip.bundle.game.meta.blackElo}
          interactiveMode={false}
          canGoBack={clipIdx > 0 || beat > 0}
          canGoForward={clipIdx + 1 < clips.length || beat < 2}
          isPlaying={playing && !finished}
          focusMode={false}
          isFullscreen={false}
          onFirst={() => jumpToClip(0, 0)}
          onPrev={() => {
            if (beat > 0) jumpToClip(clipIdx, (beat - 1) as Beat);
            else if (clipIdx > 0) jumpToClip(clipIdx - 1, 2);
          }}
          onTogglePlay={() => {
            if (finished) {
              jumpToClip(0, 0);
              setPlaying(true);
            } else {
              setPlaying((p) => !p);
            }
          }}
          onNext={() => advance()}
          onLast={() => jumpToClip(clips.length - 1, 2)}
          onFlip={() => {}}
          onToggleArrows={() => {}}
          onToggleFocus={() => {}}
          onToggleFullscreen={() => {}}
          onCopyPgn={() => {}}
        />
      </section>

      {/* Right: Guided Coach Video Panel */}
      <aside className="side-panel reel-panel">
        <div className="reel-topbar">
          <button type="button" className="btn btn-sm" onClick={() => { stopSpeech(); onExit(); }}>
            <ArrowLeft size={14} />
            Report
          </button>
          <span className="reel-counter">
            Mistake <strong>{clipIdx + 1}</strong> / {clips.length}
          </span>
          <button
            type="button"
            className={`btn btn-sm ${voiceOn ? 'btn-active' : ''}`}
            onClick={() => {
              if (voiceOn) stopSpeech();
              setVoiceOn((v) => !v);
            }}
            title={voiceOn ? 'Mute coach voice' : 'Turn on coach voice narration'}
          >
            {voiceOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            {voiceOn ? 'Voice On' : 'Voice'}
          </button>
        </div>

        {/* Video-style chapter progress timeline */}
        <div className="reel-timeline" role="tablist" aria-label="Mistake chapters">
          {clips.map((c, idx) => {
            const isPast = idx < clipIdx || finished;
            const isCurrent = idx === clipIdx && !finished;
            const dotColor = c.move.classification === 'blunder' ? '#b91c1c' : '#f87171';
            return (
              <button
                key={c.id}
                type="button"
                className={`reel-dot ${isCurrent ? 'current' : ''} ${isPast ? 'past' : ''}`}
                style={{
                  backgroundColor: isCurrent || isPast ? dotColor : '#403d39',
                }}
                onClick={() => jumpToClip(idx, 0)}
                title={`Game ${c.gameIndex} vs ${c.opponent}: ${c.move.moveNumber}. ${c.move.san} (${c.move.classification})`}
                aria-label={`Jump to mistake ${idx + 1}`}
              />
            );
          })}
        </div>

        <div className="panel-body scroller">
          {finished ? (
            <div className="empty-coach" style={{ paddingTop: 20 }}>
              <div
                className="coach-avatar"
                style={{ background: '#81b64c', width: 58, height: 58, fontSize: '1.4rem' }}
              >
                ★
              </div>
              <h3>Walkthrough Complete!</h3>
              <p style={{ maxWidth: 320, fontSize: '0.88rem', margin: 0 }}>
                You just walked through your <strong>{clips.length} biggest mistakes</strong> across{' '}
                {report.totalGames} games. Focus on your #1 recurring leak:
              </p>
              {report.topFixes[0] && (
                <div className="better-box" style={{ textAlign: 'left', width: '100%' }}>
                  <strong style={{ color: '#9ed367' }}>{report.topFixes[0].title}</strong>
                  <div style={{ marginTop: 4 }}>{report.topFixes[0].action}</div>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    jumpToClip(0, 0);
                    setPlaying(true);
                  }}
                >
                  <RotateCcw size={14} />
                  Watch Again
                </button>
                <button type="button" className="btn" onClick={onExit}>
                  See Full Summary
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Current Game Badge */}
              <div className="reel-game-chip">
                <span className={`result-box ${clip.outcome}`} style={{ width: 22, height: 22, fontSize: '0.8rem' }}>
                  {clip.outcome === 'win' ? '+' : clip.outcome === 'loss' ? '−' : '='}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>
                    Game {clip.gameIndex} vs {clip.opponent}{' '}
                    {clip.opponentElo ? <span className="hint-text">({clip.opponentElo})</span> : null}
                  </div>
                  <div className="hint-text">
                    {clip.opening} · Move {m.moveNumber} ({clip.userSide === 'w' ? 'White' : 'Black'})
                  </div>
                </div>
              </div>

              {/* 3-Beat Video Step Selector */}
              <div className="beat-tabs">
                <button
                  type="button"
                  className={`beat-tab ${beat === 0 ? 'active red' : ''}`}
                  onClick={() => jumpToClip(clipIdx, 0)}
                >
                  1. Mistake
                </button>
                <button
                  type="button"
                  className={`beat-tab ${beat === 1 ? 'active red' : ''}`}
                  onClick={() => jumpToClip(clipIdx, 1)}
                >
                  2. Punishment
                </button>
                <button
                  type="button"
                  className={`beat-tab ${beat === 2 ? 'active green' : ''}`}
                  onClick={() => jumpToClip(clipIdx, 2)}
                >
                  3. The Fix
                </button>
              </div>

              {/* Smooth animated progress bar for current beat */}
              <div className="progress-track" style={{ height: 5 }}>
                <div
                  className="progress-fill"
                  style={{
                    width: `${playing ? beatProgress : 100}%`,
                    background: beat === 2 ? '#81b64c' : verdictColor,
                    transition: 'none',
                  }}
                />
              </div>

              {/* Coach Narration Speech Bubble */}
              <div className="coach-bubble-layout">
                <div
                  className="coach-avatar"
                  style={{ backgroundColor: beat === 2 ? '#81b64c' : meta.color }}
                >
                  {beat === 2 ? '★' : meta.symbol}
                </div>
                <div className="coach-speech">
                  <div className="coach-verdict-row">
                    <span className="coach-verdict-title" style={{ color: '#262421' }}>
                      {beat === 0 && (
                        <>
                          <span style={{ color: meta.color, fontFamily: 'var(--font-mono)' }}>
                            {m.san}
                          </span>{' '}
                          is a {m.classification}
                        </>
                      )}
                      {beat === 1 && 'How it gets punished'}
                      {beat === 2 && (
                        <>
                          Better was{' '}
                          <span style={{ color: '#81b64c', fontFamily: 'var(--font-mono)' }}>
                            {m.bestMoveSan ?? 'safer play'}
                          </span>
                        </>
                      )}
                    </span>
                    <span className="eval-pill light">
                      {formatEval(m.cpWhiteAfter, m.mateWhiteAfter, m.whiteWinAfter)}
                    </span>
                  </div>
                  <p className="coach-speech-copy">
                    {beat === 0 && m.explanation}
                    {beat === 1 && clip.beatPunishText}
                    {beat === 2 && clip.beatFixText}
                  </p>
                </div>
              </div>

              {/* Big Video Playback Controls */}
              <div className="reel-controls">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={clipIdx === 0 && beat === 0}
                  onClick={() => {
                    if (beat > 0) jumpToClip(clipIdx, (beat - 1) as Beat);
                    else if (clipIdx > 0) jumpToClip(clipIdx - 1, 0);
                  }}
                >
                  <ChevronLeft size={15} />
                  Prev
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? <Pause size={15} /> : <Play size={15} />}
                  {playing ? 'Pause Walkthrough' : 'Resume Walkthrough'}
                </button>

                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    if (clipIdx + 1 < clips.length) jumpToClip(clipIdx + 1, 0);
                    else {
                      setPlaying(false);
                      setFinished(true);
                    }
                  }}
                >
                  Next
                  <ChevronRight size={15} />
                </button>
              </div>

              {/* Direct Actions */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    stopSpeech();
                    setPlaying(false);
                    onRetryClip(clip.bundle, m.ply, clip.userSide);
                  }}
                >
                  <Target size={13} />
                  Try It Yourself
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    stopSpeech();
                    setPlaying(false);
                    onOpenFullGame(clip.bundle, m.ply, clip.userSide);
                  }}
                >
                  <ExternalLink size={13} />
                  Open Full Game
                </button>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
