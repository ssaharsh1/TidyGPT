console.log("bulkOperations.js loaded");

// Circuit breaker for handling repeated failures.
//
// The pause is held as a shared promise that every worker awaits, rather
// than as a counter each worker checks alone. With bounded concurrency the
// latter did nothing useful: one worker would sleep and reset the counter
// while its peers kept hammering a page that was clearly failing.
const circuitBreaker = {
  failureThreshold: 5,
  failureCount: 0,
  resetTimeout: 5000,
  pause: null,

  async execute(operation) {
    // Wait out a pause another worker already opened.
    while (this.pause) await this.pause;

    if (this.failureCount >= this.failureThreshold) {
      console.log("Circuit breaker open, pausing operations for 5 seconds");
      this.pause = window.TidyDom.delay(this.resetTimeout).then(() => {
        this.failureCount = 0;
        this.pause = null;
      });
      await this.pause;
    }

    try {
      const result = await operation();
      if (result) {
        this.failureCount = 0;
      } else {
        this.failureCount++;
      }
      return result;
    } catch (error) {
      this.failureCount++;
      throw error;
    }
  },

  reset() {
    this.failureCount = 0;
    this.pause = null;
  },
};

// Works one row's menu, and only counts it once the row has left the list.
//
// The row is looked up again by its address before every attempt. A sidebar can
// replace or recycle its elements while we work, and acting on a stale one
// could delete something the user never picked.
async function runRowAction(href, action, ctx, maxRetries = 3) {
  const adapter = window.TidySiteAdapter;
  const { totalCount, successRate, index: currentIndex } = ctx;
  let clicked = false;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const link = window.TidyDom.findRow(href);
    if (!link) return clicked;
    try {
      const result = await adapter.performAction(link, action, ctx);
      if (result) {
        clicked = true;
        if (await window.TidyDom.waitForRowGone(href)) return true;
      }

      if (attempt < maxRetries) {
        const retryDelay = window.TidyDom.adaptiveDelay(100 * Math.pow(2, attempt - 1), totalCount, successRate);
        console.log(`Retry ${attempt}/${maxRetries} for conversation ${currentIndex} in ${retryDelay}ms`);
        await window.TidyDom.delay(retryDelay);
      }
    } catch (error) {
      console.error(`Attempt ${attempt} failed for conversation ${currentIndex}:`, error);
      if (attempt < maxRetries) {
        const retryDelay = window.TidyDom.adaptiveDelay(200 * Math.pow(2, attempt - 1), totalCount, successRate);
        await window.TidyDom.delay(retryDelay);
      }
    }
  }
  return false;
}

function getSelectedConversations() {
  return [...document.querySelectorAll(`.${window.CHECKBOX_CLASS}:checked`)];
}

// Kept as a named export for callers; the implementation lives in utils.js
// so wrapping and unwrapping can never drift apart again.
function removeAllCheckboxes() {
  window.tidyRemoveAllCheckboxes();
}

async function bulkRunConversations() {
  const adapter = window.TidySiteAdapter;
  if (!adapter) {
    console.error("TidyGPT: no site adapter available, aborting bulk run");
    return;
  }

  const selectedConversations = getSelectedConversations();

  if (selectedConversations.length === 0) {
    console.log("No conversations to process.");
    removeAllCheckboxes();
    return;
  }

  const targets = selectedConversations
    .map((checkbox) => checkbox.closest(window.Selectors.CONVERSATION_SELECTOR)?.getAttribute("href"))
    .filter(Boolean);
  const total = targets.length;
  console.log(`Starting bulk ${adapter.actionVerb} of ${total} conversations`);

  circuitBreaker.reset();
  showProgressIndicator(total, adapter);

  let successCount = 0;
  let errorCount = 0;
  let processedCount = 0;
  let currentSuccessRate = 1.0;

  // Phase B (menu open -> click -> optional confirm) is serialized behind
  // this mutex so only one site menu is ever open at once; Phase A (row
  // lookup, hover) for the next `concurrencyPrefetch` items overlaps with
  // whichever item currently holds the mutex.
  const menuMutex = new window.TidySemaphore(1);
  const concurrency = Math.max(1, Math.min(adapter.concurrencyPrefetch || 1, total));

  let nextIndex = 0;

  async function worker() {
    // Checked only between items, not mid-sequence: aborting a click
    // sequence partway (menu open, confirm pending) would leave the site's
    // own UI in a state we didn't put it in and can't clean up.
    while (nextIndex < total && !cancelRequested) {
      const i = nextIndex++;
      const href = targets[i];
      const currentIndex = i + 1;

      try {
        const result = await circuitBreaker.execute(() =>
          runRowAction(href, adapter.actionVerb, {
            index: currentIndex,
            totalCount: total,
            successRate: currentSuccessRate,
            menuMutex,
          })
        );
        if (result) {
          successCount++;
        } else {
          errorCount++;
        }
      } catch (error) {
        console.error(`Error processing conversation ${currentIndex}:`, error);
        errorCount++;
      }

      processedCount++;
      updateProgressIndicator(processedCount, total);
      currentSuccessRate = successCount / processedCount;

      // Allow the UI to breathe every 10 conversations for large operations
      if (total > 20 && processedCount % 10 === 0 && processedCount < total) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));

  const wasCancelled = cancelRequested;
  console.log(
    `Bulk ${adapter.actionVerb} ${wasCancelled ? "stopped" : "completed"}. Success: ${successCount}, Errors: ${errorCount}, Success Rate: ${Math.round(currentSuccessRate * 100)}%`
  );

  showSummary(successCount, errorCount, total, adapter, wasCancelled);
}

