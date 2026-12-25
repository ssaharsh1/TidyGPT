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

// The store art is the product on a graphite backdrop. The only colours are the
// ones the extension itself uses: red for leaving, green for protected.
// A little grain keeps the backdrop's slow fade from showing as rings.
const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="240" height="240" filter="url(#g)" opacity="0.028"/></svg>')}")`;
const LOOK = {
  text: "#f4f5f7", quiet: "#9b9fa9",
  backdrop: `${GRAIN}, radial-gradient(86% 78% at 50% 30%, #282a30 0%, #1b1d22 48%, #121418 100%) #121418`,
  edge: "0 0 0 1px rgb(255 255 255 / 0.1), 0 2px 6px rgb(0 0 0 / 0.4), 0 40px 90px rgb(0 0 0 / 0.55)",
  face: '"Helvetica Neue"',
};

/** Page source that makes dev/harness.html look like a plain chat site. */
const DRESS = `addEventListener("DOMContentLoaded", () => {
  const lang = new URLSearchParams(location.search).get("lang");
  if (lang === "ar" || lang === "he") document.documentElement.dir = "rtl";
  const style = document.createElement("style");
  style.textContent = \`
    body.dark { background: #1b1c20; color: #e9eaed; }
    body.dark nav { background: #131417; padding: 14px 12px; border-inline-end: 1px solid rgb(255 255 255 / 0.07); scrollbar-width: none; }
    nav a, nav .item { padding: 8px 10px; } nav .group a { color: #b9bcc4; } nav .group button { display: none; }
    main { display: flex !important; flex-direction: column; justify-content: flex-end; gap: 16px; padding: 28px 9%; }
    main > * { display: none; } main > .talk { display: block; height: 12px; border-radius: 6px; background: rgb(255 255 255 / 0.07); }
    main > .ask { align-self: flex-end; width: 42%; height: 44px; border-radius: 16px; } main > .box { width: 100%; height: 56px; border-radius: 18px; margin-top: 18px; background: rgb(255 255 255 / 0.05); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.07); }\`;
  // The test page's own labels are only in English.
  if (lang && lang !== "en") style.textContent += 'nav > .item, nav > a { position: relative; color: transparent !important; } nav > .item::before, nav > a::before { content: ""; position: absolute; inset-inline-start: 10px; top: calc(50% - 5px); width: 64px; height: 10px; border-radius: 5px; background: rgb(255 255 255 / 0.12); }';
  document.head.append(style);
  const main = document.querySelector("main");
  for (const [kind, width] of [["ask"], ["", 88], ["", 94], ["", 61], ["ask"], ["", 91], ["", 84], ["", 90], ["", 38], ["box"]]) {
    const line = document.createElement("div");
    line.className = "talk " + kind;
    if (width) line.style.width = width + "%";
    main.append(line);
  }
});`;

/** The top of a browser window, \`scale\` times its normal size. */
const windowBar = (host, scale = 1) => `<div class="bar" style="height:${42 * scale}px;padding:0 ${16 * scale}px;gap:${8 * scale}px">
  ${`<b style="width:${11 * scale}px;height:${11 * scale}px"></b>`.repeat(3)}<span style="font-size:${13 * scale}px;height:${26 * scale}px;line-height:${26 * scale}px;border-radius:${8 * scale}px;width:${300 * scale}px">${host}</span></div>`;
const WINDOW_CSS = `.bar { direction: ltr; position: relative; display: flex; align-items: center; background: #25272c; border-bottom: 1px solid rgb(0 0 0 / 0.35); }
  .bar b { border-radius: 50%; background: #474a52; } .bar span { position: absolute; left: 50%; transform: translateX(-50%); text-align: center; background: #191a1e; color: #9b9fa9; font-family: -apple-system, system-ui, sans-serif; }`;
const POINTER = `<svg viewBox="0 0 24 32"><path d="M3 2v21.6l5.2-4.7 3.5 8.2 3.6-1.5-3.5-8.1h7z" fill="#0c0d0f" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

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

/** Page source that always starts at the same moment, so the art doesn't change with the date. */
const NOW = `{ const Real = Date, shift = new Real(2026, 11, 23, 15).getTime() - Real.now();
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } }; }`;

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

module.exports = { ROOT, ICON, LOOK, NOW, DRESS, WINDOW_CSS, POINTER, windowBar, withHistory, start };
