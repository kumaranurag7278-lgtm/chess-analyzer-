import { useEffect, useMemo, useRef } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  EyeOff,
  FlipVertical2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Route,
  Share2,
} from 'lucide-react';
import type { AnalyzedMove, BoardTheme, Side } from '../types/chess';
import { CLASS_META, formatEval } from '../lib/evalMath';
import { MoveBadge } from './MoveBadge';

import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';

interface ChessBoardViewProps {
  fen: string;
  lastMove?: [string, string] | null;
  orientation: Side;
  theme: BoardTheme;
  showEvalBar: boolean;
  showArrows: boolean;
  whiteWinPercent: number;
  evalCp: number | null;
  evalMate: number | null;
  arrows: AnalyzedMove['arrows'];
  badgeSquare?: string | null;
  badgeMove?: AnalyzedMove | null;
  whiteName: string;
  whiteElo?: string;
  whiteAcc?: number;
  blackName: string;
  blackElo?: string;
  blackAcc?: number;
  interactiveMode: boolean;
  onUserMove?: (from: string, to: string, promotion?: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  isPlaying: boolean;
  focusMode: boolean;
  isFullscreen: boolean;
  onFirst: () => void;
  onPrev: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onLast: () => void;
  onFlip: () => void;
  onToggleArrows: () => void;
  onToggleFocus?: () => void;
  onToggleFullscreen?: () => void;
  onCopyShareLink?: () => void;
  onCopyPgn?: () => void;
}

const FILES = 'abcdefgh';

function getSquarePercent(sq: string, orientation: Side): { left: string; top: string } {
  const f = FILES.indexOf(sq[0]);
  const r = parseInt(sq[1], 10) - 1;
  const col = orientation === 'w' ? f : 7 - f;
  const row = orientation === 'w' ? 7 - r : r;
  const left = Math.min(96.5, Math.max(3.5, (col + 0.9) * 12.5));
  const top = Math.min(96.5, Math.max(3.5, (row + 0.12) * 12.5));
  return {
    left: `${left}%`,
    top: `${top}%`,
  };
}

function getSquareBox(sq: string, orientation: Side): { left: string; top: string } {
  const f = FILES.indexOf(sq[0]);
  const r = parseInt(sq[1], 10) - 1;
  const col = orientation === 'w' ? f : 7 - f;
  const row = orientation === 'w' ? 7 - r : r;
  return {
    left: `${col * 12.5}%`,
    top: `${row * 12.5}%`,
  };
}

function computeDests(fen: string): Map<Key, Key[]> {
  const chess = new Chess(fen);
  const dests = new Map<Key, Key[]>();
  const moves = chess.moves({ verbose: true });
  for (const m of moves) {
    const arr = dests.get(m.from as Key) ?? [];
    arr.push(m.to as Key);
    dests.set(m.from as Key, arr);
  }
  return dests;
}

function initialOf(name: string): string {
  const ch = name.trim().charAt(0).toUpperCase();
  return ch || '?';
}

export function ChessBoardView({
  fen,
  lastMove,
  orientation,
  theme,
  showEvalBar,
  showArrows,
  whiteWinPercent,
  evalCp,
  evalMate,
  arrows,
  badgeSquare,
  badgeMove,
  whiteName,
  whiteElo,
  whiteAcc,
  blackName,
  blackElo,
  blackAcc,
  interactiveMode,
  onUserMove,
  canGoBack,
  canGoForward,
  isPlaying,
  focusMode,
  isFullscreen,
  onFirst,
  onPrev,
  onTogglePlay,
  onNext,
  onLast,
  onFlip,
  onToggleArrows,
  onToggleFocus,
  onToggleFullscreen,
  onCopyShareLink,
}: ChessBoardViewProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const cgRef = useRef<Api | null>(null);
  const fenRef = useRef(fen);
  const onUserMoveRef = useRef(onUserMove);
  useEffect(() => {
    fenRef.current = fen;
  }, [fen]);
  useEffect(() => {
    onUserMoveRef.current = onUserMove;
  }, [onUserMove]);

  const turnColor = useMemo<'white' | 'black'>(() => {
    return fen.split(' ')[1] === 'b' ? 'black' : 'white';
  }, [fen]);

  const inCheck = useMemo(() => {
    try {
      return new Chess(fen).inCheck();
    } catch {
      return false;
    }
  }, [fen]);

  const shapes: DrawShape[] = useMemo(() => {
    if (!showArrows) return [];
    return arrows.map((a) => ({
      orig: a.orig as Key,
      dest: a.dest as Key,
      brush: a.brush,
    }));
  }, [arrows, showArrows]);

  useEffect(() => {
    if (!hostRef.current) return;
    cgRef.current = Chessground(hostRef.current, {
      fen,
      orientation: orientation === 'w' ? 'white' : 'black',
      coordinates: true,
      animation: { enabled: true, duration: 160 },
      movable: {
        free: false,
        showDests: true,
        color: interactiveMode ? turnColor : undefined,
        dests: interactiveMode ? computeDests(fen) : new Map(),
        events: {
          after: (orig, dest) => {
            let isPromo = false;
            try {
              const c = new Chess(fenRef.current);
              const piece = c.get(orig as Square);
              isPromo =
                piece?.type === 'p' &&
                ((piece.color === 'w' && dest[1] === '8') || (piece.color === 'b' && dest[1] === '1'));
            } catch {
              isPromo = false;
            }
            onUserMoveRef.current?.(orig, dest, isPromo ? 'q' : undefined);
          },
        },
      },
      drawable: {
        enabled: true,
        autoShapes: shapes,
        brushes: {
          green: { key: 'g', color: '#81b64c', opacity: 0.92, lineWidth: 10 },
          red: { key: 'r', color: '#dc2626', opacity: 0.9, lineWidth: 10 },
          deepRed: { key: 'dr', color: '#991b1b', opacity: 0.95, lineWidth: 11 },
          lightRed: { key: 'lr', color: '#f87171', opacity: 0.88, lineWidth: 10 },
          yellow: { key: 'y', color: '#f7c631', opacity: 0.9, lineWidth: 10 },
          blue: { key: 'b', color: '#26c2a3', opacity: 0.9, lineWidth: 10 },
        },
      },
      highlight: {
        lastMove: true,
        check: true,
      },
      lastMove: lastMove ? [lastMove[0] as Key, lastMove[1] as Key] : undefined,
      check: inCheck,
    });

    // Keep Chessground crisp whenever viewport, Focus Mode, or Fullscreen resizes the board
    const observer = new ResizeObserver(() => {
      cgRef.current?.redrawAll();
    });
    if (frameRef.current) {
      observer.observe(frameRef.current);
    }

    return () => {
      observer.disconnect();
      cgRef.current?.destroy();
      cgRef.current = null;
    };
    // Initialize once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const cg = cgRef.current;
    if (!cg) return;
    cg.set({
      fen,
      orientation: orientation === 'w' ? 'white' : 'black',
      turnColor,
      lastMove: lastMove ? [lastMove[0] as Key, lastMove[1] as Key] : undefined,
      check: inCheck,
      movable: {
        free: false,
        showDests: true,
        color: interactiveMode ? turnColor : undefined,
        dests: interactiveMode ? computeDests(fen) : new Map(),
      },
      drawable: {
        autoShapes: shapes,
      },
    });
  }, [fen, orientation, turnColor, lastMove, inCheck, interactiveMode, shapes]);

  // Also redraw after layout toggle transitions
  useEffect(() => {
    const id = requestAnimationFrame(() => cgRef.current?.redrawAll());
    return () => cancelAnimationFrame(id);
  }, [focusMode, isFullscreen, showEvalBar]);

  const topPlayer =
    orientation === 'w'
      ? { name: blackName, elo: blackElo, acc: blackAcc, side: 'black' as const }
      : { name: whiteName, elo: whiteElo, acc: whiteAcc, side: 'white' as const };
  const bottomPlayer =
    orientation === 'w'
      ? { name: whiteName, elo: whiteElo, acc: whiteAcc, side: 'white' as const }
      : { name: blackName, elo: blackElo, acc: blackAcc, side: 'black' as const };

  const evalText = formatEval(evalCp, evalMate, whiteWinPercent);
  const clampedWhite = Math.max(4, Math.min(96, whiteWinPercent));
  const whiteWinning = whiteWinPercent >= 50;
  const badgePos = badgeSquare ? getSquarePercent(badgeSquare, orientation) : null;
  const badgeBox = badgeSquare ? getSquareBox(badgeSquare, orientation) : null;
  const badgeMeta = badgeMove ? CLASS_META[badgeMove.classification] : null;
  const isAnimatedBadge =
    badgeMove?.classification === 'brilliant' ||
    badgeMove?.classification === 'great' ||
    badgeMove?.classification === 'best';

  return (
    <div className="board-column">
      <div className={`board-stack ${showEvalBar ? '' : 'no-eval'}`}>
        {/* Top Player Strip */}
        <div className="player-strip">
          <div className="player-info">
            <span className={`player-avatar ${topPlayer.side}`} aria-hidden="true">
              {initialOf(topPlayer.name)}
            </span>
            <span className="player-name">{topPlayer.name}</span>
            {topPlayer.elo && <span className="player-elo">({topPlayer.elo})</span>}
          </div>
          {topPlayer.acc !== undefined && (
            <span className="player-acc" title="Overall accuracy">
              Accuracy {topPlayer.acc.toFixed(1)}%
            </span>
          )}
        </div>

        {/* Eval Bar + Chessground Board */}
        <div className="board-row">
          {showEvalBar && (
            <div
              className={`eval-bar ${orientation === 'b' ? 'flipped' : ''}`}
              aria-label={`Position evaluation ${evalText}`}
              title={`Eval: ${evalText} (White win chance: ${whiteWinPercent.toFixed(0)}%)`}
            >
              <div className="eval-fill-white" style={{ height: `${clampedWhite}%` }} />
              <span className={`eval-label ${whiteWinning ? 'bottom' : 'top'}`}>{evalText}</span>
            </div>
          )}

          <div
            ref={frameRef}
            className={`board-frame theme-${theme}${
              badgeMove ? ` verdict-${badgeMove.classification}` : ''
            }`}
          >
            <div ref={hostRef} className="cg-host" />
            {badgeBox && badgeMeta && badgeMove && (
              <div
                className="square-tint"
                style={{
                  left: badgeBox.left,
                  top: badgeBox.top,
                  backgroundColor: badgeMeta.bg,
                }}
                aria-hidden="true"
              />
            )}
            {badgePos && badgeMeta && badgeMove && (
              <div
                key={`${badgeMove.ply}-${badgeMove.classification}`}
                className={`square-badge${isAnimatedBadge ? ' badge-pop' : ''}`}
                style={{
                  left: badgePos.left,
                  top: badgePos.top,
                }}
              >
                <MoveBadge
                  classification={badgeMove.classification}
                  size={26}
                  title={`${badgeMove.san} — ${badgeMeta.label}`}
                />
              </div>
            )}
          </div>
        </div>

        {/* Bottom Player Strip */}
        <div className="player-strip">
          <div className="player-info">
            <span className={`player-avatar ${bottomPlayer.side}`} aria-hidden="true">
              {initialOf(bottomPlayer.name)}
            </span>
            <span className="player-name">{bottomPlayer.name}</span>
            {bottomPlayer.elo && <span className="player-elo">({bottomPlayer.elo})</span>}
          </div>
          {bottomPlayer.acc !== undefined && (
            <span className="player-acc" title="Overall accuracy">
              Accuracy {bottomPlayer.acc.toFixed(1)}%
            </span>
          )}
        </div>

        {/* Slim Playback & View Controls */}
        <div className="controls-bar" role="toolbar" aria-label="Board controls">
          <div className="controls-group">
            <button
              type="button"
              className="ctrl-btn"
              onClick={onFirst}
              disabled={!canGoBack}
              title="Start (Home)"
              aria-label="Go to starting position"
            >
              <ChevronsLeft size={18} />
            </button>
            <button
              type="button"
              className="ctrl-btn"
              onClick={onPrev}
              disabled={!canGoBack}
              title="Previous move (Left Arrow)"
              aria-label="Previous move"
            >
              <ChevronLeft size={19} />
            </button>
            <button
              type="button"
              className={`ctrl-btn ${isPlaying ? 'active' : ''}`}
              onClick={onTogglePlay}
              title={isPlaying ? 'Pause (Space)' : 'Play through game (Space)'}
              aria-label={isPlaying ? 'Pause playback' : 'Play through game'}
            >
              {isPlaying ? <Pause size={17} /> : <Play size={17} />}
            </button>
            <button
              type="button"
              className="ctrl-btn"
              onClick={onNext}
              disabled={!canGoForward}
              title="Next move (Right Arrow)"
              aria-label="Next move"
            >
              <ChevronRight size={19} />
            </button>
            <button
              type="button"
              className="ctrl-btn"
              onClick={onLast}
              disabled={!canGoForward}
              title="End (End)"
              aria-label="Go to final position"
            >
              <ChevronsRight size={18} />
            </button>
          </div>

          <div className="controls-group">
            <button
              type="button"
              className={`ctrl-btn ${showArrows ? 'active' : ''}`}
              onClick={onToggleArrows}
              title="Toggle coaching arrows"
              aria-label="Toggle coaching arrows"
            >
              <Route size={16} />
            </button>
            <button
              type="button"
              className="ctrl-btn"
              onClick={onFlip}
              title="Flip board (F)"
              aria-label="Flip board orientation"
            >
              <FlipVertical2 size={16} />
            </button>
            {onToggleFocus && (
              <button
                type="button"
                className={`ctrl-btn ${focusMode ? 'active' : ''}`}
                onClick={onToggleFocus}
                title={focusMode ? 'Exit Focus Mode (Z)' : 'Focus Mode — hide sidebar (Z)'}
                aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
              >
                {focusMode ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            )}
            {onToggleFullscreen && (
              <button
                type="button"
                className={`ctrl-btn ${isFullscreen ? 'active' : ''}`}
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              >
                {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            )}
            {onCopyShareLink && (
              <button
                type="button"
                className="ctrl-btn"
                onClick={onCopyShareLink}
                title="Copy shareable link"
                aria-label="Copy shareable link"
              >
                <Share2 size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