// One surface for the whole run: it opens as progress and resolves in place
// into the result, rather than swapping a modal for a separate toast.
const PROGRESS_ID = "tidy-run-panel";
const BACKDROP_ID = "tidy-run-backdrop";

// Set by the Stop button, read by the worker loop between items. The panel
// blocks the page for the duration of a run — for a destructive, unattended
// batch that can run for minutes, that has to come with a way out.
let cancelRequested = false;

function ensureRunPanelStyles() {
  if (document.getElementById("tidy-run-panel-styles")) return;
  const style = document.createElement("style");
  style.id = "tidy-run-panel-styles";
  style.textContent = `
    #${BACKDROP_ID} {
      position: fixed;
      inset: 0;
      z-index: 2147483100;
      background: rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      animation: tidy-run-fade 0.15s ease both;
    }
    #${PROGRESS_ID} {
      width: min(330px, calc(100vw - 32px));
      padding: 20px;
      border-radius: 12px;
      background: #17161a;
      color: #f2f0ec;
      border: 1px solid rgba(255,255,255,0.13);
      box-shadow: 0 18px 52px rgba(0,0,0,0.45);
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      animation: tidy-run-in 0.2s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    #${PROGRESS_ID} .tidy-run-figure {
      font-size: 30px;
      font-weight: 600;
      letter-spacing: -0.035em;
      font-variant-numeric: tabular-nums;
      line-height: 1;
    }
    #${PROGRESS_ID} .tidy-run-caption {
      margin-top: 8px;
      font-size: 13px;
      color: rgba(242,240,236,0.62);
    }
    #${PROGRESS_ID} .tidy-run-track {
      margin-top: 16px;
      height: 2px;
      background: rgba(255,255,255,0.12);
      overflow: hidden;
    }
    #${PROGRESS_ID} .tidy-run-fill {
      height: 100%;
      width: 0%;
      background: #f2f0ec;
      transition: width 0.24s ease;
    }
    #${PROGRESS_ID} .tidy-run-failed { color: #ff8b76; }
    #${PROGRESS_ID} .tidy-run-cancel {
      margin-top: 16px;
      width: 100%;
      padding: 8px 0;
      border-radius: 8px;
      border: 1px solid rgba(255,255,255,0.16);
      background: transparent;
      color: rgba(242,240,236,0.7);
      font: inherit;
      font-size: 12.5px;
      cursor: pointer;
      transition: background 0.14s ease, color 0.14s ease;
    }
    #${PROGRESS_ID} .tidy-run-cancel:hover { background: rgba(255,255,255,0.08); color: #f2f0ec; }
    #${PROGRESS_ID} .tidy-run-cancel:disabled { opacity: 0.5; cursor: default; }
    @keyframes tidy-run-in {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes tidy-run-fade {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) {
      #${PROGRESS_ID}, #${BACKDROP_ID} { animation: none !important; }
      #${PROGRESS_ID} .tidy-run-fill { transition: none !important; }
    }
  `;
  document.head.appendChild(style);
}

