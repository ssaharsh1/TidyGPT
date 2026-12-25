# Privacy practices tab

Paste each answer into the field with the same name.

## Single purpose

TidyGPT helps people clean up their own chat history on ChatGPT, Claude and Gemini. It lists their chats, lets them choose which ones to remove, and archives or deletes the chosen chats, with an optional backup to their computer first.

## Permission justification: storage

Remembers the user's settings (whether TidyGPT is on, whether starred and project chats are kept, and whether to back up first), whether they have seen the help tip and the data notice, whether they have been asked for a review, and the IDs of chats they marked "Keep" so those chats stay protected. No chat titles or messages are stored.

## Permission justification: host permissions

TidyGPT runs only on chatgpt.com, chat.openai.com, claude.ai and gemini.google.com, the sites whose chats it cleans up. It needs access to add its "Clean up" button there, list the signed-in user's chats, archive or delete the ones they choose, and read a chat's messages when they ask for a backup. It sends requests only to the site the user is on.

## Remote code

**No, I am not using remote code.** All code is in the package.

## Data usage: what to tick

The store counts data as handled even when it never leaves the user's computer ([User Data FAQ, question 3](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)). The current listing says no data is collected or used, which doesn't fit version 3.

| Data type | Tick? | Why |
| --- | --- | --- |
| Authentication information | Yes | Uses the site's temporary access token to act as the signed-in user. Held in memory only |
| Personal communications | Yes | Reads the messages in chats the user chooses to back up |
| Website content | Yes | Reads chat titles, dates and IDs to show the list |
| Personally identifiable information | No | A site's reply can include the user's name or email address, but TidyGPT doesn't use or keep them. The privacy policy says this |
| Health, financial, location, web history, user activity | No | Not used. A chat could mention these subjects, and that is covered by the rows above |

## Certifications: tick all three

- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

## Privacy policy URL

https://github.com/ssaharsh1/TidyGPT/blob/main/PRIVACY.md

This link works only once `PRIVACY.md` is on the `main` branch.

# Test instructions tab

No test account is provided because TidyGPT has no accounts of its own.

1. Sign in to ChatGPT, Claude or Gemini with any account that has a few chats.
2. Click "Clean up" in the sidebar. If the sidebar is collapsed, the button floats at the bottom left.
3. The first time, a notice explains how data is used. Click "Continue".
4. Tick one chat you don't need, click "Delete 1", then confirm.
5. On ChatGPT, "Archive 1" followed by "Undo" shows a reversible run.
