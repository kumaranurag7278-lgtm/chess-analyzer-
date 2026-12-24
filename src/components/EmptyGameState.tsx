import { Suspense, lazy, useState } from 'react';
import type { AnalyzedGameBundle, ConnectedAccount, LoadedGame } from '../types/chess';
import { SAMPLE_GAMES } from '../data/sampleGames';
import previewBundleRaw from '../data/landingPreviewBundle.json';
import { parsePgnToGame, verifyPublicPlayer } from '../lib/importers';
import { resolvePgnOrUrlToGame } from './importGameInput';
import { CLASS_META, classTextColor, formatEval, winChanceForSide } from '../lib/evalMath';
import { MiniBoard } from './MiniBoard';
import { MoveBadge } from './MoveBadge';
import { EvalGraph } from './EvalGraph';
import { ErrorBoundary } from './ErrorBoundary';
import { QueenFallbackSvg } from './QueenFallbackSvg';

const QueenViewer = lazy(() => import('./QueenViewer'));

const PREVIEW_BUNDLE = previewBundleRaw as unknown as AnalyzedGameBundle;
const DEFAULT_PREVIEW_PLY = 16;

interface EmptyGameStateProps {
  account: ConnectedAccount | null;
  defaultPlatform: 'chesscom' | 'lichess';
  defaultUsername: string;
  onConnectAccount: (acct: ConnectedAccount) => void;
  onSignOutAccount: () => void;
  onOpenMyGames: () => void;
  onStartPlayerReview: (acct: ConnectedAccount) => void;
  onLoadGame: (game: LoadedGame) => void;
}

