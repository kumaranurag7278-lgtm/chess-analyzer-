<div align="center">

# ♞ ckiro

**Client-side chess game review and tactical coaching powered by Stockfish 19 WASM.**

Paste a PGN, drop a Lichess/Chess.com link, or scan your recent games — everything runs directly in your browser.

![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)
![Stockfish](https://img.shields.io/badge/Stockfish-19_WASM-ff5a1f?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)

</div>

---

## Screenshots

| Home | Game Review |
| :---: | :---: |
| ![ckiro home screen](docs/screenshots/home.png) | ![ckiro board review](docs/screenshots/board-review.jpg) |

---

## What It Does

- **Fast Browser Analysis** — Combines **Lichess Cloud Eval** for instant opening lines with **Stockfish 19 WASM** (multi-threaded via `SharedArrayBuffer` when supported, single-threaded fallback everywhere else).
- **Clear Move Coaching** — Grades every move (`Brilliant`, `Great`, `Best`, `Excellent`, `Good`, `Book`, `Inaccuracy`, `Mistake`, `Miss`, `Blunder`) with plain-English explanations, best-move/refutation arrows, and **Key Moments**.
- **Interactive Practice** — **Retry Mistakes** to replay your blunders and **Play from here** against a rating-scaled Stockfish bot.
- **Player Review** — Scans recent Chess.com or Lichess games (or the bundled 10-game demo) to highlight recurring habits by opening and game phase.
- **1-Click Browser Button** — Includes a downloadable Chrome/Edge extension (`public/ckiro-extension.zip`) and Tampermonkey userscript for Chess.com and Lichess.
- **Offline PWA & Exports** — Installable offline PWA with annotated PGN export and shareable PNG summary cards.

---

## Quick Start

```bash
git clone https://github.com/kumaranurag7278-lgtm/chess-analyzer-.git
cd chess-analyzer-
npm install
npm run dev
```

Open `http://localhost:5173`.

## Scripts

```bash
npm test -- --run   # Run unit & smoke tests
npm run build       # Type-check and build production bundle
```

---

## License

Released under the [MIT License](LICENSE).
