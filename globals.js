if (typeof window.globalsLoaded === "undefined") {
  console.log("globals.js loaded");

  window.globalsLoaded = true;

  const CHECKBOX_CLASS = "conversation-checkbox";
  window.shiftPressed = false;
  window.lastCheckedCheckbox = null;
  window.CHECKBOX_CLASS = CHECKBOX_CLASS;

  // Each site's own sites/<site>.js script (loaded earlier in the
  // manifest's content_scripts list for that origin) defines
  // window.TidySiteAdapter before this file runs. Fail loudly instead of
  // silently reconstructing ChatGPT-shaped defaults on other sites.
  if (!window.TidySiteAdapter) {
    console.error("TidyGPT: no site adapter registered — window.TidySiteAdapter is missing");
  } else {
    window.Selectors = window.TidySiteAdapter.selectors;
    window.findHistoryContainer = () => window.TidySiteAdapter.findHistoryContainer();
  }
} else {
  console.log("globals.js already loaded, skipping re-initialization");
}