export function EmptyGameState({
  account,
  defaultPlatform,
  defaultUsername,
  onConnectAccount,
  onSignOutAccount,
  onOpenMyGames,
  onStartPlayerReview,
  onLoadGame,
}: EmptyGameStateProps) {
  const [platform, setPlatform] = useState<'chesscom' | 'lichess'>(
    account?.platform ?? defaultPlatform
  );
  const [username, setUsername] = useState(account?.username ?? defaultUsername);
  const [pgnInput, setPgnInput] = useState('');
  const [loadingPgn, setLoadingPgn] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewPly, setPreviewPly] = useState<number>(DEFAULT_PREVIEW_PLY);

  const handlePgnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pgnInput.trim();
    if (!trimmed) {
      setError('Paste PGN moves or a Lichess game URL first, or click "Try a sample game".');
      return;
    }
    setError(null);
    setLoadingPgn(true);
    try {
      const parsed = await resolvePgnOrUrlToGame(trimmed);
      onLoadGame(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse PGN or fetch game URL.');
    } finally {
      setLoadingPgn(false);
    }
  };

  const handleTrySample = () => {
    setError(null);
    const parsed = parsePgnToGame(SAMPLE_GAMES[0].pgn, 'sample');
    onLoadGame(parsed);
  };

  const handleConnectSubmit = async () => {
    const clean = username.trim();
    if (!clean) {
      setError('Enter your Chess.com or Lichess username.');
      return;
    }
    setError(null);
    setConnecting(true);
    try {
      const { displayName } = await verifyPublicPlayer(platform, clean);
      onConnectAccount({
        platform,
        username: clean,
        displayName,
        connectedAt: Date.now(),
        rememberForever: true,
      });
      onOpenMyGames();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify username.');
    } finally {
      setConnecting(false);
    }
  };

  const totalPreviewPlies = PREVIEW_BUNDLE.analyzedMoves.length;
  const clampedPly = Math.max(1, Math.min(totalPreviewPlies, previewPly));
  const previewMove = PREVIEW_BUNDLE.analyzedMoves[clampedPly - 1] ?? PREVIEW_BUNDLE.analyzedMoves[0];
  const whiteWinPct = winChanceForSide(previewMove.whiteWinAfter, 'w');
  const verdictMeta = CLASS_META[previewMove.classification];
  const evalStr = formatEval(
    previewMove.cpWhiteAfter,
    previewMove.mateWhiteAfter,
    previewMove.whiteWinAfter
  );

  return (
    <div className="landing-scroll scroller">
      <main className="landing-main">
        <section className="hero">
          <div>
            <h1>See the moments that decide games</h1>
            <p className="lede">
              Paste a game and get a move-by-move review from Stockfish, running in your browser.
            </p>

            <form className="import" onSubmit={(e) => void handlePgnSubmit(e)}>
              <label htmlFor="pgn">Paste a PGN or Lichess game URL</label>
              <textarea
                id="pgn"
                placeholder="1. e4 e5 2. Nf3 Nc6 … or https://lichess.org/…"
                value={pgnInput}
                onChange={(e) => {
                  setPgnInput(e.target.value);
                  if (error) setError(null);
                }}
              />
              <div className="row">
                <button className="btn btn-primary" type="submit" disabled={loadingPgn}>
                  {loadingPgn ? 'Loading…' : 'Review this game'}
                </button>
                <button className="btn" type="button" onClick={handleTrySample}>
                  Try a sample game
                </button>
              </div>

              <div className="account">
                <span className="lbl">Or load your games</span>
                <span className="seg" role="group" aria-label="Platform">
                  <button
                    type="button"
                    aria-pressed={platform === 'chesscom'}
                    onClick={() => setPlatform('chesscom')}
                  >
                    Chess.com
                  </button>
                  <button
                    type="button"
                    aria-pressed={platform === 'lichess'}
                    onClick={() => setPlatform('lichess')}
                  >
                    Lichess
                  </button>
                </span>
                <input
                  id="user"
                  placeholder="Username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (error) setError(null);
                  }}
                />
                <button
                  className="btn"
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleConnectSubmit()}
                >
                  {connecting ? 'Loading…' : 'Load games'}
                </button>
              </div>

              {account && (
                <div className="account-connected-row">
                  <span>
                    Saved handle: <strong>{account.displayName}</strong> (
                    {account.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})
                  </span>
                  <div className="account-connected-links">
                    <button type="button" className="nav-btn" onClick={onOpenMyGames}>
                      Recent games
                    </button>
                    <button
                      type="button"
                      className="nav-btn"
                      onClick={() => onStartPlayerReview(account)}
                    >
                      Player Review
                    </button>
                    <button type="button" className="nav-btn" onClick={onSignOutAccount}>
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <div className="error-banner" role="alert" style={{ marginTop: 12 }}>
                  {error}
                </div>
              )}
            </form>
          </div>

          <div className="hero-queen">
            <ErrorBoundary
              fallback={
                <div className="queen-promo-wrap">
                  <div className="queen-headline">Every queen started as a pawn.</div>
                  <div
                    className="queen-stage"
                    role="img"
                    aria-label="Chess pawn"
                  >
                    <QueenFallbackSvg className="queen-fallback-svg" />
                  </div>
                </div>
              }
            >
              <Suspense
                fallback={
                  <div className="queen-promo-wrap">
                    <div className="queen-headline">Every queen started as a pawn.</div>
                    <div
                      className="queen-stage"
                      role="img"
                      aria-label="Loading interactive 3D chess pawn"
                    >
                      <QueenFallbackSvg className="queen-fallback-svg" />
                    </div>
                  </div>
                }
              >
                <QueenViewer />
              </Suspense>
            </ErrorBoundary>
          </div>
        </section>

        <section className="see-review" aria-labelledby="see-review-heading">
          <div className="see-review-intro">
            <h2 id="see-review-heading">See a review</h2>
            <p>
              Step through every move with Stockfish 19 evaluations, best-move arrows, and plain
              explanations for the moments that flipped the game.
            </p>
            <p className="see-review-hint">Click any dot on the graph to jump to that move.</p>
          </div>

          <aside className="preview" aria-label="Example of a game review">
            <div className="pv-top">
              <span>
                <b>White</b> {PREVIEW_BUNDLE.report.white.accuracy.toFixed(1)}% accuracy
              </span>
              <span>
                <b>Black</b> {PREVIEW_BUNDLE.report.black.accuracy.toFixed(1)}%
              </span>
            </div>

            <div className="pv-main">
              <div className="evalbar" aria-hidden="true">
                <span style={{ height: `${Math.max(4, Math.min(96, whiteWinPct))}%` }} />
              </div>
              <MiniBoard
                fen={previewMove.fenAfter}
                orientation="w"
                lastMove={[previewMove.from, previewMove.to]}
                bestMoveUci={
                  previewMove.bestMoveUci !== previewMove.uci ? previewMove.bestMoveUci : null
                }
                classification={previewMove.classification}
                size="100%"
              />
            </div>

            <div className="pv-graph">
              <EvalGraph
                analyzedMoves={PREVIEW_BUNDLE.analyzedMoves}
                currentPly={clampedPly}
                startWinWhite={PREVIEW_BUNDLE.startEval.winChanceWhite}
                onSelectPly={(ply) => setPreviewPly(Math.max(1, ply))}
              />
            </div>

            <div className="verdict">
              <MoveBadge classification={previewMove.classification} size={26} />
              <div className="verdict-copy">
                <strong style={{ color: classTextColor(previewMove.classification) }}>
                  {previewMove.san} — {verdictMeta.label.toLowerCase()}
                </strong>
                <small>
                  {previewMove.betterExplanation || previewMove.explanation}
                </small>
              </div>
              <code>{evalStr}</code>
            </div>
          </aside>
        </section>

        <section className="points">
          <div>
            <h2>Every move graded</h2>
            <p>From brilliant to blunder, with the better move drawn on the board.</p>
          </div>
          <div>
            <h2>See where the game turned</h2>
            <p>A win-probability graph marks the moments that decided it.</p>
          </div>
          <div>
            <h2>Spot your habits</h2>
            <p>Player Review scans your recent games for the openings and mistakes that cost you most.</p>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        Stockfish 19 runs in your browser.{' '}
        <a
          href="https://raw.githubusercontent.com/kumaranurag7278-lgtm/chess-analyzer-/main/extension/kairo.user.js"
          target="_blank"
          rel="noopener noreferrer"
        >
          Add the one-click browser button
        </a>
      </footer>
    </div>
  );
}
