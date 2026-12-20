export interface SampleGame {
  id: string;
  title: string;
  subtitle: string;
  pgn: string;
}

export const SAMPLE_GAMES: SampleGame[] = [
  {
    id: 'opera-game',
    title: 'The Opera Game (1858)',
    subtitle: 'Morphy vs Duke & Count • Classic tactics & queen sacrifice',
    pgn: `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8
13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  {
    id: 'club-tactics',
    title: 'Italian Game Blunder & Comeback',
    subtitle: 'Typical 1200-level game • Forks, hanging pieces & missed mate',
    pgn: `[Event "Rapid Match"]
[Site "Local Sample"]
[Date "2026.12.18"]
[White "You"]
[Black "Opponent"]
[Result "1-0"]
[WhiteElo "1180"]
[BlackElo "1210"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4
8. O-O Nxc3 9. bxc3 Bxc3 10. Qb3 Bxa1 11. Bxf7+ Kf8 12. Bg5 Nxd4 13. Qa3+ Kxf7
14. Bxd8 Rxd8 15. Rxa1 Ne6 16. Re1 d6 17. Qb3 Re8 18. Ng5+ Kf6 19. Nxe6 Bxe6
20. Qf3+ Ke7 21. Qxb7 Kd7 22. Rc1 Rac8 23. Qxa7 1-0`,
  },
  {
    id: 'scholars-trap',
    title: 'Scholar’s Mate Defense',
    subtitle: 'Short instructive game • Punishing early queen attacks',
    pgn: `[Event "Blitz Game"]
[Site "Local Sample"]
[Date "2026.12.15"]
[White "EarlyQueen"]
[Black "Defender"]
[Result "0-1"]
[WhiteElo "950"]
[BlackElo "1020"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 4. Qf3 Nf6 5. g4 Nd4 6. Qd1 d5 7. exd5 Bxg4
8. f3 Bf5 9. d3 Nxd5 10. c3 Qh4+ 11. Kf1 Bh3+ 12. Nxh3 Qxh3+ 13. Kf2 Qh4+
14. Kg2 Nf4+ 15. Bxf4 Qxf4 16. cxd4 0-1`,
  },
];
