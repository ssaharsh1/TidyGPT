// Makes the promo video from the real cleanup screen, with invented chats:
//   node dev/video/make.js                store/video/tidygpt.mp4 and thumbnail.png
//   node dev/video/make.js --silent       the same without sound
//   node dev/video/make.js --look DIR     a still every half second instead, to check
//   ... --scenes demo,end                 only these scenes, with --look
// Needs macOS: Swift writes the video file, and Python with numpy the sound.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ROOT, ICON, LOOK, DRESS, WINDOW_CSS, POINTER, windowBar, withHistory, start } = require("../browser.js");

const option = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1] || true; };
const FPS = 60;
const PART = 240; // frames one page draws; a later part first runs through the earlier ones without drawing them
const TITLES = JSON.parse(fs.readFileSync(path.join(ROOT, "dev", "store-text.json"), "utf8")).en.titles;
const OUT = path.join(ROOT, "store", "video");
const look = option("look");
const clock = fs.readFileSync(path.join(__dirname, "clock.js"), "utf8");
const given = { ICON, LOOK, WINDOW_CSS, POINTER, BAR: windowBar("chatgpt.com") };

(async () => {
  // Drawing is the slow part, and one browser does it one page at a time.
  const browsers = await Promise.all(Array.from({ length: look ? 2 : 4 }, () => start()));
  const load = async ({ base, send, open }, scene) => {
    const page = await open(1920, 1080, 1);
    // Each screen asks for its own number of chats.
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname.endsWith("/harness.html")) { ${clock}
      const counts = { ${[1284, 412, 236].map((n) => `${n}: () => ${withHistory(TITLES, n)}`).join(", ")} };
      counts[new URLSearchParams(location.search).get("n")]();
      ${DRESS} }` }, page.sessionId);
    await send("Page.navigate", { url: `${base}/dev/video/stage.html` }, page.sessionId);
    while (!(await page.run("!!window.Stage"))) await new Promise((r) => setTimeout(r, 30));
    if (scene) await page.run(`Stage.load("${scene}", ${JSON.stringify(given)})`);
    return page;
  };
  const save = async (page, file) => fs.writeFileSync(file, Buffer.from(await page.shoot(undefined, true), "base64"));

  const first = await load(browsers[0]);
  const lengths = await first.run("Stage.lengths");
  await first.close();
  const only = option("scenes")?.split(",");
  let from = 0;
  const jobs = Object.entries(lengths).flatMap(([name, length]) => {
    const frames = Math.round(length * FPS), start = from;
    from += frames;
    const parts = Math.max(1, Math.round(frames / PART));
    return Array.from({ length: parts }, (_, i) => ({ name, start, first: Math.round((i * frames) / parts), last: Math.round(((i + 1) * frames) / parts) }));
  }).filter(({ name, last }) => last && (!only || only.includes(name)));

  const folder = look ? path.resolve(look) : fs.mkdtempSync(path.join(os.tmpdir(), "tidy-video-"));
  fs.mkdirSync(folder, { recursive: true });
  const events = [];
  const queue = [...jobs].sort((a, b) => b.last - a.last);
  await Promise.all([...browsers, ...browsers].map(async (browser) => {
    for (let job; (job = queue.shift()); ) {
      const page = await load(browser, job.name);
      for (let i = 0; i < job.last; i++) {
        const heard = await page.run(`Stage.frame(${i})`);
        if (i < job.first) continue;
        for (const event of heard) events.push({ ...event, t: event.t + job.start / FPS });
        if (look && i % 30 && i !== job.last - 1) continue;
        await save(page, path.join(folder, look ? `${String(job.start + i).padStart(5, "0")}-${job.name}-${(i / FPS).toFixed(2)}.png` : `${String(job.start + i).padStart(5, "0")}.png`));
      }
      await page.close();
    }
  }));
  const still = await load(browsers[0], "thumbnail");
  const thumbnail = path.join(folder, look ? "thumbnail.png" : "still.jpg");
  await save(still, thumbnail);
  browsers.forEach((browser) => browser.stop());
  events.sort((a, b) => a.t - b.t);
  fs.writeFileSync(path.join(folder, "events.json"), JSON.stringify({ length: from / FPS, scenes: Object.values(lengths).filter(Boolean), events }));
  if (look) process.exit(0);

  fs.mkdirSync(OUT, { recursive: true });
  const sound = path.join(folder, "sound.wav");
  if (!process.argv.includes("--silent")) execFileSync("python3", [path.join(__dirname, "sound.py"), path.join(folder, "events.json"), sound], { stdio: "inherit" });
  const encoder = path.join(folder, "encode");
  execFileSync("swiftc", ["-O", "-suppress-warnings", path.join(__dirname, "encode.swift"), "-o", encoder]);
  const video = path.join(folder, "tidygpt.mp4"); // written here first: a half-finished file never replaces a good one
  execFileSync(encoder, [folder, String(FPS), video, ...(fs.existsSync(sound) ? [sound] : [])], { stdio: "inherit" });
  fs.copyFileSync(video, path.join(OUT, "tidygpt.mp4"));
  fs.copyFileSync(thumbnail, path.join(OUT, "thumbnail.png"));
  fs.rmSync(folder, { recursive: true });
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
