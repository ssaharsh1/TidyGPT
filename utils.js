// Bounded-concurrency gate used by bulkOperations.js to overlap row prep
// (Phase A) while serializing the actual menu-open/click/confirm sequence
// (Phase B) so only one site menu is ever open at a time.
class TidySemaphore {
  constructor(concurrency) {
    this.concurrency = Math.max(1, concurrency || 1);
    this.active = 0;
    this.queue = [];
  }

  acquire() {
    return new Promise((resolve) => {
      const tryAcquire = () => {
        if (this.active < this.concurrency) {
          this.active++;
          resolve(() => this.release());
        } else {
          this.queue.push(tryAcquire);
        }
      };
      tryAcquire();
    });
  }

  release() {
    this.active--;
    const next = this.queue.shift();
    if (next) next();
  }
}

// Shared DOM-polling helpers used by bulkOperations.js and by each site
// adapter's performAction() implementation.
function tidyDelay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Sites animate a menu away before removing it, and a background tab pauses
// that animation, so the last chat's closed menu can still be on the page when
// the next one opens. Its "Delete" belongs to the wrong chat.
function tidyIsLive(el) {
  return !el.closest('[data-closed], [data-state="closed"][role="menu"], [data-state="closed"][role="dialog"], [data-state="closed"][role="alertdialog"]');
}

async function tidyWaitForElement(selector, parent = document, timeout = 800) {
  const startedAt = Date.now();
  let pollInterval = 15;
  while (Date.now() - startedAt < timeout) {
    const element = [...parent.querySelectorAll(selector)].find(tidyIsLive);
    if (element) return element;
    if (Date.now() - startedAt > timeout / 2) pollInterval = 25;
    await tidyDelay(pollInterval);
  }
  return null;
}

// Polls all of `selectors` together, preferring the earliest that matches.
async function tidyWaitForAny(selectors, parent = document, timeout = 800) {
  const startedAt = Date.now();
  for (;;) {
    for (const selector of selectors) {
      const element = parent.querySelector(selector);
      if (element) return element;
    }
    if (Date.now() - startedAt >= timeout) return null;
    await tidyDelay(20);
  }
}

// Polls for an element matching one of `selectors` whose text matches one of
// `textMatches` (case-insensitive). Used for menu items and dialog buttons
// that don't expose a stable data-testid. A whole-label match beats a partial
// one: in some languages "Remove from project" contains the word for "Delete".
async function tidyWaitForTextMatch(selectors, textMatches, parent = document, timeout = 800) {
  const startedAt = Date.now();
  let pollInterval = 15;
  const lowerTexts = textMatches.map((t) => t.toLowerCase());
  // "Sil" is Turkish for delete, but it's also inside plenty of other words.
  const partials = lowerTexts.filter((t) => t.length > 3 || /[^\x00-\x7f]/.test(t));
  const textOf = (el) => el.textContent.trim().toLowerCase();
  // ChatGPT prints the shortcut key straight after the label: "ArchiveA".
  const hasShortcut = (text) => lowerTexts.some((t) => text.startsWith(t) && text.length - t.length <= 2);
  while (Date.now() - startedAt < timeout) {
    const elements = selectors.flatMap((selector) => Array.from(parent.querySelectorAll(selector))).filter(tidyIsLive);
    const match =
      elements.find((el) => lowerTexts.includes(textOf(el))) ||
      elements.find((el) => hasShortcut(textOf(el))) ||
      elements.find((el) => partials.some((t) => textOf(el).includes(t)));
    if (match) return match;
    if (Date.now() - startedAt > timeout / 2) pollInterval = 25;
    await tidyDelay(pollInterval);
  }
  return null;
}

function tidyHover(el) {
  const init = { view: window, bubbles: true, cancelable: true };
  el.dispatchEvent(new PointerEvent("pointerover", { ...init, pointerType: "mouse" }));
  el.dispatchEvent(new MouseEvent("mouseover", init));
}

