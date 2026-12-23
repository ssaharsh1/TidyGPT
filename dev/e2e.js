// Runs the packaged extension in a real Chromium against local stand-ins for
// the three sites:   node dev/e2e.js        (E2E_LANG=ar for another language)
//
// Every hostname is mapped to this machine, so nothing reaches the real sites.
// Needs a Playwright Chromium in the usual cache, or CHROMIUM=/path/to/binary.
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
require("./mock-sites.js");

const SITES = {
  "chatgpt.com": { id: "chatgpt", prefix: "chat", link: "/c/", start: "/" },
  "claude.ai": { id: "claude", prefix: "chat", link: "/chat/", start: "/new" },
  "gemini.google.com": { id: "gemini", prefix: "c_", link: "/app/", start: "/u/1/app" },
};
// As strict as the real thing: no inline styles or scripts, and no innerHTML.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; require-trusted-types-for 'script'";

function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const cache = path.join(os.homedir(), process.platform === "darwin" ? "Library/Caches" : ".cache", "ms-playwright");
  const builds = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)) : [];
  builds.sort((a, b) => b.split("-")[1] - a.split("-")[1]);
  for (const build of builds) {
    for (const file of fs.readdirSync(path.join(cache, build), { recursive: true })) {
      const full = path.join(cache, build, file);
      if (/MacOS\/(Chromium|Google Chrome for Testing)$|chrome-linux(64)?\/chrome$/.test(full)) return full;
    }
  }
  throw new Error("No Chromium found. Set CHROMIUM=/path/to/binary.");
}

