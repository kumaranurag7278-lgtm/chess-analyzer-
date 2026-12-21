const DEFAULT_URL = 'http://localhost:5173';
const urlInput = document.getElementById('url-input');
const saveBtn = document.getElementById('save-btn');
const openBtn = document.getElementById('open-btn');
const statusEl = document.getElementById('status');

async function init() {
  const data = await chrome.storage.local.get('chessLensUrl');
  urlInput.value = data.chessLensUrl || DEFAULT_URL;
}

saveBtn.addEventListener('click', async () => {
  const next = (urlInput.value || DEFAULT_URL).trim().replace(/\/+$/, '');
  await chrome.storage.local.set({ chessLensUrl: next });
  urlInput.value = next;
  statusEl.textContent = 'Saved.';
});

openBtn.addEventListener('click', async () => {
  const target = (urlInput.value || DEFAULT_URL).trim().replace(/\/+$/, '');
  await chrome.tabs.create({ url: target });
});

void init();
