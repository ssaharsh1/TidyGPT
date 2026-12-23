// Run from the project folder: node --test
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const PREFIX = { chatgpt: "chat", claude: "chat", gemini: "c_" };

/** A fresh page with one site's engine loaded, backed by a mock server. */
function open(site, { count = 0, chats, pathname = "/", cookie = "", ...mockOptions } = {}) {
  const context = vm.createContext({
    console, setTimeout, clearTimeout, setInterval, clearInterval, AbortController, AbortSignal, URL, URLSearchParams,
    Response, DOMException, TextEncoder, Blob, Intl,
    location: { pathname },
    document: { cookie, scripts: [] },
    CSS: { escape: (s) => s },
  });
  const load = (file) => vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), context, { filename: file });
  load("dev/mock-sites.js");
  const mock = context.TidyMock.createMock(site, {
    chats: chats || context.TidyMock.makeChats(count, { prefix: PREFIX[site] }),
    ...mockOptions,
  });
  context.fetch = mock.fetch;
  ["engine/http.js", "engine/core.js", "engine/select.js", "engine/backup.js", `engine/providers/${site}.js`].forEach(load);
  const { Tidy } = context;
  const provider = Tidy.providers[site];
  return {
    Tidy, mock, provider, context,
    list: (view = "active") => Tidy.listAll(provider, view),
    run: (options) => Tidy.run({ provider, view: "active", verifyDelays: [0, 0], ...options }),
  };
}
const ids = (items) => [...items].map((item) => item.id);
const tooMany = (seconds) => new Response("", { status: 429, headers: { "retry-after": String(seconds) } });

