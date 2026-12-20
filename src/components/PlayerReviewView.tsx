import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Flag,
  Layers,
  Loader2,
  Play,
  Search,
  ShieldAlert,
  Sparkles,
  Square as StopIcon,
  Target,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  AnalyzedGameBundle,
  CareerGameSummary,
  CareerProofCard,
  CareerReport,
  CareerScanMode,
} from '../types/chess';
import { CLASS_META } from '../lib/evalMath';
import { MiniBoard } from './MiniBoard';

type ReviewTab = 'overview' | 'proofs' | 'openings' | 'games';

interface PlayerReviewViewProps {
  report: CareerReport | null;
  isScanning: boolean;
  scanStatus: string;
  scanGameIndex: number;
  scanGameTotal: number;
  scanGameFraction: number;
  scanError: string | null;
  defaultUsername: string;
  defaultPlatform: 'chesscom' | 'lichess';
  hasGeminiKey: boolean;
  aiSummaryLoading: boolean;
  aiSummaryError: string | null;
  onStartScan: (params: {
    platform: 'chesscom' | 'lichess';
    username: string;
    count: 5 | 10 | 15;
    mode: CareerScanMode;
  }) => void;
  onTrySamplePack: (mode: CareerScanMode) => void;
  onStopScan: () => void;
  onBackToBoard: () => void;
  onOpenGameAtPly: (bundle: AnalyzedGameBundle, ply: number, userSide: 'w' | 'b') => void;
  onRetryProof: (bundle: AnalyzedGameBundle, ply: number, userSide: 'w' | 'b') => void;
  onStartReel: () => void;
  onGenerateAiSummary: () => void;
}

