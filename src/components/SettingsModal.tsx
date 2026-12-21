import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { AppSettings, BoardTheme } from '../types/chess';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
}

export function SettingsModal({ open, onClose, settings, onChange }: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback for browsers without closedby support (Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const handleClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };

    dialog.addEventListener('click', handleClick);
    return () => dialog.removeEventListener('click', handleClick);
  }, []);

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="settings-modal-title"
      onClose={() => onClose()}
    >
      <div className="modal-header">
        <h1 id="settings-modal-title">Settings</h1>
        <form method="dialog">
          <button type="submit" className="ctrl-btn" aria-label="Close settings">
            <X size={18} />
          </button>
        </form>
      </div>

      <div className="modal-body scroller">
        <div className="field">
          <label htmlFor="depth-select">Stockfish Analysis Depth</label>
          <select
            id="depth-select"
            className="select"
            value={settings.depth}
            onChange={(e) => update('depth', Number(e.target.value) as AppSettings['depth'])}
          >
            <option value={10}>Fast (Depth 10 — ~20–30s per game)</option>
            <option value={13}>Balanced (Depth 13 — recommended)</option>
            <option value={16}>Deep (Depth 16 — strongest, slower)</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="theme-select">Board Style</label>
          <select
            id="theme-select"
            className="select"
            value={settings.boardTheme}
            onChange={(e) => update('boardTheme', e.target.value as BoardTheme)}
          >
            <option value="green">Classic Green (Chess.com)</option>
            <option value="wood">Warm Wood</option>
            <option value="slate">Slate (Modern Minimal)</option>
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.showArrows}
              onChange={(e) => update('showArrows', e.target.checked)}
            />
            Show coaching arrows on the board
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.showEvalBar}
              onChange={(e) => update('showEvalBar', e.target.checked)}
            />
            Show vertical evaluation bar
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => update('soundEnabled', e.target.checked)}
            />
            Play move &amp; capture sounds
          </label>
        </div>

        <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '4px 0' }} />

        <div className="field">
          <label htmlFor="gemini-key">Optional AI Coach — Gemini API Key</label>
          <input
            id="gemini-key"
            type="password"
            className="input"
            placeholder="AIza... (stored only in your browser)"
            value={settings.geminiApiKey}
            onChange={(e) => update('geminiApiKey', e.target.value)}
          />
          <span className="hint-text">
            100% optional. Kairo already explains every move free offline using Stockfish + our
            tactical detector. Adding a free Gemini key unlocks conversational coaching upgrades.
          </span>
        </div>

        {settings.geminiApiKey && (
          <div className="field">
            <label htmlFor="gemini-model">Gemini Model</label>
            <input
              id="gemini-model"
              type="text"
              className="input"
              value={settings.geminiModel}
              onChange={(e) => update('geminiModel', e.target.value)}
            />
          </div>
        )}
      </div>
    </dialog>
  );
}
