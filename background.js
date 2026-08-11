console.log("Background script loaded");

// Cache for user info to reduce API calls
let userInfoCache = null;
let userInfoCacheTime = 0;
const USER_INFO_CACHE_DURATION = 300000; // 5 minutes cache

// Initialize default extension state when installed
chrome.runtime.onInstalled.addListener(() => {
  console.log("Extension installed");
  
  // Set default state to enabled only if not already set
  chrome.storage.sync.get(['tidyGPTEnabled'], function(result) {
    if (result.tidyGPTEnabled === undefined) {
      chrome.storage.sync.set({ tidyGPTEnabled: true }, function() {
        console.log("Default extension state set to enabled");
      });
    }
  });
});

// Optimized message listener with caching
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getUserInfo") {
    const now = Date.now();
    
    // Check cache first
    if (userInfoCache && now - userInfoCacheTime < USER_INFO_CACHE_DURATION) {
      sendResponse({ userInfo: userInfoCache });
      return false; // No async response needed
    }
    
    chrome.identity.getProfileUserInfo({ accountStatus: "ANY" }, (userInfo) => {
      if (chrome.runtime.lastError) {
        console.error(chrome.runtime.lastError);
        sendResponse({ error: chrome.runtime.lastError.message });
      } else {
        // Cache the user info
        userInfoCache = userInfo;
        userInfoCacheTime = now;
        sendResponse({ userInfo: userInfo });
      }
    });
    return true; // Will respond asynchronously
  }
});

// Clear cache when extension is updated or reloaded
chrome.runtime.onUpdateAvailable.addListener(() => {
  userInfoCache = null;
  userInfoCacheTime = 0;
});

console.log("Background script setup complete");
