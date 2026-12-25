# TidyGPT privacy policy

Last updated: December 25, 2026

This policy covers the Chrome extension "Bulk Delete & Archive Chats — ChatGPT, Claude, Gemini", also called TidyGPT.

## In short

- TidyGPT has no server, no accounts, no analytics and no ads. Its developer never receives your chats or any other information about you.
- It works inside your own signed-in ChatGPT, Claude or Gemini tab, and sends requests only to the site you're using.
- Your chats leave that site only if you ask for a backup, which is saved to your own computer.

## What TidyGPT reads

When a ChatGPT, Claude or Gemini page opens, TidyGPT looks at the page's sidebar to decide where to put its button. It keeps nothing from that.

The first time you open its cleanup screen, TidyGPT shows a notice about how it uses your data. It reads none of the following until you choose **Continue**. After that, it reads this only when you open the cleanup screen or use it to change your chats:

- **Your chat list:** titles, dates, ids, and whether a chat is starred, archived or in a project. This is what the cleanup screen shows you.
- **The messages in a chat:** only for chats you choose to back up.
- **What it needs to act as you on that site:** a temporary access token on ChatGPT, page tokens on Gemini, and the id of the workspace or organization you're using on ChatGPT and Claude. The site's replies to these requests can also include account details, such as your name and email address. TidyGPT doesn't use or keep those.

All of this is held in the tab's memory and is gone when you close or reload the tab. TidyGPT never sees your password.

## What TidyGPT stores

It keeps a few settings in Chrome's extension storage:

| What | Where |
| --- | --- |
| Whether TidyGPT is switched on, and whether you've seen the help tip | Chrome's synced storage. If you use Chrome sync, Google copies it to your other devices |
| Your cleanup choices: whether to keep starred and project chats, and whether to back up first | This device only |
| Whether you've seen the notice about how TidyGPT uses your data | This device only |
| Whether you've been asked for a review, so you aren't asked again | This device only |
| The ids of chats you marked **Keep**, without their titles or contents | This device only |

Removing the extension deletes what's stored on this device. The two synced settings say nothing about your chats. Clicking **Kept** on a chat stops protecting it and removes its id.

## What TidyGPT sends

It asks the site you're on to list, archive, restore or delete chats, and to open the ones you back up. These requests go directly from your browser to ChatGPT, Claude or Gemini, using your existing sign-in. Nothing goes to TidyGPT's developer or anyone else.

What the site then does with your data, including how long it keeps deleted chats, is up to its own privacy policy.

## Backups

If you choose to back up, TidyGPT creates a ZIP file on your computer containing the full text of those chats and the site's raw data for them. Images and files in the chats aren't included. The ZIP isn't encrypted or uploaded. Once it's saved, keeping it safe or deleting it is up to you.

## Permissions

- **Storage:** to remember the settings above.
- **Access to chatgpt.com, chat.openai.com, claude.ai and gemini.google.com:** to show the cleanup screen there and carry out the changes you choose. TidyGPT doesn't run on any other site.

## How your data is used

TidyGPT uses this data only to show you your chats and to archive, restore, back up or delete the ones you choose. It isn't sold, shared, used for advertising or to judge creditworthiness, or read by any person.

TidyGPT's use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

## Changes

If this policy changes, the new version will be posted here with a new date. Earlier versions stay visible in this file's history on GitHub.

## Contact

Questions? [Open an issue on GitHub](https://github.com/ssaharsh1/TidyGPT/issues). Issues are public, so please leave out chat titles and anything else private.
