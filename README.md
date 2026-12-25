# TidyGPT — Bulk Delete & Archive Chats

A Chrome extension for cleaning up years of **ChatGPT**, **Claude** and **Gemini** chats. Free, with no account, no limits and no ads.

## What it does

- **Loads your whole history**, not just the chats your sidebar has scrolled to
- **Timeline**: drag the right handle to a month to see only what's older, and the left one to set where it starts
- **Search** titles, **select all**, select by month, or Shift-click a range
- **Protects what matters**: mark any chat **Keep**; starred and project chats are kept by default
- **Backs up first** if you ask: a ZIP of readable Markdown plus the raw data, saved to your computer
- **Speaks 24 languages**, chosen from your browser's language, including right-to-left Arabic and Hebrew
- **Checks its work**: a chat only counts as deleted once the site confirms it or it's gone from your list

| Site | Actions |
| --- | --- |
| ChatGPT | Archive, unarchive, delete |
| Claude | Delete |
| Gemini | Delete |

Deleting can't be undone. Archiving can, from the **Archived** tab or the **Undo** button.

**Not covered yet:** chats inside ChatGPT projects don't appear in the list, so they're never touched.

## How to use it

1. Open [ChatGPT](https://chatgpt.com), [Claude](https://claude.ai) or [Gemini](https://gemini.google.com)
2. Click **Clean up** in the sidebar, or in the extension's popup
3. Pick chats, then choose **Archive** or **Delete** and confirm

## How it works, and what that means

TidyGPT runs in your own signed-in tab and calls the same internal web endpoints the site's own page uses. Those endpoints are **undocumented**: the sites can change them at any time. When one stops answering, TidyGPT falls back to clicking the site's own menus for the chats that are on the page.

## Privacy

There is no TidyGPT server and no analytics. Requests go only to the site you're on, and nothing is stored except your settings and the ids of chats you marked **Keep**. The only permission requested is `storage`.

The full details are in the [privacy policy](PRIVACY.md).

## Development

There's no build step and there are no dependencies. Load the folder at `chrome://extensions` with **Load unpacked**.

```sh
node --test               # engine tests against mock sites, and checks on every translation
node dev/e2e.js           # the packaged extension in a real Chromium, all sites mocked (E2E_LANG=ar for another language)
sh dev/package.sh         # dist/tidygpt-<version>.zip for the Chrome Web Store
node dev/store-images.js  # store/images/<language>/*.png for the store listing (macOS)
node dev/video/make.js    # store/video/tidygpt.mp4, the promo video (macOS, and Python with numpy)
```

To work on the screen without a real account, serve the folder (`python3 -m http.server 8417`) and open `/dev/harness.html?site=chatgpt`. The options are listed at the top of that file.

| Path | What's there |
| --- | --- |
| `engine/core.js` | Loads full histories; runs actions and verifies the results |
| `engine/http.js` | Requests, retries, and shared rate-limit pauses |
| `engine/providers/` | One file per site: how to list, act on, and read chats |
| `engine/select.js`, `engine/backup.js` | Filtering and protection rules; the backup ZIP |
| `ui/` | The cleanup screen |
| `_locales/` | All visible text, one folder per language |
| `sites/` | Where each sidebar is, and how to click its menus (the fallback) |
| `embeddedUI.js`, `addCheckboxes.js`, `bulkOperations.js` | The sidebar card, and picking chats in the sidebar when a history won't load |

### Translations

To fix a wording, edit `_locales/<language>/messages.json`. To add a language, copy `_locales/en` to a folder with one of [Chrome's locale codes](https://developer.chrome.com/docs/extensions/reference/api/i18n#locales), set `lang` to match, and translate the rest. Keep `$1` and `$2` where the number or site name belongs. `node --test` reports anything missing, left in English or too long for the store. Add `&lang=de` to the test page's address to see the result.

## Support

See [TROUBLESHOOTING.md](TROUBLESHOOTING.md), or open an issue on GitHub.
