import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  Loader2,
  MessageSquare,
  Play,
  Search,
  ShieldAlert,
  Square as StopIcon,
  Target,
  TrendingUp,
} from 'lucide-react';
import type {
  AnalyzedGameBundle,
  CareerGameSummary,
  CareerReport,
  CareerScanMode,
  MistakeCategory,
} from '../types/chess';
import { CLASS_META, classTextColor, ORDERED_MOVE_CLASSES, winChanceForSide } from '../lib/evalMath';
import { buildCareerReport } from '../lib/careerAnalyzer';
import { MoveBadge } from './MoveBadge';
import {
  buildCategoryAdvice,
  CATEGORY_META,
  describeMistakeSentence,
  formatTimeControlLabel,
} from './review/reviewHelpers';
import { MistakeProofsTab } from './review/MistakeProofsTab';
import { OpeningsEndgamesTab } from './review/OpeningsEndgamesTab';
import { GamesWalkthroughTab } from './review/GamesWalkthroughTab';

const ORDERED_CLASSES = ORDERED_MOVE_CLASSES;

type ReviewTab = 'overview' | 'proofs' | 'openings' | 'games';
type ColorFilter = 'all' | 'w' | 'b';
type WindowFilter = 'last5' | 'last10' | 'all';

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
  onLoadDemoReview: () => void;
  onStopScan: () => void;
  onBackToBoard: () => void;
  onOpenGameAtPly: (bundle: AnalyzedGameBundle, ply: number, userSide: 'w' | 'b') => void;
  onPlayFromHere?: (bundle: AnalyzedGameBundle, ply: number, userSide: 'w' | 'b', elo?: number) => void;
  onRetryProof: (
    bundle: AnalyzedGameBundle,
    ply: number,
    userSide: 'w' | 'b',
    retryPlies?: number[]
  ) => void;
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
  onLoadDemoReview,
  onStopScan,
  onBackToBoard,
  onOpenGameAtPly,
  onPlayFromHere,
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
  const [colorFilter, setColorFilter] = useState<ColorFilter>('all');
  const [timeControlFilter, setTimeControlFilter] = useState<string>('all');
  const [windowFilter, setWindowFilter] = useState<WindowFilter>('all');
  const [expandedCategory, setExpandedCategory] = useState<MistakeCategory | null>(null);
  const [exampleIndex, setExampleIndex] = useState<number>(0);

  const timeControlOptions = useMemo(() => {
    if (!report) return [];
    const labels = new Set<string>();
    for (const g of report.games) {
      labels.add(formatTimeControlLabel(g.timeControl));
    }
    return Array.from(labels);
  }, [report]);

  const filteredReport = useMemo(() => {
    if (!report) return null;
    if (windowFilter === 'all' && colorFilter === 'all' && timeControlFilter === 'all') {
      return report;
    }
    let games = report.games;
    if (windowFilter === 'last5') games = games.slice(0, 5);
    else if (windowFilter === 'last10') games = games.slice(0, 10);

    if (colorFilter !== 'all') {
      games = games.filter((g) => g.userSide === colorFilter);
    }
    if (timeControlFilter !== 'all') {
      games = games.filter((g) => formatTimeControlLabel(g.timeControl) === timeControlFilter);
    }

    const rebuilt = buildCareerReport(report.username, report.platform, report.scanMode, games);
    if (report.aiSummary && games.length === report.games.length) {
      rebuilt.aiSummary = report.aiSummary;
    }
    return rebuilt;
  }, [report, colorFilter, timeControlFilter, windowFilter]);

  const toggleProofFix = (key: string) => {
    setShowFixSet((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleToggleWeakness = (category: MistakeCategory) => {
    setExpandedCategory((prev) => {
      if (prev === category) return null;
      setExampleIndex(0);
      return category;
    });
  };

  const overallPct =
    scanGameTotal > 0
      ? Math.round(((Math.max(0, scanGameIndex - 1) + scanGameFraction) / scanGameTotal) * 100)
      : 0;

  const activeReport = filteredReport ?? report;

  const findGame = (gameId: string): CareerGameSummary | undefined =>
    activeReport?.games.find((g) => g.gameId === gameId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || isScanning) return;
    setTab('overview');
    onStartScan({ platform, username: username.trim(), count, mode });
  };

  const maxBucket = Math.max(1, ...(activeReport?.blunderBuckets.map((b) => b.count) ?? [1]));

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
            <h1 className="career-title">Player Review</h1>
            <p className="career-subtitle">
              Scans your recent matches, finds recurring leaks backed by board proofs, and gives you
              exact fixes to rank up
            </p>
          </div>
        </div>

        {/* Setup Form */}
        <form className="career-form" onSubmit={handleSubmit}>
          <div className="career-platform-toggle" role="group" aria-label="Platform">
            <button
              type="button"
              className={`modal-tab ${platform === 'chesscom' ? 'active' : ''}`}
              aria-pressed={platform === 'chesscom'}
              onClick={() => setPlatform('chesscom')}
            >
              Chess.com
            </button>
            <button
              type="button"
              className={`modal-tab ${platform === 'lichess' ? 'active' : ''}`}
              aria-pressed={platform === 'lichess'}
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
            <option value="deep_hybrid">Thorough Review</option>
            <option value="fast">Quick Scan</option>
          </select>

          {!isScanning ? (
            <>
              <button type="submit" className="btn btn-primary" disabled={!username.trim()}>
                <Search size={14} />
                Start Review
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setTab('overview');
                  onLoadDemoReview();
                }}
              >
                <Play size={13} />
                Try a demo review
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-danger" onClick={onStopScan}>
              <StopIcon size={12} fill="currentColor" />
              Stop ({overallPct}%)
            </button>
          )}
        </form>

        {scanError && (
          <div className="error-banner" role="alert">
            {scanError}
          </div>
        )}

        {/* Live Streaming Progress Card */}
        {isScanning && (
          <div className="progress-card" role="status" aria-live="polite">
            <div className="progress-row">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Loader2 size={15} className="spin" />
                Game {scanGameIndex} of {scanGameTotal} · {scanStatus}
              </span>
              <span style={{ color: 'var(--accent)' }}>
                {overallPct}%
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${overallPct}%` }} />
            </div>
            <span className="hint-text">
              Results appear as each game finishes.
            </span>
          </div>
        )}

        {/* Empty State */}
        {!report && !isScanning && (
          <div className="career-empty">
            <TrendingUp size={38} />
            <h2>Find the habits holding your rating back</h2>
            <p>
              Enter your Chess.com or Lichess username above to scan your last 5–15 games and get
              piece-by-piece accuracy, mistake breakdowns, and practice drills.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setTab('overview');
                onLoadDemoReview();
              }}
            >
              <Play size={14} />
              Try a demo review (10 sample games)
            </button>
          </div>
        )}

        {/* Live Report */}
        {report && (
          <>
            {/* Navigation Sub-Tabs + Optional Walkthrough */}
            <div className="career-tabs" role="tablist" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
                Mistake Proofs ({activeReport?.patterns.length ?? report.patterns.length})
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
                Game Walkthrough ({activeReport?.games.length ?? report.games.length})
              </button>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={onStartReel}>
                <Play size={13} />
                Mistakes Walkthrough
              </button>
            </div>

            {/* TAB 1: OVERVIEW */}
            {tab === 'overview' && filteredReport && (
              <div className="career-section">
                {/* 4. FILTERS */}
                <div className="review-filters-bar" role="region" aria-label="Filter games">
                  <div className="review-filter-group">
                    <span className="review-filter-label">Color</span>
                    <div className="review-pill-group">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'w', label: 'White' },
                          { id: 'b', label: 'Black' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`review-filter-pill ${colorFilter === opt.id ? 'active' : ''}`}
                          onClick={() => setColorFilter(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {timeControlOptions.length > 1 && (
                    <div className="review-filter-group">
                      <span className="review-filter-label">Time</span>
                      <div className="review-pill-group">
                        <button
                          type="button"
                          className={`review-filter-pill ${timeControlFilter === 'all' ? 'active' : ''}`}
                          onClick={() => setTimeControlFilter('all')}
                        >
                          All
                        </button>
                        {timeControlOptions.map((tc) => (
                          <button
                            key={tc}
                            type="button"
                            className={`review-filter-pill ${timeControlFilter === tc ? 'active' : ''}`}
                            onClick={() => setTimeControlFilter(tc)}
                          >
                            {tc}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="review-filter-group">
                    <span className="review-filter-label">Games</span>
                    <div className="review-pill-group">
                      {(
                        [
                          { id: 'last5', label: 'Last 5' },
                          { id: 'last10', label: 'Last 10' },
                          { id: 'all', label: 'All games' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`review-filter-pill ${windowFilter === opt.id ? 'active' : ''}`}
                          onClick={() => setWindowFilter(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 1. SUMMARY HEADER */}
                <div className="career-panel">
                  <div className="career-panel-head" style={{ marginBottom: 12 }}>
                    <h2 style={{ fontSize: '1.08rem' }}>
                      Analyzed {filteredReport.totalGames} game{filteredReport.totalGames === 1 ? '' : 's'}
                    </h2>
                    {hasGeminiKey && !report.aiSummary && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={onGenerateAiSummary}
                        disabled={aiSummaryLoading}
                      >
                        <MessageSquare size={13} strokeWidth={1.75} />
                        {aiSummaryLoading ? 'Summarizing…' : 'AI Coach Summary'}
                      </button>
                    )}
                  </div>

                  <div className="kpi-grid">
                    <div className="kpi-card">
                      <div className="kpi-label">Average Accuracy</div>
                      <div className="kpi-value">
                        {filteredReport.totalGames > 0 ? `${filteredReport.avgAccuracy.toFixed(1)}%` : '—'}
                      </div>
                      <div className="kpi-sub">
                        White: {filteredReport.record.white.avgAccuracy ?? '—'}% · Black:{' '}
                        {filteredReport.record.black.avgAccuracy ?? '—'}%
                      </div>
                    </div>

                    <div className="kpi-card">
                      <div className="kpi-label">Record (W / L / D)</div>
                      <div className="kpi-value">
                        <span style={{ color: '#81b64c' }}>{filteredReport.record.wins}W</span>
                        <span style={{ color: 'var(--text-muted)' }}> – </span>
                        <span style={{ color: '#ef4444' }}>{filteredReport.record.losses}L</span>
                        <span style={{ color: 'var(--text-muted)' }}> – </span>
                        <span style={{ color: 'var(--text-secondary)' }}>{filteredReport.record.draws}D</span>
                      </div>
                      <div className="kpi-sub">
                        W: {filteredReport.record.white.wins}-{filteredReport.record.white.losses}-
                        {filteredReport.record.white.draws} · B: {filteredReport.record.black.wins}-
                        {filteredReport.record.black.losses}-{filteredReport.record.black.draws}
                      </div>
                    </div>

                    <div className="kpi-card">
                      <div className="kpi-label">Thrown Wins</div>
                      <div
                        className="kpi-value"
                        style={{ color: filteredReport.thrownWins.length > 0 ? '#f87171' : '#81b64c' }}
                      >
                        {filteredReport.thrownWins.length}
                      </div>
                      <div className="kpi-sub">Reached 75%+ Win% and didn’t win</div>
                    </div>

                    <div className="kpi-card">
                      <div className="kpi-label">Phase Accuracy</div>
                      <div className="kpi-phases">
                        <span>
                          Open <strong>{filteredReport.phaseAccuracy.opening ?? '—'}%</strong>
                        </span>
                        <span>
                          Mid <strong>{filteredReport.phaseAccuracy.middlegame ?? '—'}%</strong>
                        </span>
                        <span>
                          End <strong>{filteredReport.phaseAccuracy.endgame ?? '—'}%</strong>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {report.aiSummary && (
                  <div className="ai-box">
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, marginBottom: 4, color: 'var(--brand)' }}>
                      AI COACH PLAYER SUMMARY
                    </div>
                    {report.aiSummary}
                  </div>
                )}
                {aiSummaryError && (
                  <div className="error-banner" role="alert">
                    {aiSummaryError}
                  </div>
                )}

                {/* MOVE QUALITY & PIECE / PHASE BREAKDOWN */}
                {filteredReport.totalGames > 0 && (
                  <>
                    <div className="career-panel">
                      <div className="career-panel-head">
                        <h2>Move quality across {filteredReport.totalUserMoves} moves</h2>
                        <span className="hint-text">
                          {filteredReport.moveQualityTotals.inaccuracy} inaccuracies ·{' '}
                          {filteredReport.moveQualityTotals.mistake} mistakes ·{' '}
                          {filteredReport.moveQualityTotals.miss} misses ·{' '}
                          {filteredReport.moveQualityTotals.blunder} blunders
                        </span>
                      </div>
                      <div className="quality-strip-grid">
                        {ORDERED_CLASSES.map((cls) => {
                          const countVal = filteredReport.moveQualityTotals[cls] ?? 0;
                          const pct =
                            filteredReport.totalUserMoves > 0
                              ? Math.round((countVal / filteredReport.totalUserMoves) * 100)
                              : 0;
                          const m = CLASS_META[cls];
                          const fgColor = classTextColor(cls);
                          return (
                            <div key={cls} className="quality-stat-chip">
                              <MoveBadge classification={cls} size={18} />
                              <div className="quality-stat-meta">
                                <span className="quality-stat-name">{m.label}</span>
                                <span className="quality-stat-nums" style={{ color: countVal > 0 ? fgColor : 'var(--text-muted)' }}>
                                  {countVal} <span className="hint-text">({pct}%)</span>
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="career-panel">
                      <div className="career-panel-head">
                        <h2>Errors &amp; Win% lost by piece</h2>
                        {filteredReport.pieceErrorStats[0] && filteredReport.pieceErrorStats[0].totalWinLoss > 0 && (
                          <span className="hint-text">
                            Most costly piece: <strong>{filteredReport.pieceErrorStats[0].label}</strong> (
                            {filteredReport.pieceErrorStats[0].totalWinLoss.toFixed(1)} Win% lost)
                          </span>
                        )}
                      </div>
                      <div className="career-table-wrap">
                        <table className="career-table">
                          <thead>
                            <tr>
                              <th>Piece</th>
                              <th className="num">Moves</th>
                              <th className="num">Inaccuracies</th>
                              <th className="num">Mistakes</th>
                              <th className="num">Misses</th>
                              <th className="num">Blunders</th>
                              <th className="num">Error rate</th>
                              <th className="num">Win% lost</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredReport.pieceErrorStats.map((ps) => (
                              <tr key={ps.piece}>
                                <td style={{ fontWeight: 600 }}>{ps.label}</td>
                                <td className="num">{ps.totalMoves}</td>
                                <td className="num" style={{ color: ps.inaccuracies > 0 ? '#F7C631' : 'var(--text-muted)' }}>
                                  {ps.inaccuracies}
                                </td>
                                <td className="num" style={{ color: ps.mistakes > 0 ? '#E58F2A' : 'var(--text-muted)' }}>
                                  {ps.mistakes}
                                </td>
                                <td className="num" style={{ color: ps.misses > 0 ? '#E0719C' : 'var(--text-muted)' }}>
                                  {ps.misses}
                                </td>
                                <td className="num" style={{ color: ps.blunders > 0 ? '#F87171' : 'var(--text-muted)' }}>
                                  {ps.blunders}
                                </td>
                                <td className="num">{ps.errorRate}%</td>
                                <td className="num" style={{ fontWeight: 600 }}>
                                  {ps.totalWinLoss.toFixed(1)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {filteredReport.pieceErrorStats[0] && filteredReport.pieceErrorStats[0].totalWinLoss > 0 && (
                        <div className="what-to-do-box" style={{ marginTop: 12 }}>
                          <div className="what-to-do-copy">
                            <strong>What to practice: </strong>
                            Your <strong>{filteredReport.pieceErrorStats[0].label}</strong> moves caused{' '}
                            {filteredReport.pieceErrorStats[0].inaccuracies} inaccuracies,{' '}
                            {filteredReport.pieceErrorStats[0].mistakes} mistakes,{' '}
                            {filteredReport.pieceErrorStats[0].misses} misses, and{' '}
                            {filteredReport.pieceErrorStats[0].blunders} blunders ({filteredReport.pieceErrorStats[0].errorRate}% error rate).
                            {filteredReport.pieceErrorStats[0].piece === 'n'
                              ? ' Check opponent pawn pushes and knight outposts before jumping in.'
                              : filteredReport.pieceErrorStats[0].piece === 'q'
                                ? ' Avoid early or exposed queen moves where tempo-gaining attacks trap or chase it.'
                                : filteredReport.pieceErrorStats[0].piece === 'p'
                                  ? ' Before pushing a pawn, verify which squares behind it become permanently weak.'
                                  : filteredReport.pieceErrorStats[0].piece === 'b'
                                    ? ' Keep bishops on active, defended diagonals and avoid trading your good bishop cheaply.'
                                    : filteredReport.pieceErrorStats[0].piece === 'r'
                                      ? ' Double-check back-rank safety and open-file tactics before moving rooks.'
                                      : ' Keep your king safe in the middlegame and active near passed pawns in the endgame.'}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="career-panel">
                      <div className="career-panel-head">
                        <h2>Errors by game phase</h2>
                        <span className="hint-text">Where inaccuracies, mistakes, misses, and blunders happen</span>
                      </div>
                      <div className="career-table-wrap">
                        <table className="career-table">
                          <thead>
                            <tr>
                              <th>Phase</th>
                              <th className="num">Moves</th>
                              <th className="num">Inaccuracies</th>
                              <th className="num">Mistakes</th>
                              <th className="num">Misses</th>
                              <th className="num">Blunders</th>
                              <th className="num">Avg Win% loss / move</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredReport.phaseErrorStats.map((ph) => (
                              <tr key={ph.phase}>
                                <td style={{ fontWeight: 600 }}>{ph.label}</td>
                                <td className="num">{ph.moves}</td>
                                <td className="num" style={{ color: ph.inaccuracies > 0 ? '#F7C631' : 'var(--text-muted)' }}>
                                  {ph.inaccuracies}
                                </td>
                                <td className="num" style={{ color: ph.mistakes > 0 ? '#E58F2A' : 'var(--text-muted)' }}>
                                  {ph.mistakes}
                                </td>
                                <td className="num" style={{ color: ph.misses > 0 ? '#E0719C' : 'var(--text-muted)' }}>
                                  {ph.misses}
                                </td>
                                <td className="num" style={{ color: ph.blunders > 0 ? '#F87171' : 'var(--text-muted)' }}>
                                  {ph.blunders}
                                </td>
                                <td className="num">{ph.avgWinLoss}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}

                {/* 2 & 3. TOP 3 WEAKNESS CARDS + EXPANDED PROOF LIST */}
                <div className="career-panel">
                  <div className="career-panel-head">
                    <h2>Top 3 Weaknesses (Ranked by Win% Lost)</h2>
                    <span className="hint-text">Click a card to inspect proof moves on the board</span>
                  </div>

                  {filteredReport.totalGames === 0 ? (
                    <p className="hint-text" style={{ margin: 0 }}>
                      No games match the current filters. Try switching Color, Time, or Games.
                    </p>
                  ) : filteredReport.weaknesses.length === 0 ? (
                    <p className="hint-text" style={{ margin: 0 }}>
                      No major recurring leaks detected in these {filteredReport.totalGames} games!
                    </p>
                  ) : (
                    (() => {
                      const totalPointsLost = filteredReport.weaknesses.reduce(
                        (sum, item) => sum + item.pointsLost,
                        0
                      );
                      return (
                        <div className="weakness-stack">
                          {filteredReport.weaknesses.map((w) => {
                            const meta = CATEGORY_META[w.category];
                            const allCatMistakes = filteredReport.taggedMistakes
                              .filter((m) => m.category === w.category)
                              .sort((a, b) => b.winLoss - a.winLoss);
                            const countValue =
                              w.category === 'thrown_win'
                                ? filteredReport.thrownWins.length
                                : w.category === 'opening'
                                  ? allCatMistakes.length
                                  : allCatMistakes.length;
                            const sharePct =
                              totalPointsLost > 0
                                ? Math.round((w.pointsLost / totalPointsLost) * 100)
                                : 0;
                            const isExpanded = expandedCategory === w.category;
                            const examples = w.topExamples;
                            const clampedIdx =
                              examples.length > 0
                                ? Math.max(0, Math.min(exampleIndex, examples.length - 1))
                                : 0;

                            return (
                              <div
                                key={w.category}
                                className={`weakness-card ${isExpanded ? 'expanded' : ''}`}
                                style={{ borderLeftColor: meta.color }}
                              >
                                <button
                                  type="button"
                                  className="weakness-card-header"
                                  onClick={() => handleToggleWeakness(w.category)}
                                  aria-expanded={isExpanded}
                                >
                                  <div className="weakness-main">
                                    <div className="weakness-title-row">
                                      <span className="weakness-title">{meta.title}</span>
                                      {w.lowConfidence && (
                                        <span
                                          className="low-confidence-badge"
                                          title="Supported by fewer than 2 games"
                                        >
                                          low confidence
                                        </span>
                                      )}
                                    </div>
                                    <div className="weakness-big-number" style={{ color: meta.color }}>
                                      {meta.bigUnit(countValue)}
                                    </div>
                                    <div className="weakness-sub">
                                      in {w.gamesAffected} of {w.totalGames} games ·{' '}
                                      <strong>{w.pointsLost.toFixed(1)}</strong> Win% pts lost ({sharePct}% share)
                                    </div>
                                    <div className="weakness-bar-track" aria-hidden="true">
                                      <div
                                        className="weakness-bar-fill"
                                        style={{ width: `${Math.max(6, sharePct)}%`, backgroundColor: meta.color }}
                                      />
                                    </div>
                                  </div>
                                  <span className="weakness-chevron" aria-hidden="true">
                                    {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                                  </span>
                                </button>

                                {isExpanded && (
                                  <div className="weakness-expanded-body">
                                    <div className="what-to-do-box">
                                      <div className="what-to-do-copy">
                                        <strong style={{ color: 'var(--class-best)' }}>What to do: </strong>
                                        {buildCategoryAdvice(w.category, filteredReport)}
                                      </div>
                                      {(() => {
                                        const firstEx = examples[clampedIdx] ?? examples[0];
                                        const targetGame = firstEx ? findGame(firstEx.gameId) : undefined;
                                        const gamePlies = targetGame
                                          ? Array.from(
                                              new Set(
                                                allCatMistakes
                                                  .filter((m) => m.gameId === targetGame.gameId)
                                                  .map((m) => m.ply)
                                              )
                                            ).sort((a, b) => a - b)
                                          : [];
                                        if (!targetGame || gamePlies.length === 0) return null;
                                        return (
                                          <button
                                            type="button"
                                            className="btn btn-primary btn-sm"
                                            onClick={() =>
                                              onRetryProof(
                                                targetGame.bundle,
                                                gamePlies[0],
                                                targetGame.userSide,
                                                gamePlies
                                              )
                                            }
                                          >
                                            <Target size={13} />
                                            Practice this
                                          </button>
                                        );
                                      })()}
                                    </div>

                                    {examples.length > 1 && (
                                      <div className="example-stepper">
                                        <span className="hint-text">
                                          Example {clampedIdx + 1} of {examples.length}
                                        </span>
                                        <div style={{ display: 'flex', gap: 6 }}>
                                          <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() =>
                                              setExampleIndex((prev) =>
                                                prev <= 0 ? examples.length - 1 : prev - 1
                                              )
                                            }
                                          >
                                            <ChevronLeft size={14} />
                                            Previous example
                                          </button>
                                          <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() =>
                                              setExampleIndex((prev) =>
                                                prev >= examples.length - 1 ? 0 : prev + 1
                                              )
                                            }
                                          >
                                            Next example
                                            <ChevronRight size={14} />
                                          </button>
                                        </div>
                                      </div>
                                    )}

                                    <div className="proof-move-list">
                                      {examples.map((ex, idx) => {
                                        const g = findGame(ex.gameId);
                                        const isActiveEx = idx === clampedIdx;
                                        return (
                                          <div
                                            key={`${ex.gameId}-${ex.ply}`}
                                            className={`proof-move-item ${isActiveEx ? 'active' : ''}`}
                                          >
                                            <div className="proof-move-info">
                                              <div className="proof-move-game">
                                                <strong>
                                                  {g ? `vs ${g.opponent}` : ex.gameId}
                                                </strong>
                                                {g && (
                                                  <span className="hint-text">
                                                    {' '}
                                                    · {g.userSide === 'w' ? 'White' : 'Black'} · Move{' '}
                                                    {ex.moveNumber ?? Math.ceil(ex.ply / 2)}
                                                  </span>
                                                )}
                                              </div>
                                              <div className="proof-move-sentence">
                                                {describeMistakeSentence(ex, g)}
                                              </div>
                                            </div>
                                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                              <button
                                                type="button"
                                                className="btn btn-primary btn-sm"
                                                disabled={!g}
                                                onClick={() =>
                                                  g && onOpenGameAtPly(g.bundle, ex.ply, g.userSide)
                                                }
                                              >
                                                Show on board
                                                <ArrowRight size={13} />
                                              </button>
                                              {onPlayFromHere && g && (
                                                <button
                                                  type="button"
                                                  className="btn btn-sm"
                                                  onClick={() => {
                                                    const parsedElo = g.userElo ? parseInt(g.userElo, 10) : NaN;
                                                    onPlayFromHere(
                                                      g.bundle,
                                                      ex.ply,
                                                      g.userSide,
                                                      Number.isFinite(parsedElo) ? parsedElo : undefined
                                                    );
                                                  }}
                                                >
                                                  Play from here
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()
                  )}
                </div>

                {/* 5. GAME TIMELINE */}
                {filteredReport.games.length > 0 && (
                  <div className="career-panel">
                    <div className="career-panel-head">
                      <h2>Game Timeline (Win% per Game)</h2>
                      <span className="hint-text">
                        Red = collapse · Orange = mistake · Click a dot to open on board
                      </span>
                    </div>
                    <div className="timeline-strip">
                      {filteredReport.games.map((g, idx) => {
                        const moves = g.bundle.analyzedMoves;
                        const w = 160;
                        const h = 54;
                        const startWin = winChanceForSide(
                          g.bundle.startEval.winChanceWhite,
                          g.userSide
                        );
                        const vals = [
                          startWin,
                          ...moves.map((m) => winChanceForSide(m.whiteWinAfter, g.userSide)),
                        ];
                        const stepX = moves.length > 0 ? w / moves.length : w;
                        const pts = vals.map((win, i) => ({
                          ply: i,
                          x: i * stepX,
                          y: h - (Math.max(0, Math.min(100, win)) / 100) * h,
                        }));
                        const pathD = pts
                          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                          .join(' ');
                        const collapse = filteredReport.thrownWins.find(
                          (tw) => tw.gameId === g.gameId
                        );
                        const gameMistakes = filteredReport.taggedMistakes.filter(
                          (m) => m.gameId === g.gameId && m.ply !== collapse?.collapsePly
                        );

                        return (
                          <div key={g.gameId} className="timeline-game-card">
                            <div className="timeline-game-head">
                              <span className={`result-box ${g.outcome}`} style={{ width: 18, height: 18, fontSize: '0.72rem' }}>
                                {g.outcome === 'win' ? '+' : g.outcome === 'loss' ? '−' : '='}
                              </span>
                              <span className="timeline-game-title" title={`vs ${g.opponent}`}>
                                G{idx + 1} · {g.opponent}
                              </span>
                            </div>
                            <svg
                              viewBox={`0 0 ${w} ${h}`}
                              className="timeline-mini-svg"
                              role="img"
                              aria-label={`Win% graph for game against ${g.opponent}`}
                            >
                              <rect x="0" y="0" width={w} height={h} fill="#16161b" rx="4" />
                              <line
                                x1="0"
                                y1={h / 2}
                                x2={w}
                                y2={h / 2}
                                stroke="#4b5563"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                              />
                              <path d={pathD} fill="none" stroke="#81b64c" strokeWidth="1.6" />
                              {gameMistakes.map((m) => {
                                const pt = pts[m.ply];
                                if (!pt) return null;
                                return (
                                  <circle
                                    key={`${m.category}-${m.ply}`}
                                    cx={pt.x}
                                    cy={pt.y}
                                    r="3.2"
                                    fill="#e58f2a"
                                    stroke="#0b0f17"
                                    strokeWidth="1"
                                    style={{ cursor: 'pointer' }}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={`Move ${m.moveNumber ?? Math.ceil(m.ply / 2)}: ${m.san ?? ''} (-${m.winLoss}%)`}
                                    onClick={() => onOpenGameAtPly(g.bundle, m.ply, g.userSide)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onOpenGameAtPly(g.bundle, m.ply, g.userSide);
                                      }
                                    }}
                                  >
                                    <title>{`Move ${m.moveNumber ?? Math.ceil(m.ply / 2)}: ${m.san ?? ''} (-${m.winLoss}%)`}</title>
                                  </circle>
                                );
                              })}
                              {collapse && pts[collapse.collapsePly] && (
                                <circle
                                  cx={pts[collapse.collapsePly].x}
                                  cy={pts[collapse.collapsePly].y}
                                  r="4.2"
                                  fill="#b01c1c"
                                  stroke="#ffffff"
                                  strokeWidth="1.2"
                                  style={{ cursor: 'pointer' }}
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`Collapse: Move ${collapse.collapseMoveNumber} ${collapse.collapseSan} (-${collapse.winLoss}%)`}
                                  onClick={() =>
                                    onOpenGameAtPly(g.bundle, collapse.collapsePly, g.userSide)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      onOpenGameAtPly(g.bundle, collapse.collapsePly, g.userSide);
                                    }
                                  }}
                                >
                                  <title>{`Collapse: Move ${collapse.collapseMoveNumber} ${collapse.collapseSan} (-${collapse.winLoss}%)`}</title>
                                </circle>
                              )}
                            </svg>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 6. STRENGTHS SECTION */}
                {filteredReport.strength && (
                  <div className="career-panel strength-card">
                    <div className="strength-icon" aria-hidden="true">
                      <Award size={22} color="#81b64c" />
                    </div>
                    <div>
                      <div className="strength-kicker">Your Strength</div>
                      <div className="strength-title">
                        {CATEGORY_META[filteredReport.strength.category].strengthTitle}
                      </div>
                      <div className="strength-copy">
                        {CATEGORY_META[filteredReport.strength.category].strengthCopy} (Only{' '}
                        <strong>{filteredReport.strength.pointsLost.toFixed(1)}</strong> Win% points
                        lost across {filteredReport.strength.totalGames} games.)
                      </div>
                    </div>
                  </div>
                )}

                {/* Blunder Timing Bar Chart */}
                <div className="career-panel">
                  <div className="career-panel-head">
                    <h2>When You Make Mistakes &amp; Blunders</h2>
                    <span className="hint-text">By move number across {activeReport?.totalGames ?? 0} games</span>
                  </div>
                  <div className="bucket-chart">
                    {(activeReport?.blunderBuckets ?? []).map((b) => (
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
            {tab === 'proofs' && activeReport && (
              <MistakeProofsTab
                report={activeReport}
                showFixSet={showFixSet}
                findGame={findGame}
                onToggleFix={toggleProofFix}
                onOpenGameAtPly={onOpenGameAtPly}
                onRetryProof={onRetryProof}
              />
            )}

            {/* TAB 3: OPENINGS & ENDGAMES */}
            {tab === 'openings' && activeReport && (
              <OpeningsEndgamesTab
                report={activeReport}
                showFixSet={showFixSet}
                findGame={findGame}
                onToggleFix={toggleProofFix}
                onOpenGameAtPly={onOpenGameAtPly}
                onRetryProof={onRetryProof}
              />
            )}

            {/* TAB 4: GAME-BY-GAME WALKTHROUGH */}
            {tab === 'games' && activeReport && (
              <GamesWalkthroughTab
                report={activeReport}
                showFixSet={showFixSet}
                findGame={findGame}
                onToggleFix={toggleProofFix}
                onOpenGameAtPly={onOpenGameAtPly}
                onRetryProof={onRetryProof}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