// Closes a menu we opened but found nothing in, so it isn't left hanging over
// the next row's.
function tidyDismissMenu() {
  const target = document.querySelector('[role="menu"]') || document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

// Finds a list by walking up from its first link to the smallest ancestor
// that holds the most of them.
function tidyDensestAncestor(linkSelector, maxDepth) {
  let best = null;
  let bestScore = 0;
  let node = document.querySelector(linkSelector)?.parentElement;
  for (let depth = 0; depth < maxDepth && node; depth++) {
    const score = node.querySelectorAll(linkSelector).length;
    if (score > bestScore) {
      bestScore = score;
      best = node;
    }
    node = node.parentElement;
  }
  return best;
}

// Finds a chat's row by where it links to. Sites redraw their sidebar while we
// work, so an element captured earlier may be detached, or worse, reused for a
// different chat. The address is the only identity worth trusting.
function tidyFindRow(href) {
  return window.findHistoryContainer()?.querySelector(`a[href="${CSS.escape(href)}"]`) || null;
}

// Clicking a menu only asks the site to do something. The row leaving the list
// is the evidence that it did. Two looks in a row, with the list itself on
// screen, so a redraw in progress isn't mistaken for a deletion.
async function tidyWaitForRowGone(href, timeout = 5000) {
  const startedAt = Date.now();
  let missing = 0;
  while (Date.now() - startedAt < timeout) {
    if (!window.findHistoryContainer() || tidyFindRow(href)) missing = 0;
    else if (++missing === 2) return true;
    await tidyDelay(80);
  }
  return false;
}

// Scales a base delay up when a batch is large or the running success rate
// is poor, so slow/struggling pages get more breathing room automatically.
function tidyAdaptiveDelay(baseDelay, batchSize, successRate) {
  let multiplier = 1;
  if (batchSize > 100) multiplier *= 1.5;
  if (batchSize > 50) multiplier *= 1.2;
  if (successRate < 0.8) multiplier *= 1.5;
  if (successRate < 0.6) multiplier *= 2;
  return Math.round(baseDelay * multiplier);
}

// Wraps a conversation row's original content alongside our checkbox. The
// wrapper is tagged so teardown can find it by identity — earlier versions
// sniffed for `div[style*="display: flex"]` containing a checkbox, which
// silently stopped matching as soon as the checkbox had been removed first.
function tidyWrapRow(conversation, checkbox) {
  const wrapper = document.createElement("div");
  wrapper.className = window.CHECKBOX_WRAP_CLASS;
  wrapper.style.cssText = `
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 0;
    min-height: 32px;
  `;
  wrapper.appendChild(checkbox);
  Array.from(conversation.children).forEach((child) => wrapper.appendChild(child));
  conversation.appendChild(wrapper);
  return wrapper;
}

// The single teardown path: unwraps every row we touched and drops our
// checkboxes. Safe to call repeatedly, and safe to call on rows that were
// never wrapped.
function tidyRemoveAllCheckboxes() {
  const wrapClass = window.CHECKBOX_WRAP_CLASS;
  const cbClass = window.CHECKBOX_CLASS || "conversation-checkbox";

  document.querySelectorAll(`.${wrapClass}`).forEach((wrapper) => {
    const row = wrapper.parentElement;
    try {
      wrapper.querySelectorAll(`.${cbClass}`).forEach((cb) => cb.remove());
      if (row) {
        while (wrapper.firstChild) row.appendChild(wrapper.firstChild);
      }
      wrapper.remove();
    } catch (error) {
      console.error("TidyGPT: could not unwrap a row:", error);
    }
  });

  // Any checkbox whose wrapper is already gone (or that predates the
  // wrapper marker) still needs clearing.
  document.querySelectorAll(`.${cbClass}`).forEach((cb) => cb.remove());

  window.lastCheckedCheckbox = null;
  if (typeof window.clearConversationCache === "function") window.clearConversationCache();
}

// Export functions for use in other modules
window.TidySemaphore = TidySemaphore;
window.tidyWrapRow = tidyWrapRow;
window.tidyRemoveAllCheckboxes = tidyRemoveAllCheckboxes;
window.TidyDom = {
  delay: tidyDelay,
  waitForElement: tidyWaitForElement,
  waitForTextMatch: tidyWaitForTextMatch,
  waitForAny: tidyWaitForAny,
  findRow: tidyFindRow,
  waitForRowGone: tidyWaitForRowGone,
  hover: tidyHover,
  dismissMenu: tidyDismissMenu,
  densestAncestor: tidyDensestAncestor,
  adaptiveDelay: tidyAdaptiveDelay,
};
