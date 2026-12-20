# ChessLens — Free Chess Game Analyzer & Coach

A fast, browser-based chess analysis app built with **React + TypeScript + Vite**, **Chessground**, **chess.js**, and **Stockfish 19 WASM**.

Import any game via **PGN**, **Lichess URL**, **Chess.com username**, or **Lichess username** to get Chess.com-style move-by-move coaching, win-probability evaluation, board arrows, accuracy reports, and an interactive **Retry Mistakes** drill—100% free in your browser.

## Features

- **1-Click Game Import:** Paste a PGN or Lichess link, or fetch recent games directly from Chess.com or Lichess public APIs (no login required).
- **Local Stockfish 19 WASM Engine:** Runs `stockfish-19-lite-single.wasm` inside a Web Worker with `MultiPV = 2` so the UI stays smooth.
- **Win% Probability Grading & Accuracy:** Converts centipawns to expected win probability to classify every move (`Book`, `Brilliant !!`, `Great !`, `Best`, `Excellent`, `Good`, `Inaccuracy`, `Mistake`, `Blunder`).
- **Tactical & Positional Detective:** Detects hanging pieces, forks, forced checkmates, material swings, castling, opening development, center control, and ECO opening names.
- **Visual Board Coaching:** Clean `chessground` board (Slate / Classic Green / Warm Wood themes) with auto-drawn best-move & refutation arrows, evaluation bar, and clickable Win% graph.
- **Follow-Up Line Stepper:** Click any move in the opponent's refutation or the engine's best line to step through it directly on the board.
- **Rank-Up Report & Retry Mistakes:** Phase accuracy breakdown (Opening / Middlegame / Endgame), actionable coaching tips, and an interactive drill to replay your mistakes/blunders.
- **Optional AI Coach:** Bring your own Gemini API key in Settings (stored only in your browser) for conversational per-move coaching and match summaries.

## Run Locally

```bash
npm install
npm run dev
```

Then open `http://localhost:5173`.

## Build for Production

```bash
npm run build
npm run preview
```

## Notes

- Stockfish 19 single-threaded lite WASM (`public/stockfish/`) is included so the app works without requiring `Cross-Origin-Opener-Policy` / `SharedArrayBuffer` headers.
- Never commit API keys; optional Gemini API keys are stored strictly in `localStorage`.
