# Kairo — Free Chess Game Analyzer & Coach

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

## How the Player Review works

Player Review scans your last 5–15 games locally with Stockfish WASM, converts centipawns to Win% from your perspective, and ranks your weaknesses by **total Win% points lost** (not by how often an error occurred).

### The Four Criteria & Thresholds

1. **Thrown Wins:** A game counts if you reached **≥ 75% Win%** at any point and did not win. The first move after that peak where your Win% dropped **below 60%** is saved as the collapse proof.
2. **Openings:** Games are grouped by ECO opening name and averaged at **ply 24** (move 12). An opening is flagged if it appears in **at least 2 games** and averages **≤ 40% Win%** (10+ points below 50%). The first non-book move and its Win% loss are recorded.
3. **Tactics:** Any move losing **> 10% Win%** is checked with the tactical detector and grouped into **hanging** (leaves a piece worth 3+ undefended), **fork** (allows a fork), or **missed** (misses a forced mate or free piece).
4. **Endgames:** Only games that reach an endgame phase are counted. Endgame accuracy is compared against middlegame accuracy across those games (flagged if **10+ points lower**), and any winning endgame (**≥ 65% Win%** at endgame start) that was not converted is reported.

Categories supported by **fewer than 2 games** are marked **low confidence**. The category with the fewest Win% points lost is highlighted as your **Strength**.

### Limits

- **Small sample sizes:** 5–15 games can over-weight one bad game or an unfamiliar opening; use the *low confidence* badge and filters to check consistency.
- **Engine depth noise:** Browser Stockfish runs at fast scan depths (7–13) so evaluations can shift slightly on sharp tactical lines compared to deep server analysis.
- **Clock & psychology:** Time trouble and flag/resignation decisions are not visible from board evaluation alone.

## Chrome Extension (1-Click Import)

The `extension/` folder contains a Manifest V3 Chrome extension that adds a **"Review in Kairo"** button on Chess.com and Lichess game pages.

### Option A: Works with Developer Mode OFF (Tampermonkey / Violentmonkey)
Chrome disables unpacked extensions whenever Developer Mode is turned off. To use the 1-click button with Developer Mode **OFF** (without publishing to the Chrome Web Store):
1. Install **Tampermonkey** or **Violentmonkey** from the Chrome Web Store.
2. Create a new userscript and paste `extension/kairo.user.js`.
3. Open any Chess.com or Lichess game and click **Review in Kairo** (use the userscript menu → *Set Kairo App URL* to point to your deployed URL).

### Option B: Unpacked Extension (Developer Mode ON) or Chrome Web Store
1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.
3. To use as a standalone Chrome extension with Developer Mode **OFF**, zip `extension/` (excluding `kairo.user.js` and `PRIVACY.md`) and publish it to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

## Notes

- Stockfish 19 single-threaded lite WASM (`public/stockfish/`) is included so the app works without requiring `Cross-Origin-Opener-Policy` / `SharedArrayBuffer` headers.
- Never commit API keys; optional Gemini API keys are stored strictly in `localStorage`.