// Each test has its own page and server, so they can safely overlap.
describe("engine", { concurrency: true }, () => {
for (const site of ["chatgpt", "claude", "gemini"]) {
  test(`${site}: loads the whole history, not just the first page`, async () => {
    const { list, mock } = open(site, { count: 437 });
    const items = await list();
    assert.equal(items.length, 437);
    assert.equal(new Set(ids(items)).size, 437);
    assert.deepEqual(new Set(ids(items)), new Set(ids(mock.db.chats)));
    assert.ok(items.every((item, i) => !i || items[i - 1].updatedAt >= item.updatedAt), "newest first");
  });

  test(`${site}: deletes exactly what was picked`, async () => {
    const { list, run, mock } = open(site, { count: 230 });
    const items = await list();
    const picked = items.filter((_, i) => i % 3 === 0);
    const expected = new Set(ids(items.filter((_, i) => i % 3 !== 0)));
    const { counts } = await run({ items: picked, action: "delete", knownTotal: items.length });
    assert.deepEqual({ ...counts }, { done: picked.length, failed: 0, unknown: 0, skipped: 0 });
    assert.deepEqual(new Set(ids(mock.db.chats)), expected);
  });

  test(`${site}: a delete that worked but lost its reply is not called a failure`, async () => {
    const faults = [];
    const { list, run, mock } = open(site, { count: 12, faults });
    const items = await list();
    faults.push((url, options) => {
      const isDelete = options.method === "PATCH" || options.method === "DELETE" || /delete_many/.test(url) || /GzXR5e/.test(String(url));
      return isDelete ? "drop-after" : undefined;
    });
    const { counts } = await run({ items: items.slice(0, 3), action: "delete", knownTotal: 12 });
    assert.equal(counts.done, 3);
    assert.equal(mock.db.chats.length, 9);
  });

  test(`${site}: backs up the visible thread and the raw data`, async () => {
    const { Tidy, list, provider } = open(site, { count: 3 });
    const { saved, missed, blob } = await Tidy.backup({ provider, items: await list() });
    assert.equal(saved.length, 3);
    assert.equal(missed.length, 0);
    const zip = Buffer.from(await blob.arrayBuffer()).toString("utf8");
    assert.match(zip, /Here is the answer\./);
    assert.ok(zip.indexOf("About:") < zip.indexOf("Here is the answer."), "oldest message first");
    const markdown = zip.split("PK").filter((part) => part.includes("## You")).join("");
    assert.doesNotMatch(markdown, /abandoned branch/);
  });
}

test("waits when told to slow down, then finishes", async () => {
  const faults = [];
  const { list, run, provider } = open("chatgpt", { count: 6, faults });
  const items = await list();
  let refusals = 2;
  faults.push((url, options) => (options.method === "PATCH" && refusals-- > 0 ? tooMany(1) : undefined));
  const waits = [];
  provider.gate.onWait = (ms) => waits.push(ms);
  const started = Date.now();
  const { counts } = await run({ items, action: "archive", knownTotal: 6 });
  assert.equal(counts.done, 6);
  assert.ok(waits.length >= 1);
  assert.ok(Date.now() - started >= 950);
});

test("Stop ends a long rate-limit wait, and leaves the rest untouched", async () => {
  const faults = [];
  const { list, run, mock } = open("chatgpt", { count: 9, faults });
  const items = await list();
  faults.push((url, options) => (options.method === "PATCH" ? tooMany(60) : undefined));
  let stop = false;
  setTimeout(() => (stop = true), 100);
  const { counts, stopped } = await run({ items, action: "delete", knownTotal: 9, shouldStop: () => stop });
  assert.ok(stopped);
  assert.deepEqual({ ...counts }, { done: 0, failed: 0, unknown: 0, skipped: 9 });
  assert.equal(mock.db.chats.length, 9);
});

test("Gemini: a delete it accepts but ignores is reported as failed", async () => {
  const { list, run } = open("gemini", { count: 8, ignoreDeletes: true });
  const items = await list();
  const { counts, results } = await run({ items: items.slice(0, 3), action: "delete", knownTotal: 8 });
  assert.equal(counts.failed, 3);
  assert.equal(results.get(items[0].id).reason, "not_applied");
});

test("a suspiciously short list never counts as proof of deletion", async () => {
  const faults = [];
  const { list, run, mock } = open("gemini", { count: 60, ignoreDeletes: true, faults });
  const items = await list();
  const realFetch = mock.fetch;
  faults.push((url) => {
    if (!/MaZiqc/.test(String(url))) return undefined;
    return new Response(`)]}'\n\n9\n${JSON.stringify([["wrb.fr", "MaZiqc", JSON.stringify([null, null, []]), null, null, null, "generic"]])}\n`);
  });
  const { counts } = await run({ items: items.slice(0, 3), action: "delete", knownTotal: 60 });
  assert.equal(counts.done, 0);
  assert.equal(counts.unknown, 3);
  assert.ok(realFetch);
});

test("Claude: falls back to single deletes when batches are refused", async () => {
  const faults = [(url) => (/delete_many/.test(url) ? new Response("", { status: 404 }) : undefined)];
  const { list, run, mock } = open("claude", { count: 70, faults });
  const items = await list();
  const { counts } = await run({ items: items.slice(0, 60), action: "delete", knownTotal: 70 });
  assert.equal(counts.done, 60);
  assert.equal(mock.db.chats.length, 10);
  assert.equal(mock.calls.filter((call) => /delete_many/.test(call.url)).length, 1);
});

test("Claude: a batch that worked but errored doesn't stop the rest", async () => {
  const faults = [(url) => (/delete_many/.test(url) ? "drop-after" : undefined)];
  const { list, run, mock } = open("claude", { count: 90, faults });
  const items = await list();
  const { counts } = await run({ items: items.slice(0, 80), action: "delete", knownTotal: 90 });
  assert.equal(counts.done, 80);
  assert.equal(mock.db.chats.length, 10);
});

test("Claude: picks the organization that can chat", async () => {
  const { list, mock } = open("claude", { count: 2 });
  await list();
  assert.ok(mock.calls.some((call) => call.url.pathname.includes("/org-1/")));
});

test("ChatGPT: signed out is reported as such, and nothing is sent", async () => {
  const { list } = open("chatgpt", { count: 2, signedOut: true });
  await assert.rejects(list(), { kind: "auth" });
});

test("ChatGPT: refreshes an expired token once and carries on", async () => {
  const { list, run, mock } = open("chatgpt", { count: 5 });
  const items = await list();
  mock.db.token = 2;
  const { counts } = await run({ items, action: "archive", knownTotal: 5 });
  assert.equal(counts.done, 5);
});

test("ChatGPT: uses the workspace on screen", async () => {
  const faults = [
    (url) =>
      url.pathname.includes("/accounts/check/")
        ? new Response(JSON.stringify({ accounts: { "ws-1": { account: { account_id: "acct-1" } } } }))
        : undefined,
  ];
  const seen = [];
  faults.push((url, options) => void seen.push([url.pathname, options.headers?.["Chatgpt-Account-Id"]]));
  const { list } = open("chatgpt", { count: 1, cookie: "a=b; _account=ws-1", faults });
  await list();
  assert.ok(seen.some(([p, id]) => p === "/backend-api/conversations" && id === "acct-1"));
});

test("ChatGPT: archive, then undo", async () => {
  const { list, run, mock } = open("chatgpt", { count: 10 });
  const items = await list();
  await run({ items: items.slice(0, 4), action: "archive", knownTotal: 10 });
  const archived = await list("archived");
  assert.equal(archived.length, 4);
  await run({ items: archived, action: "unarchive", view: "archived", knownTotal: 4 });
  assert.ok(mock.db.chats.every((chat) => !chat.archived));
});

test("ChatGPT: gets past the server error on deleting archived chats", async () => {
  const faults = [];
  const { list, run, mock } = open("chatgpt", { count: 3, faults });
  mock.db.chats[0].archived = true;
  faults.push((url, options) => {
    const chat = mock.db.chats.find((c) => url.pathname.endsWith(c.id));
    return options.body?.includes("is_visible") && chat?.archived ? new Response("", { status: 500 }) : undefined;
  });
  const archived = await list("archived");
  const { counts } = await run({ items: archived, action: "delete", view: "archived", knownTotal: 1 });
  assert.equal(counts.done, 1);
  assert.equal(mock.db.chats.length, 2);
});

test("Gemini: stays in the signed-in account the tab is using", async () => {
  const { list, mock } = open("gemini", { count: 3, pathname: "/u/2/app/abc" });
  await list();
  assert.ok(mock.calls.every((call) => call.url.pathname.startsWith("/u/2/")));
});

test("Gemini: refreshes a stale page token", async () => {
  const { list, mock } = open("gemini", { count: 3 });
  await list();
  mock.db.token = 2;
  assert.equal((await list()).length, 3);
});

test("Gemini: a chat too long to save in full is kept out of the backup", async () => {
  const { Tidy, list, provider } = open("gemini", { count: 2, longChats: true });
  const { saved, missed, blob } = await Tidy.backup({ provider, items: await list() });
  assert.equal(saved.length, 0);
  assert.equal(missed.length, 2);
  assert.equal(blob, null);
});

test("stops after repeated failures, then tries the site's own menus", async () => {
  const faults = [];
  const { list, run } = open("chatgpt", { count: 20, faults });
  const items = await list();
  faults.push((url, options) => (options.method === "PATCH" ? new Response("{}", { status: 422 }) : undefined));
  const clicked = [];
  const { counts } = await run({
    items, action: "archive", knownTotal: 20,
    clickFallback: { canReach: (item) => item.id < "chat-0010", act: async (item) => clicked.push(item.id) > 0 },
  });
  assert.equal(clicked.length, 10);
  assert.equal(counts.done, 10);
  assert.ok(counts.skipped > 0, "chats we couldn't reach are not claimed");
});

test("signed out mid-run stops at once", async () => {
  const faults = [];
  const { list, run, mock } = open("claude", { count: 200, faults });
  const items = await list();
  faults.push((url) => (/delete_many/.test(url) ? new Response("", { status: 401 }) : undefined));
  const before = mock.calls.length;
  const { fatal, counts } = await run({ items, action: "delete", knownTotal: 200 });
  assert.equal(fatal, "auth");
  assert.equal(counts.done, 0);
  assert.equal(mock.calls.length - before, 1);
});

// --- selection rules ---------------------------------------------------------
test("filters by words in any order, ignoring accents and case", () => {
  const { Tidy } = open("chatgpt");
  const items = [{ title: "Café names in Lisbon", updatedAt: 5 }, { title: "Lisbon trip", updatedAt: 9 }, { title: "", updatedAt: null }];
  assert.equal(Tidy.filterItems(items, { query: "lisbon CAFE" }).length, 1);
  assert.equal(Tidy.filterItems(items, { query: "  " }).length, 3);
  assert.deepEqual(Tidy.filterItems(items, { before: 9 }).map((i) => i.updatedAt), [5], "undated chats are never called old");
});

test("kept, starred and project chats are off limits", () => {
  const { Tidy } = open("chatgpt");
  const rules = { kept: new Set(["a"]), keepSpecial: true };
  assert.equal(Tidy.keepReason({ id: "a" }, rules), "kept");
  assert.equal(Tidy.keepReason({ id: "b", starred: true }, rules), "starred");
  assert.equal(Tidy.keepReason({ id: "b", project: true }, rules), "project");
  assert.equal(Tidy.keepReason({ id: "b", starred: true }, { ...rules, keepSpecial: false }), null);
  assert.equal(Tidy.keepReason({ id: "a" }, { ...rules, keepSpecial: false }), "kept");
});

test("the timeline includes empty months and counts everything once", () => {
  const { Tidy } = open("chatgpt");
  const at = (y, m) => new Date(y, m, 10).getTime();
  const months = Tidy.timeline([at(2026, 1), at(2025, 10), at(2026, 1), null].map((updatedAt) => ({ updatedAt })));
  assert.deepEqual(Array.from(months, (m) => m.count), [1, 0, 0, 2]);
});

test("backup file names are safe on every system", () => {
  const { Tidy } = open("chatgpt");
  const stem = Tidy.fileStem({ id: "12345678-aaaa-bbbb", title: '../a:b*"c"\n<d>|', updatedAt: null });
  assert.doesNotMatch(stem, /[\\/:*?"<>|\n]/);
  assert.match(stem, /^undated a b c d \(/);
});
});
