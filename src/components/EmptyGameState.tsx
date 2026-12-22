import { useState } from 'react';
import { FolderOpen, Loader2, LogIn, TrendingUp, UserCheck } from 'lucide-react';
import { parsePgnToGame, verifyPublicPlayer } from '../lib/importers';
import type { ConnectedAccount, LoadedGame } from '../types/chess';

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
  const [platform, setPlatform] = useState<'chesscom' | 'lichess'>(defaultPlatform);
  const [username, setUsername] = useState(defaultUsername);
  const [rememberForever, setRememberForever] = useState(true);
  const [pgnInput, setPgnInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [pgnError, setPgnError] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = username.trim();
    if (!clean) {
      setLoginError('Enter your Chess.com or Lichess username.');
      return;
    }
    setLoginError(null);
    setConnecting(true);
    try {
      const { displayName } = await verifyPublicPlayer(platform, clean);
      onConnectAccount({
        platform,
        username: clean,
        displayName,
        connectedAt: Date.now(),
        rememberForever,
      });
      onOpenMyGames();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Could not verify username.');
    } finally {
      setConnecting(false);
    }
  };

  const handlePgnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pgnInput.trim();
    if (!trimmed) {
      onOpenMyGames();
      return;
    }
    try {
      const parsed = parsePgnToGame(trimmed, 'pgn');
      setPgnError(null);
      onLoadGame(parsed);
    } catch (err) {
      setPgnError(err instanceof Error ? err.message : 'Could not parse PGN.');
    }
  };

  return (
    <main className="empty-workspace">
      <div className="empty-split-grid">
        {/* Left: Compact Illustration & Product Summary on Slate */}
        <section className="empty-hero-panel" aria-label="Game review overview">
          <div className="empty-hero-art-wrap">
            <img
              src={`${import.meta.env.BASE_URL}hero-chess.jpg`}
              alt="Chess pieces on a board"
              className="empty-hero-art"
            />
          </div>

          <div className="empty-hero-footer">
            <div>
              <h1 className="empty-hero-title">Chess game review &amp; tactical coach</h1>
              <p className="empty-hero-copy">
                Move-by-move Stockfish analysis, Win% graphs, and multi-game habit tracking right in your browser.
              </p>
            </div>
          </div>
        </section>

        {/* Right: Account Login + PGN Import */}
        <section className="empty-login-panel" aria-label="Sign in and load game">
          {account ? (
            <div className="empty-auth-block">
              <div className="empty-auth-header">
                <UserCheck size={18} />
                <div>
                  <div className="empty-panel-title">
                    Connected as {account.displayName}
                  </div>
                  <div className="hint-text">
                    {account.platform === 'chesscom' ? 'Chess.com' : 'Lichess'} · Public handle (no password)
                  </div>
                </div>
              </div>

              <div className="empty-auth-actions">
                <button type="button" className="btn btn-primary" onClick={onOpenMyGames}>
                  <FolderOpen size={15} />
                  Load my recent games
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onStartPlayerReview(account)}
                >
                  <TrendingUp size={15} />
                  Player Review
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onSignOutAccount}>
                  Switch account
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleLoginSubmit} className="empty-auth-block">
              <div>
                <h2 className="empty-panel-title">Connect your public chess handle</h2>
                <p className="empty-panel-copy">
                  Pull public games from Chess.com or Lichess with no password or login required.
                </p>
              </div>

              <div className="career-platform-toggle" role="group" aria-label="Platform">
                <button
                  type="button"
                  className={`modal-tab ${platform === 'chesscom' ? 'active' : ''}`}
                  onClick={() => setPlatform('chesscom')}
                >
                  Chess.com
                </button>
                <button
                  type="button"
                  className={`modal-tab ${platform === 'lichess' ? 'active' : ''}`}
                  onClick={() => setPlatform('lichess')}
                >
                  Lichess
                </button>
              </div>

              <input
                type="text"
                className="input"
                placeholder={`Enter ${platform === 'chesscom' ? 'Chess.com' : 'Lichess'} username`}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (loginError) setLoginError(null);
                }}
              />

              {loginError && <div className="error-banner">{loginError}</div>}

              <label className="empty-remember-row">
                <input
                  type="checkbox"
                  checked={rememberForever}
                  onChange={(e) => setRememberForever(e.target.checked)}
                />
                <span>Remember handle in this browser</span>
              </label>

              <button type="submit" className="btn btn-primary" disabled={connecting}>
                {connecting ? <Loader2 size={15} className="spin" /> : <LogIn size={15} />}
                {connecting ? 'Verifying handle…' : 'Connect & load games'}
              </button>
            </form>
          )}

          <div className="empty-divider">
            <span>or paste a PGN</span>
          </div>

          <form onSubmit={handlePgnSubmit} className="empty-import-form">
            <textarea
              className="textarea empty-import-input"
              rows={3}
              placeholder="Paste PGN moves here..."
              value={pgnInput}
              onChange={(e) => {
                setPgnInput(e.target.value);
                if (pgnError) setPgnError(null);
              }}
            />
            {pgnError && <div className="error-banner">{pgnError}</div>}
            <div className="empty-import-actions">
              <button type="submit" className="btn">
                <FolderOpen size={14} />
                {pgnInput.trim() ? 'Load PGN' : 'Import from Chess.com / Lichess'}
              </button>
              <a
                href="https://raw.githubusercontent.com/kumaranurag7278-lgtm/chess-analyzer-/main/extension/kairo.user.js"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost"
                title="Install the 1-click Review in Kairo button for Chess.com and Lichess (requires Tampermonkey or Violentmonkey)"
              >
                Install 1-Click Browser Button
              </a>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
