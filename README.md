# ckiro

A fast, client-side chess game analyzer and tactical coach running directly in your browser with Stockfish 19 WASM, Lichess Cloud Eval, and `chessground`.

![ckiro home screen](docs/screenshots/home.png)

![Board review, move classifications, win probability graph, and coach](docs/screenshots/board-review.jpg)

## Features

- **In-browser Stockfish 19 WASM + Lichess Cloud Eval:** Instant evaluations for common openings and parallel multi-threaded Stockfish analysis where supported (`SharedArrayBuffer`), with single-threaded fallback everywhere else.
- **Move Classification & Coach:** Grades every move (`Brilliant`, `Great`, `Best`, `Excellent`, `Good`, `Book`, `Inaccuracy`, `Mistake`, `Miss`, `Blunder`) with plain-English explanations, best-move/refutation arrows, and Key Moments.
- **Interactive Drills:** **Retry Mistakes** to replay your blunders and **Play from here** against a rating-scaled Stockfish bot.
- **Player Review:** Scan recent games from Chess.com or Lichess (or try the bundled 10-game demo) to spot recurring habits by opening and game phase.
- **1-Click Browser Button:** Chrome/Edge extension (`public/ckiro-extension.zip`) and Tampermonkey userscript for Chess.com and Lichess game pages.
- **Offline PWA & Exports:** Installable offline PWA with PGN annotation export and shareable PNG summary cards.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Tests & Build

```bash
npm test -- --run
npm run build
```

## License

[MIT](LICENSE)
