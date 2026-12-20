import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  CareerGameSummary,
  CareerReport,
  CareerScanMode,
  LoadedGame,
  RemoteGameSummary,
  Side,
} from '../types/chess';
import { SAMPLE_GAMES } from '../data/sampleGames';
import { fetchChessComGames, fetchLichessGames, parsePgnToGame } from '../lib/importers';
import { StockfishAnalyzer } from '../lib/stockfishEngine';
import { analyzeGameForCareer, buildCareerReport } from '../lib/careerAnalyzer';
import { generateAiCareerSummary } from '../lib/aiCoach';

interface UseImportParams {
  settings: AppSettings;
  rememberPlayer: (platform: 'chesscom' | 'lichess', username: string) => void;
  onScanComplete: () => void;
  showToast: (msg: string) => void;
}

export function useImport({
  settings,
  rememberPlayer,
  onScanComplete,
  showToast,
}: UseImportParams) {
  const [importOpen, setImportOpen] = useState(false);
  const [importAutoFetch, setImportAutoFetch] = useState(false);

  const careerEngineRef = useRef<StockfishAnalyzer | null>(null);
  const [careerReport, setCareerReport] = useState<CareerReport | null>(null);
  const [careerScanning, setCareerScanning] = useState(false);
  const [careerStatus, setCareerStatus] = useState('');
  const [careerGameIndex, setCareerGameIndex] = useState(0);
  const [careerGameTotal, setCareerGameTotal] = useState(0);
  const [careerGameFraction, setCareerGameFraction] = useState(0);
  const [careerError, setCareerError] = useState<string | null>(null);
  const [careerAiLoading, setCareerAiLoading] = useState(false);
  const [careerAiError, setCareerAiError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      careerEngineRef.current?.dispose();
    };
  }, []);

  const openImportModal = useCallback((autoFetch: boolean) => {
    setImportAutoFetch(autoFetch);
    setImportOpen(true);
  }, []);

  const closeImportModal = useCallback(() => {
    setImportOpen(false);
    setImportAutoFetch(false);
  }, []);

  const runCareerScan = useCallback(
    async (
      remotes: RemoteGameSummary[],
      username: string,
      platform: 'chesscom' | 'lichess',
      mode: CareerScanMode
    ) => {
      if (!careerEngineRef.current) {
        careerEngineRef.current = new StockfishAnalyzer();
      }
      careerEngineRef.current.resetCancelled();
      setCareerScanning(true);
      setCareerError(null);
      setCareerAiError(null);
      setCareerReport(null);
      setCareerGameTotal(remotes.length);
      setCareerGameIndex(0);
      setCareerGameFraction(0);

      const summaries: CareerGameSummary[] = [];
      try {
        for (let i = 0; i < remotes.length; i++) {
          if (careerEngineRef.current.isCancelled()) break;
          const r = remotes[i];
          setCareerGameIndex(i + 1);
          setCareerGameFraction(0);
          setCareerStatus(
            `Preparing game vs ${
              r.white.toLowerCase() === username.toLowerCase() ? r.black : r.white
            }…`
          );

          let loaded: LoadedGame;
          try {
            loaded = parsePgnToGame(r.pgn, r.source, {
              white: r.white,
              black: r.black,
              whiteElo: r.whiteElo,
              blackElo: r.blackElo,
              result: r.result,
              date: r.date,
              timeControl: r.timeControl,
              url: r.url,
            });
          } catch {
            continue;
          }

          const userSide: Side =
            r.black.trim().toLowerCase() === username.trim().toLowerCase() ? 'b' : 'w';

          const { summary } = await analyzeGameForCareer({
            engine: careerEngineRef.current,
            remote: r,
            loaded,
            userSide,
            mode,
            onStatus: (label, frac) => {
              setCareerStatus(label);
              setCareerGameFraction(frac);
            },
          });

          summaries.push(summary);
          setCareerReport(buildCareerReport(username, platform, mode, [...summaries]));
        }
        if (summaries.length > 0) {
          const finalReport = buildCareerReport(username, platform, mode, [...summaries]);
          setCareerReport(finalReport);
          onScanComplete();
          showToast(`Playing ${summaries.length}-game Mistakes Walkthrough.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Player Review failed.';
        if (msg !== 'Career review cancelled') {
          setCareerError(msg);
        }
      } finally {
        setCareerScanning(false);
        setCareerStatus('');
      }
    },
    [onScanComplete, showToast]
  );

  const startCareerScan = useCallback(
    async ({
      platform,
      username,
      count,
      mode,
    }: {
      platform: 'chesscom' | 'lichess';
      username: string;
      count: 5 | 10 | 15;
      mode: CareerScanMode;
    }) => {
      setCareerError(null);
      setCareerScanning(true);
      setCareerStatus(
        `Fetching last ${count} games from ${platform === 'chesscom' ? 'Chess.com' : 'Lichess'}…`
      );
      setCareerGameIndex(0);
      setCareerGameTotal(count);
      setCareerGameFraction(0);

      rememberPlayer(platform, username);

      try {
        const remotes =
          platform === 'chesscom'
            ? await fetchChessComGames(username, count)
            : await fetchLichessGames(username, count);

        if (remotes.length === 0) {
          setCareerError('No public games found for that username.');
          setCareerScanning(false);
          return;
        }
        await runCareerScan(remotes, username, platform, mode);
      } catch (err) {
        setCareerError(err instanceof Error ? err.message : 'Could not fetch games.');
        setCareerScanning(false);
      }
    },
    [rememberPlayer, runCareerScan]
  );

  const trySamplePack = useCallback(
    async (mode: CareerScanMode) => {
      const remotes: RemoteGameSummary[] = SAMPLE_GAMES.map((s, idx) => {
        const parsed = parsePgnToGame(s.pgn, 'sample');
        return {
          id: `sample-${s.id}`,
          source: 'lichess',
          white: idx === 2 ? parsed.meta.white : 'You',
          black: idx === 2 ? 'You' : parsed.meta.black,
          whiteElo: parsed.meta.whiteElo,
          blackElo: parsed.meta.blackElo,
          result: parsed.meta.result,
          date: parsed.meta.date ?? 'Sample',
          timeControl: 'rapid',
          pgn: s.pgn,
        };
      });
      await runCareerScan(remotes, 'You', 'lichess', mode);
    },
    [runCareerScan]
  );

  const stopCareerScan = useCallback(() => {
    careerEngineRef.current?.cancel();
    setCareerScanning(false);
    showToast('Scan stopped — showing completed games.');
  }, [showToast]);

  const generateCareerAiSummary = useCallback(async () => {
    if (!settings.geminiApiKey || !careerReport) return;
    setCareerAiLoading(true);
    setCareerAiError(null);
    try {
      const text = await generateAiCareerSummary(
        settings.geminiApiKey,
        settings.geminiModel,
        careerReport
      );
      setCareerReport((prev) => (prev ? { ...prev, aiSummary: text } : prev));
    } catch (err) {
      setCareerAiError(err instanceof Error ? err.message : 'AI summary failed.');
    } finally {
      setCareerAiLoading(false);
    }
  }, [settings.geminiApiKey, settings.geminiModel, careerReport]);

  return {
    importOpen,
    importAutoFetch,
    openImportModal,
    closeImportModal,
    careerReport,
    careerScanning,
    careerStatus,
    careerGameIndex,
    careerGameTotal,
    careerGameFraction,
    careerError,
    careerAiLoading,
    careerAiError,
    startCareerScan,
    trySamplePack,
    stopCareerScan,
    generateCareerAiSummary,
  };
}
