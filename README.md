# Kairo

Kairo is a free, client-side chess game analyzer and tactical coach built with React, TypeScript, Vite, `chessground`, `chess.js`, and Stockfish 19 WASM. Every game runs directly in your browser with move-by-move win probability grading, PV-grounded plain-English coaching, and multi-game habit analysis across Chess.com and Lichess accounts.

## Screenshots

![Board review, move badges, and PV-grounded coaching](docs/screenshots/board-review.png)
*Board review with move classification badges, best/refutation arrows, Key Moments, and coaching explanation.*

![Win probability graph and scoresheet move list](docs/screenshots/win-graph.png)
*Interactive Win% timeline marking Brilliant, Great, Miss, Mistake, and Blunder turning points.*

![Player Review habit report across 10 games](docs/screenshots/player-review.png)
*Multi-game Player Review ranking Thrown Wins, Opening Leaks, Tactical Errors, and Endgame Slips.*

## Features

- **1-Click Import & Account Sync:** Paste PGN text or a Lichess game URL, or load recent games directly from Chess.com and Lichess public APIs (no server login required; optional username memory in `localStorage`).
- **In-Browser Stockfish 19 WASM (`MultiPV = 2`):** Runs single-threaded `stockfish-19-lite-single.wasm` in a Web Worker (works without special `COOP`/`COEP` headers) with selectable depths: **Fast (`12`)**, **Standard (`16`, default)**, or **Deep (`20`)**, plus a live move-count progress bar.
- **10-Class Move Grading & Visual Board Polish:** Displays custom inline SVG badges on the destination square, board tinting, scoresheet badges, clickable Win% timeline dots, and a 10-row accuracy summary per player.
- **PV-Grounded Tactical Coaching:** Explains hanging pieces, forks, pins/material swings, forced mates, and follow-up lines derived directly from the engine's Principal Variation and tactical detectors, alongside a clickable **Key moments** list and **Retry Mistakes** drill.
- **Multi-Game Player Review & Demo Mode:** Audits your last 5–15 games across **Thrown Wins**, **Opening Leaks**, **Tactical Errors**, and **Endgame Slips**, complete with board proofs, rule-based advice, practice drills, and an instant **Try a demo review** button backed by 10 precomputed sample games.
- **Optional Gemini Coach & Browser Extension:** Optionally enter your own Gemini API key in Settings (stored only in your browser) for conversational match summaries, or install the `extension/` Chrome extension / Tampermonkey userscript for 1-click **Review in Kairo** buttons on Chess.com and Lichess.

## How classification works

Stockfish centipawns (clamped to `±1500 cp`, or forced mate = `100%` / `0%`) are converted to expected **Win%** from the mover's perspective. All thresholds live in `CLASSIFICATION_CONFIG` in [`src/lib/evalMath.ts`](src/lib/evalMath.ts).

### Rating-Adjusted Win%

When **Rating-adjusted analysis** is **ON** in Settings (default), centipawns map to Win% via `winChanceForRating(cp, rating)`:

```text
winChance = 50 + 50 * (2 / (1 + exp(-coeff * clamp(cp, -1500, 1500))) - 1)
```

- `coeff` is linearly interpolated from `WhiteElo` / `BlackElo` (clamped to `800–2300`):
  - `800` → `0.0022`
  - `1200` → `0.0028`
  - `1600` → `0.0032`
  - `2000` → `0.0035`
  - `2300+` → `0.00368208`
- **Per-move grading** uses the Elo of the player who made the move; the **Win% graph** uses the average of both ratings.
- If either rating is missing—or when the toggle is **OFF**—Kairo falls back to the fixed Lichess curve (`0.00368208`).

### Thresholds Table

Moves are evaluated in the order below (`Best` through `Blunder` scale by Win% loss; **Book** applies up to ply 12 when matched in the ECO book, while still reporting any `>= 5%` Win% loss):

