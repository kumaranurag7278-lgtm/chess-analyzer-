# Calibration Results

This document records measurement runs from `scripts/calibrate.ts` comparing ChessLens's move classifications and accuracy scores against Lichess's `[%eval ...]` annotations (and NAGs when present).

> **Note:** Do not tune thresholds based on a single small sample. Collect a representative batch (e.g., 20–50 games across different ratings and time controls) first.

## How to Run

1. Download one or more PGN files **with analysis (`[%eval ...]`)** from Lichess (e.g., from your Lichess profile → Export games → include evals, or from a single analyzed game page).
2. Place them in `data/calibration/` (or pass any file/folder path directly):
   ```bash
   npm run calibrate -- path/to/lichess-games.pgn --depth 10 --max-games 30
   ```
3. Record the printed output in a new run row below.

## Reference Methodology

- **Lichess reference classes:** Uses explicit Lichess NAGs (`$4` blunder, `$2` mistake, `$6` inaccuracy) when present; otherwise derives them from Lichess's `[%eval ...]` win-chance drop using Lichess's public thresholds (`>= 10%` inaccuracy, `>= 15%` mistake, `>= 20%` blunder).
- **ChessLens classes & accuracy:** Uses `classifyMove` and `aggregateAccuracy` directly from `src/lib/evalMath.ts` on local Stockfish 19 lite-single WASM evaluations (`MultiPV = 2`).
- **Note on sacrifice/book flags:** The script sets `isBook: false` and `isSacrifice: false` to isolate pure win-loss threshold calibration.

## Runs Log

| Date | Dataset / Games | Moves Compared | Depth | Blunder Agreement | Mistake Agreement | Inaccuracy Agreement | Mean Abs Acc Diff (Overall) | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| _YYYY-MM-DD_ | _e.g., 20 rapid games_ | _0_ | _10_ | _% (recall / prec)_ | _% (recall / prec)_ | _% (recall / prec)_ | _pts_ | _Baseline run_ |

## Confusion Matrix Snapshot

Paste the latest confusion matrix from `npm run calibrate`:

```text
  (paste output here)
```

## Threshold Observations & Next Steps

- **Blunder (currently `> 20.0` win% loss):** _notes_
- **Mistake (currently `> 10.5` to `20.0` win% loss):** _notes_
- **Inaccuracy (currently `> 5.5` to `10.5` win% loss):** _notes_
- **Accuracy curve / volatility weighting:** _notes_
