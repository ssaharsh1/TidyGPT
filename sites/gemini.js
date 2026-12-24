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
    sectionSelector: '[data-test-id="chats-expandable-section"]',
    rowSelector: 'gem-nav-list-item[data-test-id="conversation"]',
    // The label is translated; the rest work in any language.
    rowMenuTriggers: [
      'button[aria-label^="More options for"]',
      '[data-test-id="actions-menu-button"]',
      'button[aria-haspopup="menu"]',
    ],
    deleteMenuItemSelector: '[data-test-id="delete-button"]',
    confirmDialogSelector: 'mat-dialog-container[role="dialog"]',
    confirmButtonSelector: '[data-test-id="confirm-button"]',
  };

  function findHistoryContainer() {
    const known = document.querySelector(selectors.HISTORY);
    if (known) return known;

    return window.TidyDom.densestAncestor(selectors.CONVERSATION_SELECTOR, 30);
  }

  // Sit directly above the "Recents" conversation list, so the card is
  // adjacent to the rows it acts on rather than buried among the top-level
  // nav items (New chat / Images / Videos / Library / Notebooks).
  function resolveMountAnchor(root) {
    const list = document.querySelector(selectors.HISTORY) || document.querySelector("conversations-list");
    if (!list) return null;

    // The part marked as navigation can be inside the list, not around it.
    const section = list.closest(selectors.sectionSelector);
    if (section) return { element: section, position: "before" };
    if (!root.contains(list)) return { element: list, position: "before" };

    // Insert above the list's own section wrapper where there is one, so we
    // land above the "Recents" heading rather than between it and the rows.
    let node = list;
    while (node.parentElement && node.parentElement !== root) node = node.parentElement;
    return { element: node, position: "before" };
  }

  async function performAction(link, action, ctx) {
    if (action !== "delete") return false;
    const { totalCount, successRate } = ctx;
    const { delay, waitForTextMatch, adaptiveDelay } = window.TidyDom;

    const row = link.closest(selectors.rowSelector) || link.parentElement;
    if (!row) return false;

    const releaseMenuMutex = await ctx.menuMutex.acquire();
    try {
      window.TidyDom.hover(link);
      const trigger = await window.TidyDom.waitForAny(selectors.rowMenuTriggers, row, 700);
      if (!trigger) return false;
      trigger.click();
      await delay(adaptiveDelay(60, totalCount, successRate));

      const deleteItem =
        (await window.TidyDom.waitForElement(selectors.deleteMenuItemSelector, document, 500)) ||
        (await waitForTextMatch(['[role="menuitem"]'], window.TidyWords.delete, document, 300));
      if (!deleteItem) {
        window.TidyDom.dismissMenu();
        return false;
      }

      deleteItem.click();
      await delay(adaptiveDelay(60, totalCount, successRate));

      const dialog = await window.TidyDom.waitForElement(selectors.confirmDialogSelector, document, 600);
      if (!dialog) return false;

      const confirmButton =
        dialog.querySelector(selectors.confirmButtonSelector) ||
        (await waitForTextMatch(["button"], window.TidyWords.delete, dialog, 500));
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
    action: "delete", // what picking chats in the sidebar does
    preferFixedMount: false,
    concurrencyPrefetch: 1,
    clickActions: ["delete"],
    selectors,
    isActivePage() {
      return true;
    },
    resolveMountAnchor,
    findHistoryContainer,
    performAction,
  };
}
