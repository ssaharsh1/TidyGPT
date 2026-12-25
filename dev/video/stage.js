// The promo video's scenes: a recording of the real cleanup screen, running on
// dev/harness.html with invented chats, filmed by a camera that moves closer to
// whatever matters. Each scene is a function of time, drawn a frame at a time.
(() => {
  const W = 1920, FPS = 60;
  const TOTAL = 1284, SHARE = 0.62; // chats, and how far along the timeline we drag
  const KEEP = [1, 2, 4]; // rows we mark Keep
  let LOOK, ICON, POINTER, BAR; // from make.js

  const clamp = (x) => Math.min(1, Math.max(0, x));
  const mix = (a, b, p) => a + (b - a) * p;
  const out = (p) => 1 - (1 - p) ** 3;
  const inOut = (p) => (p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2);
  /** How far through [from, from + length] we are at t, eased. */
  const at = (t, from, length, ease = out) => ease(clamp((t - from) / length));

  const make = (className, style = "", html = "", parent = document.body) => {
    const el = document.createElement("div");
    el.className = className;
    el.style.cssText = style;
    el.innerHTML = html;
    parent.append(el);
    return el;
  };
  const events = []; // what the soundtrack should follow
  const screens = [];
  let time = 0;
  const sound = (kind, value) => events.push({ t: time, kind, value });

  /** Words that fade in and out, rising a little. */
  function words(text, from, to, { top = 84, size = 58, color = LOOK.text, weight = 500 } = {}) {
    const el = make("words", `top:${top}px;font-size:${size}px;color:${color};font-weight:${weight}`, text);
    return (t) => {
      const p = at(t, from, 0.55), q = at(t, to, 0.35);
      el.style.opacity = p * (1 - q);
      el.style.transform = `translateY(${16 * (1 - p) - 10 * q}px)`;
    };
  }

  // --- The real screen -----------------------------------------------------
  class Screen {
    constructor(parent, { site = "chatgpt", count = TOTAL, width, height, latency = 1 }) {
      this.frame = document.createElement("iframe");
      Object.assign(this.frame, { width, height, src: `/dev/harness.html?site=${site}&n=${count}&latency=${latency}&lang=en&dark=1` });
      // Looking inside before it loads would make a blank page our clock never reaches.
      this.loaded = new Promise((r) => (this.frame.onload = r));
      parent.append(this.frame);
      this.running = new Map();
      screens.push(this);
    }
    get win() { return this.frame.contentWindow; }
    get clock() { return this.win.clock; }
    get root() { return this.win.document.getElementById("tidy-cleaner")?.shadowRoot; }
    get trigger() { return this.win.document.getElementById("tidy-gpt-trigger"); }
    $(selector) { return this.root?.querySelector(selector); }
    button(text) { return [...(this.root?.querySelectorAll("button") || [])].find((b) => b.textContent.startsWith(text)); }
    row(i) { return this.root.querySelectorAll(".row")[i]; }

    async until(test, step = 20) {
      for (const started = performance.now(); performance.now() - started < 20000; ) {
        try { if (test()) return; } catch {}
        await this.clock?.tick(step);
        await new Promise((r) => setTimeout(r));
      }
      throw new Error(`Timed out: ${test}`);
    }
    async ready() { await this.loaded; await this.until(() => this.trigger); }
    async open() {
      await this.ready();
      this.trigger.click();
      await this.until(() => this.$(".row"));
      this.rest();
    }
    rest() { this.root?.activeElement?.blur(); this.animate(Infinity); }
    drag(share, release = true) {
      const slider = this.$(".plot .end");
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
  }

  /** The browser window, and the camera over it. */
  class Film {
    constructor(options) {
      this.view = make("view");
      this.world = make("world", "", "", this.view);
      this.window = make("window", `left:0;top:-42px;width:${options.width}px;border-radius:12px;box-shadow:${LOOK.edge}`, BAR, this.world);
      this.screen = new Screen(this.window, options);
    }
    /** Puts the page's point (x, y) at the middle of the picture, below the words. */
    look({ x, y, scale }) {
      this.at = { x, y, scale };
      this.world.style.transform = `translate(${W / 2 - x * scale}px, ${620 - y * scale}px) scale(${scale})`;
    }
    point(el, px = 0.5, py = 0.5) {
      if (!el?.isConnected) return null;
      const box = el.getBoundingClientRect(), { x, y, scale } = this.at;
      return { x: W / 2 + (box.x + box.width * px - x) * scale, y: 620 + (box.y + box.height * py - y) * scale };
    }
    /** Follows a list of moves: arrive by `when`, taking `length`. */
    follow(t, shots) {
      let now = shots[0];
      for (const shot of shots.slice(1)) {
        const p = at(t, shot.when - shot.length, shot.length, inOut);
        // Scale by ratio, so zooming looks even from start to end.
        now = { x: mix(now.x, shot.x, p), y: mix(now.y, shot.y, p), scale: now.scale * (shot.scale / now.scale) ** p };
      }
      this.look(now);
    }
  }

  class Cursor {
    constructor(x, y, start) {
      this.pos = { x, y };
      this.start = start;
      this.moves = [];
      this.ring = make("ring");
      this.el = make("cursor", "", POINTER);
    }
    /** Arrives at time `when`, then does `act`. `during` runs on the way. */
    to(when, length, target, act, during) { this.moves.push({ when, length, target, act, during }); return this; }
    async draw(t, end = Infinity) {
      let since = Infinity;
      for (const move of this.moves) {
        const p = clamp((t - move.when + move.length) / move.length);
        if (p <= 0) break;
        if (move.act) since = t >= move.when ? t - move.when : since;
        if (move.done) continue;
        move.from ||= { ...this.pos };
        move.goal = move.target(p) || move.goal;
        const e = inOut(p);
        this.pos = move.during ? { ...move.goal } : { x: mix(move.from.x, move.goal.x, e), y: mix(move.from.y, move.goal.y, e) };
        move.during?.(p);
        if (p >= 1) { move.done = true; if (move.act) sound("click"); await move.act?.(); }
      }
      const seen = at(t, this.start, 0.3) * (1 - at(t, end, 0.3));
      const press = since < 0.2 ? Math.sin((since / 0.2) * Math.PI) : 0;
      this.el.style.opacity = seen;
      this.el.style.transform = `translate(${this.pos.x - 6}px, ${this.pos.y - 4}px) scale(${1 - press * 0.1})`;
      const p = clamp(since / 0.4);
      this.ring.style.cssText = `left:${this.pos.x}px;top:${this.pos.y}px;opacity:${p < 1 ? seen * (1 - p) : 0};transform:scale(${mix(0.35, 1, out(p))})`;
    }
  }

  // --- Scenes ----------------------------------------------------------------
  const PAGE = { width: 1120, height: 640 };
  const scenes = {
    // One take, from the site's sidebar to a tidy history.
    demo: { length: 27.5, async build() {
      const film = new Film({ ...PAGE, latency: 60 }), { screen } = film;
      await screen.ready();
      const shots = [
        { x: 560, y: 262, scale: 1.3 },
        { when: 2.7, length: 5, x: 560, y: 247, scale: 1.36 }, // already moving as it starts
        { when: 3.5, length: 1.2, x: 330, y: 180, scale: 2 },
        { when: 5.2, length: 1.2, x: 560, y: 284, scale: 1.5 },
        { when: 7.9, length: 1.2, x: 560, y: 196, scale: 2.2 },
        { when: 13.1, length: 1.2, x: 560, y: 440, scale: 2.2 },
        { when: 17.4, length: 1.1, x: 560, y: 337, scale: 1.62 },
        { when: 20.1, length: 1.1, x: 560, y: 322, scale: 2.2 },
      ];
      const lines = [
        words("Clear out years of chats at once", -1, 2.5, { top: 82, size: 84 }),
        words("Open it from the sidebar", 2.9, 4.2),
        words("Your full history in one list", 4.7, 6.8),
        words("Drag to a month to see only what’s older", 7.2, 11.9),
        words("Keep the ones you need", 12.4, 16.4),
        words("Save a backup to your computer first", 16.9, 22),
        words("Then delete the rest together", 22.5, 27),
      ];
      const slider = () => screen.$(".plot .end");
      const thumb = (share) => { const el = slider(), w = el.offsetWidth; return film.point(el, (9 + share * (w - 18)) / w, 0.86); };
      const share = (p) => mix(1, SHARE, inOut(p));
      const { calls, db } = screen.win.mock;
      screen.win.Tidy ||= {};
      let mode = "", total = 0, started = 0;
      const press = (find, then) => () => { const el = find(); el.click(); then?.(); };
      const main = () => screen.$(".actions .btn");
      const cursor = new Cursor(1240, 900, 2.5)
        .to(3.9, 1.1, () => film.point(screen.trigger, 0.42, 0.55), press(() => screen.trigger))
        .to(5.4, 1.2, () => ({ x: 1380, y: 760 }))
        .to(8.2, 1.1, () => thumb(1), () => {})
        .to(10.4, 2.1, (p) => thumb(share(p)), null, (p) => { if (screen.drag(share(p), p >= 1)) sound("tick", share(p)); })
        .to(11.3, 0.7, () => film.point(screen.$(".all input")), press(() => screen.$(".all input")));
      KEEP.forEach((i, n) => cursor.to(13.8 + n * 0.6, n ? 0.45 : 0.8, () => film.point(screen.row(i).querySelector(".hold")), press(() => screen.row(i).querySelector(".hold"))));
      cursor
        .to(16.3, 0.8, () => film.point(screen.button("Delete")), press(() => screen.button("Delete"), () => { screen.win.Tidy.download = () => {}; }))
        .to(18.2, 0.8, () => film.point(screen.$(".offer input")), press(() => screen.$(".offer input")))
        .to(19, 0.6, () => film.point(main()), press(main, () => { mode = "backup"; total = Number(main()?.textContent.replace(/\D/g, "")) || 0; started = calls.length; }))
        .to(20.2, 0.9, () => ({ x: 1330, y: 850 }))
        .to(22.4, 0.8, () => film.point(main()), press(main, () => { mode = "delete"; }))
        .to(23.4, 0.8, () => ({ x: 1330, y: 850 }));
      const fast = make("fast", `color:${LOOK.quiet}`, "Sped up");
      const picked = 748;
      return async (t) => {
        const backingUp = mode === "backup" && !screen.button("Delete"), deleting = mode === "delete" && !screen.button("Refresh");
        await screen.step(backingUp || deleting);
        if (backingUp) {
          const p = at(t, 19.3, 1.5, inOut);
          while (!screen.button("Delete") && (calls.length - started < picked * p || p >= 1) && (await screen.clock.next()));
        }
        if (deleting) {
          const p = at(t, 22.7, 2, inOut);
          while (TOTAL - db.chats.length < Math.floor(picked * p) && (await screen.clock.next()));
          if (p >= 1) await screen.until(() => screen.button("Refresh"), 200);
          if (screen.button("Refresh")) { sound("done"); screen.root.activeElement?.blur(); }
        }
        film.follow(t, shots);
        film.view.classList.toggle("under", t > 2.4);
        film.view.style.setProperty("--under", at(t, 2.4, 0.7));
        film.view.style.opacity = 1 - at(t, 26.9, 0.5, inOut);
        fast.style.opacity = Math.max(at(t, 19.2, 0.3) * (1 - at(t, 20.9, 0.3)), at(t, 22.6, 0.3) * (1 - at(t, 24.8, 0.3)));
        lines.forEach((line) => line(t));
        await cursor.draw(t, 24.6);
      };
    } },

    sites: { length: 3.5, async build() {
      const line = words("ChatGPT, Claude and Gemini", 0.1, 3.05);
      const view = make("view");
      const cards = [["gemini", 236, 1.62, 226], ["claude", 412, 1.8, 330], ["chatgpt", TOTAL, 2, 446]].map(([site, count, scale, top], i) => {
        const card = make("card", `left:${W / 2 - 320 * scale}px;top:${top}px;width:640px;height:600px;border-radius:14px;transform-origin:0 0;box-shadow:${LOOK.edge}`, "", view);
        const screen = new Screen(card, { site, count, width: 672, height: 632 });
        screen.frame.style.margin = "-16px";
        const shade = make("", "position:absolute;inset:0;background:#121418", "", card);
        return { card, screen, scale, shade, fade: [0.36, 0.18, 0][i], when: 0.15 + i * 0.13 };
      });
      await Promise.all(cards.map(({ screen }) => screen.open()));
      const front = cards[2].screen;
      let chosen = false;
      return async (t) => {
        for (const { card, screen, scale, shade, fade, when } of cards) {
          await screen.step();
          // Solid all the way, or the ones behind would show through.
          card.style.transform = `translateY(${mix(900, 0, at(t, when, 1.1, (p) => 1 - (1 - p) ** 5))}px) scale(${scale})`;
          shade.style.opacity = fade;
        }
        const p = at(t, 0.9, 1.1, inOut);
        if (p > 0 && !chosen && front.drag(mix(1, SHARE, p), p >= 1)) sound("tick", mix(1, SHARE, p));
        if (p >= 1 && !chosen) { chosen = true; front.$(".all input").click(); }
        view.style.opacity = 1 - at(t, 3.05, 0.4, inOut);
        line(t);
      };
    } },

    end: { length: 4, async build() {
      const icon = make("", `position:absolute;left:${W / 2 - 78}px;top:270px;width:156px`, ICON);
      const lines = [
        words("Bulk Delete &amp; Archive Chats", 0.25, 99, { top: 482, size: 84 }),
        words("Free in the Chrome Web Store", 0.45, 99, { top: 602, size: 44, color: LOOK.quiet, weight: 400 }),
        words("An independent project, not made or endorsed by OpenAI, Anthropic or Google", 0.8, 99, { top: 968, size: 25, color: LOOK.quiet, weight: 400 }),
      ];
      return async (t) => {
        const p = at(t, 0.1, 0.6);
        icon.style.opacity = p;
        icon.style.transform = `translateY(${16 * (1 - p)}px)`;
        if (t === 0) sound("end");
        lines.forEach((line) => line(t));
      };
    } },

    // Not in the video: the still that YouTube and the store show.
    thumbnail: { still: true, async build() {
      const film = new Film(PAGE), { screen } = film;
      words("Clear out years of chats at once", -1, 99, { top: 82, size: 92 })(0);
      await screen.open();
      screen.drag(SHARE);
      screen.$(".all input").click();
      await screen.clock.tick(300);
      screen.rest();
      film.look({ x: 560, y: 208, scale: 1.52 });
      return async () => {};
    } },
  };

  window.Stage = {
    lengths: Object.fromEntries(Object.entries(scenes).map(([name, scene]) => [name, scene.still ? 0 : scene.length])),
    async load(name, given) {
      ({ LOOK, ICON, POINTER, BAR } = given);
      document.body.style.background = LOOK.backdrop;
      const style = document.createElement("style");
      style.textContent = given.WINDOW_CSS;
      document.head.append(style);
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