function showProgressIndicator(totalCount, adapter) {
  cancelRequested = false;
  ensureRunPanelStyles();
  hideProgressIndicator();

  const backdrop = document.createElement("div");
  backdrop.id = BACKDROP_ID;

  const panel = document.createElement("div");
  panel.id = PROGRESS_ID;
  panel.setAttribute("role", "status");
  panel.setAttribute("aria-live", "polite");
  panel.innerHTML = `
    <div class="tidy-run-figure"><span id="tidy-run-done">0</span> / ${totalCount}</div>
    <div class="tidy-run-caption" id="tidy-run-caption">${adapter.actionVerbIng} your ${adapter.displayName} chats…</div>
    <div class="tidy-run-track"><div class="tidy-run-fill" id="tidy-run-fill"></div></div>
    <button type="button" class="tidy-run-cancel" id="tidy-run-cancel">Stop</button>
  `;
  backdrop.appendChild(panel);
  document.body.appendChild(backdrop);

  panel.querySelector("#tidy-run-cancel").addEventListener("click", () => {
    cancelRequested = true;
    const btn = panel.querySelector("#tidy-run-cancel");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Stopping…";
    }
    const caption = panel.querySelector("#tidy-run-caption");
    if (caption) caption.textContent = "Finishing the current chat, then stopping…";
  });
}

function updateProgressIndicator(current, total) {
  const done = document.getElementById("tidy-run-done");
  const fill = document.getElementById("tidy-run-fill");
  if (done) done.textContent = String(current);
  if (fill) fill.style.width = `${Math.round((current / total) * 100)}%`;
}

function hideProgressIndicator() {
  document.getElementById(BACKDROP_ID)?.remove();
  document.getElementById(PROGRESS_ID)?.remove();
}

// Resolves the same panel into its result state, then dismisses itself.
function showSummary(successCount, errorCount, totalCount, adapter, wasCancelled) {
  // Resolve the running panel in place. If something removed it mid-run,
  // rebuild it rather than finishing with no feedback at all.
  ensureRunPanelStyles();
  let panel = document.getElementById(PROGRESS_ID);
  if (!panel) {
    const backdrop = document.createElement("div");
    backdrop.id = BACKDROP_ID;
    panel = document.createElement("div");
    panel.id = PROGRESS_ID;
    panel.setAttribute("role", "status");
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
  }

  // Reads as one sentence with the figure above it — "12 / chats deleted in
  // Claude." — matching the confirmation dialog's phrasing.
  const noun = successCount === 1 ? "chat" : "chats";
  const skipped = totalCount - successCount - errorCount;

  const failedLine = errorCount
    ? `<div class="tidy-run-caption tidy-run-failed">${errorCount} couldn’t be ${adapter.actionVerbPast}. Select those again to retry.</div>`
    : "";
  const stoppedLine =
    wasCancelled && skipped > 0
      ? `<div class="tidy-run-caption">Stopped — ${skipped} left untouched. Select them again to finish.</div>`
      : "";

  panel.innerHTML = `
    <div class="tidy-run-figure">${successCount}</div>
    <div class="tidy-run-caption">${noun} ${adapter.actionVerbPast} in ${adapter.displayName}.</div>
    ${failedLine}
    ${stoppedLine}
  `;

  setTimeout(hideProgressIndicator, errorCount || (wasCancelled && skipped > 0) ? 6000 : 2200);
}

// Export for use in other modules
window.bulkRunConversations = bulkRunConversations;

// The engine's last resort when a site's endpoint stops answering: the same
// menus, for whichever of its chats are on the page.
const clickMutex = new window.TidySemaphore(1);
window.TidyClickFallback = {
  find(item) {
    const provider = window.Tidy.providers[window.TidySiteAdapter.id];
    return window.findHistoryContainer()?.querySelector(provider.linkFor(item.id)) || null;
  },
  canReach(item) {
    return !!this.find(item);
  },
  async act(item, action) {
    if (!window.TidySiteAdapter.clickActions.includes(action)) return false;
    const link = this.find(item);
    if (!link) return false;
    const ctx = { index: 1, totalCount: 1, successRate: 1, menuMutex: clickMutex };
    return runRowAction(link.getAttribute("href"), action, ctx, 2);
  },
};
window.removeAllCheckboxes = removeAllCheckboxes;
