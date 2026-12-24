# Launch posts for version 3

Post these only after version 3 is live in the Chrome Web Store and on the `main` branch on GitHub. They describe things version 2 can't do.

**Order:** YouTube first, because the store and Product Hunt link to it. Then the store listing, then the posts, a day or so apart so you have time to answer comments.

These are written in your voice but say nothing about you, because I don't know your story. One true line of your own, such as why you built it, will help every one of them.

Store link: https://chromewebstore.google.com/detail/bulk-delete-archive-chats/lilgfojfdidielkepebfpebdafogiema

## YouTube

Upload `store/video/tidygpt.mp4` and set `store/video/thumbnail.png` as the thumbnail. Choose **Public**, and **No, it's not made for kids**.

**Title**

```text
Bulk delete ChatGPT, Claude and Gemini chats (free Chrome extension)
```

**Description**

```text
Clear out years of AI chats at once instead of one at a time.

• See your full ChatGPT, Claude or Gemini history in one list
• Drag the timeline to a month to see only what's older
• Mark the chats you want to keep
• Save a backup to your computer first
• Delete, or archive on ChatGPT

Free, with no account, no limits and no ads. Nothing is sent to the developer.

Get it: https://chromewebstore.google.com/detail/bulk-delete-archive-chats/lilgfojfdidielkepebfpebdafogiema
Code: https://github.com/ssaharsh1/TidyGPT

Deleting is permanent. The backup and delete runs in this video are sped up, and every chat in it is invented.
An independent project, not made or endorsed by OpenAI, Anthropic or Google.
```

## Product Hunt

Add the YouTube link as the video, and the five images in `store/images/en` as the gallery.

**Name** (40 characters at most)

```text
Bulk Delete & Archive Chats
```

**Tagline** (60 at most)

```text
Clear out years of ChatGPT, Claude and Gemini chats at once
```

**Description** (500 at most)

```text
A free Chrome extension that puts your whole ChatGPT, Claude or Gemini history in one list. Drag the timeline to a month to see only what's older, mark the chats you want to keep, save a backup to your computer, then delete the rest together. On ChatGPT you can archive instead, and undo it. No account, no limits, no ads, and no server: your chats never reach the developer. Available in 24 languages.
```

**First comment**

```text
Hi Product Hunt! The idea is simple: AI chats pile up, and clearing them one at a time takes three clicks each.

This puts your full history on one screen, with a timeline you can drag to say "everything older than this". Starred and project chats are protected by default, and you can mark any other chat Keep.

Three things to know first:
• Deleting is permanent. You can save a backup first, but it has the text only, not images or files.
• It uses the same internal requests as the sites' own pages, because there's no official way to do this. If a site changes them, a feature can stop working until I update it.
• Chats inside ChatGPT projects don't show up in the list, so it never touches them.

What would make this more useful for how you use these tools?
```

Ask for feedback, never for upvotes. [Their rules](https://help.producthunt.com/en/articles/17834537-4-build-your-product-page) forbid it.

## Hacker News

Link to the GitHub page, and post the text as the first comment. Their rules want something [you've worked on personally and are around to discuss](https://news.ycombinator.com/showhn.html), so pick a time when you can answer for a few hours. Don't ask friends to upvote or comment.

**Title**

```text
Show HN: Bulk delete ChatGPT, Claude and Gemini chats from one screen
```

**First comment**

```text
This is a Chrome extension that loads your full chat history on ChatGPT, Claude or Gemini into one list, so you can filter it and delete in bulk.

How it works: it runs in your signed-in tab and calls the same undocumented endpoints the site's own page uses. If one stops answering, it falls back to clicking the site's menus for the chats on the page. After a run it reads your list again, and a chat only counts as deleted once the site confirms it or it's gone from the list.

There's no server and no analytics, and the only permission besides those sites is storage. It's plain JavaScript with no build step or dependencies, so what's in the repo is what runs.

Limits: chats inside ChatGPT projects aren't listed, backups are text only, archiving works only on ChatGPT, and any of the sites could break it by changing an endpoint.

I'd like to hear about histories where the timeline or the loading falls down.
```

## Reddit

Check each subreddit's rules on self-promotion before you post, and message the moderators if they're unclear. Change the wording for each one. The same post in several places at once looks like spam.

**Title**

```text
I made a free extension that clears out old ChatGPT chats in bulk (also Claude and Gemini)
```

**Post**

```text
It loads your whole history into one list. You drag a timeline to a month, it shows everything older, and you delete or archive the lot together.

- Starred and project chats are protected by default, and you can mark any other chat Keep
- You can save a backup to your computer first (text only, no images or files)
- On ChatGPT you can archive instead of deleting, and undo it
- Free, no account, no ads, no limits

Worth knowing: deleting is permanent, and it relies on the sites' internal requests, so a site update could break something until I fix it. It runs in your own tab and sends nothing to me.

Link: https://chromewebstore.google.com/detail/bulk-delete-archive-chats/lilgfojfdidielkepebfpebdafogiema

What else would you want from it?
```

## X, Threads or Bluesky

Attach the video file itself rather than the YouTube link.

```text
Deleting one AI chat takes 3 clicks. Deleting 1,284 takes 3,852.

This free Chrome extension does it from one screen, for ChatGPT, Claude and Gemini. Drag to a month, keep what matters, back up, clear the rest.
```

**Reply with the link**

```text
No account, no limits, no ads: https://chromewebstore.google.com/detail/bulk-delete-archive-chats/lilgfojfdidielkepebfpebdafogiema
```

## LinkedIn

Attach the video file.

```text
Most of us have years of AI chats we'll never open again, some with details we'd rather not leave lying around.

Clearing them one at a time takes three clicks each. So I made a free Chrome extension that shows your whole ChatGPT, Claude or Gemini history on one screen. Drag to a month, mark what you want to keep, save a backup, and clear the rest together.

It has no account, no ads and no server. Your chats never reach me.

Link in the comments. I'd love to know what's missing.
```

## Questions you'll get

| Question | Answer |
| --- | --- |
| Can you see my chats? | No. There's no server. Requests go only from your browser to the site you're on. The code is on GitHub. |
| Can I get a deleted chat back? | No. Save a backup first, or archive on ChatGPT, which you can undo. |
| Is it official? | No. It's an independent project, and it uses requests the sites don't document. |
| Can this get my account in trouble? | I can't promise what a site will allow. It works in your own signed-in tab, on your own chats, and it slows down when a site asks it to. |
| Why not use "Delete all" in the settings? | Use it if you want everything gone. This is for clearing most of it and keeping some. |
| Does it work in Edge, Brave or other browsers? | It's made for Chrome, and tested in Chrome's own engine. Other browsers that install from the Chrome Web Store may work. |
