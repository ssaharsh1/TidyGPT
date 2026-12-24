// The promo video's scenes. Each is a function of time, so any frame can be
// drawn on its own, and every TidyGPT screen in it is the real one, running on
// dev/harness.html with invented chats.
(() => {
  const W = 1920, H = 1080, FPS = 60;
  let COLOR, ICON, TITLES; // from make.js
  const TOTAL = 1284, SHARE = 0.62; // chats, and how far along the timeline we drag
  const number = (n) => Math.round(n).toLocaleString("en-US");

  const clamp = (x) => Math.min(1, Math.max(0, x));
  const mix = (a, b, p) => a + (b - a) * p;
  const out = (p) => 1 - (1 - p) ** 4;
  const inOut = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
  /** How far through [from, from + length] we are at t, eased. */
  const at = (t, from, length, ease = out) => ease(clamp((t - from) / length));

  const make = (tag, className, style = "", html = "") => {
    const el = document.createElement(tag);
    el.className = className;
    el.style.cssText = style;
    el.innerHTML = html;
    document.body.append(el);
    return el;
  };
  const events = []; // what the soundtrack should follow
  const screens = [];
  let time = 0;
  const sound = (kind, value) => events.push({ t: time, kind, value });

  // --- Furniture -----------------------------------------------------------
  // The bars behind each scene carry on from one to the next, thinning out from
  // a full history to the few chats worth keeping.
  function bars(index, color) {
    const box = make("div", "bars");
    const step = W / 20;
    const all = Array.from({ length: 20 }, (_, i) => {
      const n = index * 13 + i;
      const wave = 0.55 + 0.25 * Math.sin(n * 0.7) + 0.2 * Math.sin(n * 1.9 + 1);
      const bar = document.createElement("i");
      bar.style.cssText = `left:${i * step + step * 0.09}px;width:${step * 0.82}px;background:${color}`;
      box.append(bar);
      return [bar, Math.max(0.05, wave * (1 - n / 125)) * 0.9 * H];
    });
    return (t, share = 1) => all.forEach(([bar, tall], i) => (bar.style.height = `${tall * share * at(t, i * 0.012, 0.6)}px`));
  }
  /** The next scene's colour rises like the bars and takes over. */
  function wipe(length, color) {
    const box = make("div", "wipe", "position:absolute;inset:0;z-index:20;pointer-events:none");
    const step = W / 20;
    const all = Array.from({ length: 20 }, (_, i) => {
      const bar = document.createElement("i");
      bar.style.cssText = `left:${i * step - 1}px;width:${step + 2}px;background:${color}`;
      box.append(bar);
      return bar;
    });
    let told = false;
    return (t) => {
      if (t >= length - 0.42 && !told) { told = true; sound("wipe"); }
      all.forEach((bar, i) => (bar.style.height = `${at(t, length - 0.42 + i * 0.007, 0.26, inOut) * (H + 12)}px`));
    };
  }
  function words(tag, lines, { left, top, size, color = COLOR.cream, start = 0, end = Infinity }) {
    const el = make(tag, "", `left:${left}px;top:${top}px;font-size:${size}px;color:${color}`, lines.map((line) => `<span class="line"><span>${line}</span></span>`).join(""));
    const spans = [...el.querySelectorAll(".line > span")];
    return Object.assign((t) => {
      spans.forEach((span, i) => (span.style.transform = `translateY(${mix(118, 0, at(t, start + i * 0.07, 0.5)) - 118 * at(t, end, 0.22, inOut)}%)`));
      el.style.visibility = t < start || t > end + 0.25 ? "hidden" : "";
    }, { el, spans });
  }
  /** Owns up when a run is shown faster than it goes. */
  const fastTag = (left, top, color) => {
    const el = make("div", "fast", `left:${left}px;top:${top}px;color:${COLOR.cream};background:${color}`, "Sped up");
    return (show) => (el.style.opacity = show);
  };

  // --- The real screen -----------------------------------------------------
  class Screen {
    constructor({ site = "chatgpt", count = TOTAL, width = 600, height = 560, latency = 1, left, top, scale, crop }) {
      Object.assign(this, { width, height, left, top, scale });
      this.el = make("div", "shot", `left:${left}px;top:${top}px;width:${width * scale}px;height:${(crop || height) * scale}px;border-radius:${14 * scale}px`);
      this.cam = document.createElement("div");
      this.cam.className = "cam";
      this.frame = document.createElement("iframe");
      Object.assign(this.frame, { width: width + 32, height: height + 32, src: `/dev/harness.html?site=${site}&n=${count}&latency=${latency}&lang=en` });
      // Looking inside before it loads would make a blank page our clock never reaches.
      this.loaded = new Promise((r) => (this.frame.onload = r));
      this.cam.append(this.frame);
      this.el.append(this.cam);
      this.look(16, 16, scale);
      this.running = new Map();
      screens.push(this);
    }
    /** Puts the page's point (x, y) in the shot's top left corner. */
    look(x, y, scale) {
      this.view = { x, y, scale };
      this.cam.style.transform = `scale(${scale}) translate(${-x}px, ${-y}px)`;
    }
    get win() { return this.frame.contentWindow; }
    get clock() { return this.win.clock; }
    get root() { return this.win.document.getElementById("tidy-cleaner")?.shadowRoot; }
    $(selector) { return this.root?.querySelector(selector); }
    button(text) { return [...(this.root?.querySelectorAll("button") || [])].find((b) => b.textContent.startsWith(text)); }

    async until(test, step = 20) {
      for (const started = performance.now(); performance.now() - started < 20000; ) {
        try { if (test()) return; } catch {}
        await this.clock?.tick(step);
        await new Promise((r) => setTimeout(r));
      }
      throw new Error(`Timed out: ${test}`);
    }
    async ready() { await this.loaded; await this.until(() => this.win.document.getElementById("tidy-gpt-trigger")); }
    async open() {
      await this.ready();
      this.win.document.getElementById("tidy-gpt-trigger").click();
      await this.until(() => this.$(".row"));
      this.rest();
    }
    rest() { this.root?.activeElement?.blur(); this.animate(Infinity); }
    drag(share, release = true) {
      const slider = this.$(".plot input");
      const value = String(Math.max(1, Math.round(slider.max * share)));
      const moved = slider.value !== value;
      if (moved) { slider.value = value; slider.dispatchEvent(new Event("input", { bubbles: true })); }
      if (release) slider.dispatchEvent(new Event("change", { bubbles: true }));
      return moved;
    }
    /** Moves the page's own transitions along by hand. */
    animate(ms) {
      this.hold();
      for (const [animation, spent] of this.running) {
        const end = animation.effect.getComputedTiming().endTime;
        if (spent + ms >= end && end !== Infinity) animation.finish();
        else if (ms !== Infinity) { animation.currentTime = spent + ms; this.running.set(animation, spent + ms); continue; }
        this.running.delete(animation);
      }
    }
    /** Stops transitions that have just begun, so that only animate() moves them. */
    hold() {
      const live = new Set([this.win.document, this.root].filter(Boolean).flatMap((scope) => scope.getAnimations()));
      for (const animation of this.running.keys()) if (!live.has(animation)) this.running.delete(animation);
      for (const animation of live) if (!this.running.has(animation)) { animation.pause(); animation.currentTime = 0; this.running.set(animation, 0); }
    }
    async step(frozen = false) {
      this.animate(1000 / FPS);
      if (!frozen) await this.clock.tick(1000 / FPS);
    }
    /** Shortens the screen so its list ends on a whole row. */
    fit(list, row, above = 0) {
      const box = this.$(list), extra = (box.clientHeight - above) % this.$(row).offsetHeight;
      this.height -= extra;
      this.frame.height = this.height + 32;
      this.el.style.height = `${this.height * this.scale}px`;
    }
    /** Where a point of an element is on the stage. */
    point(target, x = 0.5, y = 0.5) {
      const el = typeof target === "string" ? this.$(target) : target;
      if (!el?.isConnected) return null;
      const box = el.getBoundingClientRect(), { x: vx, y: vy, scale } = this.view;
      const shot = this.el.getBoundingClientRect();
      return { x: shot.x + (box.x + box.width * x - vx) * scale, y: shot.y + (box.y + box.height * y - vy) * scale };
    }
    slide(t, start = 0, from = 1100) { this.el.style.transform = `translateY(${mix(from, 0, at(t, start, 0.7))}px)`; }
  }

  class Cursor {
    constructor(x, y, shown = false) {
      this.pos = { x, y };
      this.shown = shown;
      this.moves = [];
      this.ring = make("div", "ring");
      this.el = make("div", "cursor", "", `<svg viewBox="0 0 24 32" width="64"><path d="M2 1.5v23.2l5.6-5.1 3.7 8.7 4.4-1.9-3.7-8.5h7.6z" fill="#17181b" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`);
    }
    /** Arrives at time `when`, then does `act`. `during` runs on the way. */
    to(when, length, target, act, during) { this.moves.push({ when, length, target, act, during }); return this; }
    async draw(t) {
      let since = Infinity;
      this.el.style.opacity = this.shown ? 1 : at(t, 0.15, 0.25);
      for (const move of this.moves) {
        const p = clamp((t - move.when + move.length) / move.length);
        if (p <= 0) break;
        if (move.act) since = t >= move.when ? t - move.when : since;
        if (move.done) continue;
        move.from ||= { ...this.pos };
        move.goal = move.target(p) || move.goal;
        const e = inOut(p);
        this.pos = move.during ? { ...move.goal } : { x: mix(move.from.x, move.goal.x, e), y: mix(move.from.y, move.goal.y, e) - Math.sin(e * Math.PI) * 26 };
        move.during?.(p);
        if (p >= 1) { move.done = true; if (move.act) sound("click"); await move.act?.(); }
      }
      const press = since < 0.22 ? Math.sin((since / 0.22) * Math.PI) : 0;
      this.el.style.transform = `translate(${this.pos.x - 5}px, ${this.pos.y - 4}px) scale(${1 - press * 0.16})`;
      const p = clamp(since / 0.42);
      this.ring.style.cssText = `left:${this.pos.x}px;top:${this.pos.y}px;opacity:${p < 1 ? 0.5 * (1 - p) : 0};transform:scale(${mix(0.25, 1, out(p))})`;
    }
  }

  /** The state every later scene starts from: older chats, all selected. */
  async function chosen(screen, keep = 0) {
    await screen.open();
    screen.drag(SHARE);
    screen.$(".all input").click();
    for (const i of KEEP.slice(0, keep)) screen.root.querySelectorAll(".row")[i].querySelector(".hold").click();
    await screen.clock.tick(300);
    screen.rest();
  }
  const KEEP = [0, 2, 3]; // rows we mark Keep
  const LIST = 543; // a height at which the list ends on a whole row

  // --- Scenes ----------------------------------------------------------------
  const scenes = {
    // One at a time, on no site in particular.
    one: { length: 5, async build() {
      document.body.style.background = COLOR.ink;
      const back = bars(0, COLOR.inkDeep), next = wipe(5, COLOR.cut);
      const count = words("h1", [number(TOTAL)], { left: 92, top: 176, size: 372, start: -1 });
      const label = words("h1", ["old chats"], { left: 102, top: 524, size: 190, start: -1 });
      const lines = [
        words("h2", ["1 click"], { left: 110, top: 830, size: 92, start: 1, end: 1.44 }),
        words("h2", ["2 clicks"], { left: 110, top: 830, size: 92, start: 1.5, end: 1.94 }),
        words("h2", ["3 clicks. 1 chat gone."], { left: 110, top: 830, size: 92, start: 2, end: 3.2 }),
        words("h2", [`Only ${number((TOTAL - 1) * 3)} clicks to go.`], { left: 110, top: 830, size: 92, start: 3.4 }),
      ];
      const list = make("div", "list", "left:1120px;top:70px;width:710px;height:1100px", `<div class="items">${Array.from({ length: 60 }, (_, i) => `<div class="item"><span>${TITLES[i % TITLES.length]}</span><b>•••</b></div>`).join("")}</div>`);
      const items = list.firstChild, row = items.children[3];
      const menu = make("div", "menu", "left:1490px;top:420px", `<p>Rename</p><p>Archive</p><p class="del">Delete</p>`);
      const ask = make("div", "ask", "left:1160px;top:420px", `<strong>Delete this chat?</strong><div><span>Cancel</span><span class="del">Delete</span></div>`);
      const middle = (el) => { const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      const cursor = new Cursor(1500, 960, true)
        .to(1, 0.55, () => middle(row.querySelector("b")), () => {})
        .to(1.5, 0.36, () => ({ x: 1590, y: 616 }), () => {})
        .to(2, 0.36, () => ({ x: 1660, y: 590 }), () => sound("gone"))
        .to(2.9, 0.7, () => ({ x: 1560, y: 860 }));
      const pop = (el, t, from, to) => { const p = at(t, from, 0.16) * (1 - at(t, to, 0.1)); el.style.opacity = p; el.style.transform = `scale(${mix(0.9, 1, p)})`; };
      return async (t) => {
        back(t + 1); count(t); label(t); lines.forEach((line) => line(t));
        items.style.transform = `translateY(${18 - 92 * 46 * (1 - at(t, -0.25, 1.05))}px)`;
        row.classList.toggle("on", t > 0.8 && t < 2.05);
        row.style.height = `${92 * (1 - at(t, 2.05, 0.3, inOut))}px`;
        row.style.opacity = 1 - at(t, 2.02, 0.16);
        count.spans[0].textContent = number(t < 2.1 ? TOTAL : TOTAL - 1);
        await cursor.draw(t);
        pop(menu, t, 1, 1.5); pop(ask, t, 1.52, 2);
        next(t);
      };
    } },

    // Into TidyGPT from the site's sidebar.
    open: { length: 4, async build() {
      document.body.style.background = COLOR.cut;
      const back = bars(1, COLOR.cutDeep), next = wipe(4, COLOR.ink);
      const title = words("h1", ["Clear out", "years of", "chats", "at once"], { left: 84, top: 92, size: 178, start: 0.05 });
      const screen = new Screen({ left: 760, top: 36, scale: 1.8, latency: 55, height: LIST });
      await screen.ready();
      const plain = screen.win.document.createElement("style");
      plain.textContent = "main { visibility: hidden; } nav .group button { display: none; }";
      screen.win.document.head.append(plain);
      const trigger = () => screen.win.document.getElementById("tidy-gpt-trigger");
      const cursor = new Cursor(1500, 1000).to(1, 0.6, () => screen.point(trigger(), 0.45, 0.6), () => trigger().click());
      return async (t) => {
        await screen.step();
        back(t); title(t); screen.slide(t, 0.05);
        const p = at(t, 1.08, 0.6, inOut);
        const scale = mix(3.7, 1.8, p) * (1 + 0.012 * at(t, 1.7, 2.3, (x) => x));
        screen.look(mix(0, 16, p), mix(0, 16, p), scale);
        await cursor.draw(t);
        if (t > 1.2) cursor.el.style.opacity = 1 - at(t, 1.3, 0.2);
        next(t);
      };
    } },

    // The timeline, as large as it goes.
    drag: { length: 5.5, async build() {
      document.body.style.background = COLOR.ink;
      const back = bars(2, COLOR.inkDeep), next = wipe(5.5, COLOR.keep);
      const title = words("h1", ["Drag to a month. See only what’s older."], { left: 88, top: 74, size: 112, start: 0.05 });
      const screen = new Screen({ left: 90, top: 250, scale: 2.72, width: 640, height: 620 });
      await screen.open();
      const slider = () => screen.$(".plot input");
      const thumb = (share) => { const el = slider(), w = el.offsetWidth; return screen.point(el, (9 + share * (w - 18)) / w, 0.62); };
      const share = (p) => mix(1, SHARE, inOut(p));
      const cursor = new Cursor(1400, 1000)
        .to(1, 0.6, () => thumb(1), () => {})
        .to(3, 1.8, (p) => thumb(share(p)), null, (p) => { if (screen.drag(share(p), p >= 1)) sound("tick", share(p)); })
        .to(4, 0.6, () => screen.point(".all input"), () => { screen.$(".all input").click(); sound("select"); })
        .to(4.9, 0.6, () => screen.point(".all", 0.55, 2.6));
      return async (t) => {
        await screen.step();
        back(t); title(t); screen.slide(t, 0.05);
        await cursor.draw(t);
        next(t);
      };
    } },

    keep: { length: 4, async build() {
      document.body.style.background = COLOR.keep;
      const back = bars(3, COLOR.keepDeep), next = wipe(4, COLOR.ink);
      const title = words("h1", ["Keep the", "ones you", "need"], { left: 84, top: 92, size: 178, start: 0.05 });
      const screen = new Screen({ left: 760, top: 36, scale: 1.8, height: LIST });
      await chosen(screen);
      const hold = (i) => screen.root.querySelectorAll(".row")[i].querySelector(".hold");
      const cursor = new Cursor(1300, 1000);
      KEEP.forEach((i, n) => cursor.to(1 + n / 2, n ? 0.36 : 0.6, () => screen.point(hold(i)), () => { hold(i).click(); sound("keep", n); }));
      return async (t) => {
        await screen.step();
        back(t); title(t); screen.slide(t, 0.05);
        await cursor.draw(t);
        next(t);
      };
    } },

    backup: { length: 5.5, async build() {
      document.body.style.background = COLOR.ink;
      const back = bars(4, COLOR.inkDeep), next = wipe(5.5, COLOR.cut);
      const title = words("h1", ["Save a", "copy first"], { left: 84, top: 92, size: 178, start: 0.05 });
      const note = words("h2", ["Readable text in a ZIP,", "on your own computer."], { left: 90, top: 470, size: 66, start: 0.35 });
      const screen = new Screen({ left: 830, top: 60, scale: 1.7 });
      await chosen(screen, KEEP.length);
      screen.win.Tidy.download = () => {}; // nothing to save here
      screen.button("Delete").click();
      await screen.until(() => screen.$(".offer input"));
      screen.fit(".names", ".names li", 6);
      screen.rest();
      const calls = screen.win.mock.calls, total = screen.root.querySelectorAll(".names li").length;
      let started = 0;
      const fast = fastTag(90, 962, COLOR.keep);
      const cursor = new Cursor(1300, 1040)
        .to(1, 0.6, () => screen.point(".offer input"), () => screen.$(".offer input").click())
        .to(1.75, 0.45, () => screen.point(".actions .btn"), () => { started = calls.length; screen.$(".actions .btn").click(); })
        .to(4.75, 0.7, () => screen.point(".actions .btn"), () => {});
      return async (t) => {
        const p = clamp((t - 1.9) / 1.4);
        const saving = t > 1.75 && !screen.button("Delete");
        await screen.step(saving);
        while (saving && !screen.button("Delete") && (calls.length - started < total * p || p >= 1) && (await screen.clock.next()));
        const near = at(t, 1.8, 0.5, inOut);
        screen.look(mix(16, 69, near), mix(16, 100, near), mix(1.7, 2.06, near));
        back(t); title(t); note(t); screen.slide(t, 0.05);
        fast(at(t, 1.9, 0.15) * (1 - at(t, 3.4, 0.2)));
        await cursor.draw(t);
        next(t);
      };
    } },

    // The opening number again, falling by hundreds this time.
    clear: { length: 5.5, async build() {
      document.body.style.background = COLOR.cut;
      const back = bars(0, COLOR.cutDeep), next = wipe(5.5, COLOR.cream);
      const count = words("h1", [number(TOTAL)], { left: 80, top: 176, size: 346, start: -1 });
      const label = words("h1", ["old chats"], { left: 90, top: 500, size: 172, start: -1, end: 2.75 });
      const after = words("h1", ["chats kept"], { left: 90, top: 500, size: 172, start: 2.95 });
      const screen = new Screen({ left: 1020, top: 186, scale: 1.35, height: 420 });
      await chosen(screen, KEEP.length);
      screen.button("Delete").click();
      await screen.until(() => screen.$(".names"));
      const total = screen.root.querySelectorAll(".names li").length;
      screen.$(".actions .btn.cut").click();
      screen.rest();
      screen.look(69, 86, 1.64);
      const line = words("h2", [`${number(total * 3)} clicks you didn’t make.`], { left: 96, top: 830, size: 92, start: 3.6 });
      const chats = screen.win.mock.db.chats;
      const fast = fastTag(96, 850, COLOR.cutDeep);
      let done = false;
      return async (t) => {
        const goal = total * at(t, 0.5, 2.2, inOut);
        await screen.step(!done);
        while (TOTAL - chats.length < Math.floor(goal) && (await screen.clock.next()));
        if (t > 2.7 && !screen.button("Refresh")) await screen.until(() => screen.button("Refresh"), 200);
        if (t > 0.5 && t < 2.7) sound("falling", (TOTAL - chats.length) / total);
        if (screen.button("Refresh") && !done) { done = true; sound("done"); screen.root.activeElement?.blur(); }
        const gone = (TOTAL - chats.length) / total;
        back(t + 1, mix(1, 0.24, gone));
        count.spans[0].textContent = number(chats.length);
        count(t); label(t); after(t); line(t); screen.slide(t, -0.12, 900);
        fast(at(t, 0.5, 0.15) * (1 - at(t, 2.75, 0.2)));
        next(t);
      };
    } },

    sites: { length: 4, async build() {
      document.body.style.background = COLOR.cream;
      const back = bars(5, "#e6dcbe"), next = wipe(4, COLOR.ink);
      const title = words("h1", ["Works on", "all three"], { left: 84, top: 92, size: 178, start: 0.05, color: COLOR.ink });
      const note = words("h2", ["Free. No account.", "No limits."], { left: 90, top: 470, size: 84, start: 1.5, color: COLOR.ink });
      const screens = [["chatgpt", TOTAL, 0.7], ["claude", 412, 0.45], ["gemini", 236, 0.86]].map(([site, count, share], i) =>
        Object.assign(new Screen({ site, count, left: 790, top: 42 + i * 338, scale: 1.72, crop: 186 }), { share }));
      await Promise.all(screens.map((screen) => screen.open()));
      const picked = new Set();
      return async (t) => {
        back(t); title(t); note(t);
        for (const [i, screen] of screens.entries()) {
          await screen.step();
          screen.slide(t, 0.05 + i * 0.12, 1150);
          const p = at(t, 0.8 + i * 0.25, 0.9, inOut);
          if (p > 0 && !picked.has(i) && screen.drag(mix(1, screen.share, p), p >= 1)) sound("tick", 0.6 + i * 0.1);
          if (p >= 1 && !picked.has(i)) { picked.add(i); screen.$(".all input").click(); sound("select"); }
        }
        next(t);
      };
    } },

    end: { length: 5, async build() {
      document.body.style.background = COLOR.ink;
      const cut = 18, step = W / 30;
      const tall = (i) => (0.25 + 0.1 * Math.sin(i * 0.75) + 0.08 * Math.sin(i * 1.9 + 1)) * H;
      const box = make("div", "bars");
      const all = Array.from({ length: 30 }, (_, i) => {
        const bar = document.createElement("i");
        bar.style.cssText = `left:${i * step + step * 0.11}px;width:${step * 0.78}px;background:${i < cut ? COLOR.cut : COLOR.keep}`;
        box.append(bar);
        return bar;
      });
      const icon = make("div", "", "position:absolute;left:100px;top:92px;width:196px", ICON);
      const title = words("h1", ["Bulk Delete &amp; Archive Chats"], { left: 96, top: 330, size: 150, start: 0.35 });
      const line = words("h2", ["for ChatGPT, Claude and Gemini"], { left: 102, top: 486, size: 84, start: 0.55 });
      const get = make("div", "", `position:absolute;left:100px;top:720px;padding:26px 46px 30px;border-radius:24px;background:${COLOR.cream};color:${COLOR.ink};font-size:72px;font-weight:700;line-height:1;letter-spacing:-0.01em`, "Free in the Chrome Web Store");
      const small = make("div", "", `position:absolute;right:60px;top:52px;text-align:right;font-size:30px;font-weight:500;line-height:1.35;color:#a9a496`, "Independent project, not made or endorsed<br>by OpenAI, Anthropic or Google");
      return async (t) => {
        // The red ones go, left to right, and the green ones stay.
        all.forEach((bar, i) => (bar.style.height = `${tall(i) * at(t, 0.05 + i * 0.012, 0.5) * (i < cut ? 1 - at(t, 1.5 + i * 0.03, 0.4, inOut) : 1)}px`));
        if (t >= 1.5 && !box.told) { box.told = true; sound("gone"); }
        const p = at(t, 0.1, 0.5);
        icon.style.transform = `scale(${mix(0.6, 1, p)})`; icon.style.opacity = p;
        title(t); line(t);
        const q = at(t, 2.2, 0.45);
        get.style.opacity = q; get.style.transform = `translateY(${mix(70, 0, q)}px)`;
        if (t >= 2.2 && !get.told) { get.told = true; sound("done"); }
        small.style.opacity = at(t, 1, 0.4);
      };
    } },
  };

  window.Stage = {
    lengths: Object.fromEntries(Object.entries(scenes).map(([name, scene]) => [name, scene.length])),
    async load(name, given) {
      ({ COLOR, ICON, TITLES } = given);
      this.draw = await scenes[name].build();
      await document.fonts.ready;
    },
    async frame(i) {
      time = i / FPS;
      await this.draw(time);
      screens.forEach((screen) => screen.hold());
      return events.splice(0);
    },
  };
})();
