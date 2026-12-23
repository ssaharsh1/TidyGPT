# Installing from source

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose this folder.
4. Refresh any open ChatGPT, Claude or Gemini tabs.
5. Click **Clean up** in the sidebar.

Needs Chrome 111 or later, or another Chromium browser of the same age.

# Publishing to the Chrome Web Store

```sh
node --test && node dev/e2e.js && sh dev/package.sh
```

Upload the ZIP from `dist/`. It holds only the files the extension uses. If the version is already live, raise `version` in `manifest.json` first.
