// Makes the Chrome Web Store images from the real screens, with invented chats:
//   node dev/store-images.js            -> store/images/<language>/*.png
//   node dev/store-images.js de fr      only these languages
// Uses the test page and the same Chromium as dev/e2e.js. Needs macOS for its
// headline font, Avenir Next Condensed.
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, ICON, COLOR, withHistory, start } = require("./browser.js");

const OUT = path.join(ROOT, "store", "images");

// Headlines and invented chat titles for each language.
const TEXT = JSON.parse(fs.readFileSync(path.join(__dirname, "store-text.json"), "utf8"));
const LANGUAGES = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(TEXT);
const RTL = ["ar", "he"];
// Each headline font with its line height. Avenir Next Condensed is the main
// one, but it has no Cyrillic and only part of the Vietnamese alphabet.
const FACES = {
  cs: ["Avenir Next Condensed", 1.06],
  ru: ["Helvetica Neue", 0.98], uk: ["Helvetica Neue", 0.98], vi: ["Helvetica Neue", 1.1], ar: ["Tahoma", 1.18], he: ["Tahoma", 1.06], hi: ["Kohinoor Devanagari", 1.3],
  th: ["Thonburi", 1.35], ja: ["Hiragino Sans", 1.16], ko: ["Apple SD Gothic Neo", 1.14], zh_CN: ["PingFang SC", 1.16], zh_TW: ["PingFang TC", 1.16],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { base, send, open, stop } = await start(["--force-prefers-reduced-motion"]);

  // One real screen. `act` runs in the page with R as the cleanup screen's root.
  async function screen(lang, { site = "chatgpt", count = 1284, width = 600, height = 760, act = "", part = "dialog" }) {
    const page = await open(width + 32, height + 32, 3);
    await send("Page.addScriptToEvaluateOnNewDocument", { source: withHistory(TEXT[lang].titles, count) }, page.sessionId);
    await send("Page.navigate", { url: `${base}/dev/harness.html?site=${site}&n=${count}&latency=1&lang=${lang}` }, page.sessionId);
    const until = async (test) => {
      for (const started = Date.now(); Date.now() - started < 15000; await sleep(50)) if (await page.run(`(() => { try { return !!(${test}) } catch { return false } })()`)) return;
      throw new Error(`${site}: timed out waiting for ${test}`);
    };
    await until(`document.getElementById("tidy-gpt-trigger")`);
    await page.run(`document.getElementById("tidy-gpt-trigger").click()`);
    const root = `document.getElementById("tidy-cleaner").shadowRoot`;
    await until(`${root}.querySelector(".row")`);
    if (act) await page.run(`(async () => { const R = ${root}, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const cutoff = (share) => { const s = R.querySelector(".plot input"); s.value = Math.round(s.max * share); s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); };
      ${act} })()`);
    await page.run(`${root}.activeElement?.blur()`);
    await sleep(250);
    // End a scrolling list on a whole row.
    const more = await page.run(`(() => { const list = ${root}.querySelector(".names"), row = list?.querySelector("li").offsetHeight; return list ? (row - ((list.clientHeight - 6) % row)) % row : 0; })()`);
    if (more > 1) {
      await send("Emulation.setDeviceMetricsOverride", { width: width + 32, height: height + 32 + more, deviceScaleFactor: 3, mobile: false }, page.sessionId);
      await sleep(150);
    }
    const box = await page.run(`(() => { const b = ${root}.querySelector(${JSON.stringify(part)}).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })()`);
    const data = await page.shoot(box);
    await page.close();
    return { ...box, src: `data:image/png;base64,${data}` };
  }

  const screens = (lang) => Promise.all([
    screen(lang, { act: `cutoff(0.62); await wait(200); R.querySelector(".all input").click();` }),
    screen(lang, { width: 640, act: `cutoff(0.5); await wait(200); R.querySelector(".all input").click();` }),
    screen(lang, { width: 560, act: `for (const i of [0, 3, 7]) R.querySelectorAll(".row")[i].querySelector(".hold")?.click(); await wait(200); R.querySelector(".all input").click();` }),
    screen(lang, { width: 560, height: 580, act: `cutoff(0.62); await wait(200); R.querySelector(".all input").click(); await wait(100); R.querySelector("footer .btn.cut").click(); await wait(300); R.querySelector(".offer input").click();` }),
    screen(lang, { site: "chatgpt", count: 1284, act: `cutoff(0.7); await wait(200); R.querySelector(".all input").click();` }),
    screen(lang, { site: "claude", count: 412, act: `cutoff(0.45); await wait(200); R.querySelector(".all input").click();` }),
    screen(lang, { site: "gemini", count: 236, act: `cutoff(0.86); await wait(200); R.querySelector(".all input").click();` }),
  ]);

  // The bars behind each picture carry on from one to the next, thinning out
  // from a full history to the few chats worth keeping.
  const bars = (index, color, { width = 1280, height = 800, share = 0.9 } = {}) => {
    const step = width / 20;
    return Array.from({ length: 20 }, (_, i) => {
      const n = index * 20 + i;
      const wave = 0.55 + 0.25 * Math.sin(n * 0.7) + 0.2 * Math.sin(n * 1.9 + 1);
      const tall = Math.max(0.05, wave * (1 - n / 115)) * share * height;
      return `<i style="left:${i * step + step * 0.09}px;width:${step * 0.82}px;height:${tall}px;background:${color}"></i>`;
    }).join("");
  };
  const picture = (shot, { left, top, scale, crop }) => {
    const w = shot.width * scale, h = (crop || shot.height) * scale;
    return `<div class="shot" style="inset-inline-start:${left}px;top:${top}px;width:${w}px;height:${h}px;border-radius:${14 * scale}px"><img src="${shot.src}" style="width:${w}px"></div>`;
  };
  const column = (lines, room = 412) => head(lines, { left: 56, top: 58, size: 112, room });
  const head = (lines, { left, top, size, room, color = COLOR.cream }) => `<h1 data-room="${room}" style="inset-inline-start:${left}px;top:${top}px;font-size:${size}px;color:${color}">${lines.join("<br>")}</h1>`;
  const html = (background, body, lang = "en") => {
    const [face, leading] = FACES[lang] || ["Avenir Next Condensed", 0.94];
    return `<!DOCTYPE html><html lang="${lang.replace("_", "-")}" dir="${RTL.includes(lang) ? "rtl" : "ltr"}"><meta charset="utf-8"><style>
    * { margin: 0; box-sizing: border-box; } body { position: relative; overflow: hidden; width: 100vw; height: 100vh; background: ${background}; }
    i { position: absolute; bottom: 0; border-radius: 6px 6px 0 0; }
    h1 { position: absolute; font: 800 100px/${leading} "${face}"; font-stretch: condensed; letter-spacing: ${FACES[lang] ? 0 : "-0.022em"}; white-space: nowrap; }
    .shot { position: absolute; overflow: hidden; box-shadow: 0 30px 80px rgb(0 0 0 / 0.38), 0 0 0 1px rgb(0 0 0 / 0.12); background: #fff; } .shot img { display: block; }
    .icon { display: block; } .line { position: absolute; background: ${COLOR.cream}; }
  </style>${body}`;
  };

  const screenshots = async (lang) => {
    const [hero, timeline, keep, backup, gpt, claude, gemini] = await screens(lang);
    const text = TEXT[lang];
    return {
      "1-clear-out-years": [1280, 800, html(COLOR.cut, bars(0, COLOR.cutDeep) + column(text.hero) + picture(hero, { left: 500, top: 64, scale: 1.24 }), lang)],
      "2-drag-to-a-month": [1280, 800, html(COLOR.ink, bars(1, COLOR.inkDeep) + head(text.timeline, { left: 60, top: 50, size: 73, room: 1160 }) + picture(timeline, { left: 60, top: 168, scale: 1.8125 }), lang)],
      "3-keep-what-matters": [1280, 800, html(COLOR.keep, bars(2, COLOR.keepDeep) + column(text.keep) + picture(keep, { left: 500, top: 64, scale: 1.33 }), lang)],
      "4-back-up-first": [1280, 800, html(COLOR.ink, bars(3, COLOR.inkDeep) + column(text.backup, 472) + picture(backup, { left: 560, top: 56, scale: 1.18 }), lang)],
      "5-three-sites": [1280, 800, html(COLOR.cut, bars(4, COLOR.cutDeep) + column(text.sites)
        + [gpt, claude, gemini].map((shot, i) => picture(shot, { left: 500, top: 40 + i * 246, scale: 1.24, crop: 184 })).join(""), lang)],
    };
  };
  // No words on the promo tiles: the store can't translate them.
  const promo = (width, height, count) => {
    const step = width / count, cut = Math.round(count * 0.6);
    const tall = (i) => (0.42 + 0.2 * Math.sin(i * 0.75) + 0.16 * Math.sin(i * 1.9 + 1)) * height;
    const body = Array.from({ length: count }, (_, i) => `<i style="left:${i * step + step * 0.11}px;width:${step * 0.78}px;height:${tall(i)}px;border-radius:${step * 0.12}px ${step * 0.12}px 0 0;background:${i < cut ? COLOR.cut : COLOR.keep}"></i>`).join("");
    const size = height * 0.46;
    const line = Math.max(4, height / 90);
    return html(COLOR.ink, body + `<div class="line" style="left:${cut * step - line / 2}px;top:0;width:${line}px;height:100%"></div>
      <div style="position:absolute;width:${size}px;left:${cut * step - size / 2}px;top:${height * 0.5 - size / 2}px">${ICON}</div>`);
  };
  async function save(folder, pages) {
    fs.mkdirSync(path.join(OUT, folder), { recursive: true });
    return Promise.all(Object.entries(pages).map(async ([name, [width, height, content]]) => {
      const page = await open(width, height, 1);
      const { frameTree } = await send("Page.getFrameTree", {}, page.sessionId);
      await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: content }, page.sessionId);
      await page.run(`Promise.all([...document.images].map((i) => i.decode())).then(() => document.fonts.ready).then(() => 1)`);
      // Shrink a headline that's too wide for its space.
      await page.run(`document.querySelectorAll("h1").forEach((h) => { const over = h.offsetWidth / h.dataset.room; if (over > 1) h.style.fontSize = parseFloat(h.style.fontSize) / over - 0.5 + "px"; })`);
      const file = path.join(OUT, folder, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(await page.shoot(), "base64"));
      await page.close();
      console.log(path.relative(ROOT, file));
    }));
  }

  await save("", { "promo-small": [440, 280, promo(440, 280, 15)], "promo-marquee": [1400, 560, promo(1400, 560, 30)] });
  const left = [...LANGUAGES];
  await Promise.all([1, 2, 3].map(async () => { for (let lang; (lang = left.shift()); ) await save(lang, await screenshots(lang)); }));
  stop();
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
