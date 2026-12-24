import { useEffect, useRef } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';

interface ExtensionModalProps {
  open: boolean;
  onClose: () => void;
}

const USERSCRIPT_URL =
  'https://raw.githubusercontent.com/kumaranurag7278-lgtm/chess-analyzer-/main/extension/kairo.user.js';

export function ExtensionModal({ open, onClose }: ExtensionModalProps) {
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

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="extension-modal-title"
      onClose={() => onClose()}
    >
      <div className="modal-header">
        <h1 id="extension-modal-title">Add the One-Click Browser Button</h1>
        <form method="dialog">
          <button type="submit" className="ctrl-btn" aria-label="Close dialog">
            <X size={18} />
          </button>
        </form>
      </div>

      <div className="modal-body scroller ext-modal-body">
        <p className="ext-modal-intro">
          Review any Chess.com or Lichess game in one click directly from the game page.
        </p>

        <section className="ext-option-card">
          <div className="ext-option-head">
            <strong>Option 1: Chrome / Edge / Brave Extension</strong>
            <span className="ext-badge">Recommended</span>
          </div>
          <p className="hint-text">No third-party userscript manager required.</p>
          <ol className="ext-steps">
            <li>Download and unzip the extension folder below.</li>
            <li>
              Open <code>chrome://extensions</code> (or <code>edge://extensions</code>) and enable{' '}
              <strong>Developer mode</strong>.
            </li>
            <li>
              Click <strong>Load unpacked</strong> and select the unzipped folder.
            </li>
          </ol>
          <div className="ext-actions">
            <a
              className="btn btn-primary"
              href={`${import.meta.env.BASE_URL}ckiro-extension.zip`}
              download="ckiro-extension.zip"
            >
              <Download size={15} />
              Download Extension (.zip)
            </a>
          </div>
        </section>

        <section className="ext-option-card">
          <div className="ext-option-head">
            <strong>Option 2: 1-Click Userscript</strong>
          </div>
          <p className="hint-text">
            Requires{' '}
            <a href="https://www.tampermonkey.net/" target="_blank" rel="noopener noreferrer">
              Tampermonkey
            </a>{' '}
            or{' '}
            <a href="https://violentmonkey.github.io/" target="_blank" rel="noopener noreferrer">
              Violentmonkey
            </a>{' '}
            installed first (otherwise browsers open <code>.user.js</code> as plain code).
          </p>
          <div className="ext-actions">
            <a
              className="btn"
              href={USERSCRIPT_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={15} />
              Install Userscript (.user.js)
            </a>
          </div>
        </section>
      </div>
    </dialog>
  );
}
