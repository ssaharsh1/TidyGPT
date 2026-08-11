# TidyGPT Troubleshooting Guide

This guide helps you resolve common issues with the TidyGPT Chrome extension on ChatGPT, Claude, and Gemini.

## Quick Checks

1. **Extension Status**: Go to `chrome://extensions/` and ensure TidyGPT is enabled
2. **Popup Toggle**: Open the TidyGPT popup and confirm the "Enable TidyGPT" switch is on
3. **Page Refresh**: Reload the page (Ctrl+Shift+R / Cmd+Shift+R)
4. **Console Errors**: Press F12 → Console tab and look for messages starting with "TidyGPT"

## Common Issues

### Issue: The TidyGPT card / "Select" button doesn't appear

**Solutions**:
1. Confirm the extension is enabled in `chrome://extensions/` and toggled on in the TidyGPT popup
2. Refresh the page and wait a few seconds — the extension retries a few times if the sidebar mounts late, and upgrades from its fallback position to the sidebar once one appears
3. Check the console for `TidyGPT: no site adapter registered` — this means the content script didn't match the page correctly; refreshing usually fixes it

### Issue: Checkboxes don't appear after clicking "Select"

**Solutions**:
1. Make sure the sidebar is open and showing your conversation list
2. Wait a moment — checkboxes are added in small batches
3. Click "Select" again; it toggles selection mode on and off

### Issue: Archive/Delete doesn't do anything after confirming

**Solutions**:
1. Make sure at least one conversation is checked — the button shakes if nothing is selected
2. Check the console for per-row errors; the extension retries each conversation up to 3 times before giving up on it
3. If a whole batch is failing, the site's own UI may have changed its buttons or menu text — open an issue with the console output

### Issue: Some conversations in a large batch weren't processed

This can happen if that site's own menu didn't open in time (page was slow, or a lot of items were queued back-to-back). The end-of-batch summary reports how many succeeded vs. failed — select the remainder and try again.

## Debug Information

Useful console messages:
- **"TidyGPT embedded UI loading..."** — content script loaded
- **"Initializing embedded UI..."** — panel setup started
- **"Starting bulk archive/delete of N conversations"** — a run started
- **"Bulk archive/delete completed. Success: X, Errors: Y"** — a run finished

## Getting Help

If you're still experiencing issues:

1. **Check Console**: Open browser console (F12) and look for error messages
2. **Note the site and URL**: which of the three sites, and the exact page
3. **Describe Steps**: what you did and what happened
4. **Include Errors**: copy any error messages from the console
5. **Open Issue**: create a new issue on GitHub with the details

## Technical Details

### Extension Files
- `sites/chatgpt.js`, `sites/claude.js`, `sites/gemini.js` — per-site selectors and click sequences
- `embeddedUI.js` — panel, selection UI, confirmation dialog
- `addCheckboxes.js` — checkbox injection
- `bulkOperations.js` — batch runner (retries, circuit breaker, concurrency)
- `globals.js` / `utils.js` — shared state and helpers

### Permissions
The extension requests two permissions:

- **storage** — remembers whether TidyGPT is enabled, and whether you've seen the first-run hint.
- **tabs** — lets the popup reach the supported tabs it needs to: applying the enable/disable toggle without a refresh, and asking the current tab how many chats are in view.

It does not request `host_permissions`, `scripting`, or `activeTab` — all site interaction happens through the content scripts declared in `manifest.json` for chat.openai.com, chatgpt.com, claude.ai, and gemini.google.com.

### Browser Compatibility
- Chrome 88+
- Edge 88+ (Chromium-based)
- Other Chromium-based browsers
