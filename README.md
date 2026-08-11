# TidyGPT — Bulk Delete & Archive Chats

A Chrome extension for cleaning up conversation history across **ChatGPT**, **Claude**, and **Gemini**. Select many conversations at once and archive (ChatGPT) or delete (Claude, Gemini) them in bulk — all through the sites' own real UI controls, no reverse-engineered APIs.

## Features

- **Works on three sites**: chat.openai.com, chatgpt.com, claude.ai, gemini.google.com
- **Bulk select**: click conversations to select them, hold Shift to select a range
- **One confirmation, then unattended**: a single "Delete/Archive N chats?" prompt, then the whole batch runs on its own
- **Site-native actions only**: every archive/delete is a real click on that site's own button — nothing is faked or reverse-engineered
- **Fast at scale**: prep work for upcoming rows overlaps with the menu-click sequence for the current one, instead of paying both costs serially per item
- **Stays out of the way**: the card inherits each site's own theme, and the only on-page hint appears once, on your very first run — the instructions live in the extension popup instead
- **Tells you what it will touch**: the popup reports how many chats are in view on the current site and which action applies there

## How it behaves per site

| Site | Action | Where the panel lives |
| --- | --- | --- |
| ChatGPT | Archive (non-destructive) | Sidebar, next to "Library" |
| Claude | Delete | Sidebar (also works on the **Chats** page at `claude.ai/recents`) |
| Gemini | Delete | Sidebar, alongside your conversation list |

Deletes on Claude and Gemini can't be undone — the extension always shows one confirmation dialog with the exact count before running, and never deletes anything without it.

## Installation

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (top right)
4. Click "Load unpacked" and select this folder

## How to Use

1. Go to [chat.openai.com](https://chat.openai.com), [claude.ai](https://claude.ai), or [gemini.google.com](https://gemini.google.com)
2. Click **Select** in the TidyGPT card in the sidebar
3. Click conversations to select them, or hold Shift and click to select a range
4. Click **Archive** / **Delete** and confirm the count in the dialog
5. The extension runs the batch and shows a summary when it's done

## File Structure

- `sites/chatgpt.js`, `sites/claude.js`, `sites/gemini.js` — per-site adapters: selectors, page-activity checks, and the actual click sequence for that site
- `globals.js` — shared state plus a thin dispatcher onto the active site adapter
- `addCheckboxes.js` — injects and manages the selection checkboxes
- `bulkOperations.js` — runs the batch (retries, circuit breaker, bounded concurrency) against whichever adapter is active
- `embeddedUI.js` — the in-page panel: mounting, the select/action UI, and the confirmation dialog
- `utils.js` — shared async helpers (polling, delay, the concurrency semaphore) and user-info caching
- `background.js` — background service worker
- `manifest.json` — extension configuration (one `content_scripts` block per site)

## Development

1. Clone the repository
2. Load the extension as described in Installation
3. Make changes to the code
4. Reload the extension in `chrome://extensions/`
5. Refresh the site you're testing on

The extension doesn't require a build step — it's plain JavaScript, loaded directly by Chrome.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test on all three sites
5. Submit a pull request

## License

This project is licensed under the MIT License — see the LICENSE file for details.

## Support

If you encounter any issues or have questions:
1. Check [TROUBLESHOOTING.md](TROUBLESHOOTING.md)
2. Look at the browser console for error messages
3. Open an issue on GitHub with details about the problem
