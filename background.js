console.log("Background script loaded");

// Initialize default extension state when installed
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  console.log("Extension installed");

  // Version 3 reads more than earlier versions did, so the data notice tells
  // people who are updating that this changed.
  if (reason === "update" && parseInt(previousVersion, 10) < 3) chrome.storage.local.set({ tidyNotice: "changed" });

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
