// Performance-optimized embedded UI for TidyGPT
// Prevents multiple initializations
if (window.tidyGPTInitialized) {
  console.log("TidyGPT already initialized, skipping...");
} else {
  window.tidyGPTInitialized = true;

  console.log("TidyGPT embedded UI loading...");

  // Global variable to track if extension is enabled
  let embeddedUIEnabled = true;

  // Global variable to track the dynamic checkbox observer
  let dynamicCheckboxObserver = null;

  // True while a bulk run is executing. The run iterates over checkbox
  // elements captured up front, so anything that detaches them mid-flight
  // (Done, Escape, the popup toggle, an SPA re-init) would silently break
  // every remaining item in the batch.
  let runInProgress = false;

  // A toggle or SPA navigation that arrives mid-run is deferred rather than
  // dropped: applying it immediately would tear down checkboxes the run is
  // still iterating, but discarding it left the popup's stored state and
  // the card visibly disagreeing until the page was reloaded, or a
  // navigation mid-run leaving the card mounted against a page structure
  // that no longer existed. runFinishedHook() reconciles whichever one — or
  // both — arrived, once it's safe to act on them.
  let pendingToggle = null;
  let pendingReinit = false;

  function runFinishedHook() {
    if (pendingToggle !== null) {
      const enabled = pendingToggle;
      pendingToggle = null;
      pendingReinit = false; // toggling supersedes a plain re-init
      toggleButtonVisibility(enabled);
      return;
    }
    if (pendingReinit) {
      pendingReinit = false;
      initializeEmbeddedUI();
    }
  }

  // Cache for frequently used selectors and elements
  const elementCache = new Map();
  const EMBEDDED_CACHE_DURATION = 1000; // 1 second cache

  function adapter() {
    return window.TidySiteAdapter;
  }

  function isActivePage() {
    const a = adapter();
    return !!a && (!a.isActivePage || a.isActivePage());
  }

  // Debounce function for performance
  function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }

  // Optimized element query with caching
  function getCachedElement(selector, parent = document) {
    const cacheKey = `${selector}-${parent === document ? "doc" : "parent"}`;
    const now = Date.now();

    if (elementCache.has(cacheKey)) {
      const cached = elementCache.get(cacheKey);
      if (now - cached.timestamp < EMBEDDED_CACHE_DURATION) {
        return cached.element;
      }
    }

    const element = parent.querySelector(selector);
    if (element) {
      elementCache.set(cacheKey, { element, timestamp: now });
    }
    return element;
  }

  // Clear cache when needed
  function clearElementCache() {
    elementCache.clear();
  }

  /**
   * A site's sidebar is not always <aside>; the first aside on the page may
   * be the wrong panel. Prefer a container on the left that holds many
   * conversation links, then find an anchor to insert after.
   */
  function findPrimarySidebarMount() {
    if (adapter()?.preferFixedMount) {
      return { sidebarRoot: null, anchor: null };
    }

    const conversationSelector = window.Selectors.CONVERSATION_SELECTOR;
    const scored = [];

    function consider(root) {
      if (!root || root.nodeType !== Node.ELEMENT_NODE) return;
      const links = root.querySelectorAll(conversationSelector);
      const n = links.length;
      if (n < 1) return;
      const rect = root.getBoundingClientRect();
      const leftRail = rect.left < window.innerWidth * 0.5 && rect.width < window.innerWidth * 0.55;
      scored.push({ root, n, leftRail, area: rect.width * rect.height });
    }

    document.querySelectorAll('aside, nav, [role="navigation"]').forEach(consider);
    document.querySelectorAll('[class*="sidebar"], [data-testid*="sidebar"]').forEach((el) => {
      if (el.matches("aside, nav")) return;
      consider(el);
    });

    scored.sort((a, b) => {
      if (a.leftRail !== b.leftRail) return a.leftRail ? -1 : 1;
      if (a.n !== b.n) return b.n - a.n;
      return b.area - a.area;
    });

    let sidebarRoot = scored[0]?.root || null;

    // New accounts / empty history: no conversation links yet — still find
    // the rail via a Library-style anchor or the first aside.
    if (!sidebarRoot) {
      const lib =
        document.querySelector('[data-testid="sidebar-item-library"]') ||
        document.querySelector('a[href*="/library"]');
      sidebarRoot =
        lib?.closest('aside, nav, [role="navigation"]') ||
        document.querySelector("nav[aria-label]") ||
        document.querySelector("aside nav") ||
        document.querySelector("aside");
    }

    if (!sidebarRoot) {
      return { sidebarRoot: null, anchor: null };
    }

    return { sidebarRoot, anchor: resolveMountAnchor(sidebarRoot) };
  }

  /**
   * Where the card sits inside the rail. The goal on every site is the same:
   * sit directly above the conversation list, so the card is adjacent to the
   * rows it acts on and reads as part of the site's own navigation instead
   * of floating over the page.
   *
   * Each adapter can name its own anchor (sites label their nav differently
   * — ChatGPT has "Library", Claude doesn't); otherwise we fall back to
   * finding the conversation-list block and inserting above it.
   */
  function resolveMountAnchor(root) {
    const a = adapter();

    if (typeof a.resolveMountAnchor === "function") {
      const custom = a.resolveMountAnchor(root);
      if (custom?.element) return custom;
    }

    const named =
      root.querySelector('[data-testid="sidebar-item-library"]') ||
      root.querySelector('a[href*="/library"]') ||
      [...root.querySelectorAll("a, button, [role='button']")].find((node) =>
        /^library$/i.test((node.textContent || "").replace(/\s+/g, " ").trim())
      );
    if (named) return { element: named, position: "after" };

    // Generic fallback: find the block that holds the conversation list and
    // insert directly above it.
    const listBlock = findConversationListBlock(root);
    if (listBlock) return { element: listBlock, position: "before" };

    return null;
  }

  // Walks up from the first conversation link to the highest ancestor that
  // still holds only conversation-list content (not the whole rail), so the
  // card lands immediately above the list rather than above all navigation.
  function findConversationListBlock(root) {
    const firstChat = root.querySelector(window.Selectors.CONVERSATION_SELECTOR);
    if (!firstChat) return null;

    const totalLinks = root.querySelectorAll("a[href]").length;
    let node = firstChat.parentElement;
    let candidate = null;

    while (node && node !== root) {
      const conversationCount = node.querySelectorAll(window.Selectors.CONVERSATION_SELECTOR).length;
      const linkCount = node.querySelectorAll("a[href]").length;
      // Stop before swallowing the rail's non-conversation nav items.
      if (linkCount >= totalLinks) break;
      if (conversationCount >= 1) candidate = node;
      node = node.parentElement;
    }

    return candidate;
  }

  let sidebarMountObserver = null;
  let sidebarMountDebounceTimer = null;

  function startSidebarMountObserver() {
    if (sidebarMountObserver) return;
    sidebarMountObserver = new MutationObserver(() => {
      if (!embeddedUIEnabled || !isActivePage()) return;
      // A floating card doesn't count: it still has to move into the sidebar
      // when the user opens one.
      if (document.getElementById("tidy-gpt-sidebar-buttons")) return;
      clearTimeout(sidebarMountDebounceTimer);
      sidebarMountDebounceTimer = setTimeout(() => {
        if (!embeddedUIEnabled || !isActivePage()) return;
        if (document.getElementById("tidy-gpt-sidebar-buttons")) return;
        clearElementCache();
        addTidyPanel();
      }, 450);
    });
    sidebarMountObserver.observe(document.body, { childList: true, subtree: true });
  }

  function stopSidebarMountObserver() {
    if (sidebarMountObserver) {
      sidebarMountObserver.disconnect();
      sidebarMountObserver = null;
    }
    clearTimeout(sidebarMountDebounceTimer);
    sidebarMountDebounceTimer = null;
  }

  function ensureTidyGPTSurfaceStyles() {
    const STYLE_ID = "tidy-gpt-surface-styles-v9";
    if (document.getElementById(STYLE_ID)) return;
    [
      "tidy-gpt-surface-styles",
      "tidy-gpt-surface-styles-v3",
      "tidy-gpt-surface-styles-v4",
      "tidy-gpt-surface-styles-v5",
      "tidy-gpt-surface-styles-v6",
      "tidy-gpt-surface-styles-v7",
      "tidy-gpt-surface-styles-v8",
    ].forEach((id) => document.getElementById(id)?.remove());
    const style = document.createElement("style");
    style.id = STYLE_ID;
    // The card is a guest in someone else's sidebar: every surface colour is
    // mixed from the host's own `currentColor`, so it inherits their theme
    // instead of imposing one. The single literal colour is the destructive
    // red, which carries meaning rather than decoration.
    style.textContent = `
    #tidy-gpt-sidebar-buttons.tidy-gpt-sidebar-mount {
      margin: 4px 6px 8px;
      position: relative;
      z-index: 5;
      container-type: inline-size;
      flex-shrink: 0;
      align-self: flex-start;
      box-sizing: border-box;
      width: 100%;
      max-width: min(154px, calc(100% - 10px));
      min-width: 108px;
      overflow: visible;
      font-family: inherit;
      -webkit-font-smoothing: antialiased;
    }
    /* ChatGPT's rail is narrow with compact rows, so the capped width above
       matches it. Claude and Gemini have wider rails with full-width rows —
       a 154px card there reads as a stray fragment. */
    #tidy-gpt-sidebar-buttons[data-tidy-site="claude"].tidy-gpt-sidebar-mount,
    #tidy-gpt-sidebar-buttons[data-tidy-site="gemini"].tidy-gpt-sidebar-mount {
      max-width: calc(100% - 16px);
      margin: 6px 8px 10px;
    }
    /* A collapsed sidebar is only as wide as an icon. */
    @container (max-width: 90px) {
      #tidy-gpt-sidebar-buttons #tidy-gpt-trigger-label { display: none; }
    }

    /* Clear of the top left corner, where every site keeps the button that
       opens its sidebar, and of the strip a collapsed sidebar leaves. */
    #tidy-gpt-button-container.tidy-gpt-fixed-mount {
      position: fixed !important;
      bottom: 16px !important;
      left: 72px !important;
      z-index: 999999 !important;
      width: 160px;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    /* On a narrow window the message box fills the bottom edge. */
    @media (max-width: 900px) {
      #tidy-gpt-button-container.tidy-gpt-fixed-mount {
        bottom: auto !important;
        left: auto !important;
        top: 64px !important;
        right: 12px !important;
      }
    }

    #tidy-gpt-sidebar-buttons .tidy-gpt-shell,
    #tidy-gpt-button-container .tidy-gpt-shell {
      display: flex;
      flex-direction: column;
      min-width: 0;
      max-width: 100%;
      border-radius: 6px;
      border: 1px solid color-mix(in srgb, currentColor 13%, transparent);
      background: color-mix(in srgb, currentColor 4%, transparent);
      overflow: hidden;
    }
    /* The fallback panel floats free of any rail, so it can't borrow the
       host's colour — it carries the same self-sufficient surface as the
       confirm dialog instead. */
    #tidy-gpt-button-container .tidy-gpt-shell {
      background: #17161a;
      color: #f2f0ec;
      border-color: rgba(255,255,255,0.13);
      box-shadow: 0 8px 26px rgba(0,0,0,0.34);
    }

    /* A run's own backdrop already blocks the page, but the trigger stays
       reachable by keyboard — this marks it inert rather than leaving Enter
       produce a silent no-op. */
    #tidy-gpt-sidebar-buttons[data-tidy-running="true"] .tidy-gpt-shell,
    #tidy-gpt-button-container[data-tidy-running="true"] .tidy-gpt-shell {
      opacity: 0.55;
      pointer-events: none;
    }

    #tidy-gpt-sidebar-buttons .tidy-gpt-row,
    #tidy-gpt-button-container .tidy-gpt-row {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 30px;
      padding: 6px 9px;
      margin: 0;
      cursor: pointer;
      border: none;
      background: transparent;
      color: inherit;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      text-align: start;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      letter-spacing: -0.005em;
      line-height: 1.2;
      box-sizing: border-box;
      border-radius: 0;
      transition: background 0.14s ease;
    }
    #tidy-gpt-sidebar-buttons[data-tidy-site="claude"] .tidy-gpt-row,
    #tidy-gpt-sidebar-buttons[data-tidy-site="gemini"] .tidy-gpt-row {
      min-height: 34px;
      font-size: 13px;
      padding: 7px 11px;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-row:hover,
    #tidy-gpt-button-container .tidy-gpt-row:hover {
      background: color-mix(in srgb, currentColor 8%, transparent);
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-row:focus-visible,
    #tidy-gpt-button-container .tidy-gpt-row:focus-visible {
      outline: 2px solid color-mix(in srgb, currentColor 55%, transparent);
      outline-offset: -2px;
    }

    #tidy-gpt-sidebar-buttons .tidy-gpt-row-icon,
    #tidy-gpt-button-container .tidy-gpt-row-icon {
      flex: 0 0 14px;
      width: 14px;
      height: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0.75;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-row-icon svg,
    #tidy-gpt-button-container .tidy-gpt-row-icon svg {
      width: 14px;
      height: 14px;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-row[data-active="true"] .tidy-gpt-row-icon,
    #tidy-gpt-button-container .tidy-gpt-row[data-active="true"] .tidy-gpt-row-icon {
      opacity: 1;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-row-label,
    #tidy-gpt-button-container .tidy-gpt-row-label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Selection count sits on the trigger row while picking. */
    #tidy-gpt-sidebar-buttons .tidy-gpt-tally,
    #tidy-gpt-button-container .tidy-gpt-tally {
      flex: 0 0 auto;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      opacity: 0.55;
    }

    #tidy-gpt-sidebar-buttons .tidy-gpt-expand,
    #tidy-gpt-button-container .tidy-gpt-expand {
      flex: 0 1 auto;
      min-height: 0;
      max-height: 0;
      opacity: 0;
      overflow: hidden;
      transition: max-height 0.26s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.18s ease;
      pointer-events: none;
      border-top: 1px solid transparent;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-expand[data-tidy-open="true"],
    #tidy-gpt-button-container .tidy-gpt-expand[data-tidy-open="true"] {
      max-height: 80px;
      opacity: 1;
      pointer-events: auto;
      border-top-color: color-mix(in srgb, currentColor 11%, transparent);
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-expand-inner,
    #tidy-gpt-button-container .tidy-gpt-expand-inner {
      padding: 5px;
    }

    /* The committed action. Flat fill, no gradient, no glow — the colour is
       the signal, and only the destructive variant gets one. */
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn,
    #tidy-gpt-button-container .tidy-gpt-action-btn {
      border-radius: 4px;
      font-weight: 600;
      transition: background 0.14s ease, opacity 0.14s ease;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn--danger,
    #tidy-gpt-button-container .tidy-gpt-action-btn--danger {
      background: #d8402c;
      color: #fff;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn--danger:hover,
    #tidy-gpt-button-container .tidy-gpt-action-btn--danger:hover {
      background: #c4351f;
    }
    /* Archiving is reversible, so it gets a tinted rather than a solid
       treatment — it stays legible against any host theme because both the
       fill and the text derive from the host's own currentColor, and it
       leaves the solid red reserved for the irreversible action. */
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn--neutral,
    #tidy-gpt-button-container .tidy-gpt-action-btn--neutral {
      background: color-mix(in srgb, currentColor 13%, transparent);
      color: inherit;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 18%, transparent);
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn--neutral:hover,
    #tidy-gpt-button-container .tidy-gpt-action-btn--neutral:hover {
      background: color-mix(in srgb, currentColor 20%, transparent);
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn[aria-disabled="true"],
    #tidy-gpt-button-container .tidy-gpt-action-btn[aria-disabled="true"] {
      opacity: 0.38;
      cursor: default;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn[aria-busy="true"],
    #tidy-gpt-button-container .tidy-gpt-action-btn[aria-busy="true"] {
      opacity: 0.7;
      pointer-events: none;
    }
    #tidy-gpt-sidebar-buttons .tidy-gpt-action-btn .tidy-gpt-row-icon,
    #tidy-gpt-button-container .tidy-gpt-action-btn .tidy-gpt-row-icon {
      opacity: 1;
    }

    /* First-run hint. Shown once, ever. */
    #tidy-instructions.tidy-gpt-toast {
      position: fixed;
      left: 14px;
      bottom: max(16px, env(safe-area-inset-bottom, 16px));
      max-width: min(320px, calc(100vw - 28px));
      padding: 14px 15px;
      border-radius: 10px;
      font-size: 12.5px;
      line-height: 1.5;
      z-index: 2147483000;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: #17161a;
      color: #f2f0ec;
      border: 1px solid rgba(255,255,255,0.12);
      box-shadow: 0 10px 34px rgba(0,0,0,0.3);
      animation: tidy-gpt-rise 0.26s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    #tidy-instructions.tidy-gpt-toast kbd {
      font-family: inherit;
      font-size: 11px;
      padding: 1px 4px;
      border-radius: 3px;
      background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.14);
    }

    /* Confirmation. */
    #tidy-gpt-confirm-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.5);
      z-index: 2147483100;
      display: flex;
      align-items: center;
      justify-content: center;
      animation: tidy-gpt-fade 0.15s ease both;
    }
    #tidy-gpt-confirm-dialog {
      width: min(330px, calc(100vw - 32px));
      background: #17161a;
      color: #f2f0ec;
      border: 1px solid rgba(255,255,255,0.13);
      border-radius: 12px;
      padding: 20px;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      box-shadow: 0 18px 52px rgba(0,0,0,0.45);
      animation: tidy-gpt-rise 0.2s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    #tidy-gpt-confirm-dialog h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      line-height: 1.3;
      color: #f2f0ec;
    }
    #tidy-gpt-confirm-dialog p {
      margin: 8px 0 18px;
      font-size: 12.5px;
      line-height: 1.5;
      color: rgba(242,240,236,0.55);
    }
    #tidy-gpt-confirm-dialog p.tidy-gpt-confirm-danger {
      color: #ff8b76;
    }
    #tidy-gpt-confirm-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    #tidy-gpt-confirm-actions button {
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.14s ease;
    }
    #tidy-gpt-confirm-cancel {
      background: rgba(255,255,255,0.09);
      color: #f2f0ec;
    }
    #tidy-gpt-confirm-cancel:hover { background: rgba(255,255,255,0.15); }
    #tidy-gpt-confirm-ok { color: #fff; background: #d8402c; }
    #tidy-gpt-confirm-ok:hover { background: #c4351f; }
    #tidy-gpt-confirm-ok[data-destructive="false"] { background: #f2f0ec; color: #17161a; }
    #tidy-gpt-confirm-ok[data-destructive="false"]:hover { background: #fff; }
    #tidy-gpt-confirm-actions button:focus-visible {
      outline: 2px solid #f2f0ec;
      outline-offset: 2px;
    }

    @keyframes tidy-gpt-rise {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes tidy-gpt-fade {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) {
      #tidy-gpt-sidebar-buttons .tidy-gpt-expand,
      #tidy-gpt-sidebar-buttons .tidy-gpt-row,
      #tidy-gpt-button-container .tidy-gpt-expand,
      #tidy-gpt-button-container .tidy-gpt-row,
      #tidy-gpt-confirm-actions button {
        transition: none !important;
      }
      #tidy-instructions.tidy-gpt-toast,
      #tidy-gpt-confirm-backdrop,
      #tidy-gpt-confirm-dialog {
        animation: none !important;
      }
    }
  `;
    document.head.appendChild(style);
  }

  const TIDY_ICON_SELECT = `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z"/><path fill-rule="evenodd" d="M4 5a2 2 0 012-2v1a2 2 0 002 2h4a2 2 0 002-2V3a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3zm-3 4a1 1 0 100 2h.01a1 1 0 100-2H7zm3 0a1 1 0 100 2h3a1 1 0 100-2h-3z" clip-rule="evenodd"/></svg>`;

  const TIDY_ICON_DONE = `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>`;

  const { t, tn, n, language, direction } = window.Tidy.text;
  const IDLE_LABEL = t("cleanUp");

  function tidyClearCollapseTimer(buttonContainer) {
    const prev = buttonContainer.dataset.tidyCollapseTimer;
    if (prev) {
      clearTimeout(Number(prev));
      delete buttonContainer.dataset.tidyCollapseTimer;
    }
  }

  function tidySetTriggerState(buttonContainer, selecting) {
    const iconWrap = buttonContainer.querySelector("#tidy-gpt-trigger-icon");
    const label = buttonContainer.querySelector("#tidy-gpt-trigger-label");
    const trigger = buttonContainer.querySelector("#tidy-gpt-trigger");
    if (!iconWrap || !label || !trigger) return;
    trigger.setAttribute("data-active", selecting ? "true" : "false");
    trigger.setAttribute("aria-pressed", selecting ? "true" : "false");
    trigger.setAttribute("aria-expanded", selecting ? "true" : "false");
    label.textContent = selecting ? t("done") : IDLE_LABEL;
    trigger.setAttribute("aria-label", label.textContent); // the icon can be alone
    iconWrap.innerHTML = selecting ? TIDY_ICON_DONE : TIDY_ICON_SELECT;
  }

  // Styled in-panel confirmation, replacing window.confirm(). Resolves true
  // if the user confirms, false on cancel/backdrop click/Escape.
  function showTidyConfirmDialog(count) {
    const a = adapter();
    ensureTidyGPTSurfaceStyles();

    return new Promise((resolve) => {
      const backdrop = document.createElement("div");
      backdrop.id = "tidy-gpt-confirm-backdrop";

      const dialog = document.createElement("div");
      dialog.id = "tidy-gpt-confirm-dialog";
      dialog.setAttribute("role", "alertdialog");
      dialog.setAttribute("aria-modal", "true");

      const isDelete = a.action === "delete";
      dialog.lang = language;
      dialog.dir = direction;

      dialog.innerHTML = `
      <h2>${tn(isDelete ? "confirmDelete" : "confirmArchive", count)}</h2>
      <p class="${isDelete ? "tidy-gpt-confirm-danger" : ""}">${t(isDelete ? "warnDelete" : "warnArchive", a.displayName)}</p>
      <div id="tidy-gpt-confirm-actions">
        <button type="button" id="tidy-gpt-confirm-cancel">${t("cancel")}</button>
        <button type="button" id="tidy-gpt-confirm-ok" data-destructive="${isDelete}">${t(`${a.action}N`, n(count))}</button>
      </div>
    `;

      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);

      const cleanup = (result) => {
        document.removeEventListener("keydown", onKeydown, true);
        backdrop.remove();
        resolve(result);
      };

      const onKeydown = (e) => {
        if (e.key === "Escape") cleanup(false);
      };
      document.addEventListener("keydown", onKeydown, true);

      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) cleanup(false);
      });

      dialog.querySelector("#tidy-gpt-confirm-cancel").addEventListener("click", () => cleanup(false));
      dialog.querySelector("#tidy-gpt-confirm-ok").addEventListener("click", () => cleanup(true));
      dialog.querySelector("#tidy-gpt-confirm-ok").focus();
    });
  }

  function tidyBuildActionRow(buttonContainer) {
    const a = adapter();
    const actionButton = document.createElement("button");
    actionButton.type = "button";
    actionButton.className = `tidy-gpt-row tidy-gpt-action-btn ${a.action === "delete" ? "tidy-gpt-action-btn--danger" : "tidy-gpt-action-btn--neutral"}`;

    const actionIcon = document.createElement("span");
    actionIcon.className = "tidy-gpt-row-icon";
    actionIcon.innerHTML = a.action === "delete"
      ? `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M9 2a1 1 0 00-1 1v1H4a1 1 0 000 2h12a1 1 0 100-2h-4V3a1 1 0 00-1-1H9zM5 7a1 1 0 011 1v9a2 2 0 002 2h4a2 2 0 002-2V8a1 1 0 112 0v9a4 4 0 01-4 4H8a4 4 0 01-4-4V8a1 1 0 011-1z" clip-rule="evenodd"/></svg>`
      : `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M2 3a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H3a1 1 0 01-1-1V3zM3 7a1 1 0 011-1h12a1 1 0 011 1v8a1 1 0 01-1 1H4a1 1 0 01-1-1V7z"/><path d="M7 9a1 1 0 011-1h4a1 1 0 110 2H8a1 1 0 01-1-1z"/></svg>`;

    const actionText = document.createElement("span");
    actionText.className = "tidy-gpt-row-label";

    actionButton.appendChild(actionIcon);
    actionButton.appendChild(actionText);

    // The button states exactly what it will do to how many things, and
    // goes inert when there is nothing selected — so the label is the
    // affordance rather than a shake on a dead click.
    const renderIdleLabel = () => {
      const selected = countSelected();
      const disabled = selected === 0;
      actionButton.setAttribute("aria-disabled", String(disabled));
      actionText.textContent = disabled ? t(a.action) : t(`${a.action}N`, n(selected));
    };
    actionButton.tidyRefresh = renderIdleLabel;
    renderIdleLabel();

    actionButton.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();

      const selectedCount = countSelected();
      if (selectedCount === 0) return;

      const confirmed = await showTidyConfirmDialog(selectedCount);
      if (!confirmed) return;

      const trigger = buttonContainer.querySelector("#tidy-gpt-trigger");
      try {
        runInProgress = true;
        buttonContainer.dataset.tidyRunning = "true";
        trigger?.setAttribute("aria-busy", "true");
        actionButton.setAttribute("aria-busy", "true");
        actionText.textContent = t(a.action === "delete" ? "deleting" : "archiving");

        await window.bulkRunConversations();

        exitSelectionMode(buttonContainer);
      } catch (error) {
        console.error(`Error during ${a.action}:`, error);
      } finally {
        runInProgress = false;
        delete buttonContainer.dataset.tidyRunning;
        trigger?.removeAttribute("aria-busy");
        actionButton.removeAttribute("aria-busy");
        renderIdleLabel();
        runFinishedHook();
      }
    });

    return actionButton;
  }

  function countSelected() {
    return document.querySelectorAll(`.${window.CHECKBOX_CLASS || "conversation-checkbox"}:checked`).length;
  }

  // Keeps the action button's count and the trigger's tally in step with
  // whatever the user has ticked. Cheap enough to run on every change.
  function refreshSelectionUi() {
    const count = countSelected();
    document.querySelectorAll(".tidy-gpt-action-btn").forEach((btn) => btn.tidyRefresh?.());
    document.querySelectorAll(".tidy-gpt-tally").forEach((tally) => {
      tally.textContent = count > 0 ? n(count) : "";
    });
  }
  window.tidyRefreshSelectionUi = refreshSelectionUi;

  // Builds the trigger + expandable action-row shell shared by both the
  // sidebar-mounted panel and the fixed-position fallback panel.
  function buildTidyPanelShell() {
    const shell = document.createElement("div");
    shell.className = "tidy-gpt-shell";

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.id = "tidy-gpt-trigger";
    trigger.className = "tidy-gpt-row";
    trigger.setAttribute("aria-pressed", "false");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("data-active", "false");
    trigger.setAttribute("aria-label", IDLE_LABEL);

    const iconWrap = document.createElement("span");
    iconWrap.id = "tidy-gpt-trigger-icon";
    iconWrap.className = "tidy-gpt-row-icon";
    iconWrap.innerHTML = TIDY_ICON_SELECT;

    const label = document.createElement("span");
    label.id = "tidy-gpt-trigger-label";
    label.className = "tidy-gpt-row-label";
    label.textContent = IDLE_LABEL;

    const tally = document.createElement("span");
    tally.className = "tidy-gpt-tally";

    trigger.appendChild(iconWrap);
    trigger.appendChild(label);
    trigger.appendChild(tally);

    const expand = document.createElement("div");
    expand.id = "tidy-gpt-actions-expand";
    expand.className = "tidy-gpt-expand";
    expand.setAttribute("data-tidy-open", "false");

    const expandInner = document.createElement("div");
    expandInner.className = "tidy-gpt-expand-inner";

    const actionSlot = document.createElement("div");
    actionSlot.id = "tidy-gpt-action-slot";
    expandInner.appendChild(actionSlot);
    expand.appendChild(expandInner);

    shell.appendChild(trigger);
    shell.appendChild(expand);
    return shell;
  }

  function wireTriggerBehavior(buttonContainer) {
    const trigger = buttonContainer.querySelector("#tidy-gpt-trigger");

    const selectionIsOpen = () => {
      const ex = buttonContainer.querySelector("#tidy-gpt-actions-expand");
      return ex?.getAttribute("data-tidy-open") === "true";
    };

    // Acts on the leading edge: a click must register immediately. The
    // previous trailing debounce delayed every toggle by 120ms, so the
    // button felt dead, and a quick double-click collapsed into a single
    // toggle. The guard below still swallows accidental repeat-fires.
    let busyUntil = 0;

    const toggleSelection = () => {
      if (runInProgress) return; // never tear down mid-run
      const now = Date.now();
      if (now < busyUntil) return;
      busyUntil = now + 250;

      if (selectionIsOpen()) {
        exitSelectionMode(buttonContainer);
        return;
      }
      openCleaner();
    };

    // Picking rows in the sidebar is the backup plan, offered by the cleanup
    // screen when it can't load the full history.
    buttonContainer.tidyStartSelection = () => {
      showActionButtons(buttonContainer);

      if (typeof window.addCheckboxes === "function") {
        void window.addCheckboxes().then(refreshSelectionUi);
      } else {
        console.error("addCheckboxes function not found");
        return;
      }

      maybeShowFirstRunHint();
    };

    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleSelection();
    });

    trigger.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleSelection();
      }
    });
  }

  function openCleaner() {
    window.Tidy.cleaner.open({
      onUseSidebar: () => {
        // The card may have been remounted while the screen was open.
        const container =
          document.getElementById("tidy-gpt-sidebar-buttons") || document.getElementById("tidy-gpt-button-container");
        container?.tidyStartSelection();
      },
    });
  }

  // Single exit path, so Done, Escape, and teardown all leave the same state.
  function exitSelectionMode(buttonContainer) {
    const container =
      buttonContainer ||
      document.getElementById("tidy-gpt-sidebar-buttons") ||
      document.getElementById("tidy-gpt-button-container");
    if (container) hideActionButtons(container);
    window.tidyRemoveAllCheckboxes();
    hideTidyInstructions();
    stopDynamicCheckboxObserver();
    stopSelectionWatch();
    // Clears the trigger's tally, which would otherwise keep displaying the
    // count from the selection that was just acted on.
    refreshSelectionUi();
  }

  function selectionModeActive() {
    return !!document.querySelector('.tidy-gpt-expand[data-tidy-open="true"]');
  }

  // Escape is the conventional way out of a selection mode, and without it
  // the only exit is finding the card again.
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || runInProgress) return;
      if (document.getElementById("tidy-gpt-confirm-backdrop")) return; // dialog owns Escape
      if (!selectionModeActive()) return;
      exitSelectionMode(null);
    },
    true
  );

  // Function to add the Tidy panel (sidebar-mounted, or fixed fallback)
  function mountSidebarPanel(sidebarRoot, anchor) {
    const buttonContainer = document.createElement("div");
    buttonContainer.id = "tidy-gpt-sidebar-buttons";
    buttonContainer.className = "tidy-gpt-sidebar-mount";
    buttonContainer.dataset.tidySite = adapter().id;
    buttonContainer.appendChild(buildTidyPanelShell());
    wireTriggerBehavior(buttonContainer);

    if (anchor?.element?.parentNode) {
      try {
        const { element, position } = anchor;
        element.parentNode.insertBefore(buttonContainer, position === "before" ? element : element.nextSibling);
        return;
      } catch (error) {
        console.error("TidyGPT: error inserting panel at anchor:", error);
      }
    }
    sidebarRoot.appendChild(buttonContainer);
  }

  function mountFixedPanel() {
    const buttonContainer = document.createElement("div");
    buttonContainer.id = "tidy-gpt-button-container";
    buttonContainer.className = "tidy-gpt-fixed-mount";
    buttonContainer.appendChild(buildTidyPanelShell());
    wireTriggerBehavior(buttonContainer);
    document.body.insertBefore(buttonContainer, document.body.firstChild);
  }

  // Sign-in pages have no sidebar either, but there is nothing to clean up yet.
  function isSignInPage() {
    const fields = 'input[type="email"], input[name="email"], [data-testid="login-button"], a[href*="accounts.google.com/ServiceLogin"]';
    return (
      !document.querySelector(window.Selectors.CONVERSATION_SELECTOR) &&
      [...document.querySelectorAll(fields)].some((el) => el.checkVisibility())
    );
  }

  function addTidyPanel() {
    if (!isActivePage()) return;

    if (!embeddedUIEnabled) {
      console.log("TidyGPT is disabled, not adding panel");
      return;
    }

    // A real sidebar mount is always terminal — never touch it once it exists.
    if (document.getElementById("tidy-gpt-sidebar-buttons")) return;

    ensureTidyGPTSurfaceStyles();

    const { sidebarRoot, anchor } = findPrimarySidebarMount();
    const existingFixedContainer = document.getElementById("tidy-gpt-button-container");

    if (sidebarRoot) {
      // A proper sidebar just became available (e.g. a slow-to-hydrate SPA
      // finished rendering after we'd already fallen back to the fixed
      // panel) — upgrade to it, unless the user is mid-selection, in which
      // case leave the fixed panel alone rather than disrupt their state.
      if (existingFixedContainer) {
        const trigger = existingFixedContainer.querySelector("#tidy-gpt-trigger");
        if (trigger?.getAttribute("data-active") === "true") return;
        tidyClearCollapseTimer(existingFixedContainer);
        existingFixedContainer.remove();
      }
      mountSidebarPanel(sidebarRoot, anchor);
      restoreSelectionStateIfNeeded();
      return;
    }

    if (isSignInPage()) {
      existingFixedContainer?.remove();
      return;
    }

    if (existingFixedContainer) return; // Already showing the fallback; keep retrying for a sidebar via the observer.
    mountFixedPanel();
    restoreSelectionStateIfNeeded();
  }

  // A host sidebar that re-renders can take our card with it while the
  // checkboxes we injected are still sitting on the rows. Remounting into a
  // default, collapsed state would leave the page showing checkboxes that
  // the card claims not to have — so adopt the existing selection instead.
  function restoreSelectionStateIfNeeded() {
    const stillSelecting = document.querySelector(`.${window.CHECKBOX_CLASS || "conversation-checkbox"}`);
    if (!stillSelecting) return;

    const container =
      document.getElementById("tidy-gpt-sidebar-buttons") || document.getElementById("tidy-gpt-button-container");
    if (!container) return;

    showActionButtons(container);
    refreshSelectionUi();
  }

  // Expand action row smoothly (reserved slot + max-height) to avoid layout snapping
  function showActionButtons(buttonContainer) {
    tidyClearCollapseTimer(buttonContainer);

    const expand = buttonContainer.querySelector("#tidy-gpt-actions-expand");
    const slot = buttonContainer.querySelector("#tidy-gpt-action-slot");
    if (!expand || !slot) return;

    if (!slot.querySelector(".tidy-gpt-action-btn")) {
      slot.appendChild(tidyBuildActionRow(buttonContainer));
    }

    // Set state synchronously. This used to run inside requestAnimationFrame,
    // which never fires in a hidden or throttled tab — leaving the card stuck
    // showing "Select" with a collapsed, invisible action row while the
    // checkboxes were already on the page, and leaving every later click on
    // the wrong branch of the toggle. Only the CSS transition needs a frame;
    // the state does not.
    expand.setAttribute("data-tidy-open", "true");
    tidySetTriggerState(buttonContainer, true);

    startSelectionWatch();
    startDynamicCheckboxObserver();
    setTimeout(() => {
      processNewConversations();
      refreshSelectionUi();
    }, 200);
  }

  // Shift-range selection sets `.checked` directly without firing change
  // events, so watch clicks at the document level (after the row handlers
  // have run) rather than binding to each checkbox.
  let selectionWatchHandler = null;

  function startSelectionWatch() {
    if (selectionWatchHandler) return;
    const refresh = () => {
      // setTimeout rather than rAF: this must still run in a throttled tab,
      // and it only needs to land after the row's own click handlers.
      setTimeout(refreshSelectionUi, 0);
    };
    const onKeyup = (e) => {
      // Scoped to Shift: it's the only key a selection click depends on
      // (range-select), and a range is already fully applied by the time
      // the originating click's own handler returns, so this key handler
      // isn't strictly load-bearing for correctness either — but keeping
      // it scoped means selecting text or typing in a chat's composer
      // while selection mode is open doesn't trigger a full recount, which
      // an unscoped listener did on every keystroke.
      if (e.key === "Shift") refresh();
    };
    selectionWatchHandler = { click: refresh, keyup: onKeyup };
    // Capture phase is required, not incidental: the row and checkbox
    // handlers both call stopPropagation(), so a bubble-phase listener here
    // would never see a selection click and the count would only move when
    // the user clicked somewhere else entirely. Capture runs before them,
    // and the deferred read above still lands after they have toggled.
    document.addEventListener("click", selectionWatchHandler.click, true);
    document.addEventListener("keyup", selectionWatchHandler.keyup, true);
  }

  function stopSelectionWatch() {
    if (!selectionWatchHandler) return;
    document.removeEventListener("click", selectionWatchHandler.click, true);
    document.removeEventListener("keyup", selectionWatchHandler.keyup, true);
    selectionWatchHandler = null;
  }

  function hideActionButtons(buttonContainer) {
    stopSelectionWatch();
    const expand = buttonContainer.querySelector("#tidy-gpt-actions-expand");
    const slot = buttonContainer.querySelector("#tidy-gpt-action-slot");

    tidySetTriggerState(buttonContainer, false);
    if (expand) expand.setAttribute("data-tidy-open", "false");

    tidyClearCollapseTimer(buttonContainer);
    const tid = setTimeout(() => {
      if (slot && slot.isConnected) slot.innerHTML = "";
      delete buttonContainer.dataset.tidyCollapseTimer;
    }, 280);
    buttonContainer.dataset.tidyCollapseTimer = String(tid);
  }

  // Removes any mounted panel DOM without touching the user's on/off
  // preference (used when SPA navigation moves off an active page).
  function removeTidyPanelDom() {
    const sidebarButtonContainer = document.getElementById("tidy-gpt-sidebar-buttons");
    if (sidebarButtonContainer) {
      tidyClearCollapseTimer(sidebarButtonContainer);
      sidebarButtonContainer.remove();
    }
    const fixedContainer = document.getElementById("tidy-gpt-button-container");
    if (fixedContainer) {
      tidyClearCollapseTimer(fixedContainer);
      fixedContainer.remove();
    }
  }

  let mountAttemptTimers = [];

  function clearMountAttempts() {
    mountAttemptTimers.forEach(clearTimeout);
    mountAttemptTimers = [];
  }

  // Retries mounting on a short schedule. The MutationObserver alone isn't
  // enough: it only fires on DOM changes, so on an idle page (e.g. right
  // after re-enabling from the popup) a single failed attempt would never
  // be retried.
  function scheduleMountAttempts(delays = [0, 300, 900, 2000, 3500]) {
    clearMountAttempts();
    delays.forEach((ms) => {
      const id = setTimeout(() => {
        if (!embeddedUIEnabled || !isActivePage()) return;
        if (document.getElementById("tidy-gpt-sidebar-buttons")) return;
        clearElementCache();
        addTidyPanel();
      }, ms);
      mountAttemptTimers.push(id);
    });
  }

  // Function to toggle panel visibility
  function toggleButtonVisibility(enabled) {
    if (runInProgress) {
      console.log("TidyGPT: deferring toggle until the run in progress finishes");
      pendingToggle = enabled;
      return;
    }
    embeddedUIEnabled = enabled;

    if (enabled) {
      startSidebarMountObserver();
      scheduleMountAttempts();
    } else {
      clearMountAttempts();
      stopSidebarMountObserver();
      removeTidyPanelDom();
      window.tidyRemoveAllCheckboxes();
      hideTidyInstructions();
      stopDynamicCheckboxObserver();
      stopSelectionWatch();
    }
  }

  let cacheTimer = null;

  // Function to initialize the embedded UI system with performance optimizations
  function initializeEmbeddedUI() {
    console.log("Initializing embedded UI...");
    if (runInProgress) {
      pendingReinit = true;
      return;
    }

    if (!isActivePage()) {
      removeTidyPanelDom();
      return;
    }

    const mount = () => {
      if (!embeddedUIEnabled) return;
      startSidebarMountObserver();
      scheduleMountAttempts([400, 900, 1800, 3000, 5000]);
    };
    // After an update this copy can't read settings, but its card should stay:
    // clicking it is how people find out that they need to refresh.
    if (!window.Tidy.isConnected()) mount();
    else
      chrome.storage.sync.get(["tidyGPTEnabled"], (result) => {
        embeddedUIEnabled = result.tidyGPTEnabled !== false;
        mount();
      });

    // Clear caches periodically to prevent memory leaks. This function runs
    // again on every in-app navigation, so guard against stacking timers.
    cacheTimer ??= setInterval(() => {
      clearElementCache();
      if (typeof clearConversationCache === "function") clearConversationCache();
    }, 60000);

    console.log("Embedded UI initialization complete");
  }

  // Shown exactly once, ever — the full instructions live in the extension
  // popup, so this only exists to orient someone on their very first run.
  function maybeShowFirstRunHint() {
    if (!window.Tidy.isConnected()) return;
    chrome.storage.sync.get(["tidyHelpSeen"], (result) => {
      if (result.tidyHelpSeen) return;
      chrome.storage.sync.set({ tidyHelpSeen: true });
      showTidyInstructions();
    });
  }

  function showTidyInstructions() {
    hideTidyInstructions();
    ensureTidyGPTSurfaceStyles();

    const a = adapter();
    const instructions = document.createElement("div");
    instructions.id = "tidy-instructions";
    instructions.className = "tidy-gpt-toast";
    instructions.setAttribute("role", "status");

    instructions.lang = language;
    instructions.dir = direction;
    instructions.innerHTML = `
    <div style="font-weight:600;margin-bottom:7px;">${t("pickTitle")}</div>
    <div style="opacity:0.8;">${t("pickHelp", t(a.action))}</div>
  `;

    instructions.addEventListener("click", (e) => {
      e.stopPropagation();
      hideTidyInstructions();
    });

    const onEsc = (ev) => {
      if (ev.key === "Escape") hideTidyInstructions();
    };
    instructions._tidyEsc = onEsc;
    document.addEventListener("keydown", onEsc, true);

    document.body.appendChild(instructions);

    setTimeout(() => {
      if (document.getElementById("tidy-instructions")) hideTidyInstructions();
    }, 14000);
  }

  // Optimized function to hide tidy instructions
  function hideTidyInstructions() {
    const instructions = document.getElementById("tidy-instructions") || getCachedElement("#tidy-instructions");
    if (instructions && instructions._tidyEsc) {
      document.removeEventListener("keydown", instructions._tidyEsc, true);
      delete instructions._tidyEsc;
    }
    if (instructions) instructions.remove();
  }

  // Both teardown paths now delegate to the single implementation in
  // utils.js, which unwraps rows by their marker class. The two bespoke
  // copies that used to live here disagreed with each other: one removed
  // checkboxes without unwrapping, which made the other's unwrap guard
  // ("does this container hold a checkbox?") permanently false.
  function aggressiveCheckboxCleanup() {
    window.tidyRemoveAllCheckboxes();
    document.querySelectorAll(window.Selectors.CONVERSATION_SELECTOR).forEach((conversation) => {
      conversation.style.pointerEvents = "auto";
    });
    clearElementCache();
  }

  // Optimized cleanup duplicate buttons
  function cleanupDuplicateButtons() {
    ["#tidy-gpt-sidebar-buttons", "#tidy-gpt-button-container"].forEach((selector) => {
      const found = document.querySelectorAll(selector);
      // Keep the first, drop any strays. Removing all of them and
      // rebuilding made the card blink out and back after every run.
      for (let i = 1; i < found.length; i++) found[i].remove();
    });

    // A sidebar mount always wins over the floating fallback.
    if (document.getElementById("tidy-gpt-sidebar-buttons")) {
      document.getElementById("tidy-gpt-button-container")?.remove();
    }

    if (!document.getElementById("tidy-gpt-sidebar-buttons") && !document.getElementById("tidy-gpt-button-container")) {
      addTidyPanel();
    }
  }

  // Dynamic checkbox observer: watches for newly-rendered conversation rows
  // (infinite scroll, SPA remounts) and adds checkboxes to them.
  function startDynamicCheckboxObserver() {
    stopDynamicCheckboxObserver();

    const conversationSelector = window.Selectors.CONVERSATION_SELECTOR;

    dynamicCheckboxObserver = new MutationObserver((mutations) => {
      let shouldProcess = false;

      mutations.forEach((mutation) => {
        if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              if (node.matches && node.matches(conversationSelector)) {
                shouldProcess = true;
              } else if (node.querySelectorAll && node.querySelectorAll(conversationSelector).length > 0) {
                shouldProcess = true;
              }
            }
          });
        }
      });

      if (shouldProcess) {
        setTimeout(() => {
          processNewConversations();
          refreshSelectionUi();
        }, 100);
      }
    });

    dynamicCheckboxObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: false,
      characterData: false,
    });
  }

  // Optimized function to process new conversations
  function processNewConversations() {
    const conversationSelector = window.Selectors.CONVERSATION_SELECTOR;
    // Scope to the chat list, matching addCheckboxes(). A document-wide
    // query also picks up other lists of the same links — on
    // claude.ai/recents the sidebar and the table both match, which would
    // give one conversation two checkboxes and inflate the count.
    const root = window.findHistoryContainer?.() || null;
    if (!root) return;
    const allConversations = root.querySelectorAll(conversationSelector);

    allConversations.forEach((conversation) => {
      const existingCheckbox = conversation.querySelector(`.${window.CHECKBOX_CLASS || "conversation-checkbox"}`);
      if (!existingCheckbox) {
        addCheckboxToConversation(conversation);
      }
    });
  }

  // Optimized function to add checkbox to a single conversation
  function addCheckboxToConversation(conversation) {
    try {
      const existingCheckbox = conversation.querySelector(`.${window.CHECKBOX_CLASS || "conversation-checkbox"}`);
      if (existingCheckbox) return;

      if (!conversation.getAttribute("href")) return;

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = window.CHECKBOX_CLASS || "conversation-checkbox";
      checkbox.style.cssText = `
      margin-right: 8px;
      margin-left: 4px;
      position: relative;
      top: 1px;
      flex-shrink: 0;
      z-index: 5;
      pointer-events: auto;
    `;

      const cbClass = window.CHECKBOX_CLASS || "conversation-checkbox";

      checkbox.addEventListener("click", (event) => {
        event.stopPropagation();
        const clickedCheckbox = event.target;

        if (window.shiftPressed && window.lastCheckedCheckbox) {
          const allCheckboxes = Array.from(document.querySelectorAll(`.${cbClass}`));
          const start = allCheckboxes.indexOf(window.lastCheckedCheckbox);
          const end = allCheckboxes.indexOf(clickedCheckbox);
          const [lower, upper] = start < end ? [start, end] : [end, start];
          for (let i = lower; i <= upper; i++) {
            allCheckboxes[i].checked = true;
          }
        }

        window.lastCheckedCheckbox = clickedCheckbox;
      });

      // Reuse an existing wrapper rather than nesting a second one inside it.
      let flexContainer = conversation.querySelector(`:scope > .${window.CHECKBOX_WRAP_CLASS}`);
      if (flexContainer) {
        flexContainer.insertBefore(checkbox, flexContainer.firstChild);
      } else {
        flexContainer = window.tidyWrapRow(conversation, checkbox);
      }

      const clickIsCheckbox = (target) => !!(target && target.closest && target.closest(`input[type="checkbox"].${cbClass}`));

      // Bound once and left in place, so it has to stand down when selection
      // mode is off — otherwise its preventDefault() would keep swallowing
      // clicks and the chat link would never navigate again.
      if (conversation.dataset.tidyBound !== "1") {
        conversation.dataset.tidyBound = "1";
        conversation.addEventListener(
          "click",
          (event) => {
            if (clickIsCheckbox(event.target)) return;

            const rowCheckbox = conversation.querySelector(`input.${cbClass}`);
            if (!rowCheckbox) return; // not selecting — let the click through

            event.preventDefault();
            event.stopPropagation();
            rowCheckbox.checked = !rowCheckbox.checked;

            if (window.shiftPressed && window.lastCheckedCheckbox) {
              const allCheckboxes = Array.from(document.querySelectorAll(`input.${cbClass}`));
              const start = allCheckboxes.indexOf(window.lastCheckedCheckbox);
              const end = allCheckboxes.indexOf(rowCheckbox);
              const [lower, upper] = start < end ? [start, end] : [end, start];
              for (let i = lower; i <= upper; i++) {
                allCheckboxes[i].checked = true;
              }
            }

            if (rowCheckbox.checked) {
              window.lastCheckedCheckbox = rowCheckbox;
            }
          },
          { passive: false, capture: true }
        );
      }

      conversation.style.cursor = "pointer";
    } catch (error) {
      console.error("Error adding checkbox to conversation:", error);
    }
  }

  // Optimized function to stop the dynamic checkbox observer
  function stopDynamicCheckboxObserver() {
    if (dynamicCheckboxObserver) {
      dynamicCheckboxObserver.disconnect();
      dynamicCheckboxObserver = null;
    }
  }

  // The popup's switch only writes the setting, and every open page reacts to
  // the change here. The popup can't message the pages itself: without the
  // "tabs" permission Chrome won't tell it which tabs are ours.
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === "sync" && changes.tidyGPTEnabled) toggleButtonVisibility(changes.tidyGPTEnabled.newValue !== false);
  });

  // Listen for messages from the popup
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg) return;

      if (msg.type === "TIDY_OPEN") {
        if (!runInProgress) openCleaner();
        return;
      }

      // The popup asks which site it's looking at.
      if (msg.type === "TIDY_HELLO") {
        sendResponse({ displayName: adapter()?.displayName ?? null });
      }
    });
  }

  // On load, check if enabled and only initialize if enabled
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get(["tidyGPTEnabled"], (result) => {
      if (result.tidyGPTEnabled !== false) {
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", initializeEmbeddedUI);
        } else {
          initializeEmbeddedUI();
        }
      } else {
        embeddedUIEnabled = false;
        removeTidyPanelDom();
        aggressiveCheckboxCleanup();
        stopDynamicCheckboxObserver();
      }
    });
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeEmbeddedUI);
  } else {
    initializeEmbeddedUI();
  }

  // Also (re)initialize on SPA navigation changes, so the panel
  // appears/disappears as the user moves between pages (e.g. claude.ai's
  // /recents vs. a /chat/... conversation view).
  let lastUrl = location.href;
  new MutationObserver(() => {
    const url = location.href;
    if (url !== lastUrl) {
      lastUrl = url;
      setTimeout(initializeEmbeddedUI, 1000);
    }
  }).observe(document, { subtree: true, childList: true });
}
