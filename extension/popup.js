// Update this to your deployed Kairo URL before packaging/publishing the extension.
const DEFAULT_KAIRO_URL = 'http://localhost:5173';
const urlInput = document.getElementById('url-input');
const saveBtn = document.getElementById('save-btn');
const openBtn = document.getElementById('open-btn');
const statusEl = document.getElementById('status');

async function init() {
  const data = await chrome.storage.local.get('kairoUrl');
  urlInput.value = data.kairoUrl || DEFAULT_KAIRO_URL;
}

saveBtn.addEventListener('click', async () => {
  const next = (urlInput.value || DEFAULT_KAIRO_URL).trim().replace(/\/+$/, '');
  await chrome.storage.local.set({ kairoUrl: next });
  urlInput.value = next;
  statusEl.textContent = 'Saved.';
});

openBtn.addEventListener('click', async () => {
  const target = (urlInput.value || DEFAULT_KAIRO_URL).trim().replace(/\/+$/, '');
  await chrome.tabs.create({ url: target });
});

void init();
