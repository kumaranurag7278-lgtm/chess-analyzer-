// ==UserScript==
// @name         Kairo — 1-Click Chess Review
// @namespace    https://github.com/kumaranurag7278-lgtm/chess-analyzer-
// @version      1.0.0
// @description  Adds a "Review in Kairo" button on Chess.com and Lichess game pages.
// @match        https://www.chess.com/*
// @match        https://lichess.org/*
// @downloadURL  https://raw.githubusercontent.com/kumaranurag7278-lgtm/chess-analyzer-/main/extension/kairo.user.js
// @updateURL    https://raw.githubusercontent.com/kumaranurag7278-lgtm/chess-analyzer-/main/extension/kairo.user.js
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
  'use strict';

  const DEFAULT_KAIRO_URL = 'https://kumaranurag7278-lgtm.github.io/chess-analyzer-';
  const BTN_ID = 'kairo-review-btn';
  const STORAGE_KEY = 'kairoAppUrl';

  function getAppUrl() {
    const raw =
      typeof GM_getValue === 'function'
        ? GM_getValue(STORAGE_KEY, DEFAULT_KAIRO_URL)
        : localStorage.getItem(STORAGE_KEY) || DEFAULT_KAIRO_URL;
    return String(raw || DEFAULT_KAIRO_URL).trim().replace(/\/+$/, '');
  }

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Set Kairo App URL', () => {
      const current = getAppUrl();
      const next = window.prompt('Enter your Kairo URL (e.g. https://your-app.vercel.app):', current);
      if (next && next.trim()) {
        GM_setValue(STORAGE_KEY, next.trim().replace(/\/+$/, ''));
      }
    });
  }

  function isLichessGamePage() {
    return (
      location.hostname === 'lichess.org' &&
      /^\/[a-zA-Z0-9]{8,12}(\/(white|black))?$/.test(location.pathname)
    );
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
      return document.querySelector('.cg-wrap.orientation-black') ? 'b' : 'w';
    }
    return document.querySelector('.board.flipped, wc-chess-board.flipped') ? 'b' : 'w';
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

  function openInKairo() {
    const baseUrl = getAppUrl();
    const side = detectOrientation();

    if (isLichessGamePage()) {
      window.open(
        `${baseUrl}/?lichess=${encodeURIComponent(location.href)}&side=${side}`,
        '_blank',
        'noopener'
      );
      return;
    }

    if (isChessComGamePage()) {
      const pgn = extractChessComPgn();
      if (pgn) {
        window.open(
          `${baseUrl}/?pgn=${encodeURIComponent(pgn)}&side=${side}`,
          '_blank',
          'noopener'
        );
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
    btn.textContent = 'Review in Kairo';
    Object.assign(btn.style, {
      position: 'fixed',
      right: '18px',
      bottom: '18px',
      zIndex: '9999',
      display: 'inline-flex',
      alignItems: 'center',
      padding: '9px 14px',
      borderRadius: '4px',
      border: '1px solid #3B4657',
      background: '#E7EEF7',
      color: '#151A22',
      fontFamily: "'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      fontSize: '13px',
      fontWeight: '600',
      lineHeight: '1',
      cursor: 'pointer',
      boxShadow: '0 12px 28px rgba(0, 0, 0, 0.45)',
    });
    btn.addEventListener('click', openInKairo);
    document.body.appendChild(btn);
  }

  ensureButton();
  const observer = new MutationObserver(() => ensureButton());
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
