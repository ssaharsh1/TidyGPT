// popup.js for TidyGPT

const TOGGLE_TARGET_URLS = [
  '*://chat.openai.com/*',
  '*://chatgpt.com/*',
  '*://claude.ai/*',
  '*://gemini.google.com/*',
];

document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('tidy-toggle');
  const toggleState = document.getElementById('tidy-toggle-state');
  const versionEl = document.getElementById('tidy-version');
  const reviewButton = document.getElementById('review-button');
  const reading = document.getElementById('tidy-reading');
  const countEl = document.getElementById('tidy-count');
  const readingLine = document.getElementById('tidy-reading-line');

  chrome.management.getSelf((ext) => {
    if (versionEl && ext && ext.version) versionEl.textContent = `v${ext.version}`;
  });

  function renderToggleState(enabled) {
    toggle.checked = enabled;
    if (toggleState) {
      toggleState.textContent = enabled ? 'On' : 'Off';
      toggleState.dataset.on = String(enabled);
    }
  }

  chrome.storage.sync.get(['tidyGPTEnabled'], (result) => {
    renderToggleState(result.tidyGPTEnabled !== false); // default ON
  });

  toggle.addEventListener('change', () => {
    const enabled = toggle.checked;
    renderToggleState(enabled);
    chrome.storage.sync.set({ tidyGPTEnabled: enabled });
    chrome.tabs.query({ url: TOGGLE_TARGET_URLS }, (tabs) => {
      for (const tab of tabs) {
        chrome.tabs.sendMessage(tab.id, { type: 'TIDY_TOGGLE', enabled }, () => {
          // Tabs opened before the extension loaded have no content script
          // listening; swallow the resulting lastError.
          void chrome.runtime.lastError;
        });
      }
    });
  });

  // Ask the active tab what it's holding, so the popup states plainly what
  // a run would touch here. Falls back to the supported-sites list whenever
  // there's no content script to answer (unsupported page, or a tab that
  // predates the extension being loaded).
  function renderReading({ displayName, actionLabel, destructive, count }) {
    if (typeof count !== 'number') return;

    reading.dataset.unsupported = 'false';
    countEl.textContent = String(count);
    countEl.dataset.empty = String(count === 0);

    if (count === 0) {
      readingLine.textContent = `No chats visible in the ${displayName} sidebar yet.`;
      return;
    }

    const noun = count === 1 ? 'chat' : 'chats';
    readingLine.innerHTML =
      `${noun} in your ${escapeHtml(displayName)} sidebar · ` +
      `<b data-destructive="${destructive}">${escapeHtml(actionLabel)}</b>`;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs?.[0];
    if (!tab?.id) return;

    chrome.tabs.sendMessage(tab.id, { type: 'TIDY_GET_COUNT' }, (response) => {
      if (chrome.runtime.lastError || !response) return; // keep the fallback
      renderReading(response);
    });
  });

  reviewButton.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({
      url: 'https://chromewebstore.google.com/detail/bulk-archive-chats-in-cha/lilgfojfdidielkepebfpebdafogiema',
    });
  });
});
