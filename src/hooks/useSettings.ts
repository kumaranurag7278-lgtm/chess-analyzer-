import { useCallback, useEffect, useState } from 'react';
import type { AppSettings, ConnectedAccount } from '../types/chess';

const SETTINGS_KEY = 'kairo.settings.v2';
const LAST_USER_KEY = 'kairo.lastPlayer.v1';
const ACCOUNT_KEY = 'kairo.account.v1';

const DEFAULT_SETTINGS: AppSettings = {
  depth: 16,
  boardTheme: 'slate',
  showArrows: true,
  showEvalBar: true,
  soundEnabled: true,
  ratingAdjusted: true,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
};

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const validDepth =
      parsed.depth === 12 || parsed.depth === 16 || parsed.depth === 20
        ? parsed.depth
        : DEFAULT_SETTINGS.depth;
    return { ...DEFAULT_SETTINGS, ...parsed, depth: validDepth };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadConnectedAccount(): ConnectedAccount | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ConnectedAccount;
  } catch {
    return null;
  }
}

function loadLastPlayer(): { platform: 'chesscom' | 'lichess'; username: string } {
  try {
    const raw = localStorage.getItem(LAST_USER_KEY);
    if (!raw) return { platform: 'chesscom', username: '' };
    return JSON.parse(raw) as { platform: 'chesscom' | 'lichess'; username: string };
  } catch {
    return { platform: 'chesscom', username: '' };
  }
}

export function useSettings(showToast: (msg: string) => void) {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [account, setAccount] = useState<ConnectedAccount | null>(loadConnectedAccount);
  const [lastPlayer, setLastPlayer] = useState(loadLastPlayer);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage errors
    }
  }, [settings]);

  const toggleArrows = useCallback(() => {
    setSettings((s) => ({ ...s, showArrows: !s.showArrows }));
  }, []);

  const connectAccount = useCallback(
    (next: ConnectedAccount) => {
      setAccount(next);
      const nextPlayer = { platform: next.platform, username: next.username };
      setLastPlayer(nextPlayer);
      try {
        if (next.rememberForever) {
          localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
        } else {
          localStorage.removeItem(ACCOUNT_KEY);
        }
        localStorage.setItem(LAST_USER_KEY, JSON.stringify(nextPlayer));
      } catch {
        // ignore storage errors
      }
      showToast(
        `Connected ${next.displayName} (${next.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}).`
      );
    },
    [showToast]
  );

  const signOutAccount = useCallback(() => {
    setAccount(null);
    try {
      localStorage.removeItem(ACCOUNT_KEY);
    } catch {
      // ignore storage errors
    }
    showToast('Signed out.');
  }, [showToast]);

  const rememberPlayer = useCallback((platform: 'chesscom' | 'lichess', username: string) => {
    const nextPlayer = { platform, username };
    setLastPlayer(nextPlayer);
    try {
      localStorage.setItem(LAST_USER_KEY, JSON.stringify(nextPlayer));
    } catch {
      // ignore storage errors
    }
  }, []);

  return {
    settings,
    setSettings,
    toggleArrows,
    account,
    lastPlayer,
    connectAccount,
    signOutAccount,
    rememberPlayer,
  };
}
