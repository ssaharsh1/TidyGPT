// Site adapter for chat.openai.com / chatgpt.com.
// Behavior ported as-is from the pre-rewrite bulkArchiveConversations.js —
// this site's selectors already work in production, so the rewrite only
// relocates the logic behind the adapter interface without changing it.
if (typeof window.TidySiteAdapter === "undefined") {
  const selectors = {
    HISTORY: '[id^="history"]',
    CONVERSATION_SELECTOR: 'a[href*="/c/"]',
    TITLE_SELECTOR: ".relative.grow.overflow-hidden.whitespace-nowrap",
    INTERACTIVE_ELEMENT_SELECTOR: "button",
    threeDotButtonFallbacks: [
      '[id^="radix-"]',
      '[data-testid*="menu"]',
      'button[aria-haspopup="true"]',
      'button[aria-expanded]',
    ],
    interactiveElementFallbacks: ["button", '[role="button"]', "a[href]"],
    menuItemSelectors: ['div[role="menuitem"]', 'button[role="menuitem"]', '[data-testid*="archive"]', '[data-testid*="Archive"]'],
    menuItemTextMatches: ["Archive", "归档", "封存"],
  };

  function findHistoryContainer() {
    const legacy = document.querySelector(selectors.HISTORY);
    if (legacy) return legacy;

    const firstChat = document.querySelector(selectors.CONVERSATION_SELECTOR);
    if (!firstChat) return null;

    let best = null;
    let bestScore = 0;
    let node = firstChat.parentElement;
    for (let depth = 0; depth < 45 && node; depth++) {
      const score = node.querySelectorAll(selectors.CONVERSATION_SELECTOR).length;
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
      node = node.parentElement;
    }
    return best;
  }

  // checkbox.parentElement is the flex container addCheckboxes.js wraps
  // around the row's original content (including any nested controls);
  // its own parentElement is the conversation <a> itself, which is where
  // ChatGPT renders the three-dot trigger.
  async function performAction(checkbox, ctx) {
    const { totalCount, successRate } = ctx;
    const { delay, findElementWithFallback, waitForTextMatch } = window.TidyDom;

    const initialDelay = window.TidyDom.adaptiveDelay(10, totalCount, successRate);
    await delay(initialDelay);

    const conversationElement = checkbox.parentElement;

    const interactiveElement = await findElementWithFallback(
      [selectors.INTERACTIVE_ELEMENT_SELECTOR, ...selectors.interactiveElementFallbacks],
      conversationElement
    );

    if (!interactiveElement) {
      if (totalCount <= 20) {
        const title = conversationElement.querySelector(selectors.TITLE_SELECTOR)?.textContent || "this conversation";
        console.log(`Skipping conversation - no interactive elements found: "${title}"`);
      }
      return false;
    }

    interactiveElement.dispatchEvent(new MouseEvent("mouseover", { view: window, bubbles: true, cancelable: true }));
    await delay(window.TidyDom.adaptiveDelay(20, totalCount, successRate));

    // Only one site menu can be open at a time; everything above this
    // point (locating the row, hovering to reveal it) is safe to run
    // concurrently across several rows, so it happens before the mutex.
    const releaseMenuMutex = await ctx.menuMutex.acquire();
    try {
      const threeDotButton = await findElementWithFallback(
        selectors.threeDotButtonFallbacks,
        conversationElement.parentElement,
        800
      );

      if (!threeDotButton) return false;

      threeDotButton.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "mouse" }));
      await delay(window.TidyDom.adaptiveDelay(40, totalCount, successRate));

      const archiveButton = await waitForTextMatch(selectors.menuItemSelectors, selectors.menuItemTextMatches, document, 800);

      if (!archiveButton) return false;

      archiveButton.click();
      await delay(window.TidyDom.adaptiveDelay(60, totalCount, successRate));
      return true;
    } finally {
      releaseMenuMutex();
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
    selectors,
    isActivePage() {
      return true;
    },
    findHistoryContainer,
    performAction,
  };
}
