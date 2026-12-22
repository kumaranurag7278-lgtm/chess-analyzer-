import type {
  AnalyzedMove,
  GameMeta,
  GameReport,
  LoadedGame,
  MoveClass,
} from '../types/chess';

const CLASS_COLORS: Record<MoveClass, string> = {
  brilliant: '#1BACA6',
  great: '#5C8BB0',
  best: '#81B64C',
  excellent: '#B8BCC4',
  good: '#8EA576',
  book: '#D5A47D',
  inaccuracy: '#F7C631',
  mistake: '#E58F2A',
  miss: '#E0719C',
  blunder: '#B01C1C',
};

const NAG_MAP: Partial<Record<MoveClass, string>> = {
  brilliant: '$3',
  great: '$1',
  inaccuracy: '$6',
  mistake: '$2',
  blunder: '$4',
};

function formatEvalTag(cpWhite: number | null, mateWhite: number | null): string {
  if (mateWhite !== null) {
    return `[%eval #${mateWhite}]`;
  }
  if (cpWhite !== null) {
    return `[%eval ${(cpWhite / 100).toFixed(2)}]`;
  }
  return '';
}

function sanitizeComment(text: string): string {
  return text.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Build a standard PGN string with [%eval ...] annotations, NAGs, and Kairo coach comments.
 */
export function buildAnnotatedPgn(
  game: LoadedGame,
  analyzedMoves: AnalyzedMove[],
  report: GameReport | null
): string {
  const headers: string[] = [
    `[Event "${game.meta.event || 'Casual Game'}"]`,
    `[Site "Kairo"]`,
    `[Date "${game.meta.date || '????.??.??'}"]`,
    `[White "${game.meta.white}"]`,
    `[Black "${game.meta.black}"]`,
    `[Result "${game.meta.result || '*'}"]`,
  ];
  if (game.meta.whiteElo) headers.push(`[WhiteElo "${game.meta.whiteElo}"]`);
  if (game.meta.blackElo) headers.push(`[BlackElo "${game.meta.blackElo}"]`);
  if (report?.opening) {
    headers.push(`[ECO "${report.opening.eco}"]`);
    headers.push(`[Opening "${report.opening.name}"]`);
  }
  if (report) {
    headers.push(`[Annotator "Kairo (White ${report.white.accuracy.toFixed(1)}%, Black ${report.black.accuracy.toFixed(1)}%)"]`);
  }

  const tokens: string[] = [];
  for (let i = 0; i < game.moves.length; i++) {
    const mv = game.moves[i];
    const analyzed = analyzedMoves[i];

    if (mv.side === 'w') {
      tokens.push(`${mv.moveNumber}.`);
    } else if (i === 0) {
      tokens.push(`${mv.moveNumber}...`);
    }

    const nag = analyzed ? NAG_MAP[analyzed.classification] : undefined;
    tokens.push(nag ? `${mv.san} ${nag}` : mv.san);

    if (analyzed) {
      const evalTag = formatEvalTag(analyzed.cpWhiteAfter, analyzed.mateWhiteAfter);
      const isNotable =
        analyzed.classification === 'brilliant' ||
        analyzed.classification === 'great' ||
        analyzed.classification === 'inaccuracy' ||
        analyzed.classification === 'mistake' ||
        analyzed.classification === 'blunder';

      const commentParts: string[] = [];
      if (evalTag) commentParts.push(evalTag);
      if (isNotable && analyzed.explanation) {
        commentParts.push(sanitizeComment(analyzed.explanation));
      }
      if (
        isNotable &&
        analyzed.bestMoveSan &&
        analyzed.bestMoveSan !== analyzed.san
      ) {
        commentParts.push(`Best: ${analyzed.bestMoveSan}`);
      }
      if (commentParts.length > 0) {
        tokens.push(`{ ${commentParts.join(' ')} }`);
      }
    }
  }

  tokens.push(game.meta.result || '*');
  return `${headers.join('\n')}\n\n${tokens.join(' ')}\n`;
}

export function downloadAnnotatedPgn(
  game: LoadedGame,
  analyzedMoves: AnalyzedMove[],
  report: GameReport | null
): void {
  const pgn = buildAnnotatedPgn(game, analyzedMoves, report);
  const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = `${game.meta.white}-vs-${game.meta.black}`
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .toLowerCase();
  a.href = url;
  a.download = `${safeName}-kairo.pgn`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Render a clean 1200x630 shareable PNG summary card onto an HTMLCanvasElement.
 */
export function renderSummaryCardCanvas(
  meta: GameMeta,
  report: GameReport,
  analyzedMoves: AnalyzedMove[]
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Background
  ctx.fillStyle = '#151A22';
  ctx.fillRect(0, 0, 1200, 630);

  // Header
  ctx.fillStyle = '#E7EAEF';
  ctx.font = '600 30px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText('Kairo', 48, 64);

  ctx.fillStyle = '#8C97A6';
  ctx.font = '500 18px "Instrument Sans", system-ui, sans-serif';
  const subtitle = report.opening
    ? `${report.opening.eco} · ${report.opening.name}`
    : `${analyzedMoves.length} half-moves`;
  ctx.fillText(subtitle, 140, 63);

  // Result pill
  drawRoundedRect(ctx, 1060, 36, 92, 36, 4);
  ctx.fillStyle = '#232C38';
  ctx.fill();
  ctx.strokeStyle = '#3B4657';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#E7EAEF';
  ctx.font = '600 16px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(meta.result || '*', 1106, 60);
  ctx.textAlign = 'left';

  // Two player cards
  const players = [
    { x: 48, label: 'White', name: meta.white, elo: meta.whiteElo, stats: report.white },
    { x: 616, label: 'Black', name: meta.black, elo: meta.blackElo, stats: report.black },
  ];

  const classes: Array<{ key: MoveClass; label: string }> = [
    { key: 'brilliant', label: 'Brilliant' },
    { key: 'great', label: 'Great' },
    { key: 'best', label: 'Best' },
    { key: 'excellent', label: 'Excellent' },
    { key: 'good', label: 'Good' },
    { key: 'book', label: 'Book' },
    { key: 'inaccuracy', label: 'Inaccuracy' },
    { key: 'mistake', label: 'Mistake' },
    { key: 'miss', label: 'Miss' },
    { key: 'blunder', label: 'Blunder' },
  ];

  for (const p of players) {
    drawRoundedRect(ctx, p.x, 104, 536, 332, 10);
    ctx.fillStyle = '#1C232D';
    ctx.fill();
    ctx.strokeStyle = '#2D3644';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#8C97A6';
    ctx.font = '500 15px "Instrument Sans", system-ui, sans-serif';
    ctx.fillText(p.label, p.x + 24, 140);

    ctx.fillStyle = '#E7EAEF';
    ctx.font = '600 22px "Instrument Sans", system-ui, sans-serif';
    const title = p.elo ? `${p.name} (${p.elo})` : p.name;
    ctx.fillText(title.slice(0, 28), p.x + 24, 172);

    ctx.fillStyle = '#E7EEF7';
    ctx.font = '600 44px "IBM Plex Mono", monospace';
    ctx.fillText(`${p.stats.accuracy.toFixed(1)}%`, p.x + 24, 232);

    ctx.fillStyle = '#8C97A6';
    ctx.font = '400 14px "Instrument Sans", system-ui, sans-serif';
    ctx.fillText(`Avg Win% loss: ${p.stats.avgWinLoss.toFixed(1)}%`, p.x + 24, 258);

    // 10-class counts grid (2 cols x 5 rows)
    classes.forEach((cls, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = p.x + 24 + col * 248;
      const cy = 286 + row * 30;

      ctx.beginPath();
      ctx.arc(cx + 8, cy - 5, 7, 0, Math.PI * 2);
      ctx.fillStyle = CLASS_COLORS[cls.key];
      ctx.fill();

      ctx.fillStyle = '#B2BAC6';
      ctx.font = '500 16px "Instrument Sans", system-ui, sans-serif';
      ctx.fillText(cls.label, cx + 26, cy);

      ctx.fillStyle = '#E7EAEF';
      ctx.font = '600 16px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(String(p.stats.counts[cls.key] ?? 0), cx + 220, cy);
      ctx.textAlign = 'left';
    });
  }

  // Key moment footer box
  drawRoundedRect(ctx, 48, 464, 1104, 118, 10);
  ctx.fillStyle = '#1C232D';
  ctx.fill();
  ctx.strokeStyle = '#2D3644';
  ctx.stroke();

  const keyMove = [...analyzedMoves].sort((a, b) => b.winLoss - a.winLoss)[0] ?? null;
  ctx.fillStyle = '#8C97A6';
  ctx.font = '500 14px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText('Key turning point', 72, 496);

  if (keyMove) {
    ctx.fillStyle = CLASS_COLORS[keyMove.classification];
    ctx.font = '600 22px "Instrument Sans", system-ui, sans-serif';
    const sideLabel = keyMove.side === 'w' ? 'White' : 'Black';
    ctx.fillText(
      `Move ${keyMove.moveNumber} (${sideLabel}): ${keyMove.san} — ${keyMove.classification}`,
      72,
      530
    );
    ctx.fillStyle = '#B2BAC6';
    ctx.font = '400 16px "Instrument Sans", system-ui, sans-serif';
    const detail = keyMove.bestMoveSan && keyMove.bestMoveSan !== keyMove.san
      ? `${keyMove.headline} (Best: ${keyMove.bestMoveSan})`
      : keyMove.headline;
    ctx.fillText(detail.slice(0, 95), 72, 560);
  } else {
    ctx.fillStyle = '#E7EAEF';
    ctx.font = '500 18px "Instrument Sans", system-ui, sans-serif';
    ctx.fillText('Clean game reviewed with Kairo', 72, 534);
  }

  return canvas;
}

export function downloadSummaryCardPng(
  meta: GameMeta,
  report: GameReport,
  analyzedMoves: AnalyzedMove[]
): void {
  const canvas = renderSummaryCardCanvas(meta, report, analyzedMoves);
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  const safeName = `${meta.white}-vs-${meta.black}`
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .toLowerCase();
  a.href = url;
  a.download = `${safeName}-kairo-summary.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
