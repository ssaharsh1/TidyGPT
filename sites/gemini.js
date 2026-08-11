// Site adapter for gemini.google.com.
//
// Unlike claude.ai, Gemini's normal sidebar conversation list already
// contains a per-row "More options" menu trigger (same
// aria-label^="More options for " pattern as claude.ai's /recents page),
// so this adapter mounts directly in the sidebar like the ChatGPT one.
if (typeof window.TidySiteAdapter === "undefined") {
  const selectors = {
    HISTORY: 'conversations-list[data-test-id="all-conversations"]',
    CONVERSATION_SELECTOR: 'a[href^="/app/"]',
    TITLE_SELECTOR: null, // aria-label on the row link already carries the title
    rowSelector: 'gem-nav-list-item[data-test-id="conversation"]',
    rowMenuTriggerSelector: 'button[aria-label^="More options for"]',
    deleteMenuItemSelector: '[data-test-id="delete-button"]',
    confirmDialogSelector: 'mat-dialog-container[role="dialog"]',
    confirmButtonTextMatches: ["delete"],
  };

  function findHistoryContainer() {
    const known = document.querySelector(selectors.HISTORY);
    if (known) return known;

    const firstChat = document.querySelector(selectors.CONVERSATION_SELECTOR);
    if (!firstChat) return null;
    let best = null;
    let bestScore = 0;
    let node = firstChat.parentElement;
    for (let depth = 0; depth < 30 && node; depth++) {
      const score = node.querySelectorAll(selectors.CONVERSATION_SELECTOR).length;
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
      node = node.parentElement;
    }
    return best;
  }

  // Sit directly above the "Recents" conversation list, so the card is
  // adjacent to the rows it acts on rather than buried among the top-level
  // nav items (New chat / Images / Videos / Library / Notebooks).
  function resolveMountAnchor(root) {
    const list = root.querySelector(selectors.HISTORY) || root.querySelector("conversations-list");
    if (!list) return null;

    // Insert above the list's own section wrapper where there is one, so we
    // land above the "Recents" heading rather than between it and the rows.
    let node = list;
    while (node.parentElement && node.parentElement !== root) node = node.parentElement;
    return { element: node, position: "before" };
  }

  async function performAction(checkbox, ctx) {
    const { totalCount, successRate } = ctx;
    const { delay, waitForTextMatch, adaptiveDelay } = window.TidyDom;

    const row = checkbox.closest(selectors.rowSelector);
    if (!row) return false;

    const trigger = row.querySelector(selectors.rowMenuTriggerSelector);
    if (!trigger) return false;

    const releaseMenuMutex = await ctx.menuMutex.acquire();
    try {
      trigger.click();
      await delay(adaptiveDelay(60, totalCount, successRate));

      const deleteItem = await window.TidyDom.waitForElement(selectors.deleteMenuItemSelector, document, 500);
      if (!deleteItem) return false;

      deleteItem.click();
      await delay(adaptiveDelay(60, totalCount, successRate));

      const dialog = await window.TidyDom.waitForElement(selectors.confirmDialogSelector, document, 600);
      if (!dialog) return false;

      const confirmButton = await waitForTextMatch(["button"], selectors.confirmButtonTextMatches, dialog, 500);
      if (!confirmButton) return false;

      confirmButton.click();
      await delay(adaptiveDelay(80, totalCount, successRate));
      return true;
    } finally {
      releaseMenuMutex();
    }
  }

  window.TidySiteAdapter = {
    id: "gemini",
    displayName: "Gemini",
    actionVerb: "delete",
    actionLabel: "Delete",
    actionVerbIng: "Deleting",
    actionVerbPast: "deleted",
    requiresSecondConfirm: true,
    preferFixedMount: false,
    concurrencyPrefetch: 1,
    selectors,
    isActivePage() {
      return true;
    },
    resolveMountAnchor,
    findHistoryContainer,
    performAction,
  };
}
