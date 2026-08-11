// Site adapter for claude.ai.
//
// Conversation rows expose a per-row "More options" menu trigger that is
// only rendered while the row is hovered — it is genuinely absent from the
// DOM otherwise, so performAction() has to drive a real hover and then wait
// for the button to appear before it can click it.
//
// This works both in the left sidebar (rows are `div.relative.group`
// wrapping an `a[href^="/chat/"]`) and on the dedicated Chats page at
// /recents (rows are `<tr>` in a table). The same menu → delete → confirm
// sequence applies to both.
if (typeof window.TidySiteAdapter === "undefined") {
  const selectors = {
    CONVERSATION_SELECTOR: 'a[href^="/chat/"]',
    TITLE_SELECTOR: null, // aria-label / row text already carries the title
    sidebarRowSelector: "div.relative.group",
    rowMenuTriggerSelector: 'button[aria-label^="More options for"]',
    rowMenuTriggerFallbacks: ['button[aria-haspopup="menu"]', "button[aria-expanded]"],
    deleteMenuItemSelector: '[data-testid="delete-chat-trigger"]',
    deleteMenuItemTextMatches: ["delete"],
    confirmDialogSelector: '[role="alertdialog"]',
    confirmButtonTextMatches: ["delete"],
  };

  function findHistoryContainer() {
    // On /recents the conversation list is a table; everywhere else it's
    // the sidebar nav.
    const main = document.querySelector("main");
    const tbody = main?.querySelector("table tbody");
    if (tbody && tbody.querySelector(selectors.CONVERSATION_SELECTOR)) return tbody;

    const sidebar = document.querySelector('nav[aria-label="Sidebar"]');
    if (sidebar && sidebar.querySelector(selectors.CONVERSATION_SELECTOR)) return sidebar;

    // Fallback: ancestor-walk from the first conversation link, scored by
    // link density, same technique as the ChatGPT adapter.
    const firstChat = document.querySelector(selectors.CONVERSATION_SELECTOR);
    if (!firstChat) return null;
    let best = null;
    let bestScore = 0;
    let node = firstChat.parentElement;
    for (let depth = 0; depth < 25 && node; depth++) {
      const score = node.querySelectorAll(selectors.CONVERSATION_SELECTOR).length;
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
      node = node.parentElement;
    }
    return best;
  }

  // Claude's rail has no "Library" item for the generic anchor logic to
  // latch onto, and its nav links (/new, /recents, ...) don't match the
  // generic fallbacks either — without an explicit anchor the card ends up
  // appended at the very bottom of the sidebar, below the chat list.
  // Sit it directly above the first conversation-list section header
  // ("Starred"/"Recents") so it reads as part of the list's own chrome.
  function resolveMountAnchor(root) {
    const firstChat = root.querySelector(selectors.CONVERSATION_SELECTOR);
    if (firstChat) {
      // Walk up to the direct child of the rail that contains the list, then
      // step back to whatever section header precedes it.
      let node = firstChat;
      while (node.parentElement && node.parentElement !== root) node = node.parentElement;
      if (node.parentElement === root) return { element: node, position: "before" };
    }

    const chatsNav = root.querySelector('a[href="/recents"]');
    if (chatsNav) return { element: chatsNav, position: "after" };

    return null;
  }

  // The row element that owns the hover-revealed menu trigger: a <tr> on
  // /recents, or the `div.relative.group` wrapper in the sidebar.
  function resolveRow(checkbox) {
    const link = checkbox.closest(selectors.CONVERSATION_SELECTOR);
    const from = link || checkbox;
    return from.closest("tr") || from.closest(selectors.sidebarRowSelector) || link?.parentElement || null;
  }

  // The trigger is mounted only while the row is hovered, so synthesize a
  // full pointer-enter sequence (React listens for pointerover/mouseover,
  // not just mouseenter) and poll until the button shows up.
  async function revealMenuTrigger(row, timeout = 700) {
    const { delay } = window.TidyDom;
    const rect = row.getBoundingClientRect();
    const clientX = rect.left + rect.width / 2;
    const clientY = rect.top + rect.height / 2;

    const fire = (target, type, Ctor) =>
      target.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, view: window, clientX, clientY, pointerType: "mouse" }));

    const startedAt = Date.now();
    while (Date.now() - startedAt < timeout) {
      for (const type of ["pointerover", "pointerenter", "pointermove"]) fire(row, type, PointerEvent);
      for (const type of ["mouseover", "mouseenter", "mousemove"]) fire(row, type, MouseEvent);

      const trigger =
        row.querySelector(selectors.rowMenuTriggerSelector) ||
        selectors.rowMenuTriggerFallbacks.reduce((found, sel) => found || row.querySelector(sel), null);
      if (trigger) return trigger;

      await delay(40);
    }
    return null;
  }

  async function performAction(checkbox, ctx) {
    const { totalCount, successRate } = ctx;
    const { delay, waitForTextMatch, waitForElement, adaptiveDelay } = window.TidyDom;

    const row = resolveRow(checkbox);
    if (!row) return false;

    const releaseMenuMutex = await ctx.menuMutex.acquire();
    try {
      const trigger = await revealMenuTrigger(row);
      if (!trigger) return false;

      trigger.click();
      await delay(adaptiveDelay(60, totalCount, successRate));

      const deleteItem =
        (await waitForElement(selectors.deleteMenuItemSelector, document, 400)) ||
        (await waitForTextMatch(['[role="menuitem"]'], selectors.deleteMenuItemTextMatches, document, 300));
      if (!deleteItem) return false;

      deleteItem.click();
      await delay(adaptiveDelay(60, totalCount, successRate));

      const dialog = await waitForElement(selectors.confirmDialogSelector, document, 600);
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
    id: "claude",
    displayName: "Claude",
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
