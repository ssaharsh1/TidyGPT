// What the image and video makers share: a headless Chromium, the test page's
// server, one invented history, and the colours of the store art.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
// icons/icon128.png, redrawn so it stays sharp at any size.
const ICON = `<svg class="icon" viewBox="16 16 96 96"><rect x="16" y="16" width="96" height="96" rx="22" fill="#d9ceb4"/><rect x="20.5" y="20.5" width="87" height="87" rx="17.5" fill="#101114"/>
  <g stroke-width="9.5" stroke-linecap="round"><path d="M35.5 40.5H80.5" stroke="#ede6d6"/><path d="M35.5 56.5H80.5" stroke="#99958c"/><path d="M35.5 72.5H60" stroke="#64625e"/></g>
  <circle cx="90.5" cy="86" r="17.5" fill="#e02b20"/><path d="M84 79.5l13 13M97 79.5l-13 13" stroke="#fff" stroke-width="5.6" stroke-linecap="round"/></svg>`;

// Red is what's leaving and green is what's protected, as in the extension.
const COLOR = { cut: "#d2402b", cutDeep: "#b43320", keep: "#2c7d5a", keepDeep: "#236749", ink: "#17181b", inkDeep: "#26282d", cream: "#f3edd9" };

const STARRED = { 2: 1, 6: 1 };

// A history with busy and quiet months, the same on every run.
const makeHistory = (count) => {
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const months = Array.from({ length: 34 }, (_, i) => 0.35 + random() * 0.9 + (i > 6 && i < 14 ? 0.9 : 0) + (i > 22 && i < 27 ? 0.6 : 0));
  const sum = months.reduce((a, b) => a + b);
  const ages = months.flatMap((weight, m) => Array.from({ length: Math.round((weight / sum) * count) }, () => (m + random()) * 30.4));
  while (ages.length < count) ages.push(random() * 900);
  return ages.slice(0, count).sort((a, b) => a - b);
};

/** Page source that gives dev/harness.html these titles and this history. */
const withHistory = (titles, count) => `(() => {
  let real;
  const titles = ${JSON.stringify(titles)}, ages = ${JSON.stringify(makeHistory(count))}, starred = ${JSON.stringify(STARRED)};
  Object.defineProperty(globalThis, "TidyMock", { configurable: true, get: () => real, set: (value) => {
    value.makeChats = (n, { prefix = "chat" } = {}) => ages.slice(0, n).map((age, i) => ({ id: prefix + "-" + String(i).padStart(4, "0"), title: titles[i % titles.length],
      at: Date.now() - age * 86400000, starred: !!starred[i], project: false, archived: false }));
    real = value;
  } });
  localStorage.setItem("harness-sync", JSON.stringify({ tidyGPTEnabled: true, tidyHelpSeen: true }));
})()`;

const e2e = fs.readFileSync(path.join(__dirname, "e2e.js"), "utf8").match(/function findChromium[\s\S]*?\n}\n/)[0];
const findChromium = new Function("fs", "os", "path", "process", `${e2e}return findChromium();`);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };

/** Starts the server and the browser. `open` gives a page of its own. */
async function start(flags = []) {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "text/plain" });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tidy-store-"));
  const chrome = spawn(findChromium(fs, os, path, process), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
    "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-background-timer-throttling", ...flags, "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] });
  process.on("exit", () => chrome.kill()); // also when something goes wrong
  const address = await new Promise((ok) => {
    let log = "";
    chrome.stderr.on("data", (c) => { log += c; const m = log.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
  });
  const ws = new WebSocket(address);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const n = ++id;
    waiting.set(n, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result)));
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });

  async function open(width, height, scale) {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", newWindow: true, browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Page.enable", {}, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false }, sessionId);
    const run = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const shoot = async (clip, optimizeForSpeed = false) => (await send("Page.captureScreenshot", { format: "png", optimizeForSpeed, clip: clip && { ...clip, scale: 1 } }, sessionId)).data;
    return { run, shoot, sessionId, close: () => send("Target.closeTarget", { targetId }) };
  }
  const stop = () => { chrome.kill(); server.close(); };
  return { base: `http://127.0.0.1:${server.address().port}`, send, open, stop };
}

module.exports = { ROOT, ICON, COLOR, withHistory, start };