// Chrome takes its language from the system, so ask for one explicitly.
const LOCALE = process.env.E2E_LANG || "en";
const messages = JSON.parse(fs.readFileSync(path.join(ROOT, "_locales", LOCALE, "messages.json"), "utf8"));
const TAG = messages.lang.message;
const number = new Intl.NumberFormat(TAG);
const say = (key, ...subs) => messages[key].message.replace(/\$(\d)/g, (_, i) => subs[i - 1]);
const sayCount = (key, count) => say(`${key}_${new Intl.PluralRules(TAG).select(count) === "one" ? "one" : "other"}`, number.format(count));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tidy-e2e-"));
  const zip = execFileSync("sh", [path.join(__dirname, "package.sh")], { encoding: "utf8" }).trim();
  execFileSync("unzip", ["-q", path.join(ROOT, zip), "-d", path.join(tmp, "ext")]);
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
    "-keyout", path.join(tmp, "key.pem"), "-out", path.join(tmp, "cert.pem")], { stdio: "ignore" });

  const mocks = {};
  for (const [host, site] of Object.entries(SITES)) {
    mocks[host] = TidyMock.createMock(site.id, { chats: TidyMock.makeChats(150, { prefix: site.prefix }) });
  }

  const server = https.createServer(
    { key: fs.readFileSync(path.join(tmp, "key.pem")), cert: fs.readFileSync(path.join(tmp, "cert.pem")) },
    async (req, res) => {
      const site = SITES[req.headers.host];
      if (!site) return res.writeHead(404).end();
      const mock = mocks[req.headers.host];
      const wantsPage = req.headers["sec-fetch-dest"] === "document";
      if (wantsPage) {
        const rows = mock.db.chats.slice(0, 20).map((c) => `<div class="relative group"><a href="${site.link}${c.id.replace(/^c_/, "")}">${c.title}</a></div>`);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": CSP });
        return res.end(`<!DOCTYPE html><title>${site.id}</title><body><nav aria-label="Sidebar"><a href="/library">Library</a><div id="history">${rows.join("")}</div></nav><main>Page</main></body>`);
      }
      let body = "";
      for await (const part of req) body += part;
      const headers = { ...req.headers, Authorization: req.headers.authorization };
      const reply = await mock.fetch(req.url, { method: req.method, body: body || undefined, headers });
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      res.end(Buffer.from(await reply.arrayBuffer()));
    }
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));

  const chrome = spawn(findChromium(), [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${path.join(tmp, "profile")}`,
    `--load-extension=${path.join(tmp, "ext")}`, `--disable-extensions-except=${path.join(tmp, "ext")}`,
    `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`, "--ignore-certificate-errors",
    "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--window-size=1200,850", `--lang=${TAG}`,
    // On a Mac only this works. Chromium also opens the value as a (dead) page.
    ...(process.platform === "darwin" ? ["-AppleLanguages", `(${TAG})`] : ["about:blank"]),
  ], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, LANGUAGE: TAG } });

  let failures = 0;
  const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  };

  try {
    const endpoint = await new Promise((resolve, reject) => {
      let log = "";
      chrome.stderr.on("data", (chunk) => {
        log += chunk;
        const hit = log.match(/ws:\/\/\S+/);
        if (hit) resolve(hit[0]);
      });
      setTimeout(() => reject(new Error(`Chromium didn't start:\n${log}`)), 15000).unref();
    });
    const socket = new WebSocket(endpoint);
    await new Promise((r) => (socket.onopen = r));
    let nextId = 0;
    const waiting = new Map();
    const problems = [];
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) return waiting.get(message.id)?.(message);
      if (message.method === "Runtime.exceptionThrown") problems.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") problems.push(message.params.args.map((a) => a.value || a.description).join(" "));
    };
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        const id = ++nextId;
        waiting.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });

    async function openPage(url) {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      await send("Runtime.enable", {}, sessionId);
      await send("Page.enable", {}, sessionId);
      await send("Page.navigate", { url }, sessionId);
      const evaluate = async (expression) => {
        const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
        return result.value;
      };
      const until = async (expression, ms = 6000) => {
        for (const started = Date.now(); Date.now() - started < ms; await sleep(60)) {
          const value = await evaluate(`(() => { try { return ${expression} } catch { return null } })()`).catch(() => null);
          if (value) return value;
        }
        throw new Error(`Timed out: ${expression}\n${problems.join("\n")}`);
      };
      const shot = async (file) => {
        const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
        fs.writeFileSync(file, Buffer.from(data, "base64"));
      };
      return { evaluate, until, shot, close: () => send("Target.closeTarget", { targetId }) };
    }

    const ROOT_JS = `document.getElementById("tidy-cleaner").shadowRoot`;
    const buttonJs = (text) => `[...${ROOT_JS}.querySelectorAll("button")].find((b) => b.textContent.startsWith(${JSON.stringify(text)}))`;

    await Promise.all(Object.entries(SITES).map(async ([host, site]) => {
      const { db } = mocks[host];
      const page = await openPage(`https://${host}${site.start}`);
      await page.until(`document.getElementById("tidy-gpt-trigger")`);
      check(`${site.id}: card appears with its label`, (await page.evaluate(`document.getElementById("tidy-gpt-trigger").innerText.trim()`)) === say("cleanUp"));
      await page.evaluate(`document.getElementById("tidy-gpt-trigger").click()`);
      await page.until(`${ROOT_JS}.querySelector(".row")`);
      const shown = await page.evaluate(`${ROOT_JS}.querySelector(".scale span").innerText`);
      check(`${site.id}: whole history loads`, shown === sayCount("shown", 150), shown);
      check(`${site.id}: styles apply under a strict policy`, (await page.evaluate(`getComputedStyle(${ROOT_JS}.querySelector("dialog")).borderRadius`)) === "14px");
      if (process.env.SHOTS) await page.shot(path.join(process.env.SHOTS, `${site.id}.png`));

      const picked = await page.evaluate(`(() => {
        const rows = [...${ROOT_JS}.querySelectorAll(".row")].filter((r) => !r.querySelector("input").disabled).slice(0, 60);
        rows.forEach((r) => r.querySelector("input").click());
        return rows.map((r) => r.querySelector("a").getAttribute("href").split("/").pop());
      })()`);
      await page.evaluate(`${buttonJs(say("deleteN", number.format(60)))}.click()`);
      await page.until(`${ROOT_JS}.querySelector(".names") && ${buttonJs(say("deleteN", number.format(60)))}`);
      await page.evaluate(`${buttonJs(say("deleteN", number.format(60)))}.click()`);
      await page.until(`${buttonJs(say("refresh", { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini" }[site.id]))}`, 30000);
      const heading = await page.evaluate(`${ROOT_JS}.querySelector("h2").innerText`);
      const left = new Set(db.chats.map((c) => c.id.replace(/^c_/, "")));
      check(`${site.id}: deletes the 60 picked and nothing else`, heading === sayCount("doneDelete", 60) && left.size === 90 && picked.every((id) => !left.has(id)), `${heading}, ${left.size} left`);
      await page.close();
    }));

    // Kept chats survive a reload, through the real chrome.storage.
    const first = await openPage("https://chatgpt.com/");
    await first.until(`document.getElementById("tidy-gpt-trigger")`);
    await first.evaluate(`document.getElementById("tidy-gpt-trigger").click()`);
    await first.until(`${ROOT_JS}.querySelector(".hold")`);
    await first.evaluate(`${ROOT_JS}.querySelector(".hold").click()`);
    await sleep(200);
    await first.close();
    const second = await openPage("https://chatgpt.com/");
    await second.until(`document.getElementById("tidy-gpt-trigger")`);
    await second.evaluate(`document.getElementById("tidy-gpt-trigger").click()`);
    await second.until(`${ROOT_JS}.querySelector(".hold")`);
    check("kept chats are remembered", (await second.evaluate(`${ROOT_JS}.querySelector(".hold").innerText`)) === say("kept"));
    await second.close();

    const { targetInfos } = await send("Target.getTargets");
    // Chromium runs built-in extensions too. Ours is the one whose id is a hash
    // of the folder it was loaded from.
    const hash = require("node:crypto").createHash("sha256").update(fs.realpathSync(path.join(tmp, "ext"))).digest("hex");
    const ours = [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
    const id = targetInfos.some((t) => t.url.startsWith(`chrome-extension://${ours}/`)) && ours;
    check("extension worker is running", !!id);
    if (id) {
      const popup = await openPage(`chrome-extension://${id}/popup.html`);
      check("popup shows its version", (await popup.until(`document.getElementById("tidy-version").innerText`)) === `v${require("../manifest.json").version}`);
      check("popup is in the right language", (await popup.evaluate(`document.getElementById("review-button").textContent + document.documentElement.lang`)) === say("review") + TAG);
      if (process.env.SHOTS) await popup.shot(path.join(process.env.SHOTS, "popup.png"));
      // The popup's button, minus the click: ask a page who it is, then open it.
      // Addresses are hidden from us, as they are from the popup, so ask them all.
      const target = await openPage("https://claude.ai/new");
      const card = `document.getElementById("tidy-gpt-trigger")`;
      await target.until(card);
      const ask = (type) => popup.evaluate(`chrome.tabs.query({}).then((tabs) => Promise.all(tabs.map((tab) => new Promise((done) =>
        chrome.tabs.sendMessage(tab.id, { type: "${type}" }, (reply) => { void chrome.runtime.lastError; done(reply?.displayName); }))))).then((names) => names.filter(Boolean).join())`);
      check("popup recognizes a supported tab", (await ask("TIDY_HELLO")) === "Claude");
      await popup.evaluate(`document.getElementById("tidy-toggle").click()`);
      check("switching off clears open pages", await target.until(`!${card}`));
      await popup.evaluate(`document.getElementById("tidy-toggle").click()`);
      check("switching on brings the card back", !!(await target.until(`!!${card}`)));
      await ask("TIDY_OPEN");
      check("popup can open the screen", await target.until(`!!${ROOT_JS}.querySelector(".row")`));
      await target.close();
      await popup.close();
    }
    check("no errors in the console", problems.length === 0, problems.join("\n"));
  } catch (error) {
    failures++;
    console.error("FAIL", error.message);
  } finally {
    chrome.kill();
    server.close();
    server.closeAllConnections();
    await new Promise((r) => (chrome.exitCode !== null || chrome.signalCode ? r() : chrome.once("exit", r)));
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  process.exitCode = failures ? 1 : 0;
})();
