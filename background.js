console.log("Background script loaded");

// Initialize default extension state when installed
chrome.runtime.onInstalled.addListener(() => {
  console.log("Extension installed");

  // Set default state to enabled only if not already set
  chrome.storage.sync.get(["tidyGPTEnabled"], (result) => {
    if (result.tidyGPTEnabled === undefined) {
      chrome.storage.sync.set({ tidyGPTEnabled: true }, () => {
        console.log("Default extension state set to enabled");
      });
    }
  });
});

console.log("Background script setup complete");
