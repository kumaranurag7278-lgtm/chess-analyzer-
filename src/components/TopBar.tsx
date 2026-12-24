interface TopBarProps {
  view: 'board' | 'career' | 'reel';
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onToggleCareer: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onGoHome?: () => void;
}

export function TopBar({
  view,
  theme,
  onToggleTheme,
  onToggleCareer,
  onOpenImport,
  onOpenSettings,
  onGoHome,
}: TopBarProps) {
  return (
    <header className="top">
      <button
        type="button"
        className="logo logo-btn"
        onClick={onGoHome}
        aria-label="Kairo home"
      >
        <i aria-hidden="true">♞</i>
        <span>Kairo</span>
      </button>

      <button type="button" className="nav-btn hide-sm" onClick={onOpenImport}>
        Import
      </button>

      <button
        type="button"
        className={`nav-btn ${view === 'career' || view === 'reel' ? 'active' : ''}`}
        onClick={onToggleCareer}
      >
        Player Review
      </button>

      <button
        type="button"
        className="nav-btn hide-sm"
        onClick={onOpenSettings}
        aria-label="Open settings"
      >
        Settings
      </button>

      <button
        type="button"
        className="theme"
        id="theme"
        onClick={onToggleTheme}
        aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      >
        <svg
          className="moon"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
        <svg
          className="sun"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      </button>
    </header>
  );
}