| Order | Class | Symbol | Color | Rule / Threshold |
| --- | --- | --- | --- | --- |
| 1 | **Brilliant** | `!!` | `#1BACA6` | Real piece sacrifice (`detectSacrifice` SEE net material deficit `>= 2` pawns), `(isBest \|\| winLoss <= 2.5)`, and `winAfter >= 50`. |
| 2 | **Great** | `!` | `#5C8BB0` | `(isBest \|\| winLoss <= 1.0)`, not an only legal move, `secondBestGap >= 15`, `winAfter >= 35`, and second-best drops outcome band (`>= 65` / `35–65` / `<= 35`). |
| 3 | **Best** | `★` | `#81B64C` | Top engine move (`isBest`) or `winLoss <= 0.8`. |
| 4 | **Excellent** | `✓` | `#B8BCC4` | `winLoss <= 2.5`. |
| 5 | **Good** | `✓` | `#8EA576` | `winLoss <= 5.5`. |
| 6 | **Book** | `📖` | `#D5A47D` | Matched in ECO opening book (plies `< 12`; displays Win% loss in coach if `winLoss >= 5`). |
| 7 | **Inaccuracy** | `?!` | `#F7C631` | `winLoss <= 10.5` (unless classified as Miss). |
| 8 | **Mistake** | `?` | `#E58F2A` | `winLoss <= 20.0` (unless classified as Miss). |
| 9 | **Miss** | `X` | `#E0719C` | Opponent's previous move lost `>= 10` Win%, `winBefore >= 65`, `5.5 < winLoss <= 20.0`, and `winAfter < 60`. |
| 10 | **Blunder** | `??` | `#B01C1C` | `winLoss > 20.0`. |

> **Match Accuracy** uses Lichess's volatility-weighted mean (window size `clamp(floor(moveCount / 10), 2, 8)` over the player's Win% series, weights clamped `0.5–12`) blended with the harmonic mean of per-move accuracies (`aggregateAccuracy`).

## How the Player Review works

Player Review groups your last 5–15 games into four habit categories and ranks weaknesses by **total Win% points lost**:

1. **Thrown Wins:** Games reaching `>= 75%` Win% that were not won; captures the first user move dropping below `60%` Win% as proof.
2. **Openings:** Groups by ECO name at ply 24 (`move 12`), flagging openings with `>= 2` games averaging `<= 40%` Win%.
3. **Tactics:** Moves with `winLoss > 10` checked for hanging pieces (`>= 3` value), forks, or missed forced mates / free pieces.
4. **Endgames:** Compares endgame accuracy against middlegame accuracy across games reaching an endgame (flagged if `10+` points lower) plus unconverted endgames starting `>= 65%` Win%.

Categories backed by fewer than 2 games display a **Low confidence** badge, and the category with the fewest points lost is shown as your **Strength**.

## Limitations

- **Engine depth noise:** Browser Stockfish runs at shallower depths than cloud clusters (Player Review quick scans use depth 7 / 11; single-game analysis defaults to depth 16). Sharp long-range tactics or deep fortresses can shift slightly at higher depth.
- **Small sample variance:** A 5–15 game window can over-weight a single time-scramble collapse or unfamiliar opening line. Always check the **Low confidence** indicator and sample counts before changing your repertoire.
- **No clock or psychology context:** Evaluations reflect board state only—flagging, premove slips, and practical time pressure cannot be inferred without clock timestamps.
- **Public API rate limits:** Chess.com and Lichess public endpoints occasionally rate-limit bursts of requests; wait briefly if an account fetch fails.

## How to run

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

### Production build & GitHub Pages

```bash
npm run build
npm run preview
```

Pushing to `main` triggers [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which checks types, runs tests, builds with `GITHUB_PAGES=true` (`base: '/chess-analyzer-/'`), and deploys `dist/` to GitHub Pages. Standard `npm run build` uses `base: '/'` for root hosts such as Vercel or Netlify.

### Browser Extension

The `extension/` folder adds a **Review in Kairo** button on Chess.com and Lichess game pages:

- Edit `DEFAULT_KAIRO_URL` at the top of [`extension/content.js`](extension/content.js) and [`extension/popup.js`](extension/popup.js) to point to your deployed URL (or override it at runtime from the extension popup).
- For Developer Mode **OFF**, install [Tampermonkey](https://www.tampermonkey.net/) / Violentmonkey and load [`extension/kairo.user.js`](extension/kairo.user.js), or publish `extension/` to the Chrome Web Store.

## How to run tests

```bash
# Unit & integration tests (Vitest, no browser required)
npm test

# TypeScript type-check
npx tsc -b --noEmit

# Linter across authored source, scripts, and extension
npx oxlint src scripts extension
```

### Classifier calibration against Lichess

```bash
# Download last 10 analyzed Lichess games with [%eval ...] into data/calibration/
npm run fetch-lichess -- <lichess-username> 10

# Compare Kairo's Fixed-curve classifications & accuracy against Lichess annotations
npm run calibrate
```

## License

[MIT](LICENSE)
