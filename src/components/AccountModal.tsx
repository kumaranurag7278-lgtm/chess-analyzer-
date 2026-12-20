import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, ShieldCheck, UserCheck, X } from 'lucide-react';
import type { ConnectedAccount } from '../types/chess';

interface AccountModalProps {
  open: boolean;
  account: ConnectedAccount | null;
  onClose: () => void;
  onConnect: (account: ConnectedAccount) => void;
  onSignOut: () => void;
  onOpenMyGames: (account: ConnectedAccount) => void;
  onStartMyReview: (account: ConnectedAccount) => void;
}

async function verifyChessComUser(username: string): Promise<ConnectedAccount> {
  const clean = username.trim().toLowerCase();
  const res = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}`);
  if (res.status === 404) {
    throw new Error(`No Chess.com player found with username "${username}".`);
  }
  if (!res.ok) {
    throw new Error(`Could not reach Chess.com right now (${res.status}).`);
  }
  const data = (await res.json()) as {
    username?: string;
    name?: string;
    avatar?: string;
  };

  let rating: number | undefined;
  try {
    const statsRes = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}/stats`);
    if (statsRes.ok) {
      const stats = (await statsRes.json()) as {
        chess_rapid?: { last?: { rating?: number } };
        chess_blitz?: { last?: { rating?: number } };
        chess_bullet?: { last?: { rating?: number } };
      };
      rating =
        stats.chess_rapid?.last?.rating ??
        stats.chess_blitz?.last?.rating ??
        stats.chess_bullet?.last?.rating;
    }
  } catch {
    // rating is optional
  }

  return {
    platform: 'chesscom',
    username: data.username || clean,
    displayName: data.username || data.name || clean,
    avatarUrl: data.avatar,
    rating,
    connectedAt: Date.now(),
    rememberForever: true,
  };
}

async function verifyLichessUser(username: string): Promise<ConnectedAccount> {
  const clean = username.trim();
  const res = await fetch(`https://lichess.org/api/user/${encodeURIComponent(clean)}`);
  if (res.status === 404) {
    throw new Error(`No Lichess player found with username "${username}".`);
  }
  if (!res.ok) {
    throw new Error(`Could not reach Lichess right now (${res.status}).`);
  }
  const data = (await res.json()) as {
    id?: string;
    username?: string;
    perfs?: {
      rapid?: { rating?: number };
      blitz?: { rating?: number };
      bullet?: { rating?: number };
    };
  };
  return {
    platform: 'lichess',
    username: data.username || data.id || clean,
    displayName: data.username || clean,
    rating:
      data.perfs?.rapid?.rating ??
      data.perfs?.blitz?.rating ??
      data.perfs?.bullet?.rating,
    connectedAt: Date.now(),
    rememberForever: true,
  };
}

export function AccountModal({
  open,
  account,
  onClose,
  onConnect,
  onSignOut,
  onOpenMyGames,
  onStartMyReview,
}: AccountModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [platform, setPlatform] = useState<'chesscom' | 'lichess'>(account?.platform ?? 'chesscom');
  const [username, setUsername] = useState(account?.username ?? '');
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError(null);
      if (account) {
        setPlatform(account.platform);
        setUsername(account.username);
      }
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, account]);

  // Light-dismiss fallback for browsers without closedby support (Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const handleClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };

    dialog.addEventListener('click', handleClick);
    return () => dialog.removeEventListener('click', handleClick);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = username.trim();
    if (!clean) {
      setError('Enter your public username.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let profile: ConnectedAccount;
      try {
        profile =
          platform === 'chesscom'
            ? await verifyChessComUser(clean)
            : await verifyLichessUser(clean);
      } catch (apiErr) {
        // If blocked by CORS/network offline, let user still save their username directly so they aren't stuck
        if (apiErr instanceof Error && /found/i.test(apiErr.message)) {
          throw apiErr;
        }
        profile = {
          platform,
          username: clean,
          displayName: clean,
          connectedAt: Date.now(),
          rememberForever: remember,
        };
      }
      profile.rememberForever = remember;
      onConnect(profile);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="account-modal-title"
      onClose={() => onClose()}
    >
      <div className="modal-header">
        <h1 id="account-modal-title">
          {account ? 'Connected Chess Account' : 'Connect Your Chess Account'}
        </h1>
        <form method="dialog">
          <button type="submit" className="ctrl-btn" aria-label="Close account modal">
            <X size={18} />
          </button>
        </form>
      </div>

      <div className="modal-body scroller">
        {account && (
          <div className="account-profile-card">
            <div className="account-avatar-wrap">
              {account.avatarUrl ? (
                <img src={account.avatarUrl} alt={account.displayName} className="account-avatar-img" />
              ) : (
                <div className="account-avatar-fallback">
                  {account.displayName.charAt(0).toUpperCase()}
                </div>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '1.02rem' }}>{account.displayName}</strong>
                <span className="verified-pill">
                  <CheckCircle2 size={11} />
                  {account.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}
                </span>
              </div>
              <div className="hint-text">
                {account.rating ? `Rating: ${account.rating} · ` : ''}
                {account.rememberForever ? 'Saved permanently on this browser' : 'Session only'}
              </div>
            </div>
          </div>
        )}

        {account && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => {
                onClose();
                onStartMyReview(account);
              }}
            >
              <UserCheck size={15} />
              Run My Player Review
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: 1 }}
              onClick={() => {
                onClose();
                onOpenMyGames(account);
              }}
            >
              Browse My Games
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                onSignOut();
                setUsername('');
              }}
            >
              <LogOut size={14} />
              Sign Out
            </button>
          </div>
        )}

        <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '2px 0' }} />

        <div className="account-safety-note">
          <ShieldCheck size={16} color="#81b64c" style={{ flexShrink: 0 }} />
          <span>
            <strong>No password needed.</strong> Chess.com doesn’t use third-party password login—we
            only save your <strong>public username</strong> so ChessLens remembers you permanently
            and loads your games in one click.
          </span>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="modal-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={platform === 'chesscom'}
              className={`modal-tab ${platform === 'chesscom' ? 'active' : ''}`}
              onClick={() => {
                setPlatform('chesscom');
                setError(null);
              }}
            >
              Chess.com
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={platform === 'lichess'}
              className={`modal-tab ${platform === 'lichess' ? 'active' : ''}`}
              onClick={() => {
                setPlatform('lichess');
                setError(null);
              }}
            >
              Lichess
            </button>
          </div>

          <div className="field">
            <label htmlFor="connect-username">
              {account ? 'Switch to another username' : `Your ${platform === 'chesscom' ? 'Chess.com' : 'Lichess'} username`}
            </label>
            <input
              id="connect-username"
              type="text"
              className="input"
              autoFocus={!account}
              placeholder={platform === 'chesscom' ? 'e.g. betibachaao' : 'e.g. DrNykterstein'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: '0.84rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            Keep me signed in on this browser (remember forever)
          </label>

          {error && <div className="error-banner">{error}</div>}

          <button type="submit" className="btn btn-primary" disabled={loading || !username.trim()}>
            {loading ? <Loader2 size={15} className="spin" /> : <UserCheck size={15} />}
            {account ? 'Update Connected Account' : 'Connect Account'}
          </button>
        </form>
      </div>
    </dialog>
  );
}
