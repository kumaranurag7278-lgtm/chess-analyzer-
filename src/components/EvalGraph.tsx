import { useMemo } from 'react';
import type { AnalyzedMove, Side } from '../types/chess';
import { CLASS_META } from '../lib/evalMath';

interface EvalGraphProps {
  analyzedMoves: AnalyzedMove[];
  currentPly: number;
  startWinWhite: number;
  reviewSide?: Side | null;
  onSelectPly: (ply: number) => void;
}

export function EvalGraph({
  analyzedMoves,
  currentPly,
  startWinWhite,
  reviewSide = null,
  onSelectPly,
}: EvalGraphProps) {
  const width = 560;
  const height = 76;
  const totalPlies = analyzedMoves.length;

  const { areaPath, linePath, points } = useMemo(() => {
    const vals = [startWinWhite, ...analyzedMoves.map((m) => m.whiteWinAfter)];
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
  }, [analyzedMoves, startWinWhite, totalPlies]);

  if (analyzedMoves.length === 0) return null;

  const currentPoint = points[Math.min(currentPly, points.length - 1)];

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ply = Math.round(relX * totalPlies);
    onSelectPly(Math.max(0, Math.min(totalPlies, ply)));
  };

  return (
    <div className="eval-graph-card">
      <div className="eval-graph-header">
        <span>Win Probability Graph</span>
        <span className="hint-text">Click anywhere to jump to a move</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="eval-graph-svg"
        onClick={handleClick}
        role="img"
        aria-label="Evaluation win probability chart"
      >
        <rect x="0" y="0" width={width} height={height} fill="#16161b" rx="4" />
        <path d={areaPath} fill="#f4f4f2" fillOpacity="0.92" />
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="#75716b"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <path d={linePath} fill="none" stroke="#81b64c" strokeWidth="1.8" />

        {/* Highlight brilliant, great, mistake, and blunder moves */}
        {analyzedMoves.map((m) => {
          if (reviewSide && m.side !== reviewSide) return null;
          if (
            m.classification !== 'brilliant' &&
            m.classification !== 'great' &&
            m.classification !== 'mistake' &&
            m.classification !== 'blunder'
          ) {
            return null;
          }
          const pt = points[m.ply];
          if (!pt) return null;
          const meta = CLASS_META[m.classification];
          return (
            <circle
              key={m.ply}
              cx={pt.x}
              cy={pt.y}
              r={m.classification === 'blunder' || m.classification === 'brilliant' ? 3.8 : 3.1}
              fill={meta.color}
              stroke="#0b0f17"
              strokeWidth="1.2"
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectPly(m.ply);
              }}
            >
              <title>{`Move ${m.moveNumber}: ${m.san} (${meta.label})`}</title>
            </circle>
          );
        })}

        {/* Current ply indicator */}
        {currentPoint && (
          <>
            <line
              x1={currentPoint.x}
              y1="0"
              x2={currentPoint.x}
              y2={height}
              stroke="#10b981"
              strokeWidth="1.5"
            />
            <circle
              cx={currentPoint.x}
              cy={currentPoint.y}
              r="4.2"
              fill="#10b981"
              stroke="#0b0f17"
              strokeWidth="1.5"
            />
          </>
        )}
      </svg>
    </div>
  );
}
