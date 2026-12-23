// Site adapter for chat.openai.com / chatgpt.com: where the sidebar is, and
// how to work a row's own menu when the engine needs to fall back to clicking.
if (typeof window.TidySiteAdapter === "undefined") {
  const selectors = {
    HISTORY: '[id^="history"]',
    CONVERSATION_SELECTOR: 'a[href*="/c/"]',
    // Most specific first. The last ones carried this extension before
    // ChatGPT gave the button a test id.
    menuTrigger: [
      'button[data-testid^="history-item-"][data-testid$="-options"]',
      'button[aria-haspopup="menu"]',
      '[id^="radix-"]',
      '[data-testid*="menu"]',
      'button[aria-haspopup="true"]',
      "button[aria-expanded]",
    ],
    menuItem: ['[role="menuitem"]'],
    menuItemById: {
      archive: '[data-testid="archive-chat-menu-item"]',
      delete: '[data-testid="delete-chat-menu-item"]',
    },
    confirmDialog: '[role="dialog"], [role="alertdialog"]',
    confirmButtonById: '[data-testid="delete-conversation-confirm-button"]',
  };

  function findHistoryContainer() {
    const legacy = document.querySelector(selectors.HISTORY);
    if (legacy) return legacy;
    return window.TidyDom.densestAncestor(selectors.CONVERSATION_SELECTOR, 45);
  }

  async function performAction(link, action, ctx) {
    const { delay, hover, waitForAny, waitForTextMatch, waitForElement, adaptiveDelay } = window.TidyDom;
    const pace = (ms) => delay(adaptiveDelay(ms, ctx.totalCount, ctx.successRate));

    hover(link);
    await pace(20);

    // Only one site menu can be open at a time. Hovering above is safe to
    // overlap across rows; everything from here on is not.
    const release = await ctx.menuMutex.acquire();
    try {
      const trigger = await waitForAny(selectors.menuTrigger, link, 1200);
      if (!trigger) return false;
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "mouse" }));
      await pace(40);

      const item =
        (await waitForElement(selectors.menuItemById[action], document, 250)) ||
        (await waitForTextMatch(selectors.menuItem, window.TidyWords[action], document, 800));
      if (!item) {
        window.TidyDom.dismissMenu();
        return false;
      }
      item.click();
      await pace(60);
      if (action !== "delete") return true;

      const confirm =
        (await waitForElement(selectors.confirmButtonById, document, 800)) ||
        (await waitForTextMatch(
          ["button"],
          window.TidyWords.delete,
          document.querySelector(selectors.confirmDialog) || document.createElement("div"),
          500
        ));
      if (!confirm) return false;
      confirm.click();
      await pace(80);
      return true;
    } finally {
      release();
    }
  }

  window.TidySiteAdapter = {
    id: "chatgpt",
    displayName: "ChatGPT",
    actionVerb: "archive",
    actionLabel: "Archive",
    actionVerbIng: "Archiving",
    actionVerbPast: "archived",
    requiresSecondConfirm: false,
    restoreHint: "You can restore them from ChatGPT’s archived list.",
    preferFixedMount: false,
    concurrencyPrefetch: 4,
    clickActions: ["archive", "delete"],
    selectors,
    isActivePage() {
      return true;
    },
    findHistoryContainer,
    performAction,
  };
}
