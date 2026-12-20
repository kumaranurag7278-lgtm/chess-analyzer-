export type MoveClass =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export type Side = 'w' | 'b';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface EngineLine {
  pv: string[]; // UCI moves
  sanPv: string[]; // SAN moves converted via chess.js
  scoreCp: number | null; // White perspective
  scoreMate: number | null; // White perspective (+N white mates, -N black mates)
  winChance: number; // White win probability 0..100
  depth: number;
}

export interface PositionAnalysis {
  fen: string;
  lines: EngineLine[]; // Sorted multipv 1, 2
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  winChanceWhite: number; // 0..100
  scoreCpWhite: number | null;
  scoreMateWhite: number | null;
}

export interface TacticalFact {
  kind:
    | 'capture'
    | 'hanging'
    | 'fork'
    | 'pin'
    | 'skewer'
    | 'discovered'
    | 'mate'
    | 'check'
    | 'castle'
    | 'development'
    | 'center'
    | 'promotion'
    | 'passed_pawn'
    | 'sacrifice'
    | 'back_rank'
    | 'king_safety'
    | 'material_loss'
    | 'material_gain'
    | 'tempo'
    | 'book';
  label: string;
  detail: string;
  squares?: string[];
  arrow?: [string, string, 'green' | 'red' | 'yellow' | 'blue'];
}

export interface AnalyzedMove {
  ply: number; // 1-based ply index
  moveNumber: number; // 1-based fullmove number
  side: Side;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  classification: MoveClass;
  winBefore: number; // Side-to-move win% before move (0..100)
  winAfter: number; // Side-to-move win% after move (0..100)
  winLoss: number; // Expected win% lost vs best move (0..100)
  cpWhiteAfter: number | null;
  mateWhiteAfter: number | null;
  whiteWinAfter: number; // White win% after move (0..100)
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  bestLineSan: string[];
  bestLineUci: string[];
  refutationLineSan: string[];
  refutationLineUci: string[];
  secondBestGap: number; // Win% gap between #1 and #2 engine moves before this move
  phase: GamePhase;
  openingName?: string;
  eco?: string;
  facts: TacticalFact[];
  bestFacts: TacticalFact[];
  headline: string;
  explanation: string;
  betterExplanation?: string;
  arrows: Array<{ orig: string; dest: string; brush: 'green' | 'red' | 'deepRed' | 'lightRed' | 'yellow' | 'blue' }>;
  highlights: Array<{ square: string; brush: 'green' | 'red' | 'yellow' | 'blue' }>;
  aiExplanation?: string;
  isCritical: boolean;
}

export interface SideStats {
  accuracy: number;
  openingAccuracy: number | null;
  middlegameAccuracy: number | null;
  endgameAccuracy: number | null;
  counts: Record<MoveClass, number>;
  avgWinLoss: number;
}

export interface RankUpTip {
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  examplePly?: number;
}

export interface GameReport {
  white: SideStats;
  black: SideStats;
  opening: { eco: string; name: string } | null;
  turningPoints: number[]; // ply indices
  tips: Record<Side, RankUpTip[]>;
  aiSummary?: string;
}

export interface GameMeta {
  white: string;
  black: string;
  whiteElo?: string;
  blackElo?: string;
  result: string;
  date?: string;
  event?: string;
  timeControl?: string;
  source?: 'pgn' | 'chesscom' | 'lichess' | 'sample';
  url?: string;
}

export interface LoadedGame {
  meta: GameMeta;
  pgn: string;
  startFen: string;
  fens: string[]; // length = moves.length + 1
  moves: Array<{
    ply: number;
    moveNumber: number;
    side: Side;
    san: string;
    uci: string;
    from: string;
    to: string;
    fenBefore: string;
    fenAfter: string;
    captured?: string;
    promotion?: string;
    flags: string;
  }>;
}

export interface RemoteGameSummary {
  id: string;
  source: 'chesscom' | 'lichess';
  white: string;
  black: string;
  whiteElo?: string;
  blackElo?: string;
  result: string;
  date: string;
  timeControl?: string;
  opening?: string;
  pgn: string;
  url?: string;
}

export type BoardTheme = 'slate' | 'green' | 'wood';

export interface AppSettings {
  depth: 10 | 13 | 16;
  boardTheme: BoardTheme;
  showArrows: boolean;
  showEvalBar: boolean;
  geminiApiKey: string;
  geminiModel: string;
}
