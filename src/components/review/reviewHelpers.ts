import type {
  CareerGameSummary,
  CareerReport,
  MistakeCategory,
  TaggedMistake,
} from '../../types/chess';

export const CATEGORY_META: Record<
  MistakeCategory,
  {
    title: string;
    color: string;
    bigUnit: (count: number) => string;
    strengthTitle: string;
    strengthCopy: string;
  }
> = {
  thrown_win: {
    title: 'Thrown Wins',
    color: '#b01c1c',
    bigUnit: (n) => `${n} winning position${n === 1 ? '' : 's'} thrown away`,
    strengthTitle: 'Closing Out Winning Games',
    strengthCopy: 'When you get ahead, you convert your advantage cleanly without collapsing.',
  },
  opening: {
    title: 'Opening Leaks',
    color: '#d5a47d',
    bigUnit: (n) => `${n} opening mistake${n === 1 ? '' : 's'} costing Win%`,
    strengthTitle: 'Solid Opening Play',
    strengthCopy: 'You reach playable middlegames out of the opening without early traps.',
  },
  tactics: {
    title: 'Tactical Errors',
    color: '#e58f2a',
    bigUnit: (n) => `${n} tactical blunder${n === 1 ? '' : 's'} & missed shot${n === 1 ? '' : 's'}`,
    strengthTitle: 'Sharp Tactical Vision',
    strengthCopy: 'You keep pieces defended and spot tactical shots reliably.',
  },
  endgame: {
    title: 'Endgame Slips',
    color: '#5c8bb0',
    bigUnit: (n) => `${n} endgame error${n === 1 ? '' : 's'}`,
    strengthTitle: 'Strong Endgame Technique',
    strengthCopy: 'Your accuracy holds up well when the queens come off.',
  },
};

export function formatTimeControlLabel(tc?: string): string {
  if (!tc) return 'Unknown';
  const base = parseInt(tc.split('+')[0], 10);
  if (Number.isNaN(base)) return tc;
  if (base < 180) return 'Bullet';
  if (base < 600) return 'Blitz';
  if (base < 1800) return 'Rapid';
  return 'Classical';
}

export function describeMistakeSentence(m: TaggedMistake, game?: CareerGameSummary): string {
  const moveLabel = m.moveNumber
    ? `Move ${m.moveNumber}${game?.userSide === 'b' ? '...' : '.'} ${m.san ?? ''}`
    : `Ply ${m.ply}`;
  const loss = `${m.winLoss.toFixed(1)}% Win% lost`;
  if (m.category === 'thrown_win') {
    return `${moveLabel} collapsed a winning position (${loss})${m.bestMoveSan ? `; ${m.bestMoveSan} kept control` : ''}.`;
  }
  if (m.category === 'opening') {
    return `${moveLabel} left you behind out of the opening (${loss})${m.bestMoveSan ? `; ${m.bestMoveSan} was stronger` : ''}.`;
  }
  if (m.category === 'tactics') {
    const sub =
      m.tacticalSubtype === 'hanging'
        ? 'left a piece hanging'
        : m.tacticalSubtype === 'fork'
          ? 'allowed a fork'
          : 'missed a tactic';
    return `${moveLabel} ${sub} (${loss})${m.bestMoveSan ? `; ${m.bestMoveSan} was best` : ''}.`;
  }
  return `${moveLabel} slipped in the endgame (${loss})${m.bestMoveSan ? `; ${m.bestMoveSan} held the edge` : ''}.`;
}

export function buildCategoryAdvice(category: MistakeCategory, report: CareerReport): string {
  if (category === 'thrown_win') {
    return "When you're ahead, check the opponent's best reply before every move. Scan for checks, captures, and counter-attacks first, and trade down into a safe endgame.";
  }
  if (category === 'opening') {
    const worst = [...report.flaggedOpenings].sort((a, b) => a.avgWinAtPly24 - b.avgWinAtPly24)[0];
    if (worst) {
      const bookNote = worst.firstNonBookMove
        ? ` Focus on Move ${worst.firstNonBookMove.moveNumber}, where you left book with ${worst.firstNonBookMove.san} (-${worst.firstNonBookMove.winLoss.toFixed(1)}% Win%${worst.firstNonBookMove.bestMoveSan ? `; ${worst.firstNonBookMove.bestMoveSan} was stronger` : ''}).`
        : '';
      return `Study the ${worst.name} (${worst.eco}) — you averaged ${worst.avgWinAtPly24}% Win% at move 12 across ${worst.games} games.${bookNote}`;
    }
    return 'Review your opening moves up to move 12, develop knights and bishops toward the center, and castle early before starting flank attacks.';
  }
  if (category === 'tactics') {
    const { hanging, fork, missed } = report.tacticalBreakdown;
    const parts: string[] = [];
    if (hanging.length > 0) parts.push(`${hanging.length} hanging-piece`);
    if (fork.length > 0) parts.push(`${fork.length} fork`);
    if (missed.length > 0) parts.push(`${missed.length} missed-tactic`);
    const summary = parts.length > 0 ? ` (${parts.join(', ')})` : '';
    return `Before every move, do a 2-second blunder check${summary}: make sure no piece worth 3+ is undefended, watch for knight/queen forks, and check if your opponent left a free piece or mate.`;
  }
  const eg = report.endgameAudit;
  const egNote =
    eg.endgameAccuracy !== null &&
    eg.middlegameAccuracy !== null &&
    eg.endgameAccuracy < eg.middlegameAccuracy
      ? ` Your endgame accuracy (${eg.endgameAccuracy}%) is below your middlegame (${eg.middlegameAccuracy}%).`
      : '';
  return `Activate your king immediately in the endgame, keep rooks behind passed pawns, and calculate pawn races carefully.${egNote}`;
}
