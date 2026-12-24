import { useMemo } from 'react';
import type { AnalyzedMove, Side } from '../types/chess';
import { CLASS_META, scoreToWhiteWinChance } from '../lib/evalMath';

interface EvalGraphProps {
  analyzedMoves: AnalyzedMove[];
  currentPly: number;
  startWinWhite: number;
  avgRating?: number | null;
  reviewSide?: Side | null;
  onSelectPly: (ply: number) => void;
}

export function EvalGraph({
  analyzedMoves,
  currentPly,
  startWinWhite,
  avgRating = null,
  reviewSide = null,
  onSelectPly,
}: EvalGraphProps) {
  const width = 560;
  const height = 150;
  const totalPlies = analyzedMoves.length;
  const totalFullMoves = Math.max(1, Math.ceil(totalPlies / 2));
  const midFullMove = Math.max(1, Math.round(totalFullMoves / 2));

  const { areaPath, linePath, points } = useMemo(() => {
    const vals = [
      startWinWhite,
      ...analyzedMoves.map((m) =>
        m.cpWhiteAfter !== null || m.mateWhiteAfter !== null
          ? scoreToWhiteWinChance(m.cpWhiteAfter, m.mateWhiteAfter, avgRating)
          : m.whiteWinAfter
      ),
    ];
    const stepX = totalPlies > 0 ? width / totalPlies : width;
    const pts = vals.map((w, idx) => ({
      ply: idx,
      x: idx * stepX,
      y: height - (Math.max(0, Math.min(100, w)) / 100) * height,
      win: w,
    }));

    const line = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const area = `${line} L ${width} ${height} L 0 ${height} Z`;
    return { areaPath: area, linePath: line, points: pts };
  }, [analyzedMoves, avgRating, startWinWhite, totalPlies]);

  if (analyzedMoves.length === 0) return null;

  const currentPoint = points[Math.min(currentPly, points.length - 1)];

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ply = Math.round(relX * totalPlies);
    onSelectPly(Math.max(0, Math.min(totalPlies, ply)));
  };

  const markerMoves = analyzedMoves.filter((m) => {
    if (reviewSide && m.side !== reviewSide) return null;
    return (
      m.classification === 'brilliant' ||
      m.classification === 'great' ||
      m.classification === 'miss' ||
      m.classification === 'mistake' ||
      m.classification === 'blunder'
    );
  });

  return (
    <div className="eval-graph-card">
      <div className="eval-graph-header">
        <span>White Win Probability (%)</span>
        <span className="hint-text">Click anywhere to jump to a move</span>
      </div>
      <div className="eval-graph-body">
        <div className="eval-graph-yaxis" aria-hidden="true">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <div className="eval-graph-plot">
          <div className="eval-graph-canvas">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              preserveAspectRatio="none"
              className="eval-graph-svg"
              onClick={handleClick}
              role="img"
              aria-label="Evaluation win probability chart"
            >
              <rect x="0" y="0" width={width} height={height} fill="var(--bg)" rx="4" />
              <path d={areaPath} fill="var(--text)" fillOpacity="0.14" />
              {/* Marked 50% equality reference line */}
              <line
                x1="0"
                y1={height / 2}
                x2={width}
                y2={height / 2}
                stroke="var(--line-strong)"
                strokeWidth="1.4"
                strokeDasharray="4 4"
              />
              <path d={linePath} fill="none" stroke="var(--brand)" strokeWidth="2" />

              {/* Current ply indicator */}
              {currentPoint && (
                <line
                  x1={currentPoint.x}
                  y1="0"
                  x2={currentPoint.x}
                  y2={height}
                  stroke="var(--c-brilliant)"
                  strokeWidth="1.6"
                />
              )}
            </svg>

            <span className="eval-graph-50-tag" aria-hidden="true">
              50%
            </span>

            {/* Crisp non-distorted dots for brilliant, great, miss, mistake, and blunder */}
            {markerMoves.map((m) => {
              const pt = points[m.ply];
              if (!pt) return null;
              const meta = CLASS_META[m.classification];
              const isBig = m.classification === 'blunder' || m.classification === 'brilliant';
              return (
                <button
                  key={m.ply}
                  type="button"
                  className={`eval-graph-dot ${isBig ? 'large' : ''}`}
                  style={{
                    left: `${(pt.x / width) * 100}%`,
                    top: `${(pt.y / height) * 100}%`,
                    backgroundColor: meta.color,
                  }}
                  title={`Move ${m.moveNumber}: ${m.san} (${meta.label})`}
                  aria-label={`Move ${m.moveNumber}: ${m.san} (${meta.label})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPly(m.ply);
                  }}
                />
              );
            })}

            {currentPoint && (
              <span
                className="eval-graph-cursor-dot"
                style={{
                  left: `${(currentPoint.x / width) * 100}%`,
                  top: `${(currentPoint.y / height) * 100}%`,
                }}
                aria-hidden="true"
              />
            )}
          </div>
          <div className="eval-graph-xaxis" aria-hidden="true">
            <span>Move 1</span>
            {totalFullMoves > 2 && <span>Move {midFullMove}</span>}
            <span>Move {totalFullMoves}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
