# Troubleshooting

## "Clean up" doesn't appear in the sidebar

1. Check that TidyGPT is on at `chrome://extensions` and in its popup.
2. Refresh the page. Tabs that were open before you installed or updated TidyGPT need this once.
3. Open the popup on that tab and use the button there instead.

## "Your chats didn't load"

The message says why:

- **You're signed out**: sign in to the site, then choose **Try again**.
- **Limiting requests**: the site is slowing you down. Wait a few minutes.
- **Blocked the request**: refresh the page, complete any check the site shows you, then try again.
- **Changed something this extension relies on**: the site has probably been updated. **Pick from the sidebar** still works for chats you can see. Please open an issue.

## "… asked for a short break"

The site limits how fast chats can be changed. TidyGPT waits as long as it's told to, then carries on. Keep the tab open, or press **Stop**: nothing further is touched.

## Some chats didn't go through

They're still there. Choose **Retry**. If a chat "couldn't be checked", refresh the page to see whether it's gone.

## Deleted chats still show in the sidebar

The site's own list is out of date. Choose **Refresh** on the results screen.

## A chat is missing from the list

- Chats inside ChatGPT projects aren't listed yet.
- On ChatGPT, archived chats are under the **Archived** tab.
- Check both timeline handles and the search box. Chats without a date only show when the timeline is set to all chats.

## Reporting a problem

Open an issue with the site, what you did, and any lines starting with `TidyGPT` in the browser console (F12). Leave out chat titles and anything else private.
