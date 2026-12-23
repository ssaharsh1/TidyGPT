console.log("addCheckboxes.js loaded");

function tidyCheckboxClass() {
  return window.CHECKBOX_CLASS || "conversation-checkbox";
}

function tidyClickIsOnOurCheckbox(target) {
  if (!target || target.nodeType !== Node.ELEMENT_NODE) return false;
  const cbClass = tidyCheckboxClass();
  const input = target.closest?.(`input[type="checkbox"].${cbClass}`);
  return !!input;
}

// Cache for conversation elements
let conversationCache = null;
let conversationCacheTime = 0;
const CONVERSATION_CACHE_DURATION = 2000; // 2 second cache

// Batch processing for better performance
const BATCH_SIZE = 10;
const BATCH_DELAY = 5; // 5ms between batches

// Create a new checkbox element with specific styles
function createCheckbox(index) {
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = tidyCheckboxClass();
  checkbox.dataset.index = index;
  checkbox.style.cssText = `
    margin-right: 8px;
    margin-left: 4px;
    position: relative;
    top: 1px;
    flex-shrink: 0;
    z-index: 5;
    pointer-events: auto;
  `;
  checkbox.addEventListener("click", handleCheckboxClick);
  return checkbox;
}

function handleCheckboxClick(event) {
  event.stopPropagation(); // Prevent parent click handler from running
  // Allow normal toggle
  if (window.shiftPressed && window.lastCheckedCheckbox) {
    checkPreviousCheckboxes(event.target);
  }
  window.lastCheckedCheckbox = event.target;
}

function toggleCheckboxInConversation(conversation, event) {
  event.preventDefault();
  event.stopPropagation();

  const checkbox = conversation.querySelector(`.${tidyCheckboxClass()}`);
  if (checkbox) {
    checkbox.checked = !checkbox.checked;
    checkPreviousCheckboxes(checkbox);
    if (checkbox.checked) {
      window.lastCheckedCheckbox = checkbox;
    }
  }
}

function checkPreviousCheckboxes(clickedCheckbox) {
  if (window.shiftPressed && window.lastCheckedCheckbox) {
    const allCheckboxes = Array.from(
      document.querySelectorAll(`.${tidyCheckboxClass()}`)
    );
    const start = allCheckboxes.indexOf(window.lastCheckedCheckbox);
    const end = allCheckboxes.indexOf(clickedCheckbox);

    const [lower, upper] = start < end ? [start, end] : [end, start];

    for (let i = lower; i <= upper; i++) {
      allCheckboxes[i].checked = true;
    }
  }
}

let shiftListenersAdded = false;

function addShiftKeyEventListeners() {
  if (shiftListenersAdded) return; // once per page, not once per "Select"
  shiftListenersAdded = true;

  // Use passive listeners for better performance
  document.addEventListener("keydown", (event) => {
    if (event.key === "Shift") {
      window.shiftPressed = true;
    }
  }, { passive: true });

  document.addEventListener("keyup", (event) => {
    if (event.key === "Shift") {
      window.shiftPressed = false;
    }
  }, { passive: true });
}

// Optimized conversation query with caching
function getCachedConversations() {
  const now = Date.now();
  if (conversationCache && now - conversationCacheTime < CONVERSATION_CACHE_DURATION) {
    return conversationCache;
  }
  
  const history =
    typeof window.findHistoryContainer === "function"
      ? window.findHistoryContainer()
      : document.querySelector(window.Selectors.HISTORY);
  if (history) {
    conversationCache = history.querySelectorAll(window.Selectors.CONVERSATION_SELECTOR);
    conversationCacheTime = now;
    return conversationCache;
  }
  return [];
}

// Clear cache when needed
function clearConversationCache() {
  conversationCache = null;
  conversationCacheTime = 0;
}

// Process conversations in batches for better performance
async function processConversationBatch(conversations, startIndex, endIndex) {
  const fragment = document.createDocumentFragment();
  const processedConversations = [];
  
  for (let i = startIndex; i < endIndex && i < conversations.length; i++) {
    const conversation = conversations[i];
    const processed = processSingleConversation(conversation, i);
    if (processed) {
      processedConversations.push(processed);
    }
  }
  
  // Apply all changes at once using document fragment
  if (fragment.children.length > 0) {
    conversations[0].parentNode.appendChild(fragment);
  }
  
  return processedConversations;
}

// Binds the row-click handler exactly once per row. The handler stays bound
// for the life of the row, so it must stand down when selection mode is off
// — otherwise its preventDefault() would keep swallowing clicks and the
// chat link would stop navigating for the rest of the page's life.
function bindRowClickOnce(conversation) {
  if (conversation.dataset.tidyBound === "1") return;
  conversation.dataset.tidyBound = "1";

  // Capture phase, so we run before the site's own React handlers.
  conversation.addEventListener(
    "click",
    (event) => {
      if (tidyClickIsOnOurCheckbox(event.target)) return;
      // No checkbox in the row means we are not selecting — let it through.
      if (!conversation.querySelector(`.${tidyCheckboxClass()}`)) return;
      toggleCheckboxInConversation(conversation, event);
    },
    { passive: false, capture: true }
  );
}

// Process a single conversation with optimized DOM manipulation. Idempotent:
// re-running on an already-wrapped row reuses its wrapper instead of nesting
// a second one inside it.
function processSingleConversation(conversation, index) {
  const existingCheckbox = conversation.querySelector(`.${tidyCheckboxClass()}`);
  const isChecked = existingCheckbox ? existingCheckbox.checked : false;
  if (existingCheckbox) existingCheckbox.remove();

  const checkbox = createCheckbox(index);
  checkbox.checked = isChecked;

  let wrapper = conversation.querySelector(`:scope > .${window.CHECKBOX_WRAP_CLASS}`);
  if (wrapper) {
    wrapper.insertBefore(checkbox, wrapper.firstChild);
  } else {
    // Shared wrapper helper, so creation and teardown agree on what a
    // wrapped row looks like (see tidyRemoveAllCheckboxes in utils.js).
    wrapper = window.tidyWrapRow(conversation, checkbox);
  }

  // Do not set pointer-events: none on the row <a> — it blocks checkbox hits in newer ChatGPT layouts.
  bindRowClickOnce(conversation);
  conversation.style.cursor = "pointer";

  return { conversation, flexContainer: wrapper };
}

// 添加复选框到每个对话 - optimized version
async function addCheckboxes() {
  if (window.TidySiteAdapter?.isActivePage && !window.TidySiteAdapter.isActivePage()) {
    console.log("TidyGPT: not on an active page for this site, skipping checkbox injection");
    return;
  }

  console.log("Adding checkboxes to conversations...", window.Selectors);

  // Use cached conversations for better performance
  const conversations = getCachedConversations();
  
  if (conversations.length === 0) {
    console.log("No conversations found");
    return;
  }
  
  console.log(`Processing ${conversations.length} conversations in batches of ${BATCH_SIZE}`);
  
  // Process conversations in batches
  for (let i = 0; i < conversations.length; i += BATCH_SIZE) {
    const endIndex = Math.min(i + BATCH_SIZE, conversations.length);
    
    // Process batch
    await processConversationBatch(conversations, i, endIndex);
    
    // Small delay between batches to prevent UI blocking
    if (endIndex < conversations.length) {
      await new Promise(resolve => setTimeout(resolve, BATCH_DELAY));
    }
  }
  
  addShiftKeyEventListeners();
  console.log("Finished adding checkboxes to all conversations");
}

// Export functions for use in other modules
window.addCheckboxes = addCheckboxes;
window.clearConversationCache = clearConversationCache;
