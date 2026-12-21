const DEFAULT_CHESSLENS_URL = 'http://localhost:5173';
const BTN_ID = 'chesslens-review-btn';

async function getAppUrl() {
  try {
    const data = await chrome.storage.local.get('chessLensUrl');
    const raw = typeof data.chessLensUrl === 'string' ? data.chessLensUrl.trim() : '';
    return (raw || DEFAULT_CHESSLENS_URL).replace(/\/+$/, '');
  } catch {
    return DEFAULT_CHESSLENS_URL;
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

async function openInChessLens() {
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
  btn.className = 'chesslens-ext-btn chesslens-ext-floating';
  btn.textContent = 'Review in Kairo';
  btn.addEventListener('click', () => {
    void openInChessLens();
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