export function PlayerReviewView({
  report,
  isScanning,
  scanStatus,
  scanGameIndex,
  scanGameTotal,
  scanGameFraction,
  scanError,
  defaultUsername,
  defaultPlatform,
  hasGeminiKey,
  aiSummaryLoading,
  aiSummaryError,
  onStartScan,
  onTrySamplePack,
  onStopScan,
  onBackToBoard,
  onOpenGameAtPly,
  onRetryProof,
  onStartReel,
  onGenerateAiSummary,
}: PlayerReviewViewProps) {
  const [platform, setPlatform] = useState<'chesscom' | 'lichess'>(defaultPlatform);
  const [username, setUsername] = useState(defaultUsername);
  const [count, setCount] = useState<5 | 10 | 15>(10);
  const [mode, setMode] = useState<CareerScanMode>('deep_hybrid');
  const [tab, setTab] = useState<ReviewTab>('overview');
  const [showFixSet, setShowFixSet] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (defaultUsername) {
      setPlatform(defaultPlatform);
      setUsername(defaultUsername);
    }
  }, [defaultPlatform, defaultUsername]);

  const toggleProofFix = (key: string) => {
    setShowFixSet((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const overallPct =
    scanGameTotal > 0
      ? Math.round(((Math.max(0, scanGameIndex - 1) + scanGameFraction) / scanGameTotal) * 100)
      : 0;

  const findGame = (gameId: string): CareerGameSummary | undefined =>
    report?.games.find((g) => g.gameId === gameId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || isScanning) return;
    setTab('overview');
    onStartScan({ platform, username: username.trim(), count, mode });
  };

  const renderProofCard = (p: CareerProofCard, compact = false) => {
    const gameSummary = findGame(p.gameId);
    const meta = CLASS_META[p.classification];
    const badgeColor = p.classification === 'blunder' ? '#ef4444' : meta.color;
    const cardKey = `${p.gameId}-${p.ply}`;
    const showingFix = Boolean(showFixSet[cardKey]);

    return (
      <div key={cardKey} className={`proof-card ${compact ? 'compact' : ''}`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'center' }}>
          <MiniBoard
            fen={showingFix ? p.fenBefore : p.fenAfter}
            orientation={p.userSide}
            lastMove={
              showingFix
                ? p.bestMoveUci && p.bestMoveUci.length >= 4
                  ? [p.bestMoveUci.slice(0, 2), p.bestMoveUci.slice(2, 4)]
                  : undefined
                : [p.from, p.to]
            }
            bestMoveUci={showingFix ? p.bestMoveUci : null}
            refutationUci={showingFix ? null : p.refutationFirstUci}
            classification={showingFix ? 'best' : p.classification}
            size={compact ? 136 : 158}
            onClick={() => gameSummary && onOpenGameAtPly(gameSummary.bundle, p.ply, p.userSide)}
            title="Click to open this position on the full board"
          />
          {p.bestMoveUci && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: '100%', padding: '3px 6px', fontSize: '0.7rem' }}
              onClick={() => toggleProofFix(cardKey)}
            >
              {showingFix ? `Show ${p.san} (Mistake)` : `Show Fix (${p.bestMoveSan ?? 'Best'})`}
            </button>
          )}
        </div>

        <div className="proof-content">
          <div className="proof-top-row">
            <span className={`result-box ${p.outcome}`} style={{ width: 20, height: 20, fontSize: '0.78rem' }}>
              {p.outcome === 'win' ? '+' : p.outcome === 'loss' ? '−' : '='}
            </span>
            <span className="proof-opponent">
              vs <strong>{p.opponent}</strong>
              {p.opponentElo ? ` (${p.opponentElo})` : ''}
            </span>
            <span className="proof-move-tag" style={{ backgroundColor: meta.color }}>
              {meta.symbol} {p.moveNumber}
              {p.userSide === 'w' ? '.' : '...'} {p.san}
            </span>
            {p.deepVerified && (
              <span className="verified-pill" title="Verified at Depth 11 with MultiPV 2">
                <CheckCircle2 size={11} />
                Verified
              </span>
            )}
          </div>

          <div className="proof-headline" style={{ color: badgeColor }}>
            {p.headline}
          </div>
          <p className="proof-copy">{p.explanation}</p>

          <div className="proof-fix">
            <strong style={{ color: '#9ed367' }}>Fix: </strong>
            {p.fixText}
          </div>

          <div className="proof-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!gameSummary}
              onClick={() => gameSummary && onOpenGameAtPly(gameSummary.bundle, p.ply, p.userSide)}
            >
              <ExternalLink size={13} />
              Open Game (Move {p.moveNumber})
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!gameSummary}
              onClick={() => gameSummary && onRetryProof(gameSummary.bundle, p.ply, p.userSide)}
            >
              <Target size={13} />
              Retry Position
            </button>
          </div>
        </div>
      </div>
    );
  };

  const maxBucket = Math.max(1, ...(report?.blunderBuckets.map((b) => b.count) ?? [1]));

  return (
    <div className="career-shell scroller">
      <div className="career-container">
        {/* Header Bar */}
        <div className="career-header">
          <div>
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginBottom: 8 }}
              onClick={onBackToBoard}
            >
              <ArrowLeft size={14} />
              Back to Board Review
            </button>
            <h1 className="career-title">Player Review — Multi-Game Deep Walkthrough</h1>
            <p className="career-subtitle">
              Scans your recent matches, finds recurring leaks backed by <strong>real board proofs</strong>,
              and gives you exact fixes to rank up.
            </p>
          </div>
        </div>

        {/* Setup Form */}
        <form className="career-form" onSubmit={handleSubmit}>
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
            className="input career-user-input"
            placeholder={`Enter ${platform === 'chesscom' ? 'Chess.com' : 'Lichess'} username`}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={isScanning}
          />

          <select
            className="select career-select"
            value={count}
            onChange={(e) => setCount(Number(e.target.value) as 5 | 10 | 15)}
            disabled={isScanning}
            aria-label="Number of games"
          >
            <option value={5}>Last 5 games</option>
            <option value={10}>Last 10 games</option>
            <option value={15}>Last 15 games</option>
          </select>

          <select
            className="select career-select-wide"
            value={mode}
            onChange={(e) => setMode(e.target.value as CareerScanMode)}
            disabled={isScanning}
            aria-label="Analysis depth mode"
          >
            <option value="deep_hybrid">Deep Hybrid (D7 + D11 Verify)</option>
            <option value="fast">Fast Scan (Depth 7)</option>
          </select>

          {!isScanning ? (
            <button type="submit" className="btn btn-primary" disabled={!username.trim()}>
              <Search size={14} />
              Start Review
            </button>
          ) : (
            <button type="button" className="btn btn-danger" onClick={onStopScan}>
              <StopIcon size={12} fill="currentColor" />
              Stop ({overallPct}%)
            </button>
          )}
        </form>

        {scanError && <div className="error-banner">{scanError}</div>}

        {/* Live Streaming Progress Card */}
        {isScanning && (
          <div className="progress-card" role="status" aria-live="polite">
            <div className="progress-row">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Loader2 size={15} className="spin" />
                Game {scanGameIndex} of {scanGameTotal} · {scanStatus}
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>
                {overallPct}%
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${overallPct}%` }} />
            </div>
            <span className="hint-text">
              Results stream live as each game finishes. Analyzed games are cached locally for instant replay.
            </span>
          </div>
        )}

        {/* Empty State */}
        {!report && !isScanning && (
          <div className="career-empty">
            <TrendingUp size={38} color="#81b64c" />
            <h2>Find the Exact Habits Holding Your Rating Back</h2>
            <p>
              Enter your Chess.com or Lichess username above to scan your last 5–15 games with
              Stockfish 19. Every claim comes with a live proof board, exact fix, and 1-click drill.
            </p>
            <button type="button" className="btn" onClick={() => onTrySamplePack(mode)}>
              <Zap size={15} color="#f7c631" />
              Try Demo with 3 Built-In Sample Games
            </button>
          </div>
        )}

        {/* Live Report */}
        {report && (
          <>
            {/* Hero Video Walkthrough Banner */}
            <div
              className="career-panel"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
                flexWrap: 'wrap',
                background: 'linear-gradient(135deg, rgba(129, 182, 76, 0.2), rgba(38, 36, 33, 0.95))',
                borderColor: 'rgba(129, 182, 76, 0.5)',
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                  Guided Mistakes Walkthrough Ready
                </div>
                <div className="hint-text" style={{ color: '#e4f2d5', marginTop: 2 }}>
                  Skip the filler moves—watch ONLY your biggest mistakes across {report.games.length}{' '}
                  games played out on the big board with punishment &amp; fix.
                </div>
              </div>
              <button type="button" className="btn btn-primary" onClick={onStartReel}>
                <Play size={15} fill="currentColor" />
                Play Mistakes Walkthrough
              </button>
            </div>

            {/* Navigation Sub-Tabs */}
            <div className="career-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'overview'}
                className={`career-tab ${tab === 'overview' ? 'active' : ''}`}
                onClick={() => setTab('overview')}
              >
                <TrendingUp size={15} />
                Overview &amp; Top Fixes
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'proofs'}
                className={`career-tab ${tab === 'proofs' ? 'active' : ''}`}
                onClick={() => setTab('proofs')}
              >
                <ShieldAlert size={15} />
                Mistake Proofs ({report.patterns.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'openings'}
                className={`career-tab ${tab === 'openings' ? 'active' : ''}`}
                onClick={() => setTab('openings')}
              >
                <BookOpen size={15} />
                Openings &amp; Endgames
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'games'}
                className={`career-tab ${tab === 'games' ? 'active' : ''}`}
                onClick={() => setTab('games')}
              >
                <Layers size={15} />
                Game Walkthrough ({report.games.length})
              </button>
            </div>

            {/* TAB 1: OVERVIEW */}
            {tab === 'overview' && (
              <div className="career-section">
                {/* Summary KPIs */}
                <div className="kpi-grid">
                  <div className="kpi-card">
                    <div className="kpi-label">Record ({report.totalGames} games)</div>
                    <div className="kpi-value">
                      <span style={{ color: '#81b64c' }}>{report.record.wins}W</span>
                      <span style={{ color: 'var(--text-muted)' }}> – </span>
                      <span style={{ color: '#ef4444' }}>{report.record.losses}L</span>
                      <span style={{ color: 'var(--text-muted)' }}> – </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{report.record.draws}D</span>
                    </div>
                    <div className="kpi-sub">
                      White: {report.record.white.wins}-{report.record.white.losses}-{report.record.white.draws} ·
                      Black: {report.record.black.wins}-{report.record.black.losses}-{report.record.black.draws}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Average Accuracy</div>
                    <div className="kpi-value">{report.avgAccuracy.toFixed(1)}%</div>
                    <div className="kpi-sub">
                      White: {report.record.white.avgAccuracy ?? '—'}% · Black:{' '}
                      {report.record.black.avgAccuracy ?? '—'}%
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Phase Accuracy</div>
                    <div className="kpi-phases">
                      <span>
                        Open <strong>{report.phaseAccuracy.opening ?? '—'}%</strong>
                      </span>
                      <span>
                        Mid <strong>{report.phaseAccuracy.middlegame ?? '—'}%</strong>
                      </span>
                      <span>
                        End <strong>{report.phaseAccuracy.endgame ?? '—'}%</strong>
                      </span>
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Threw-Away Wins</div>
                    <div
                      className="kpi-value"
                      style={{ color: report.threwAwayCount > 0 ? '#f87171' : '#81b64c' }}
                    >
                      {report.threwAwayCount}
                    </div>
                    <div className="kpi-sub">Games where you were winning but didn’t win</div>
                  </div>
                </div>

                {/* Top 3 Fixes */}
                <div className="career-panel">
                  <div className="career-panel-head">
                    <h2>Your Top 3 Fixes to Rank Up</h2>
                    {hasGeminiKey && !report.aiSummary && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={onGenerateAiSummary}
                        disabled={aiSummaryLoading}
                      >
                        <Sparkles size={13} color="#c084fc" />
                        {aiSummaryLoading ? 'Summarizing…' : 'AI Coach Summary'}
                      </button>
                    )}
                  </div>

                  {report.aiSummary && (
                    <div className="ai-box" style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: '0.7rem', fontWeight: 700, marginBottom: 4, color: '#d8b4fe' }}>
                        AI COACH PLAYER SUMMARY
                      </div>
                      {report.aiSummary}
                    </div>
                  )}
                  {aiSummaryError && <div className="error-banner">{aiSummaryError}</div>}

                  <div className="fixes-grid">
                    {report.topFixes.map((fix) => {
                      const targetGame = fix.targetGameId ? findGame(fix.targetGameId) : undefined;
                      return (
                        <div key={fix.priority} className="fix-card">
                          <div className="fix-num">#{fix.priority}</div>
                          <div className="fix-body">
                            <div className="fix-title">{fix.title}</div>
                            <div className="fix-reason">{fix.reason}</div>
                            <div className="fix-action">{fix.action}</div>
                            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                              {targetGame && fix.targetPly && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  onClick={() =>
                                    onOpenGameAtPly(targetGame.bundle, fix.targetPly!, targetGame.userSide)
                                  }
                                >
                                  See Proof Position
                                  <ArrowRight size={13} />
                                </button>
                              )}
                              {fix.patternKind && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => setTab('proofs')}
                                >
                                  All Proofs
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Blunder Timing Bar Chart */}
                <div className="career-panel">
                  <div className="career-panel-head">
                    <h2>When You Make Mistakes &amp; Blunders</h2>
                    <span className="hint-text">By move number across {report.totalGames} games</span>
                  </div>
                  <div className="bucket-chart">
                    {report.blunderBuckets.map((b) => (
                      <div key={b.range} className="bucket-col">
                        <div className="bucket-count">{b.count}</div>
                        <div className="bucket-bar-wrap">
                          <div
                            className="bucket-bar"
                            style={{
                              height: `${Math.max(b.count > 0 ? 12 : 3, (b.count / maxBucket) * 100)}%`,
                              background:
                                b.count === maxBucket && b.count > 0 ? '#b91c1c' : '#f87171',
                            }}
                          />
                        </div>
                        <div className="bucket-label">Moves {b.range}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: MISTAKE PROOFS */}
            {tab === 'proofs' && (
              <div className="career-section">
                {report.patterns.length === 0 ? (
                  <div className="career-empty">
                    <CheckCircle2 size={34} color="#81b64c" />
                    <h2>Clean Games!</h2>
                    <p>No major recurring blunder patterns found in these matches.</p>
                  </div>
                ) : (
                  report.patterns.map((pat) => (
                    <div key={pat.kind} className={`career-panel severity-${pat.severity}`}>
                      <div className="career-panel-head">
                        <div>
                          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <AlertTriangle
                              size={17}
                              color={
                                pat.severity === 'high'
                                  ? '#ef4444'
                                  : pat.severity === 'medium'
                                  ? '#f87171'
                                  : '#f7c631'
                              }
                            />
                            {pat.title}
                          </h2>
                          <span className="hint-text">{pat.summary}</span>
                        </div>
                        <span className="pattern-badge">
                          {pat.totalCount}x in {pat.gameCount} game{pat.gameCount === 1 ? '' : 's'}
                        </span>
                      </div>

                      <div className="proof-list">
                        {pat.proofs.map((proof) => renderProofCard(proof))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 3: OPENINGS & ENDGAMES */}
            {tab === 'openings' && (
              <div className="career-section">
                <div className="career-panel">
                  <div className="career-panel-head">
                    <h2>Opening Performance</h2>
                    <span className="hint-text">Sorted by games played</span>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="career-table">
                      <thead>
                        <tr>
                          <th>Opening</th>
                          <th className="num">Games</th>
                          <th className="num">W–L–D</th>
                          <th className="num">Win %</th>
                          <th className="num">Avg Acc</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {report.openings.map((o) => {
                          const worst = findGame(o.worstGameId);
                          return (
                            <tr key={o.key}>
                              <td>
                                <strong>{o.name}</strong>{' '}
                                {o.eco && <span className="hint-text">({o.eco})</span>}
                              </td>
                              <td className="num">{o.games}</td>
                              <td className="num">
                                <span style={{ color: '#81b64c' }}>{o.wins}</span>–
                                <span style={{ color: '#ef4444' }}>{o.losses}</span>–
                                <span style={{ color: 'var(--text-muted)' }}>{o.draws}</span>
                              </td>
                              <td
                                className="num"
                                style={{
                                  color:
                                    o.winRate >= 60
                                      ? '#81b64c'
                                      : o.winRate <= 35
                                      ? '#ef4444'
                                      : 'var(--text)',
                                }}
                              >
                                {o.winRate}%
                              </td>
                              <td className="num">{o.avgAccuracy}%</td>
                              <td style={{ textAlign: 'right' }}>
                                {worst && o.worstProof && (
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() =>
                                      onOpenGameAtPly(worst.bundle, o.worstProof!.ply, worst.userSide)
                                    }
                                  >
                                    Worst game
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Endgame Audit */}
                <div className="career-panel">
                  <div className="career-panel-head">
                    <h2>
                      <Flag size={16} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                      Endgame Conversion Audit
                    </h2>
                  </div>
                  <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                    <div className="kpi-card">
                      <div className="kpi-label">Endgames Reached</div>
                      <div className="kpi-value">{report.endgame.gamesReached}</div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-label">Winning Endgames Converted</div>
                      <div className="kpi-value">
                        {report.endgame.converted}/{report.endgame.winningReached}
                      </div>
                      <div className="kpi-sub">
                        {report.endgame.conversionRate !== null
                          ? `${report.endgame.conversionRate}% conversion`
                          : 'No winning endgames yet'}
                      </div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-label">Endgame Avg Accuracy</div>
                      <div className="kpi-value">
                        {report.endgame.avgAccuracy !== null ? `${report.endgame.avgAccuracy}%` : '—'}
                      </div>
                    </div>
                  </div>
                  {report.endgame.worstProof && (
                    <div style={{ marginTop: 12 }}>
                      <div className="section-heading" style={{ marginBottom: 8 }}>
                        Worst Endgame Slip Proof
                      </div>
                      {renderProofCard(report.endgame.worstProof)}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: GAME-BY-GAME WALKTHROUGH */}
            {tab === 'games' && (
              <div className="career-section">
                {report.games.map((g, idx) => (
                  <div key={g.gameId} className="career-panel game-walk-card">
                    <div className="game-walk-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span className={`result-box ${g.outcome}`}>
                          {g.outcome === 'win' ? '+' : g.outcome === 'loss' ? '−' : '='}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                            Game {idx + 1}: vs {g.opponent}{' '}
                            {g.opponentElo ? (
                              <span className="hint-text">({g.opponentElo})</span>
                            ) : null}
                          </div>
                          <div className="hint-text">
                            <span className={`remote-side-dot ${g.userSide}`} />
                            Played {g.userSide === 'w' ? 'White' : 'Black'} · {g.opening}
                            {g.eco ? ` (${g.eco})` : ''} · {g.date}
                          </div>
                        </div>
                      </div>

                      <div className="game-walk-metrics">
                        <span className="eval-pill">{g.accuracy.toFixed(1)}% Acc</span>
                        {g.blunders > 0 && (
                          <span className="move-dot" style={{ background: '#b91c1c', color: '#fff' }}>
                            {g.blunders} ??
                          </span>
                        )}
                        {g.mistakes > 0 && (
                          <span className="move-dot" style={{ background: '#f87171', color: '#fff' }}>
                            {g.mistakes} ?
                          </span>
                        )}
                        {g.threwAwayWin && (
                          <span className="thrown-pill">Winning game slipped</span>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() =>
                            onOpenGameAtPly(
                              g.bundle,
                              g.decidingProof?.ply ?? 1,
                              g.userSide
                            )
                          }
                        >
                          Open Full Review
                        </button>
                      </div>
                    </div>

                    {g.decidingProof && (
                      <div style={{ marginTop: 10 }}>
                        {renderProofCard(g.decidingProof, true)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
