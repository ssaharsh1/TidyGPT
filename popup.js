// popup.js for TidyGPT

document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('tidy-toggle');
  const toggleState = document.getElementById('tidy-toggle-state');
  const versionEl = document.getElementById('tidy-version');
  const reviewButton = document.getElementById('review-button');
  const openButton = document.getElementById('tidy-open');
  const sites = document.getElementById('tidy-sites');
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
    // Open pages listen for this change (see embeddedUI.js).
    chrome.storage.sync.set({ tidyGPTEnabled: enabled });
  });

  // Offer the cleanup screen when this tab can show it. No answer means an
  // unsupported page, or a tab opened before the extension was installed.
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (!tab?.id) return;
    chrome.tabs.sendMessage(tab.id, { type: 'TIDY_HELLO' }, (response) => {
      if (chrome.runtime.lastError || !response?.displayName) return;
      readingLine.textContent = `Your whole ${response.displayName} history, in one list.`;
      openButton.textContent = `Clean up ${response.displayName}`;
      openButton.hidden = false;
      sites.hidden = true;
      openButton.addEventListener('click', () => {
        chrome.tabs.sendMessage(tab.id, { type: 'TIDY_OPEN' }, () => {
          void chrome.runtime.lastError;
          window.close();
        });
      });
    });
  });

  reviewButton.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({
      url: 'https://chromewebstore.google.com/detail/bulk-archive-chats-in-cha/lilgfojfdidielkepebfpebdafogiema',
    });
  });
});
