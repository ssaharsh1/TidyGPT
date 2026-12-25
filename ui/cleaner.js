// The cleanup screen: load the whole history, narrow it down, act on it, and
// say exactly what happened.
//
// It's a modal <dialog> in a shadow root. Modal matters: it makes the page
// behind inert, so typing in our search box can't land in the site's own
// message box.
(() => {
  const Tidy = globalThis.Tidy;
  const { t, tn, n, monthYear, shortMonth, monthRange, dayMonth, language, direction } = Tidy.text;

  const ROWS_PER_CHUNK = 200;
  const HANDLE = 18; // width of a timeline handle, as in ui/styles.js
  const SVG = "http://www.w3.org/2000/svg";
  const ICONS = {
    close: "M5 5l10 10M15 5L5 15",
    open: "M8 5H5v10h10v-3M11 4h5v5M16 4l-7 7",
  };

  /** Builds an element. Text always goes in as text: titles are untrusted. */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
      else if (key in el && typeof value !== "string") el[key] = value;
      else el.setAttribute(key, value === true ? "" : value);
    }
    el.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
    return el;
  }
  function icon(name) {
    const svg = document.createElementNS(SVG, "svg");
    for (const [k, v] of Object.entries({
      viewBox: "0 0 20 20", width: 18, height: 18, fill: "none", stroke: "currentColor",
      "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    })) svg.setAttribute(k, v);
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  // --- What we remember between visits ------------------------------------
  const store = {
    async load(site) {
      const { tidyKept = {}, tidyPrefs = {}, tidyNotice } = await chrome.storage.local.get(["tidyKept", "tidyPrefs", "tidyNotice"]);
      return { kept: new Set(tidyKept[site] || []), prefs: { keepSpecial: true, backupFirst: false, ...tidyPrefs }, notice: tidyNotice };
    },
    // Read, change, write, so two open tabs don't erase each other's picks.
    async setKept(site, id, on) {
      const { tidyKept = {} } = await chrome.storage.local.get("tidyKept");
      const ids = new Set(tidyKept[site] || []);
      if (on) ids.add(id);
      else ids.delete(id);
      await chrome.storage.local.set({ tidyKept: { ...tidyKept, [site]: [...ids] } });
    },
    savePrefs: (prefs) => Tidy.isConnected() && chrome.storage.local.set({ tidyPrefs: prefs }),
    noticeSeen: () => chrome.storage.local.set({ tidyNotice: "seen" }),
    /** True once ever: people are asked for a review one time and then left alone. */
    async claimReview() {
      if (!Tidy.isConnected()) return false; // we couldn't remember having asked
      const { tidyReview } = await chrome.storage.local.get("tidyReview");
      if (tidyReview) return false;
      await chrome.storage.local.set({ tidyReview: "asked" });
      return true;
    },
  };

  const DONE_KEY = { delete: "doneDelete", archive: "doneArchive", unarchive: "doneUnarchive" };
  const CONFIRM_KEY = { delete: "confirmDelete", archive: "confirmArchive", unarchive: "confirmUnarchive" };
  const WARN_KEY = { delete: "warnDelete", archive: "warnArchive", unarchive: "warnUnarchive" };
  const DOING_KEY = { delete: "deleting", archive: "archiving", unarchive: "unarchiving" };

  const PRIVACY_URL = "https://github.com/ssaharsh1/TidyGPT/blob/main/PRIVACY.md";
  const REVIEW_URL = "https://chromewebstore.google.com/detail/lilgfojfdidielkepebfpebdafogiema/reviews";

  let open = null; // the one screen that can exist at a time

  class Cleaner {
    constructor(provider, { onUseSidebar } = {}) {
      this.provider = provider;
      this.onUseSidebar = onUseSidebar;
      this.view = provider.views[0].id;
      this.items = [];
      this.selected = new Set();
      this.query = "";
      // The dates being shown, as the first moment of a month: from `after`, up
      // to but not including `before`. Null means no limit on that side.
      this.after = null;
      this.before = null;
      this.onlySelected = false;
      this.busy = false;
      this.stopping = false;
      this.loading = null;

      this.host = document.createElement("div");
      this.host.id = "tidy-cleaner";
      const root = this.host.attachShadow({ mode: "open" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(Tidy.styles);
      root.adoptedStyleSheets = [sheet];

      this.dialog = h("dialog", { "aria-labelledby": "tidy-title", lang: language, dir: direction });
      // The site's text colour says which theme is on, whatever it calls it.
      if (isLight(getComputedStyle(document.body).color)) this.dialog.classList.add("dark");
      root.append(this.dialog);

      this.dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        if (!this.busy) this.close();
      });
      // Keep our keystrokes away from the site's shortcuts.
      for (const type of ["keydown", "keyup", "keypress"]) this.host.addEventListener(type, (e) => e.stopPropagation());

      this.warnOnLeave = (event) => {
        if (this.busy) event.preventDefault();
      };
      window.addEventListener("beforeunload", this.warnOnLeave);
    }

    async start() {
      document.documentElement.append(this.host);
      this.dialog.showModal();
      if (!Tidy.isConnected()) return this.showDisconnected();
      const { kept, prefs, notice } = await store.load(this.provider.id);
      this.kept = kept;
      this.prefs = prefs;
      if (notice === "seen") this.load();
      else this.showNotice(notice === "changed");
    }

    /** Chrome updated TidyGPT or turned it off, and only a refresh brings it back. */
    showDisconnected() {
      this.stage([
        h("h2", { tabindex: "-1", "data-focus": true }, t("staleTitle")),
        h("p", {}, t("staleHelp")),
        h(
          "div",
          { class: "actions" },
          h("button", { type: "button", class: "btn solid", onclick: () => location.reload() }, t("refresh", this.provider.name)),
          h("button", { type: "button", class: "btn", onclick: () => this.close() }, t("cancel"))
        ),
      ]);
    }

    /** Says what we do with their data. Nothing is read until they continue. */
    showNotice(changed) {
      this.stage(
        [
          h("h2", { tabindex: "-1", "data-focus": true }, t("noticeTitle")),
          changed ? h("p", {}, t("noticeChanged")) : null,
          h(
            "ul",
            { class: "facts" },
            [t("noticeReads"), t("noticeSignIn"), t("noticeMessages"), t("noticeStored", t("keep"))].map((fact) => h("li", {}, fact))
          ),
          h(
            "div",
            { class: "actions" },
            h(
              "button",
              {
                type: "button",
                class: "btn solid",
                onclick: () => {
                  if (!Tidy.isConnected()) return this.showDisconnected();
                  store.noticeSeen();
                  this.load();
                },
              },
              t("noticeContinue")
            ),
            h("button", { type: "button", class: "btn", onclick: () => this.close() }, t("cancel")),
            h("a", { class: "link", href: PRIVACY_URL, target: "_blank", rel: "noopener" }, t("privacyPolicy"))
          ),
        ]
      );
    }

    close() {
      this.loading?.abort();
      clearInterval(this.waitTimer);
      this.provider.gate.onWait = null;
      window.removeEventListener("beforeunload", this.warnOnLeave);
      this.dialog.close();
      this.host.remove();
      open = null;
    }

    // --- Frame --------------------------------------------------------------
    header({ tabs = false } = {}) {
      const { views, name } = this.provider;
      return h(
        "header",
        {},
        h("h1", { id: "tidy-title", tabindex: "-1" }, t("title", name)),
        tabs && views.length > 1
          ? h(
              "div",
              { class: "tabs" },
              views.map(({ id }) =>
                h(
                  "button",
                  { type: "button", "aria-pressed": String(id === this.view), onclick: () => this.switchView(id) },
                  t(id === "archived" ? "viewArchived" : "viewActive")
                )
              )
            )
          : null,
        this.busy
          ? null
          : h("button", { type: "button", class: "close", "aria-label": t("close"), onclick: () => this.close() }, icon("close"))
      );
    }

    show(...content) {
      this.dialog.replaceChildren(...content.filter(Boolean));
      // Move focus with the view, so keyboard and screen reader users land on
      // what changed instead of on a button that no longer exists.
      (this.dialog.querySelector("[data-focus]") || this.dialog.querySelector("h1"))?.focus({ preventScroll: true });
    }

    stage(children, { top = false, header = {} } = {}) {
      this.show(this.header(header), h("section", { class: `stage${top ? " top" : ""}` }, children));
    }

    // --- Loading --------------------------------------------------------------
    switchView(view) {
      if (view === this.view) return;
      this.view = view;
      this.selected.clear();
      this.load();
    }

    async load() {
      this.loading?.abort();
      const controller = (this.loading = new AbortController());
      this.onlySelected = false;
      this.after = this.before = null;

      const count = h("p", { role: "status" }, tn("loadingCount", 0));
      this.stage(
        [h("h2", { tabindex: "-1", "data-focus": true }, t("loading")), h("div", { class: "track busy" }, h("i")), count],
        { header: { tabs: true } }
      );
      this.explainWaits(count);

      try {
        const items = await Tidy.listAll(this.provider, this.view, {
          signal: controller.signal,
          onProgress: (loaded) => {
            count.textContent = tn("loadingCount", loaded);
          },
        });
        if (controller !== this.loading) return;
        this.items = items;
        this.showList();
      } catch (error) {
        if (controller !== this.loading || error.kind === "aborted") return;
        console.error("TidyGPT: could not load chats:", error);
        this.showLoadError(error.kind || "shape");
      }
    }

    showLoadError(kind) {
      this.provider.reset();
      const canUseSidebar = this.onUseSidebar && kind !== "auth" && kind !== "network";
      this.stage(
        [
          h("h2", { tabindex: "-1", "data-focus": true }, t("loadFailed")),
          h("p", {}, this.why(kind)),
          h(
            "div",
            { class: "actions" },
            h("button", { type: "button", class: "btn solid", onclick: () => this.load() }, t("tryAgain")),
            canUseSidebar &&
              h(
                "button",
                {
                  type: "button",
                  class: "btn",
                  onclick: () => {
                    this.close();
                    this.onUseSidebar();
                  },
                },
                t("useSidebar")
              )
          ),
        ],
        { header: { tabs: true } }
      );
    }

    why(kind) {
      const key = ["auth", "blocked", "rate", "network", "server"].includes(kind) ? kind : "shape";
      return t(`why_${key}`, this.provider.name);
    }

    /** Turns a rate-limit pause into a countdown in `line`. */
    explainWaits(line) {
      clearInterval(this.waitTimer);
      const { gate, name } = this.provider;
      gate.onWait = () => {
        clearInterval(this.waitTimer);
        const before = line.textContent;
        const tick = () => {
          const left = Math.ceil((gate.until - Date.now()) / 1000);
          if (left > 0 && line.isConnected) {
            line.textContent = t("waiting", name, n(left));
            return;
          }
          clearInterval(this.waitTimer);
          line.textContent = before;
        };
        tick();
        this.waitTimer = setInterval(tick, 1000);
      };
    }

    // --- Rules ------------------------------------------------------------------
    keepReason(item) {
      return Tidy.keepReason(item, { kept: this.kept, keepSpecial: this.prefs.keepSpecial });
    }
    /** Selected chats that are still allowed to be touched. Asked every time. */
    chosen() {
      return this.items.filter((item) => this.selected.has(item.id) && !this.keepReason(item));
    }
    dropProtected() {
      for (const item of this.items) if (this.keepReason(item)) this.selected.delete(item.id);
    }
    /** The same dates as places on the timeline: `from` is in, `to` is out. */
    get range() {
      const place = (date) => this.months.findIndex((month) => month.start === date);
      return {
        from: this.after === null ? 0 : place(this.after),
        to: this.before === null ? this.months.length : place(this.before),
      };
    }
    inRange() {
      return Tidy.filterItems(this.items, { after: this.after, before: this.before });
    }
    visible() {
      if (this.onlySelected) return this.items.filter((item) => this.selected.has(item.id));
      return Tidy.filterItems(this.items, { query: this.query, after: this.after, before: this.before });
    }

    // --- List ---------------------------------------------------------------------
    showList() {
      this.months = Tidy.timeline(this.items);
      // Cleaning up can shorten the timeline, or empty the part being shown.
      if (this.months.length < 2 || !this.inRange().length) this.after = this.before = null;
      if (this.after !== null && this.after <= this.months[0].start) this.after = null;
      if (this.before !== null && this.before >= this.months.at(-1).end) this.before = null;

      if (!this.items.length) {
        this.stage(
          [
            h(
              "p",
              { class: "note", tabindex: "-1", "data-focus": true },
              this.view === "archived" ? t("emptyArchived") : t("emptyActive", this.provider.name)
            ),
          ],
          { header: { tabs: true } }
        );
        return;
      }

      const search = h("input", {
        class: "search",
        type: "search",
        placeholder: t("search"),
        "aria-label": t("search"),
        oninput: (event) => {
          this.query = event.target.value;
          this.onlySelected = false;
          this.renderList();
        },
      });
      search.value = this.query;

      const keepSpecial = h("input", {
        type: "checkbox",
        checked: this.prefs.keepSpecial,
        onchange: (event) => {
          this.prefs.keepSpecial = event.target.checked;
          store.savePrefs(this.prefs);
          this.dropProtected();
          this.renderList();
        },
      });

      this.allBox = h("input", { type: "checkbox", onchange: () => this.toggleAll() });
      this.allLabel = h("span");
      this.list = h("div", { class: "list" });
      this.footer = h("footer");

      this.show(
        this.header({ tabs: true }),
        this.months.length > 1 ? this.timeline() : null,
        h(
          "div",
          { class: "filters" },
          search,
          this.items.some((item) => item.starred || item.project)
            ? h("label", { class: "check" }, keepSpecial, t("keepSpecial"))
            : null
        ),
        h("div", { class: "all" }, h("label", { class: "check" }, this.allBox, this.allLabel)),
        this.list,
        this.footer
      );
      this.renderList();
    }

    timeline() {
      const total = this.months.length;
      this.cutoffText = h("strong", { "aria-hidden": "true" });
      this.shownText = h("span");
      const peak = Math.max(...this.months.map((month) => month.count));
      this.bars = this.months.map(({ count }) => {
        const bar = h("div", { class: "bar" }, h("i", { class: "going" }), h("i", { class: "staying" }));
        // Square root, so one huge month doesn't flatten all the others.
        bar.style.height = count ? `${Math.max(5, Math.sqrt(count / peak) * 100)}%` : "0";
        return bar;
      });
      const handle = (isStart, label) =>
        h("input", {
          type: "range",
          class: isStart ? "start" : "end",
          min: "0",
          max: String(total),
          step: "1",
          "aria-label": label,
          oninput: (event) => this.moveHandle(isStart, Number(event.target.value)),
          onchange: () => this.dropOutside(),
        });
      this.startHandle = handle(true, t("cutoffStart"));
      this.endHandle = handle(false, t("cutoffEnd"));

      const plot = h(
        "div",
        { class: "plot" },
        h("div", { class: "bars", "aria-hidden": "true" }, this.bars),
        this.startHandle,
        this.endHandle
      );
      this.dragHandles(plot);
      return h("section", { class: "timeline" }, plot, h("div", { class: "scale" }, this.cutoffText, this.shownText));
    }

    /** Moves one end of the range. The two always stay a month apart. */
    moveHandle(isStart, place) {
      const total = this.months.length;
      const now = this.range;
      const from = isStart ? Math.min(Math.max(place, 0), now.to - 1) : now.from;
      const to = isStart ? now.to : Math.max(Math.min(place, total), now.from + 1);
      this.startHandle.value = from;
      this.endHandle.value = to;
      if (from === now.from && to === now.to) return;
      this.after = from === 0 ? null : this.months[from].start;
      this.before = to === total ? null : this.months[to].start;
      this.onlySelected = false;
      this.renderList();
    }

    /**
     * "Last used before June" is a promise about what can be deleted, so once
     * a handle is let go, so is anything outside the range. (Searching is
     * different: it's how people gather a selection from several searches.)
     */
    dropOutside() {
      if (this.after === null && this.before === null) return;
      const inside = new Set(this.inRange().map((item) => item.id));
      for (const id of this.selected) if (!inside.has(id)) this.selected.delete(id);
      this.sync();
    }

    /**
     * Mouse and touch. The two inputs lie on top of each other, so left to the
     * browser only the upper one could ever be dragged. They still do the
     * keyboard and screen reader side themselves.
     */
    dragHandles(plot) {
      let drag = null;
      const x = (event) => {
        const box = plot.getBoundingClientRect();
        return direction === "rtl" ? box.right - event.clientX : event.clientX - box.left;
      };
      const month = () => (plot.clientWidth - HANDLE) / this.months.length;
      const middle = (place) => HANDLE / 2 + place * month();
      const follow = (event) => this.moveHandle(drag.isStart, Math.round((x(event) - drag.grip - HANDLE / 2) / month()));

      plot.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault(); // or the press would take the focus away again
        const { from, to } = this.range;
        const [toStart, toEnd] = [from, to].map((place) => x(event) - middle(place));
        // Clearing out everything old is the usual job, so until the start
        // handle has been moved, a press elsewhere is always about the end.
        const isStart = Math.abs(toStart) < Math.abs(toEnd) && (from > 0 || Math.abs(toStart) <= HANDLE);
        const off = isStart ? toStart : toEnd;
        // Held by its edge, a handle shouldn't jump to the pointer.
        drag = { isStart, grip: Math.abs(off) <= HANDLE / 2 ? off : 0 };
        (isStart ? this.startHandle : this.endHandle).focus({ preventScroll: true });
        plot.classList.add("pressed");
        plot.setPointerCapture(event.pointerId);
        follow(event);
      });
      plot.addEventListener("pointermove", (event) => drag && follow(event));
      // The focus ring is for people using the keyboard.
      for (const type of ["keydown", "focusout"]) plot.addEventListener(type, () => plot.classList.remove("pressed"));
      // Comes after letting go, and also if the browser cuts the drag short.
      plot.addEventListener("lostpointercapture", () => {
        drag = null;
        this.dropOutside();
      });
    }

    /** Rebuilds the rows. Needed when what's showing changes. */
    renderList() {
      this.shown = this.visible();
      this.rows = new Map();
      this.monthBoxes = [];
      this.anchor = null;
      this.moreObserver?.disconnect();

      const queue = Tidy.groupByMonth(this.shown).flatMap((group) => [group, ...group.items]);
      this.list.replaceChildren();
      this.list.scrollTop = 0;

      if (!queue.length) {
        this.list.append(h("p", { class: "note" }, t("noMatches")));
      } else {
        // Thousands of rows at once would stall typing in the search box, so
        // add them as the user scrolls. Selection lives in `this.selected`,
        // so rows that aren't drawn yet still count.
        const sentinel = h("div", { style: "height:1px" });
        const more = () => {
          sentinel.before(
            ...queue.splice(0, ROWS_PER_CHUNK).map((entry) => (entry.items ? this.monthRow(entry) : this.chatRow(entry)))
          );
          if (!queue.length) {
            this.moreObserver.disconnect();
            sentinel.remove();
          }
          this.sync();
        };
        this.list.append(sentinel);
        this.moreObserver = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), {
          root: this.list,
          rootMargin: "600px",
        });
        more();
        if (queue.length) this.moreObserver.observe(sentinel);
      }
      this.sync();
    }

    monthRow(group) {
      const label = group.start === null ? t("undated") : monthYear(group.start);
      const box = h("input", {
        type: "checkbox",
        "aria-label": t("selectMonth", label),
        onchange: () => this.setMany(group.items, !this.allSelected(group.items)),
      });
      this.monthBoxes.push({ box, items: group.items });
      return h("div", { class: "month" }, h("label", { class: "check" }, box, label), h("span", {}, n(group.items.length)));
    }

    chatRow(item) {
      const title = item.title || t("untitled");
      const box = h("input", {
        type: "checkbox",
        // `click` rather than `change`, because only it knows about Shift.
        onclick: (event) => this.pick(item, event.target.checked, event.shiftKey),
      });
      const special = this.prefs.keepSpecial && (item.starred ? "starred" : item.project ? "project" : null);
      const hold = special
        ? h("span", { class: "tag" }, t(special))
        : h("button", { type: "button", class: "hold", onclick: () => this.toggleKept(item) });
      const row = h(
        "div",
        { class: "row" },
        h("label", { class: "check" }, box, h("span", { class: "name", title, dir: "auto" }, title)),
        item.updatedAt === null ? null : h("time", {}, dayMonth(item.updatedAt)),
        h(
          "a",
          { href: this.provider.urlFor(item.id), target: "_blank", rel: "noopener", "aria-label": t("open", title) },
          icon("open")
        ),
        hold
      );
      this.rows.set(item.id, { item, row, box, hold: special ? null : hold });
      return row;
    }

    /** Brings every control in line with the selection, without rebuilding. */
    sync() {
      for (const { item, row, box, hold } of this.rows.values()) {
        const safe = !!this.keepReason(item);
        const kept = this.kept.has(item.id);
        row.classList.toggle("safe", safe);
        box.disabled = safe;
        box.checked = !safe && this.selected.has(item.id);
        if (hold) {
          hold.textContent = t(kept ? "kept" : "keep");
          hold.title = t(kept ? "unkeepHint" : "keepHint");
          hold.setAttribute("aria-pressed", String(kept));
        }
      }
      for (const { box, items } of this.monthBoxes) this.syncGroupBox(box, items);

      const free = this.free(this.shown);
      this.syncGroupBox(this.allBox, this.shown);
      this.allLabel.textContent = free.length && this.allSelected(this.shown) ? t("clearSelection") : tn("selectAll", free.length);

      this.syncTimeline();
      this.syncFooter();
    }

    free(items) {
      return items.filter((item) => !this.keepReason(item));
    }
    allSelected(items) {
      const free = this.free(items);
      return free.length > 0 && free.every((item) => this.selected.has(item.id));
    }
    syncGroupBox(box, items) {
      const free = this.free(items);
      const picked = free.filter((item) => this.selected.has(item.id)).length;
      box.disabled = !free.length;
      box.checked = free.length > 0 && picked === free.length;
      box.indeterminate = picked > 0 && picked < free.length;
    }

    syncTimeline() {
      if (this.months.length < 2) return;
      const { from, to } = this.range;
      const tally = new Map(this.months.map((month) => [month.start, { going: 0, staying: 0 }]));
      for (const item of this.items) {
        if (item.updatedAt === null) continue;
        const date = new Date(item.updatedAt);
        const entry = tally.get(new Date(date.getFullYear(), date.getMonth(), 1).getTime());
        if (this.keepReason(item)) entry.staying++;
        else if (this.selected.has(item.id)) entry.going++;
      }
      this.months.forEach((month, index) => {
        const bar = this.bars[index];
        const [going, staying] = bar.children;
        const entry = tally.get(month.start);
        going.style.height = month.count ? `${(entry.going / month.count) * 100}%` : "0";
        staying.style.height = month.count ? `${(entry.staying / month.count) * 100}%` : "0";
        bar.classList.toggle("out", index < from || index >= to);
      });
      let label = t("cutoffAll");
      if (this.after !== null) label = t("cutoffRange", monthRange(this.after, this.months[to - 1].start));
      else if (this.before !== null) label = t("cutoffBefore", shortMonth(this.before));
      this.cutoffText.textContent = label;
      for (const [handle, place] of [[this.startHandle, from], [this.endHandle, to]]) {
        handle.value = place;
        handle.setAttribute("aria-valuetext", label);
      }
      this.shownText.textContent = tn("shown", this.shown.length);
    }

    syncFooter() {
      const chosen = this.chosen();
      const shown = new Set(this.shown.map((item) => item.id));
      const hidden = chosen.filter((item) => !shown.has(item.id)).length;
      const actions = this.provider.views.find((view) => view.id === this.view).actions;

      this.footer.replaceChildren(
        h(
          "div",
          { class: "count", role: "status" },
          chosen.length ? h("b", {}, tn("selected", chosen.length)) : t("selectedNone"),
          // Acting on chats that a filter is hiding would be a nasty surprise.
          hidden ? h("span", {}, t("hiddenByFilter", n(hidden))) : null,
          hidden || this.onlySelected
            ? h(
                "button",
                {
                  type: "button",
                  class: "link",
                  onclick: () => {
                    this.onlySelected = !this.onlySelected;
                    this.renderList();
                  },
                },
                t(this.onlySelected ? "showAll" : "showSelected")
              )
            : null
        ),
        ...actions.map((action) =>
          h(
            "button",
            {
              type: "button",
              class: `btn ${action === "delete" ? "cut" : actions.length > 1 ? "" : "solid"}`,
              disabled: !chosen.length,
              onclick: () => this.confirm(action, this.chosen()),
            },
            chosen.length ? t(`${action}N`, n(chosen.length)) : t(action)
          )
        )
      );
    }

    // --- Picking -------------------------------------------------------------------
    setMany(items, on) {
      for (const item of this.free(items)) {
        if (on) this.selected.add(item.id);
        else this.selected.delete(item.id);
      }
      this.sync();
    }
    toggleAll() {
      this.setMany(this.shown, !this.allSelected(this.shown));
    }
    pick(item, on, range) {
      const from = range && this.anchor ? this.shown.indexOf(this.anchor) : -1;
      const to = this.shown.indexOf(item);
      const items = from < 0 ? [item] : this.shown.slice(Math.min(from, to), Math.max(from, to) + 1);
      this.anchor = item;
      this.setMany(items, on);
    }
    toggleKept(item) {
      // We couldn't remember it, and a Keep that's forgotten is worse than none.
      if (!Tidy.isConnected()) return this.showDisconnected();
      const on = !this.kept.has(item.id);
      if (on) {
        this.kept.add(item.id);
        this.selected.delete(item.id);
      } else {
        this.kept.delete(item.id);
      }
      store.setKept(this.provider.id, item.id, on);
      this.sync();
    }

    // --- Confirm --------------------------------------------------------------------
    confirm(action, items) {
      if (!items.length) return;
      const destructive = action === "delete";
      const go = h("button", { type: "button", class: `btn ${destructive ? "cut" : "solid"}` });
      const backupBox = h("input", {
        type: "checkbox",
        checked: this.prefs.backupFirst,
        onchange: () => {
          this.prefs.backupFirst = backupBox.checked;
          store.savePrefs(this.prefs);
          label();
        },
      });
      const wantsBackup = () => destructive && backupBox.checked;
      const label = () => {
        go.textContent = wantsBackup() ? tn("backUp", items.length) : t(`${action}N`, n(items.length));
        go.className = `btn ${destructive && !wantsBackup() ? "cut" : "solid"}`;
      };
      label();
      go.addEventListener("click", () => (wantsBackup() ? this.backup(items) : this.run(action, items)));

      this.stage(
        [
          h("h2", { tabindex: "-1", "data-focus": true }, tn(CONFIRM_KEY[action], items.length)),
          h("p", { class: destructive ? "cut" : "" }, t(WARN_KEY[action], this.provider.name)),
          this.names(items),
          destructive
            ? h(
                "label",
                { class: "check offer" },
                backupBox,
                h("span", {}, t("backupFirst"), h("small", {}, t("backupHint")))
              )
            : null,
          h("div", { class: "actions" }, go, h("button", { type: "button", class: "btn", onclick: () => this.showList() }, t("back"))),
        ],
        { top: true }
      );
    }

    names(items) {
      return h(
        "ul",
        { class: "names", tabindex: "0" },
        items.map((item) =>
          h("li", {}, h("span", { dir: "auto" }, item.title || t("untitled")), h("span", {}, item.updatedAt === null ? "" : shortMonth(item.updatedAt)))
        )
      );
    }

    // --- Progress -------------------------------------------------------------------
    begin(titleKey, total, { cut = false } = {}) {
      this.busy = true;
      this.stopping = false;
      const heading = h("h2", { tabindex: "-1", "data-focus": true }, t(titleKey));
      const fill = h("i");
      const track = h("div", { class: `track${cut ? " cut" : ""}` }, fill);
      const line = h("p", { role: "status" }, t("progress", n(0), n(total)));
      const stop = h(
        "button",
        {
          type: "button",
          class: "btn",
          onclick: () => {
            this.stopping = true;
            stop.disabled = true;
            line.textContent = t("stopping");
          },
        },
        t("stop")
      );
      this.stage([heading, track, line, h("div", { class: "actions" }, stop)]);
      this.explainWaits(line);
      return {
        step: ({ settled, total: of }) => {
          fill.style.width = `${(settled / of) * 100}%`;
          if (!this.stopping) line.textContent = t("progress", n(settled), n(of));
        },
        note: (text) => {
          line.textContent = text;
        },
        spin: (on) => track.classList.toggle("busy", on),
      };
    }

    async backup(items) {
      const progress = this.begin("backingUp", items.length);
      let outcome;
      try {
        outcome = await Tidy.backup({
          provider: this.provider,
          items,
          shouldStop: () => this.stopping,
          onProgress: progress.step,
        });
      } finally {
        this.busy = false;
      }
      if (outcome.stopped) return this.confirm("delete", items);

      const { saved, missed, leftOut, blob, fatal } = outcome;
      const name = Tidy.backupName(this.provider.name, Date.now());
      if (blob) Tidy.download(blob, name);

      const back = h("button", { type: "button", class: "btn", onclick: () => this.showList() }, t("cancel"));
      if (!saved.length) {
        this.stage([
          h("h2", { tabindex: "-1", "data-focus": true }, t("backupNone")),
          h("p", {}, this.why(fatal || "shape")),
          h("div", { class: "actions" }, back),
        ]);
        return;
      }

      // Images and files exist only on the site, so chats that have them stay
      // unless the user says otherwise.
      const keepBox = h("input", { type: "checkbox", checked: true, onchange: () => label() });
      const leaving = () => (leftOut.length && keepBox.checked ? saved.filter((item) => !leftOut.includes(item)) : saved);
      const go = h("button", { type: "button", class: "btn cut", onclick: () => this.run("delete", leaving()) });
      const label = () => {
        const count = leaving().length;
        go.textContent = count ? t("deleteN", n(count)) : t("delete");
        go.disabled = !count;
      };
      label();

      this.stage([
        h("h2", { tabindex: "-1", "data-focus": true }, tn("backupDone", saved.length)),
        h("p", {}, t("backupCheck", name)),
        missed.length ? h("p", { class: "keep" }, tn("backupMissed", missed.length)) : null,
        leftOut.length
          ? h("label", { class: "check offer" }, keepBox, h("span", {}, tn("keepFiles", leftOut.length), h("small", {}, t("keepFilesHint"))))
          : null,
        h("p", { class: "cut" }, t("warnDelete")),
        h("div", { class: "actions" }, go, back),
      ]);
    }

    async run(action, items, view = this.view) {
      const { provider } = this;
      const progress = this.begin(DOING_KEY[action], items.length, { cut: action === "delete" });
      let outcome;
      try {
        outcome = await Tidy.run({
          provider,
          view,
          items,
          action,
          knownTotal: view === this.view ? this.items.length : undefined,
          shouldStop: () => this.stopping,
          onProgress: progress.step,
          onPhase: (phase) => {
            progress.spin(phase === "verify");
            if (phase === "verify") progress.note(t("verifying", provider.name));
            if (phase === "click") {
              // The site's menus need to be reachable, so stop being modal.
              this.dialog.close();
              this.dialog.classList.add("docked");
              this.dialog.show();
              progress.note(t("clicking", provider.name));
            }
          },
          clickFallback: view === "active" ? globalThis.TidyClickFallback : undefined,
        });
      } finally {
        this.busy = false;
        if (this.dialog.classList.contains("docked")) {
          this.dialog.close();
          this.dialog.classList.remove("docked");
          this.dialog.showModal();
        }
      }
      // Only a cleanup that did everything it was asked to. An undo isn't one.
      const wentWell = view === this.view && !outcome.fatal && outcome.counts.done === items.length;
      const askReview = wentWell && action !== "unarchive" && (await store.claimReview().catch(() => false));
      this.finish(action, items, outcome, view, askReview);
    }

    // --- Result ----------------------------------------------------------------------
    finish(action, items, { results, fatal, counts }, view, askReview) {
      const { provider } = this;
      if (fatal) provider.reset(); // pick up a fresh sign-in on the next try
      const done = items.filter((item) => results.get(item.id).status === "done");
      const failed = items.filter((item) => results.get(item.id).status === "failed");
      const left = items.filter((item) => ["failed", "skipped"].includes(results.get(item.id).status));

      if (view === this.view) {
        const gone = new Set(done.map((item) => item.id));
        this.items = this.items.filter((item) => !gone.has(item.id));
        for (const id of gone) this.selected.delete(id);
      }

      const reason = fatal || results.get(failed[0]?.id)?.reason;
      const undo = provider.undo[action];
      const openChatGone = action === "delete" && done.some((item) => provider.isOpen(item.id));

      this.stage([
        h("h2", { tabindex: "-1", "data-focus": true }, tn(DONE_KEY[action], counts.done)),
        failed.length ? h("p", { class: "cut" }, tn("leftFailed", failed.length)) : null,
        failed.length ? h("p", {}, this.why(reason)) : null,
        counts.skipped ? h("p", {}, tn("leftSkipped", counts.skipped)) : null,
        counts.unknown ? h("p", {}, tn("leftUnknown", counts.unknown)) : null,
        h(
          "div",
          { class: "actions" },
          h(
            "button",
            {
              type: "button",
              class: "btn solid",
              // The site's own sidebar still lists what we removed. If the chat
              // on screen is one of them, go home rather than to a dead page.
              onclick: () => (openChatGone ? location.assign(provider.home) : location.reload()),
            },
            t("refresh", provider.name)
          ),
          left.length && view === this.view
            ? h("button", { type: "button", class: "btn", onclick: () => this.run(action, left) }, t("retryLeft", n(left.length)))
            : null,
          undo && done.length && view === this.view
            ? h(
                "button",
                {
                  type: "button",
                  class: "btn",
                  onclick: () => {
                    const restored = done.map((item) => ({ ...item, archived: action === "archive" }));
                    this.run(undo, restored, action === "archive" ? "archived" : "active");
                  },
                },
                t("undo")
              )
            : null,
          h(
            "button",
            { type: "button", class: "btn", onclick: () => (view === this.view ? this.showList() : this.load()) },
            t("keepCleaning")
          )
        ),
        askReview ? this.reviewRequest() : null,
      ]);
    }

    reviewRequest() {
      const answered = () => {
        row.remove();
        this.dialog.querySelector("h2").focus({ preventScroll: true });
      };
      const row = h(
        "div",
        { class: "review" },
        h("p", {}, t("reviewAsk")),
        h("a", { class: "link", href: REVIEW_URL, target: "_blank", rel: "noopener", onclick: answered }, t("review")),
        h("button", { type: "button", class: "link", onclick: answered }, t("reviewNo"))
      );
      return row;
    }
  }

  function isLight(color) {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    context.fillStyle = color; // understands oklch() and friends
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return (r * 299 + g * 587 + b * 114) / 1000 > 140;
  }

  Tidy.cleaner = {
    open(options) {
      if (open) return;
      const provider = Tidy.providers[window.TidySiteAdapter.id];
      open = new Cleaner(provider, options);
      open.start();
    },
    get isOpen() {
      return !!open;
    },
  };
})();
