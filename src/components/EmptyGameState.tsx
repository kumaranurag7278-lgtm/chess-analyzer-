import { useState } from 'react';
import { FolderOpen, LogIn, TrendingUp, UserCheck } from 'lucide-react';
import { parsePgnToGame } from '../lib/importers';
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
  const [error, setError] = useState<string | null>(null);

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = username.trim();
    if (!clean) {
      setError('Enter your Chess.com or Lichess username.');
      return;
    }
    setError(null);
    onConnectAccount({
      platform,
      username: clean,
      displayName: clean,
      connectedAt: Date.now(),
      rememberForever,
    });
    onOpenMyGames();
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
      setError(null);
      onLoadGame(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse PGN.');
    }
  };

  return (
    <main className="empty-workspace">
      <div className="empty-split-grid">
        {/* Left: Chess Artwork & Product Title */}
        <section className="empty-hero-panel" aria-label="Kairo">
          <div className="empty-hero-art-wrap">
            <img
              src="/hero-chess.jpg"
              alt="Chess pieces on a board"
              className="empty-hero-art"
            />
          </div>

          <div className="empty-hero-footer">
            <div>
              <h1 className="empty-hero-title">Kairo</h1>
              <p className="empty-hero-copy">
                Move-by-move game review, Win% graphs, and multi-game habit analysis.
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
                    Signed in as {account.displayName}
                  </div>
                  <div className="hint-text">
                    {account.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}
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
                <h2 className="empty-panel-title">Sign in with your chess account</h2>
                <p className="empty-panel-copy">
                  Connect Chess.com or Lichess to review your moves and track patterns across games.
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
                  if (error) setError(null);
                }}
              />

              <label className="empty-remember-row">
                <input
                  type="checkbox"
                  checked={rememberForever}
                  onChange={(e) => setRememberForever(e.target.checked)}
                />
                <span>Keep me signed in</span>
              </label>

              <button type="submit" className="btn btn-primary">
                <LogIn size={15} />
                Connect &amp; load games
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
                if (error) setError(null);
              }}
            />
            {error && <div className="error-banner">{error}</div>}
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
