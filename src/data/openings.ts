import { Chess } from 'chess.js';

export interface OpeningEntry {
  eco: string;
  name: string;
  moves: string; // Space-separated SAN moves without move numbers
}

export const OPENING_BOOK: OpeningEntry[] = [
  // Open Games (1. e4 e5)
  { eco: 'C20', name: "King's Pawn Opening", moves: 'e4 e5' },
  { eco: 'C21', name: 'Center Game', moves: 'e4 e5 d4 exd4' },
  { eco: 'C22', name: 'Center Game Accepted', moves: 'e4 e5 d4 exd4 Qxd4 Nc6' },
  { eco: 'C21', name: 'Danish Gambit', moves: 'e4 e5 d4 exd4 c3' },
  { eco: 'C23', name: "Bishop's Opening", moves: 'e4 e5 Bc4' },
  { eco: 'C24', name: "Bishop's Opening: Berlin Defense", moves: 'e4 e5 Bc4 Nf6' },
  { eco: 'C25', name: 'Vienna Game', moves: 'e4 e5 Nc3' },
  { eco: 'C26', name: 'Vienna Game: Falkbeer Variation', moves: 'e4 e5 Nc3 Nf6' },
  { eco: 'C28', name: 'Vienna Game: Main Line', moves: 'e4 e5 Nc3 Nf6 Bc4' },
  { eco: 'C29', name: 'Vienna Gambit', moves: 'e4 e5 Nc3 Nf6 f4' },
  { eco: 'C30', name: "King's Gambit", moves: 'e4 e5 f4' },
  { eco: 'C33', name: "King's Gambit Accepted", moves: 'e4 e5 f4 exf4' },
  { eco: 'C40', name: "King's Knight Opening", moves: 'e4 e5 Nf3' },
  { eco: 'C40', name: "King's Knight Opening", moves: 'e4 e5 Nf3 Nc6' },
  { eco: 'C40', name: 'Wayward Queen Attack', moves: 'e4 e5 Qh5' },
  { eco: 'C40', name: "Scholar's Mate Setup", moves: 'e4 e5 Qh5 Nc6 Bc4' },
  { eco: 'C40', name: "Scholar's Mate Trap", moves: 'e4 e5 Qh5 Nc6 Bc4 g6' },
  { eco: 'C41', name: 'Philidor Defense', moves: 'e4 e5 Nf3 d6' },
  { eco: 'C41', name: 'Philidor Defense: Exchange', moves: 'e4 e5 Nf3 d6 d4 exd4' },
  { eco: 'C41', name: 'Philidor Defense: Opera Game', moves: 'e4 e5 Nf3 d6 d4 Bg4' },
  { eco: 'C42', name: 'Petrov Defense', moves: 'e4 e5 Nf3 Nf6' },
  { eco: 'C42', name: 'Petrov Defense: Classical', moves: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4' },
  { eco: 'C42', name: 'Stafford Gambit', moves: 'e4 e5 Nf3 Nf6 Nxe5 Nc6' },
  { eco: 'C44', name: 'Ponziani Opening', moves: 'e4 e5 Nf3 Nc6 c3' },
  { eco: 'C44', name: 'Scotch Game', moves: 'e4 e5 Nf3 Nc6 d4' },
  { eco: 'C45', name: 'Scotch Game: Classical', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4' },
  { eco: 'C45', name: 'Scotch Game: Classical Main Line', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5' },
  { eco: 'C45', name: 'Scotch Game: Schmidt Variation', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6' },
  { eco: 'C46', name: 'Three Knights Opening', moves: 'e4 e5 Nf3 Nc6 Nc3' },
  { eco: 'C47', name: 'Four Knights Game', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6' },
  { eco: 'C48', name: 'Four Knights: Spanish', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5' },
  { eco: 'C49', name: 'Four Knights: Symmetrical', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4' },
  { eco: 'C50', name: 'Italian Game', moves: 'e4 e5 Nf3 Nc6 Bc4' },
  { eco: 'C50', name: 'Giuoco Piano', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5' },
  { eco: 'C50', name: 'Giuoco Pianissimo', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3' },
  { eco: 'C50', name: 'Italian Game: Giuoco Pianissimo', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3' },
  { eco: 'C51', name: 'Evans Gambit', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4' },
  { eco: 'C53', name: 'Giuoco Piano: Main Line', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3' },
  { eco: 'C54', name: 'Giuoco Piano: Classical', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6' },
  { eco: 'C54', name: 'Giuoco Piano: Classical', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4' },
  { eco: 'C54', name: 'Giuoco Piano: Classical', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4' },
  { eco: 'C54', name: 'Giuoco Piano: Classical', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4' },
  { eco: 'C54', name: 'Giuoco Piano: Main Line', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+' },
  { eco: 'C55', name: 'Two Knights Defense', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6' },
  { eco: 'C55', name: 'Italian: Two Knights Modern', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3' },
  { eco: 'C57', name: 'Fried Liver Setup', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5' },
  { eco: 'C57', name: 'Two Knights: Traxler Counterattack', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5' },
  { eco: 'C57', name: 'Fried Liver Attack', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7' },
  { eco: 'C58', name: 'Two Knights: Polerio Defense', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5' },
  { eco: 'C60', name: 'Ruy Lopez', moves: 'e4 e5 Nf3 Nc6 Bb5' },
  { eco: 'C65', name: 'Ruy Lopez: Berlin Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6' },
  { eco: 'C68', name: 'Ruy Lopez: Exchange Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6' },
  { eco: 'C70', name: 'Ruy Lopez: Morphy Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 a6' },
  { eco: 'C70', name: 'Ruy Lopez: Closed Setup', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4' },
  { eco: 'C78', name: 'Ruy Lopez: Closed', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6' },
  { eco: 'C84', name: 'Ruy Lopez: Closed Main Line', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O' },
  { eco: 'C88', name: 'Ruy Lopez: Marshall Setup', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O' },

  // Semi-Open Games (1. e4 non-e5)
  { eco: 'B00', name: "King's Pawn Opening", moves: 'e4' },
  { eco: 'B01', name: 'Scandinavian Defense', moves: 'e4 d5' },
  { eco: 'B01', name: 'Scandinavian: Main Line', moves: 'e4 d5 exd5 Qxd5' },
  { eco: 'B01', name: 'Scandinavian: Qd6 / Qa5', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5' },
  { eco: 'B01', name: 'Scandinavian: Modern', moves: 'e4 d5 exd5 Nf6' },
  { eco: 'B02', name: 'Alekhine Defense', moves: 'e4 Nf6' },
  { eco: 'B06', name: 'Modern Defense', moves: 'e4 g6' },
  { eco: 'B07', name: 'Pirc Defense', moves: 'e4 d6 d4 Nf6' },
  { eco: 'B07', name: 'Pirc Defense: Main Line', moves: 'e4 d6 d4 Nf6 Nc3 g6' },
  { eco: 'B10', name: 'Caro-Kann Defense', moves: 'e4 c6' },
  { eco: 'B10', name: 'Caro-Kann: Two Knights Attack', moves: 'e4 c6 Nf3 d5 Nc3' },
  { eco: 'B12', name: 'Caro-Kann: Advance', moves: 'e4 c6 d4 d5 e5' },
  { eco: 'B12', name: 'Caro-Kann: Advance Main Line', moves: 'e4 c6 d4 d5 e5 Bf5' },
  { eco: 'B13', name: 'Caro-Kann: Exchange', moves: 'e4 c6 d4 d5 exd5 cxd5' },
  { eco: 'B14', name: 'Caro-Kann: Panov Attack', moves: 'e4 c6 d4 d5 exd5 cxd5 c4' },
  { eco: 'B15', name: 'Caro-Kann: Classical/Tartakower', moves: 'e4 c6 d4 d5 Nc3' },
  { eco: 'B18', name: 'Caro-Kann: Classical Variation', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' },
  { eco: 'B20', name: 'Sicilian Defense', moves: 'e4 c5' },
  { eco: 'B21', name: 'Sicilian: Smith-Morra Gambit', moves: 'e4 c5 d4 cxd4 c3' },
  { eco: 'B22', name: 'Sicilian: Alapin Variation', moves: 'e4 c5 c3' },
  { eco: 'B22', name: 'Sicilian: Alapin 2...d5', moves: 'e4 c5 c3 d5 exd5 Qxd5' },
  { eco: 'B22', name: 'Sicilian: Alapin 2...Nf6', moves: 'e4 c5 c3 Nf6' },
  { eco: 'B23', name: 'Sicilian: Closed', moves: 'e4 c5 Nc3' },
  { eco: 'B23', name: 'Sicilian: Grand Prix Setup', moves: 'e4 c5 Nc3 Nc6 f4' },
  { eco: 'B27', name: 'Sicilian: Open', moves: 'e4 c5 Nf3' },
  { eco: 'B30', name: 'Sicilian: Rossolimo Setup', moves: 'e4 c5 Nf3 Nc6' },
  { eco: 'B31', name: 'Sicilian: Rossolimo Attack', moves: 'e4 c5 Nf3 Nc6 Bb5' },
  { eco: 'B32', name: 'Sicilian: Open Accelerated', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4' },
  { eco: 'B33', name: 'Sicilian: Kalashnikov / Lasker-Pelikan', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e5 Nb5 d6' },
  { eco: 'B33', name: 'Sicilian: Sveshnikov', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5' },
  { eco: 'B35', name: 'Sicilian: Accelerated Dragon', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6' },
  { eco: 'B40', name: 'Sicilian: Kan / Taimanov Setup', moves: 'e4 c5 Nf3 e6' },
  { eco: 'B44', name: 'Sicilian: Taimanov', moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6' },
  { eco: 'B50', name: 'Sicilian: Classical/Najdorf Setup', moves: 'e4 c5 Nf3 d6' },
  { eco: 'B51', name: 'Sicilian: Moscow Variation', moves: 'e4 c5 Nf3 d6 Bb5+' },
  { eco: 'B70', name: 'Sicilian: Dragon Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6' },
  { eco: 'B90', name: 'Sicilian: Najdorf Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6' },
  { eco: 'C00', name: 'French Defense', moves: 'e4 e6' },
  { eco: 'C01', name: 'French: Exchange Variation', moves: 'e4 e6 d4 d5 exd5' },
  { eco: 'C02', name: 'French: Advance Variation', moves: 'e4 e6 d4 d5 e5' },
  { eco: 'C02', name: 'French: Advance Main Line', moves: 'e4 e6 d4 d5 e5 c5' },
  { eco: 'C03', name: 'French: Tarrasch Variation', moves: 'e4 e6 d4 d5 Nd2' },
  { eco: 'C11', name: 'French: Classical Variation', moves: 'e4 e6 d4 d5 Nc3 Nf6' },
  { eco: 'C15', name: 'French: Winawer Variation', moves: 'e4 e6 d4 d5 Nc3 Bb4' },

  // Queen's Pawn Games (1. d4)
  { eco: 'A40', name: "Queen's Pawn Opening", moves: 'd4' },
  { eco: 'A45', name: 'Trompowsky Attack', moves: 'd4 Nf6 Bg5' },
  { eco: 'A50', name: 'Indian Defense', moves: 'd4 Nf6' },
  { eco: 'A52', name: 'Budapest Gambit', moves: 'd4 Nf6 c4 e5' },
  { eco: 'A57', name: 'Benko Gambit', moves: 'd4 Nf6 c4 c5 d5 b5' },
  { eco: 'A80', name: 'Dutch Defense', moves: 'd4 f5' },
  { eco: 'D00', name: "Queen's Pawn Game", moves: 'd4 d5' },
  { eco: 'D00', name: 'Jobava London System', moves: 'd4 d5 Nc3 Nf6 Bf4' },
  { eco: 'D00', name: 'Blackmar-Diemer Gambit', moves: 'd4 d5 e4' },
  { eco: 'D02', name: 'London System', moves: 'd4 d5 Bf4' },
  { eco: 'D02', name: 'London System', moves: 'd4 d5 Bf4 Nf6' },
  { eco: 'D02', name: 'London System', moves: 'd4 d5 Nf3 Nf6 Bf4' },
  { eco: 'D02', name: 'London System: Main Line', moves: 'd4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6' },
  { eco: 'D02', name: 'London System: Classical', moves: 'd4 d5 Bf4 c5 e3 Nc6 c3 Nf6' },
  { eco: 'D04', name: 'Colle System', moves: 'd4 d5 Nf3 Nf6 e3' },
  { eco: 'D06', name: "Queen's Gambit", moves: 'd4 d5 c4' },
  { eco: 'D07', name: "Queen's Gambit: Chigorin", moves: 'd4 d5 c4 Nc6' },
  { eco: 'D08', name: "Queen's Gambit: Albin Countergambit", moves: 'd4 d5 c4 e5' },
  { eco: 'D10', name: 'Slav Defense', moves: 'd4 d5 c4 c6' },
  { eco: 'D15', name: 'Slav Defense: Main Line', moves: 'd4 d5 c4 c6 Nf3 Nf6' },
  { eco: 'D20', name: "Queen's Gambit Accepted", moves: 'd4 d5 c4 dxc4' },
  { eco: 'D30', name: "Queen's Gambit Declined", moves: 'd4 d5 c4 e6' },
  { eco: 'D31', name: "Queen's Gambit Declined: 3. Nc3", moves: 'd4 d5 c4 e6 Nc3' },
  { eco: 'D35', name: "Queen's Gambit Declined: Exchange", moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5' },
  { eco: 'D37', name: "Queen's Gambit Declined: Classical", moves: 'd4 d5 c4 e6 Nc3 Nf6 Nf3' },
  { eco: 'D43', name: 'Semi-Slav Defense', moves: 'd4 d5 c4 e6 Nc3 Nf6 Nf3 c6' },
  { eco: 'D80', name: 'Grünfeld Defense', moves: 'd4 Nf6 c4 g6 Nc3 d5' },
  { eco: 'E00', name: 'Catalan Opening', moves: 'd4 Nf6 c4 e6 g3' },
  { eco: 'E20', name: 'Nimzo-Indian Defense', moves: 'd4 Nf6 c4 e6 Nc3 Bb4' },
  { eco: 'E60', name: "King's Indian Defense", moves: 'd4 Nf6 c4 g6' },
  { eco: 'E62', name: "King's Indian: Fianchetto", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 Nf3 d6 g3' },
  { eco: 'E70', name: "King's Indian: Classical", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6' },
  { eco: 'E80', name: "King's Indian: Sämisch", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3' },
  { eco: 'A48', name: 'London System (vs Indian)', moves: 'd4 Nf6 Bf4' },
  { eco: 'A46', name: 'London System (vs Nf6)', moves: 'd4 Nf6 Nf3 e6 Bf4' },
  { eco: 'A46', name: 'Torre Attack', moves: 'd4 Nf6 Nf3 e6 Bg5' },

  // Flank Openings
  { eco: 'A00', name: 'Bird Opening', moves: 'f4' },
  { eco: 'A01', name: 'Nimzowitsch-Larsen Attack', moves: 'b3' },
  { eco: 'A04', name: 'Réti Opening', moves: 'Nf3' },
  { eco: 'A05', name: 'Réti: King’s Indian Attack', moves: 'Nf3 Nf6 g3' },
  { eco: 'A06', name: 'Réti / Tennison Setup', moves: 'Nf3 d5' },
  { eco: 'A09', name: 'Réti Opening: Main Line', moves: 'Nf3 d5 c4' },
  { eco: 'A10', name: 'English Opening', moves: 'c4' },
  { eco: 'A15', name: 'English Opening: Anglo-Indian', moves: 'c4 Nf6' },
  { eco: 'A20', name: 'English Opening: Reversed Sicilian', moves: 'c4 e5' },
  { eco: 'A30', name: 'English Opening: Symmetrical', moves: 'c4 c5' },
];

export function fenPositionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

// Build fast lookup maps lazily on first lookup so module import does zero Chess() work
const OPENING_MAP = new Map<string, { eco: string; name: string }>();
const PREFIX_MAP = new Map<string, { eco: string; name: string }>();
const FEN_OPENING_MAP = new Map<string, { eco: string; name: string }>();
const FEN_PREFIX_MAP = new Map<string, { eco: string; name: string }>();
let mapsInitialized = false;

function ensureOpeningMaps(): void {
  if (mapsInitialized) return;
  mapsInitialized = true;

  for (const entry of OPENING_BOOK) {
    const info = { eco: entry.eco, name: entry.name };
    OPENING_MAP.set(entry.moves, info);

    const tokens = entry.moves.split(' ');
    const chess = new Chess();
    for (let i = 0; i < tokens.length; i++) {
      try {
        chess.move(tokens[i]);
      } catch {
        break;
      }
      const fKey = fenPositionKey(chess.fen());
      if (i === tokens.length - 1) {
        if (!FEN_OPENING_MAP.has(fKey)) {
          FEN_OPENING_MAP.set(fKey, info);
        }
      } else {
        const prefix = tokens.slice(0, i + 1).join(' ');
        if (!PREFIX_MAP.has(prefix)) {
          PREFIX_MAP.set(prefix, info);
        }
        if (!FEN_PREFIX_MAP.has(fKey)) {
          FEN_PREFIX_MAP.set(fKey, info);
        }
      }
    }
  }
}

export function matchOpeningAtPly(
  sansUpToPly: string[],
  fenAfter?: string
): {
  eco: string;
  name: string;
  isExactBook: boolean;
} | null {
  ensureOpeningMaps();
  const key = sansUpToPly.join(' ');
  const exact = OPENING_MAP.get(key);
  if (exact) {
    return { ...exact, isExactBook: true };
  }

  const fKey = fenAfter ? fenPositionKey(fenAfter) : null;
  if (fKey) {
    const fenExact = FEN_OPENING_MAP.get(fKey);
    if (fenExact) {
      return { ...fenExact, isExactBook: true };
    }
  }

  const prefix = PREFIX_MAP.get(key);
  if (prefix) {
    return { ...prefix, isExactBook: false };
  }

  if (fKey) {
    const fenPrefix = FEN_PREFIX_MAP.get(fKey);
    if (fenPrefix) {
      return { ...fenPrefix, isExactBook: false };
    }
  }

  return null;
}

export function findDeepestOpening(
  allSans: string[],
  fens?: string[]
): {
  eco: string;
  name: string;
  lastBookPly: number;
} | null {
  ensureOpeningMaps();
  let best: { eco: string; name: string; lastBookPly: number } | null = null;
  for (let i = 1; i <= Math.min(allSans.length, 20); i++) {
    const key = allSans.slice(0, i).join(' ');
    const fenAfter = fens?.[i];
    const hit =
      OPENING_MAP.get(key) ??
      (fenAfter ? FEN_OPENING_MAP.get(fenPositionKey(fenAfter)) : undefined);
    if (hit) {
      best = { ...hit, lastBookPly: i };
    }
  }
  return best;
}
