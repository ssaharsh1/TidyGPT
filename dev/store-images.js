// Makes the Chrome Web Store images from the real screens, with invented chats:
//   node dev/store-images.js            -> store/images/<language>/*.png
//   node dev/store-images.js de fr      only these languages
// Uses the test page and the same Chromium as dev/e2e.js. Needs macOS for its fonts.
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, ICON, LOOK, NOW, DRESS, WINDOW_CSS, POINTER, windowBar, withHistory, start } = require("./browser.js");

const OUT = path.join(ROOT, "store", "images");

// Headlines and invented chat titles for each language.
const TEXT = JSON.parse(fs.readFileSync(path.join(__dirname, "store-text.json"), "utf8"));
const LANGUAGES = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(TEXT);
const RTL = ["ar", "he"];
// Headline fonts, with their weight, for the scripts Helvetica Neue doesn't have.
const FACES = {
  ar: ["Geeza Pro", 700], he: ["Arial Hebrew", 700], hi: ["Kohinoor Devanagari", 500], th: ["Thonburi", 700],
  ja: ["Hiragino Sans", 600], ko: ["Apple SD Gothic Neo", 600], zh_CN: ["PingFang SC", 500], zh_TW: ["PingFang TC", 500],
};
/** A headline as one line. These four are written without spaces between words. */
const line = (lang, words) => words.join(["ja", "zh_CN", "zh_TW", "th"].includes(lang) ? "" : " ");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { base, send, open, stop } = await start(["--force-prefers-reduced-motion"]);

  // One real screen, cut from the top of `from` to the bottom of `to`, or the
  // whole page behind it too. `act` runs with R as the cleanup screen's root.
  async function screen(lang, { site = "chatgpt", count = 1284, width = 640, height = 640, act = "", from = "dialog", to = "dialog", page: whole = false, plot }) {
    const [w, h] = whole ? [width, height] : [width + 32, height + 32];
    const page = await open(w, h, 3);
    await send("Page.addScriptToEvaluateOnNewDocument", { source: NOW + withHistory(TEXT[lang].titles, count) + ";" + DRESS }, page.sessionId);
    await send("Page.navigate", { url: `${base}/dev/harness.html?site=${site}&n=${count}&latency=1&lang=${lang}&dark=1` }, page.sessionId);
    const until = async (test) => {
      for (const started = Date.now(); Date.now() - started < 15000; await sleep(50)) if (await page.run(`(() => { try { return !!(${test}) } catch { return false } })()`)) return;
      throw new Error(`${site}: timed out waiting for ${test}`);
    };
    await until(`document.getElementById("tidy-gpt-trigger")`);
    await page.run(`document.getElementById("tidy-gpt-trigger").click()`);
    const root = `document.getElementById("tidy-cleaner").shadowRoot`;
    await until(`${root}.querySelector(".row")`);
    if (act) await page.run(`(async () => { const R = ${root}, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cutoff = (share) => { const s = R.querySelector(".plot .end"); s.value = Math.round(s.max * share); s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); };
      ${act} })()`);
    await page.run(`${root}.activeElement?.blur()`);
    await sleep(250);
    if (plot) {
      // Only the bars and the handle, on nothing.
      await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, page.sessionId);
      await page.run(`{ const add = (rule) => ${root}.adoptedStyleSheets[0].insertRule(rule, 0); add(".plot { height: ${plot}px !important }"); add(".bars { border: 0 !important }");
        add("dialog, dialog::backdrop { background: none !important; box-shadow: none !important; border-color: transparent !important }"); document.body.style.cssText = "background: none; visibility: hidden"; }`);
    }
    // End a scrolling list on a whole row.
    const less = await page.run(`(() => { const names = ${root}.querySelector(".names"), list = names || ${root}.querySelector(".list"), row = list.querySelector("li, .row").offsetHeight;
      return Math.round((list.clientHeight - (names ? 6 : list.querySelector(".month").offsetHeight)) % row); })()`);
    if (less > 1 && !whole && !plot) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h - less, deviceScaleFactor: 3, mobile: false }, page.sessionId);
      await sleep(150);
    }
    const box = whole ? { x: 0, y: 0, width: w, height: h } : await page.run(`(() => { const a = ${root}.querySelector("${from}").getBoundingClientRect(), b = ${root}.querySelector("${to}").getBoundingClientRect(); return { x: a.x, y: a.y, width: a.width, height: b.bottom - a.y }; })()`);
    // Where the timeline's handle is, for a pointer to rest on.
    const handle = await page.run(`(() => { const s = ${root}.querySelector(".plot .end"); if (!s) return null; const b = s.getBoundingClientRect(), share = s.value / s.max; return { x: b.x + 9 + (getComputedStyle(s).direction === "rtl" ? 1 - share : share) * (b.width - 18) - ${box.x}, y: b.bottom - 10 - ${box.y} }; })()`);
    if (plot) box.height += 10;
    const data = await page.shoot(box);
    await page.close();
    return { ...box, handle, src: `data:image/png;base64,${data}` };
  }

  const older = (share) => `cutoff(${share}); await wait(200); R.querySelector(".all input").click();`;
  const screens = (lang) => Promise.all([
    screen(lang, { page: true, width: 912, height: 570, act: older(0.62) }),
    screen(lang, { act: older(0.62) }),
    screen(lang, { height: 600, from: ".all", act: `cutoff(0.62); await wait(200); for (const i of [1, 2, 4]) R.querySelectorAll(".row")[i].querySelector(".hold").click(); R.querySelector(".all input").click();` }),
    screen(lang, { width: 580, height: 470, act: `${older(0.62)} await wait(100); R.querySelector("footer .btn.cut").click(); await wait(300); R.querySelector(".offer input").click();` }),
    screen(lang, { act: older(0.62) }),
    screen(lang, { site: "claude", count: 412 }),
    screen(lang, { site: "gemini", count: 236 }),
  ]);

  // Everything sits on the centre line, so right-to-left needs no special case.
  const picture = (shot, { top, scale, radius = 14, bar = "", fade = 0, pointer, width = 1280 }) => {
    const w = shot.width * scale;
    return `<div class="shot" style="left:${(width - w) / 2}px;top:${top}px;width:${w}px;border-radius:${radius * scale}px">${bar}<img src="${shot.src}" style="width:${w}px">${fade ? `<div style="position:absolute;inset:0;background:rgb(18 19 22 / ${fade})"></div>` : ""}
      ${pointer ? `<div class="pointer" style="left:${shot.handle.x * scale - 2}px;top:${shot.handle.y * scale - 2}px">${POINTER}</div>` : ""}</div>`;
  };
  const html = (body, lang = "en") => {
    const [face, weight] = FACES[lang] || ["Helvetica Neue", 500];
    return `<!DOCTYPE html><html lang="${lang.replace("_", "-")}"><meta charset="utf-8"><style>
    * { margin: 0; box-sizing: border-box; } body { position: relative; overflow: hidden; width: 100vw; height: 100vh; background: ${LOOK.backdrop}; }
    h1 { position: absolute; left: 0; right: 0; top: 0; height: 176px; display: grid; place-content: center; text-align: center; font: ${weight} 58px/1.15 "${face}", "Helvetica Neue"; letter-spacing: ${FACES[lang] ? 0 : "-0.032em"}; color: ${LOOK.text}; -webkit-font-smoothing: antialiased; }
    h1 span { white-space: nowrap; }
    .shot { position: absolute; overflow: hidden; box-shadow: ${LOOK.edge}; background: #1d1c1e; } .shot img { display: block; }
    .pointer { position: absolute; width: 34px; filter: drop-shadow(0 3px 5px rgb(0 0 0 / 0.5)); } .pointer svg, .icon { display: block; }
    ${WINDOW_CSS}</style>${body}`;
  };
  const head = (lang, words) => `<h1 dir="${RTL.includes(lang) ? "rtl" : "ltr"}"><span data-room="1120">${line(lang, words)}</span></h1>`;

  const screenshots = async (lang) => {
    const [hero, timeline, keep, backup, gpt, claude, gemini] = await screens(lang);
    const text = TEXT[lang];
    return {
      "1-clear-out-years": [1280, 800, html(head(lang, text.hero) + picture(hero, { top: 176, scale: 1.24, radius: 12, bar: windowBar("chatgpt.com", 1.24) }), lang)],
      "2-drag-to-a-month": [1280, 800, html(head(lang, text.timeline) + picture(timeline, { top: 176, scale: 1.75, pointer: true }), lang)],
      "3-keep-what-matters": [1280, 800, html(head(lang, text.keep) + picture(keep, { top: 176, scale: 1.5 }), lang)],
      "4-back-up-first": [1280, 800, html(head(lang, text.backup) + picture(backup, { top: 176, scale: 1.3 }), lang)],
      "5-three-sites": [1280, 800, html(head(lang, text.sites) + picture(gemini, { top: 176, scale: 1.24, fade: 0.34 }) + picture(claude, { top: 254, scale: 1.38, fade: 0.16 }) + picture(gpt, { top: 342, scale: 1.54 }), lang)],
    };
  };
  // The promo tiles have no headline: the store can't translate them.
  const marquee = async () => {
    const shot = await screen("en", { page: true, width: 912, height: 570, act: older(0.62) });
    return html(picture(shot, { top: 64, scale: 1.24, radius: 12, bar: windowBar("chatgpt.com", 1.24), width: 1400 }));
  };
  const tile = async () => {
    const shot = await screen("en", { width: 360, plot: 78, from: ".plot", to: ".plot", act: older(0.62) });
    return html(`<div style="position:absolute;width:64px;left:188px;top:50px">${ICON}</div>
      <img src="${shot.src}" style="position:absolute;left:${(440 - shot.width) / 2}px;top:146px;width:${shot.width}px">`);
  };
  async function save(folder, pages) {
    fs.mkdirSync(path.join(OUT, folder), { recursive: true });
    return Promise.all(Object.entries(pages).map(async ([name, [width, height, content]]) => {
      const page = await open(width, height, 1);
      const { frameTree } = await send("Page.getFrameTree", {}, page.sessionId);
      await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: content }, page.sessionId);
      await page.run(`Promise.all([...document.images].map((i) => i.decode())).then(() => document.fonts.ready).then(() => 1)`);
      // Shrink a headline that's too wide for its space.
      await page.run(`document.querySelectorAll("h1 span").forEach((h) => { const over = h.offsetWidth / h.dataset.room; if (over > 1) h.style.fontSize = 58 / over - 0.5 + "px"; })`);
      const file = path.join(OUT, folder, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(await page.shoot(), "base64"));
      await page.close();
      console.log(path.relative(ROOT, file));
    }));
  }

  await save("", { "promo-small": [440, 280, await tile()], "promo-marquee": [1400, 560, await marquee()] });
  const left = [...LANGUAGES];
  await Promise.all([1, 2, 3].map(async () => { for (let lang; (lang = left.shift()); ) await save(lang, await screenshots(lang)); }));
  stop();
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
