// Update this to your deployed Kairo URL before packaging/publishing the extension.
const DEFAULT_KAIRO_URL = 'https://kumaranurag7278-lgtm.github.io/chess-analyzer-';
const BTN_ID = 'kairo-review-btn';

async function getAppUrl() {
  try {
    const data = await chrome.storage.local.get('kairoUrl');
    const raw = typeof data.kairoUrl === 'string' ? data.kairoUrl.trim() : '';
    return (raw || DEFAULT_KAIRO_URL).replace(/\/+$/, '');
  } catch {
    return DEFAULT_KAIRO_URL;
  }
}

function isLichessGamePage() {
  return location.hostname === 'lichess.org' && /^\/[a-zA-Z0-9]{8,12}(\/(white|black))?$/.test(location.pathname);
}

function isChessComGamePage() {
  return (
    location.hostname.endsWith('chess.com') &&
    (/^\/(game|analysis)\//.test(location.pathname) || /\/live\/game\//.test(location.pathname))
  );
}

function detectOrientation() {
  if (location.hostname === 'lichess.org') {
    if (location.pathname.endsWith('/black')) return 'b';
    const board = document.querySelector('.cg-wrap.orientation-black');
    return board ? 'b' : 'w';
  }
  const flipped = document.querySelector('.board.flipped, wc-chess-board.flipped');
  return flipped ? 'b' : 'w';
}

function extractChessComPgn() {
  const pgnText = document.querySelector(
    'textarea[data-cy="share-pgn-textarea"], .share-menu-tab-pgn-textarea'
  );
  if (pgnText && pgnText.value && pgnText.value.trim()) {
    return pgnText.value.trim();
  }

  const moveNodes = document.querySelectorAll(
    'wc-simple-move-list [data-ply], .move-list [data-ply], .move-text-component'
  );
  if (moveNodes.length === 0) return null;

  const tokens = [];
  let moveNum = 1;
  moveNodes.forEach((node, idx) => {
    const san = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!san || /^\d+\.+$/.test(san)) return;
    if (idx % 2 === 0) {
      tokens.push(`${moveNum}. ${san}`);
      moveNum++;
    } else {
      tokens.push(san);
    }
  });
  return tokens.length > 0 ? tokens.join(' ') : null;
}

async function openInKairo() {
  const baseUrl = await getAppUrl();
  const side = detectOrientation();

  if (isLichessGamePage()) {
    const target = `${baseUrl}/?lichess=${encodeURIComponent(location.href)}&side=${side}`;
    window.open(target, '_blank', 'noopener');
    return;
  }

  if (isChessComGamePage()) {
    const pgn = extractChessComPgn();
    if (pgn) {
      const target = `${baseUrl}/?pgn=${encodeURIComponent(pgn)}&side=${side}`;
      window.open(target, '_blank', 'noopener');
    } else {
      window.open(`${baseUrl}/`, '_blank', 'noopener');
    }
  }
}

function ensureButton() {
  const active = isLichessGamePage() || isChessComGamePage();
  const existing = document.getElementById(BTN_ID);
  if (!active) {
    if (existing) existing.remove();
    return;
  }
  if (existing) return;

  const btn = document.createElement('button');
  btn.id = BTN_ID;
  btn.type = 'button';
  btn.className = 'kairo-ext-btn kairo-ext-floating';
  btn.textContent = 'Review in ckiro';
  btn.addEventListener('click', () => {
    void openInKairo();
  });
  document.body.appendChild(btn);
}

ensureButton();

let lastUrl = location.href;
const observer = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
  }
  ensureButton();
});
observer.observe(document.documentElement, { childList: true, subtree: true });
