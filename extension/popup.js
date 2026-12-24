// Update this to your deployed Kairo URL before packaging/publishing the extension.
const DEFAULT_KAIRO_URL = 'https://kumaranurag7278-lgtm.github.io/chess-analyzer-';
const urlInput = document.getElementById('url-input');
const saveBtn = document.getElementById('save-btn');
const openBtn = document.getElementById('open-btn');
const statusEl = document.getElementById('status');

function normalizeHttpUrl(raw) {
  const candidate = (raw || DEFAULT_KAIRO_URL).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

async function init() {
  const data = await chrome.storage.local.get('kairoUrl');
  urlInput.value = normalizeHttpUrl(data.kairoUrl) || DEFAULT_KAIRO_URL;
}

saveBtn.addEventListener('click', async () => {
  const next = normalizeHttpUrl(urlInput.value);
  if (!next) {
    statusEl.textContent = 'Enter a valid http:// or https:// URL.';
    return;
  }
  await chrome.storage.local.set({ kairoUrl: next });
  urlInput.value = next;
  statusEl.textContent = 'Saved.';
});

openBtn.addEventListener('click', async () => {
  const target = normalizeHttpUrl(urlInput.value);
  if (!target) {
    statusEl.textContent = 'Enter a valid http:// or https:// URL.';
    return;
  }
  await chrome.tabs.create({ url: target });
});

void init();
