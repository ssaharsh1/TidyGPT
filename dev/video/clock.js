// Runs inside dev/harness.html before anything else, and hands its clock to the
// video maker. Time only moves when we say so, so every frame shows the real
// screen at exactly that moment, however long the frame takes to draw.
(() => {
  if (!location.pathname.endsWith("/harness.html")) return;
  const START = new Date(2026, 11, 23, 15, 0).getTime();
  const RealDate = Date;
  let now = START, id = 0, seed = 7;
  const timers = new Map();
  const channel = new MessageChannel();
  const waiting = [];
  channel.port1.onmessage = () => waiting.shift()();
  // Long enough for answers and promises already on their way to arrive.
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => { waiting.push(r); channel.port2.postMessage(0); }); };

  window.Date = class extends RealDate { constructor(...args) { if (args.length) super(...args); else super(now); } static now() { return now; } };
  performance.now = () => now - START;
  Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const add = (fn, ms, args, every) => { timers.set(++id, { at: now + Math.max(0, Number(ms) || 0), fn, args, every }); return id; };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, Math.max(1, ms));
  window.clearTimeout = window.clearInterval = (n) => timers.delete(n);
  window.requestAnimationFrame = (fn) => add(() => fn(performance.now()), 16, []);
  window.cancelAnimationFrame = window.clearTimeout;

  /** Runs the next timer due by `limit`, moving time forward to it. */
  async function next(limit = Infinity) {
    let first = null;
    for (const [n, timer] of timers) if (timer.at <= limit && (!first || timer.at < first[1].at)) first = [n, timer];
    if (!first) return false;
    const [n, timer] = first;
    now = Math.max(now, timer.at);
    if (timer.every) timer.at = now + timer.every;
    else timers.delete(n);
    timer.fn(...timer.args);
    await settle();
    return true;
  }
  window.clock = {
    settle, next,
    async tick(ms) {
      const target = now + ms;
      while (await next(target));
      now = target;
      await settle();
    },
  };
})();
