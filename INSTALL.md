# TidyGPT Installation Guide

## Quick Installation

### Step 1: Download the Extension
1. Download or clone this repository to your computer
2. Extract the files if needed

### Step 2: Load in Chrome
1. Open Google Chrome
2. Navigate to `chrome://extensions/`
3. Enable "Developer mode" using the toggle in the top-right corner
4. Click "Load unpacked"
5. Select the folder containing the extension files
6. The extension should now appear in your extensions list

### Step 3: Verify Installation
1. Go to [chat.openai.com](https://chat.openai.com), [claude.ai](https://claude.ai), or [gemini.google.com](https://gemini.google.com)
2. Look for the TidyGPT card in the sidebar on all three sites

## Troubleshooting

### Extension Not Loading
- Make sure all files are in the same folder
- Check that `manifest.json` is present and valid
- Try refreshing the extensions page

### Card Not Appearing
- Refresh the page
- Check that the extension is enabled in Chrome extensions and in the TidyGPT popup toggle

### Permission Issues
The extension requests two permissions: **storage** (to remember whether TidyGPT is turned on) and **tabs** (so the popup can apply the on/off toggle to open tabs without a refresh, and read how many chats are in view on the current one). It does not request access to your browsing history or any API beyond the sites listed in `manifest.json`.

## Files Included

- `manifest.json` — extension configuration
- `sites/chatgpt.js`, `sites/claude.js`, `sites/gemini.js` — per-site adapters
- `embeddedUI.js` — panel UI integration
- `addCheckboxes.js` — checkbox management
- `bulkOperations.js` — bulk archive/delete operations
- `globals.js` — shared state and adapter dispatcher
- `utils.js` — utility functions
- `background.js` — background service worker
- `icons/icon{16,32,48,128}.png` — extension icons, one PNG per size

Not part of the packaged extension — omit these from the zip you upload to the
Chrome Web Store:

- `brand/tidygpt-icon.svg` — the icon artwork, and the source of truth for it
- `brand/render-icons.py` — regenerates `icons/` from that SVG (`python3 brand/render-icons.py`)
- `brand/tidygpt-icon-1024.png` — high-res master for store listings
- `brand/legacy-icon-1024.png` — the pre-2.0 icon, kept for reference
- `assets/` — screenshots used by the README

## Usage

1. **Navigate to a supported site**: ChatGPT, Claude, or Gemini
2. **Find the TidyGPT card**: in the sidebar
3. **Click "Select"**: adds checkboxes to conversations
4. **Select Conversations**: click to select, hold Shift and click for a range
5. **Archive/Delete**: click the action button, confirm the count, and the batch runs

## Settings

- Click the extension icon in the Chrome toolbar to open the popup
- Use the toggle to enable/disable TidyGPT across all supported sites

## Support

If you encounter any issues:
1. Check the browser console for error messages
2. See [TROUBLESHOOTING.md](TROUBLESHOOTING.md)
3. Try refreshing the page, or disabling and re-enabling the extension
