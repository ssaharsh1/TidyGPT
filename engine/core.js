// Site-independent engine: walk the full history, then run one action over a
// set of chats and report what actually happened to each one.
//
// A provider (engine/providers/*.js) supplies:
//   id, name, gate
//   views            [{ id, actions: [...] }]
//   listPage(view, cursor, signal) -> { items, next }   next === null ends it
//   act(item, action)              -> { confirmed }     confirmed: the site said so
//   batchable?(action), actMany?(items, action) -> { confirmed: Set, failed: Set }
//   batchSize?, concurrency?
//   readChat(item, signal)         -> { messages, raw }
//
// An item is { id, title, createdAt, updatedAt, starred, project, archived }.
//
// Every action (archive, unarchive, delete) makes a chat leave the view it was
// listed in. That is what lets the engine check its own work.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});
  const { TidyError, sleep } = Tidy;

  const MAX_PAGES = 2000; // a runaway guard, not a limit anyone should reach

  /** Loads every chat in a view, most recently used first. */
  async function listAll(provider, view, { signal, onProgress } = {}) {
    const seen = new Map();
    let cursor = null;

    for (let page = 0; page < MAX_PAGES; page++) {
      const { items, next } = await provider.listPage(view, cursor, signal);
      let fresh = 0;
      for (const item of items) {
        if (!item.id || seen.has(item.id)) continue;
        seen.set(item.id, item);
        fresh++;
      }
      onProgress?.(seen.size);
      if (!next) break;
      // A page that only repeats what we have means the site is ignoring our
      // cursor, and carrying on would loop. Providers that walk overlapping
      // collections say so with `overlap`.
      if (fresh === 0 && items.length > 0 && !next.overlap) break;
      cursor = next;
    }

    return [...seen.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  // Failures that will hit every remaining chat too, so the run should stop.
  const FATAL = new Set(["auth", "blocked", "rate"]);
  // The request may have gone through even though we never got a clean answer:
  // a dropped connection, a server error, or a 404 for a chat already gone.
  const UNCERTAIN = new Set(["network", "server", "missing"]);
  // Failures where the site's own menu might still work.
  const CLICKABLE = new Set(["blocked", "missing", "server", "shape", "not_applied"]);
  const TRIP_AFTER = 5; // consecutive failures before we stop to look

  const VERIFY_DELAYS = [400, 2000, 5000]; // lists can lag behind deletes

  /**
   * Runs `action` over `items`. Each result is one of:
   *   done     the site confirmed it, or the chat is verifiably gone from the view
   *   failed   it didn't happen; `reason` is a TidyError kind
   *   unknown  sent, but we couldn't check whether it took effect
   *   skipped  never attempted (stopped, or the run ended early)
   *
   * Stopping takes effect between requests. A request already in flight is
   * allowed to finish: abandoning it would leave us unable to say whether that
   * chat was deleted.
   *
   * @param {number} [knownTotal] how many chats the view held before the run,
   *   used to reject a fresh list too short to be believed
   */
  async function run({
    provider,
    view,
    items,
    action,
    knownTotal,
    shouldStop = () => false,
    onProgress,
    onPhase,
    clickFallback,
    verifyDelays = VERIFY_DELAYS,
  }) {
    const results = new Map(items.map((item) => [item.id, { status: "skipped" }]));
    const status = (item) => results.get(item.id).status;
    const needsCheck = new Set(); // ids whose outcome we can't vouch for yet
    let settled = 0;
    let streak = 0;
    let fatal = null;

    const report = (item) => {
      const result = results.get(item.id);
      onProgress?.({ settled, total: items.length, item, result });
    };

    const settle = (item, result) => {
      if (status(item) === "skipped") settled++;
      results.set(item.id, result);
      streak = result.status === "failed" ? streak + 1 : 0;
      report(item);
    };

    const fail = (item, error) => {
      const reason = error instanceof TidyError ? error.kind : "shape";
      if (reason === "aborted") return; // never sent: stays "skipped"
      if (FATAL.has(reason)) fatal = reason;
      if (UNCERTAIN.has(reason)) needsCheck.add(item.id);
      settle(item, { status: "failed", reason });
    };

    const halted = () => shouldStop() || !!fatal || streak >= TRIP_AFTER;

    const settleUnconfirmed = (item) => {
      needsCheck.add(item.id);
      settle(item, { status: "unknown" });
    };

    async function runBatches(list) {
      const size = provider.batchSize || 50;
      for (let i = 0; i < list.length; i += size) {
        if (halted()) return;
        const group = list.slice(i, i + size);
        try {
          const { confirmed, failed } = await provider.actMany(group, action);
          for (const item of group) {
            if (confirmed.has(item.id)) settle(item, { status: "done" });
            else if (failed.has(item.id)) settle(item, { status: "failed", reason: "not_applied" });
            else settleUnconfirmed(item);
          }
        } catch (error) {
          const kind = error instanceof TidyError ? error.kind : "shape";
          if (FATAL.has(kind)) fatal = kind;
          // Refused for a reason that isn't about these chats, so don't offer
          // it again. Everything still "skipped" is sent one at a time next.
          return;
        }
      }
    }

    async function runSingles(list) {
      const queue = list.slice();
      const worker = async () => {
        while (queue.length && !halted()) {
          const item = queue.shift();
          try {
            const { confirmed } = await provider.act(item, action);
            if (confirmed) settle(item, { status: "done" });
            else settleUnconfirmed(item);
          } catch (error) {
            fail(item, error);
          }
        }
      };
      await Promise.all(Array.from({ length: provider.concurrency || 1 }, worker));
    }

    /** Compares doubtful chats with a fresh list. Returns true if it could. */
    async function verify() {
      if (!needsCheck.size) return false;
      onPhase?.("verify");
      const untouched = () => items.filter((item) => status(item) === "skipped");
      let checked = false;

      for (const delay of verifyDelays) {
        await sleep(delay);
        let present;
        try {
          present = new Set((await listAll(provider, view)).map((item) => item.id));
        } catch {
          break; // they stay as they are: honest, and the UI says so
        }

        // A list cut short would make surviving chats look deleted. Allow some
        // slack for chats removed elsewhere, and disbelieve anything shorter.
        if (knownTotal !== undefined) {
          const floor = knownTotal - items.length;
          if (present.size < floor - Math.max(3, floor * 0.05)) break;
        }

        checked = true;
        for (const id of [...needsCheck]) {
          if (present.has(id)) continue;
          results.set(id, { status: "done" });
          needsCheck.delete(id);
        }
        // Chats a failed batch did remove, which we never tried singly.
        for (const item of untouched()) {
          if (present.has(item.id)) continue;
          settled++;
          results.set(item.id, { status: "done" });
        }
        if (!needsCheck.size) break;
      }

      if (checked) {
        for (const id of needsCheck) {
          if (results.get(id).status === "unknown") results.set(id, { status: "failed", reason: "not_applied" });
        }
        needsCheck.clear();
      }
      return checked;
    }

    provider.gate.shouldStop = shouldStop;
    try {
      onPhase?.("run");
      if (provider.actMany && provider.batchable?.(action) && items.length > 1) await runBatches(items);

      for (;;) {
        if (!halted()) await runSingles(items.filter((item) => status(item) === "skipped"));
        const tripped = streak >= TRIP_AFTER;
        const failedBefore = tally(results).failed;
        const checked = fatal === "auth" ? false : await verify();
        // A streak of errors that all turned out to be successes isn't a
        // reason to give up on the rest.
        const recovered = checked && tally(results).failed <= failedBefore - TRIP_AFTER;
        if (!tripped || !recovered || fatal || shouldStop()) break;
        streak = 0;
        onPhase?.("run");
      }

      // Last resort: the site's own menus, for chats that are on the page.
      if (clickFallback && fatal !== "auth" && fatal !== "rate" && !shouldStop()) {
        const reachable = items.filter((item) => {
          const { status: s, reason } = results.get(item.id);
          return (s === "skipped" || (s === "failed" && CLICKABLE.has(reason))) && clickFallback.canReach(item);
        });
        if (reachable.length) {
          onPhase?.("click");
          for (const item of reachable) {
            if (shouldStop()) break;
            const ok = await Promise.resolve(clickFallback.act(item, action)).catch(() => false);
            if (status(item) === "skipped") settled++;
            if (ok) results.set(item.id, { status: "done", via: "click" });
            else if (status(item) === "skipped") results.set(item.id, { status: "failed", reason: "click" });
            report(item);
          }
        }
      }
    } finally {
      provider.gate.shouldStop = null;
    }

    return { results, fatal, stopped: shouldStop(), counts: tally(results) };
  }

  function tally(results) {
    const counts = { done: 0, failed: 0, unknown: 0, skipped: 0 };
    for (const { status } of results.values()) counts[status]++;
    return counts;
  }

  Tidy.providers = Tidy.providers || {};
  Object.assign(Tidy, { listAll, run });
})();
