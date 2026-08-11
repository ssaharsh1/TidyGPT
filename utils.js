// Cache for user info to reduce API calls
let userInfoCache = null;
let userInfoCacheTime = 0;
const USER_INFO_CACHE_DURATION = 300000; // 5 minutes cache

// Define getUserInfo function with caching
function getUserInfo() {
  return new Promise((resolve, reject) => {
    const now = Date.now();
    
    // Check cache first
    if (userInfoCache && now - userInfoCacheTime < USER_INFO_CACHE_DURATION) {
      resolve(userInfoCache);
      return;
    }
    
    chrome.runtime.sendMessage({ action: "getUserInfo" }, (response) => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
      } else if (response.error) {
        reject(new Error(response.error));
      } else {
        // Cache the user info
        userInfoCache = response.userInfo;
        userInfoCacheTime = now;
        resolve(response.userInfo);
      }
    });
  });
}

// Clear user info cache when needed
function clearUserInfoCache() {
  userInfoCache = null;
  userInfoCacheTime = 0;
}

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

async function tidyWaitForElement(selector, parent = document, timeout = 800) {
  const startedAt = Date.now();
  let pollInterval = 15;
  while (Date.now() - startedAt < timeout) {
    const element = parent.querySelector(selector);
    if (element) return element;
    if (Date.now() - startedAt > timeout / 2) pollInterval = 25;
    await tidyDelay(pollInterval);
  }
  return null;
}

async function tidyFindElementWithFallback(selectors, parent = document, timeout = 800) {
  for (const selector of selectors) {
    const element = await tidyWaitForElement(selector, parent, timeout);
    if (element) return element;
  }
  return null;
}

// Polls for an element matching one of `selectors` whose text content
// includes one of `textMatches` (case-insensitive). Used for menu items and
// dialog buttons that don't expose a stable data-testid.
async function tidyWaitForTextMatch(selectors, textMatches, parent = document, timeout = 800) {
  const startedAt = Date.now();
  let pollInterval = 15;
  const lowerTexts = textMatches.map((t) => t.toLowerCase());
  while (Date.now() - startedAt < timeout) {
    for (const selector of selectors) {
      const elements = parent.querySelectorAll(selector);
      const match = Array.from(elements).find((el) => {
        const text = el.textContent.trim().toLowerCase();
        return lowerTexts.some((t) => text.includes(t));
      });
      if (match) return match;
    }
    if (Date.now() - startedAt > timeout / 2) pollInterval = 25;
    await tidyDelay(pollInterval);
  }
  return null;
}

function tidyDispatchHover(el) {
  el.dispatchEvent(new MouseEvent("mouseover", { view: window, bubbles: true, cancelable: true }));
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

// Export functions for use in other modules
window.getUserInfo = getUserInfo;
window.clearUserInfoCache = clearUserInfoCache;
window.TidySemaphore = TidySemaphore;
window.TidyDom = {
  delay: tidyDelay,
  waitForElement: tidyWaitForElement,
  findElementWithFallback: tidyFindElementWithFallback,
  waitForTextMatch: tidyWaitForTextMatch,
  dispatchHover: tidyDispatchHover,
  adaptiveDelay: tidyAdaptiveDelay,
};
