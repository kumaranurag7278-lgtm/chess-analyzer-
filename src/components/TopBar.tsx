import { Crown, FolderOpen, Settings, TrendingUp } from 'lucide-react';

interface TopBarProps {
  view: 'board' | 'career' | 'reel';
  onToggleCareer: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  view,
  onToggleCareer,
  onOpenImport,
  onOpenSettings,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <Crown size={16} strokeWidth={2.2} />
        </div>
        <span>ChessLens</span>
      </div>

      <div className="topbar-actions">
        <button type="button" className="btn btn-ghost" onClick={onOpenImport}>
          <FolderOpen size={14} />
          <span>Import</span>
        </button>

        <button
          type="button"
          className={`btn btn-ghost ${view === 'career' || view === 'reel' ? 'btn-active' : ''}`}
          onClick={onToggleCareer}
        >
          <TrendingUp size={14} />
          <span>Player Review</span>
        </button>

        <button
          type="button"
          className="btn btn-ghost"
          onClick={onOpenSettings}
          aria-label="Open settings"
        >
          <Settings size={14} />
          <span className="btn-label-hide-md">Settings</span>
        </button>
      </div>
    </header>
  );
}
