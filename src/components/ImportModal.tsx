import { useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import type { ConnectedAccount, LoadedGame, RemoteGameSummary, Side } from '../types/chess';
import {
  fetchChessComGames,
  fetchLichessGameByUrl,
  fetchLichessGames,
  parsePgnToGame,
} from '../lib/importers';
import { SAMPLE_GAMES } from '../data/sampleGames';

interface ImportModalProps {
  open: boolean;
  account?: ConnectedAccount | null;
  autoFetchAccount?: boolean;
  onClose: () => void;
  onLoadGame: (game: LoadedGame, orientation?: Side) => void;
}

type ImportTab = 'pgn' | 'chesscom' | 'lichess' | 'samples';

export function ImportModal({
  open,
  account,
  autoFetchAccount,
  onClose,
  onLoadGame,
}: ImportModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [tab, setTab] = useState<ImportTab>('pgn');
  const [pgnText, setPgnText] = useState('');
  const [chessComUser, setChessComUser] = useState('');
  const [lichessUser, setLichessUser] = useState('');
  const [searchedUser, setSearchedUser] = useState('');
  const [remoteGames, setRemoteGames] = useState<RemoteGameSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError(null);
      if (account) {
        if (account.platform === 'chesscom') setChessComUser(account.username);
        else setLichessUser(account.username);
        if (autoFetchAccount) {
          setTab(account.platform);
          setSearchedUser(account.username.trim().toLowerCase());
          setRemoteGames([]);
          setLoading(true);
          const fetcher =
            account.platform === 'chesscom' ? fetchChessComGames : fetchLichessGames;
          fetcher(account.username, 15)
            .then((list) => setRemoteGames(list))
            .catch((err) =>
              setError(err instanceof Error ? err.message : 'Could not fetch games.')
            )
            .finally(() => setLoading(false));
        }
      }
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, account, autoFetchAccount]);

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

  const handleLoadPgn = async () => {
    setError(null);
    const trimmed = pgnText.trim();
    if (!trimmed) {
      setError('Paste a PGN or a Lichess game URL first.');
      return;
    }
    setLoading(true);
    try {
      let finalPgn = trimmed;
      let source: LoadedGame['meta']['source'] = 'pgn';
      if (/lichess\.org\/[a-zA-Z0-9]{8}/.test(trimmed)) {
        const fetched = await fetchLichessGameByUrl(trimmed);
        if (fetched) {
          finalPgn = fetched;
          source = 'lichess';
        }
      }
      const game = parsePgnToGame(finalPgn, source);
      onLoadGame(game);
      setPgnText('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load PGN.');
    } finally {
      setLoading(false);
    }
  };

  const handleFetchChessCom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRemoteGames([]);
    setLoading(true);
    try {
      const list = await fetchChessComGames(chessComUser, 15);
      setSearchedUser(chessComUser.trim().toLowerCase());
      setRemoteGames(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch Chess.com games.');
    } finally {
      setLoading(false);
    }
  };

  const handleFetchLichess = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRemoteGames([]);
    setLoading(true);
    try {
      const list = await fetchLichessGames(lichessUser, 15);
      setSearchedUser(lichessUser.trim().toLowerCase());
      setRemoteGames(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch Lichess games.');
    } finally {
      setLoading(false);
    }
  };

  const handlePickRemote = (g: RemoteGameSummary) => {
    setError(null);
    try {
      const loaded = parsePgnToGame(g.pgn, g.source, {
        white: g.white,
        black: g.black,
        whiteElo: g.whiteElo,
        blackElo: g.blackElo,
        result: g.result,
        date: g.date,
        timeControl: g.timeControl,
        url: g.url,
      });
      const playedBlack =
        Boolean(searchedUser) && g.black.trim().toLowerCase() === searchedUser;
      onLoadGame(loaded, playedBlack ? 'b' : 'w');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse that game.');
    }
  };

  const handlePickSample = (pgn: string) => {
    const loaded = parsePgnToGame(pgn, 'sample');
    onLoadGame(loaded);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="import-modal-title"
      onClose={() => onClose()}
    >
      <div className="modal-header">
        <h1 id="import-modal-title">Import a Game to Analyze</h1>
        <form method="dialog">
          <button type="submit" className="ctrl-btn" aria-label="Close dialog">
            <X size={18} />
          </button>
        </form>
      </div>

      <div className="modal-body scroller">
        <div className="modal-tabs" role="tablist">
          {(
            [
              ['pgn', 'Paste PGN / URL'],
              ['chesscom', 'Chess.com'],
              ['lichess', 'Lichess'],
              ['samples', 'Samples'],
            ] as Array<[ImportTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`modal-tab ${tab === id ? 'active' : ''}`}
              onClick={() => {
                setTab(id);
                setError(null);
                setRemoteGames([]);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {error && <div className="error-banner">{error}</div>}

        {tab === 'pgn' && (
          <>
            <div className="field">
              <label htmlFor="pgn-input">PGN notation or Lichess game link</label>
              <textarea
                id="pgn-input"
                className="textarea"
                autoFocus
                placeholder={`Paste PGN here...\n\nExample:\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6\n\nOr paste a link like https://lichess.org/AbCdEfGh`}
                value={pgnText}
                onChange={(e) => setPgnText(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleLoadPgn}
              disabled={loading}
            >
              {loading ? <Loader2 size={15} className="spin" /> : null}
              Load &amp; Prepare Analysis
            </button>
          </>
        )}

        {tab === 'chesscom' && (
          <>
            <form onSubmit={handleFetchChessCom} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="input"
                autoFocus
                placeholder="Enter Chess.com username (e.g. Hikaru)"
                value={chessComUser}
                onChange={(e) => setChessComUser(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                Fetch
              </button>
            </form>
            <span className="hint-text">Uses Chess.com’s free public API—no login required.</span>
            {renderRemoteList(remoteGames, searchedUser, handlePickRemote)}
          </>
        )}

        {tab === 'lichess' && (
          <>
            <form onSubmit={handleFetchLichess} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="input"
                autoFocus
                placeholder="Enter Lichess username (e.g. DrNykterstein)"
                value={lichessUser}
                onChange={(e) => setLichessUser(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                Fetch
              </button>
            </form>
            <span className="hint-text">Uses Lichess’s free public API—no login required.</span>
            {renderRemoteList(remoteGames, searchedUser, handlePickRemote)}
          </>
        )}

        {tab === 'samples' && (
          <div className="remote-list">
            {SAMPLE_GAMES.map((s) => (
              <button
                key={s.id}
                type="button"
                className="remote-item"
                onClick={() => handlePickSample(s.pgn)}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{s.title}</div>
                  <div className="hint-text">{s.subtitle}</div>
                </div>
                <span className="btn btn-sm">Load</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}

function getOutcomeForUser(
  g: RemoteGameSummary,
  searchedUser: string
): { kind: 'win' | 'loss' | 'draw'; symbol: string; title: string; userSide: Side | null } {
  const user = searchedUser.trim().toLowerCase();
  const isWhite = Boolean(user) && g.white.trim().toLowerCase() === user;
  const isBlack = Boolean(user) && g.black.trim().toLowerCase() === user;
  const userSide: Side | null = isWhite ? 'w' : isBlack ? 'b' : null;

  if (g.result === '½-½' || g.result === '1/2-1/2') {
    return { kind: 'draw', symbol: '=', title: 'Draw', userSide };
  }
  if (g.result === '1-0') {
    if (isBlack) return { kind: 'loss', symbol: '−', title: 'Loss', userSide };
    return { kind: 'win', symbol: '+', title: isWhite ? 'Win' : 'White won', userSide };
  }
  if (g.result === '0-1') {
    if (isWhite) return { kind: 'loss', symbol: '−', title: 'Loss', userSide };
    return { kind: 'win', symbol: '+', title: isBlack ? 'Win' : 'Black won', userSide };
  }
  return { kind: 'draw', symbol: '=', title: 'Finished', userSide };
}

function renderRemoteList(
  games: RemoteGameSummary[],
  searchedUser: string,
  onPick: (g: RemoteGameSummary) => void
) {
  if (games.length === 0) return null;
  return (
    <div className="remote-list scroller">
      {games.map((g) => {
        const outcome = getOutcomeForUser(g, searchedUser);
        return (
          <button key={g.id} type="button" className="remote-item" onClick={() => onPick(g)}>
            <div className="remote-left">
              <span
                className={`result-box ${outcome.kind}`}
                title={outcome.title}
                aria-label={outcome.title}
              >
                {outcome.symbol}
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                  <span className="remote-side-dot w" title="White" />
                  {g.white} {g.whiteElo ? `(${g.whiteElo})` : ''}{' '}
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>vs</span>{' '}
                  <span className="remote-side-dot b" title="Black" />
                  {g.black} {g.blackElo ? `(${g.blackElo})` : ''}
                </div>
                <div className="hint-text">
                  {outcome.title} ({g.result}) · {g.timeControl ?? 'game'} · {g.date}
                  {g.opening ? ` · ${g.opening}` : ''}
                </div>
              </div>
            </div>
            <span className="btn btn-sm">Analyze</span>
          </button>
        );
      })}
    </div>
  );
}
