import fs from 'node:fs';
import path from 'node:path';

interface FetchOptions {
  username: string;
  count: number;
  outDir: string;
}

function parseArgs(argv: string[]): FetchOptions {
  let username = '';
  let count = 10;
  let outDir = 'data/calibration';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run fetch-lichess -- <username> [count] [--count N] [--out dir]',
          '',
          'Downloads analyzed Lichess games (with [%eval ...] annotations) into',
          'data/calibration/ so you can run `npm run calibrate`.',
          '',
          'Options:',
          '  --count, -n <N>   Number of analyzed games to save (default: 10, max: 100)',
          '  --out <dir>       Output directory (default: data/calibration)',
        ].join('\n')
      );
      process.exit(0);
    } else if ((arg === '--count' || arg === '-n') && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 100) {
        count = parsed;
      }
    } else if (arg === '--out' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (!arg.startsWith('-')) {
      if (!username) {
        username = arg.trim();
      } else {
        const parsed = Number.parseInt(arg, 10);
        if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 100) {
          count = parsed;
        }
      }
    }
  }

  if (!username) {
    console.error('Error: Lichess username is required.\nExample: npm run fetch-lichess -- DrNykterstein 10');
    process.exit(1);
  }

  return { username, count, outDir };
}

function splitPgnGames(raw: string): string[] {
  return raw
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n(?=\[Event\s)/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

async function main(): Promise<void> {
  const { username, count, outDir } = parseArgs(process.argv.slice(2));
  const requestMax = Math.min(200, count * 2);
  const url =
    `https://lichess.org/api/games/user/${encodeURIComponent(username)}` +
    `?max=${requestMax}&analysed=true&evals=true&opening=true&clocks=false&pgnInJson=false`;

  console.log(`Fetching up to ${count} analyzed games for "${username}" from Lichess...`);
  const res = await fetch(url, {
    headers: {
      Accept: 'application/x-chess-pgn',
      'User-Agent': 'Kairo-Chess-Analyzer/1.0 (calibration fetch script)',
    },
  });

  if (res.status === 404) {
    throw new Error(`Lichess user "${username}" was not found.`);
  }
  if (!res.ok) {
    throw new Error(`Lichess API returned HTTP ${res.status} ${res.statusText}`);
  }

  const rawPgn = await res.text();
  const games = splitPgnGames(rawPgn);
  const withEvals = games.filter((g) => /\[%eval\s+/i.test(g)).slice(0, count);

  if (withEvals.length === 0) {
    console.warn(`No games with [%eval ...] annotations were returned for "${username}".`);
    process.exit(1);
  }

  const resolvedDir = path.resolve(outDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  const safeUser = username.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const outFile = path.join(resolvedDir, `${safeUser}-last-${withEvals.length}.pgn`);

  fs.writeFileSync(outFile, `${withEvals.join('\n\n')}\n`, 'utf8');
  console.log(`Saved ${withEvals.length} analyzed game(s) to ${path.relative(process.cwd(), outFile)}`);
  console.log(`Run \`npm run calibrate -- "${path.relative(process.cwd(), outFile)}"\` to compare classifications.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
