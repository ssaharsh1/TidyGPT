// popup.js for TidyGPT

const t = (key, ...subs) => chrome.i18n.getMessage(key, subs) || key;

document.addEventListener('DOMContentLoaded', () => {
  document.documentElement.lang = t('lang');
  document.documentElement.dir = ['ar', 'he'].includes(t('lang')) ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-text]').forEach((el) => (el.textContent = t(el.dataset.text)));
  document.querySelectorAll('[data-label]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.label)));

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
      toggleState.textContent = t(enabled ? 'on' : 'off');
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
      readingLine.textContent = t('popupReady', response.displayName);
      openButton.textContent = t('title', response.displayName);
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
    chrome.storage.local.set({ tidyReview: 'asked' }); // no need to ask them later
    chrome.tabs.create({ url: 'https://chromewebstore.google.com/detail/lilgfojfdidielkepebfpebdafogiema/reviews' });
  });
});
