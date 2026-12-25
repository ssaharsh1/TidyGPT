# Chrome Web Store listing for version 3

Publish this listing together with the version 3 package, not before. It describes features version 2 doesn't have.

## Before you upload

1. Put `PRIVACY.md` on the `main` branch, so the privacy policy link works.
2. Run `sh dev/package.sh`. It makes `dist/tidygpt-3.2.0.zip`, the file to upload.

## Package tab

Upload `dist/tidygpt-3.2.0.zip`. The title and summary come from this file, in all 24 languages, so you can't edit them in the dashboard.

- **Title:** Bulk Delete & Archive Chats — ChatGPT, Claude, Gemini
- **Summary:** Clean up ChatGPT, Claude and Gemini. Select all, filter by age or keyword, back up, then delete or archive in bulk. No sign-up.

## Store listing tab

| Field | What to enter |
| --- | --- |
| Description | Everything in `store/descriptions/en.txt` |
| Category | Tools (unchanged) |
| Language | English |
| Store icon | `icons/icon128.png` |
| Screenshots, in this order | `1-clear-out-years.png`, `2-drag-to-a-month.png`, `3-keep-what-matters.png`, `4-back-up-first.png`, `5-three-sites.png` |
| Small promo tile | `promo-small.png` |
| Marquee promo tile | `promo-marquee.png` |
| Promo video | The YouTube link to `store/video/tidygpt.mp4` (see below) |
| Homepage URL | https://github.com/ssaharsh1/TidyGPT |
| Support URL | https://github.com/ssaharsh1/TidyGPT/issues |

The screenshots are in `store/images/en` and the promo tiles in `store/images`. Remove the old screenshots, which show version 2. Every chat in the new ones is invented.

### The promo video

The store only takes a YouTube link. Upload `store/video/tidygpt.mp4` to YouTube, with the title, description and thumbnail from `store/launch.md`, then paste its link into **Promo video**. It's optional, and one video covers every language.

Git ignores the video because of its size. `node dev/video/make.js` makes it again in about two minutes, and `--silent` leaves out the sound. The soundtrack is made by `dev/video/sound.py`, so there's no music to license.

### The other 23 languages

Upload the package first. The dashboard then offers a language list at the top of the Store listing tab. For each language:

1. Choose it from the list.
2. Copy its description and paste it into **Description**. In Terminal, this copies the German one: `pbcopy < store/descriptions/de.txt`
3. Drop the five images from its folder, such as `store/images/de`, into **Localized screenshots**, in number order.

The title and summary are already translated, and the promo tiles have no words, so nothing else changes. You can do a few languages at a time, starting with the ones your users speak. The dashboard's statistics show installs by language.

| Code | Language | Code | Language | Code | Language |
| --- | --- | --- | --- | --- | --- |
| `ar` | Arabic | `id` | Indonesian | `ru` | Russian |
| `cs` | Czech | `it` | Italian | `sv` | Swedish |
| `de` | German | `ja` | Japanese | `th` | Thai |
| `es` | Spanish | `ko` | Korean | `tr` | Turkish |
| `fr` | French | `nl` | Dutch | `uk` | Ukrainian |
| `he` | Hebrew | `pl` | Polish | `vi` | Vietnamese |
| `hi` | Hindi | `pt_BR` | Portuguese (Brazil) | `zh_CN` | Chinese (Simplified) |
| | | `pt_PT` | Portuguese (Portugal) | `zh_TW` | Chinese (Traditional) |

Git ignores the translated screenshots because they add up to about 50 MB. `node dev/store-images.js` makes them again. Their headlines and invented chat titles are in `dev/store-text.json`.

If you change the English description, change the others too. `node --test` reports any language whose lines, names, numbers or button labels no longer match.

## Privacy practices and test instructions tabs

Copy the answers from `store/privacy-answers.md`.
