// Requests to the site we're running on, using the user's own signed-in tab.
//
// Everything above this file only ever sees a TidyError with a `kind`, so the
// decisions that matter (wait, retry, stop the run, try clicking instead) are
// made from meaning rather than from raw status codes.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});

  // auth     signed out, or the session expired: nothing will work until sign-in
  // blocked  the site refused this request (403, bot check): don't push harder
  // rate     asked to slow down, and still limited after waiting
  // missing  404/410: the chat is already gone, OR the endpoint moved
  // server   5xx
  // network  request never completed
  // shape    we got an answer we don't understand: the site probably changed
  // aborted  the user stopped it
  class TidyError extends Error {
    constructor(kind, message, extra = {}) {
      super(message || kind);
      this.name = "TidyError";
      this.kind = kind;
      Object.assign(this, extra);
    }
  }

  function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new TidyError("aborted"));
      const onAbort = () => {
        clearTimeout(timer);
        reject(new TidyError("aborted"));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  // One per site. When any request is told to slow down, every other request
  // waits on the same gate; otherwise parallel workers keep hammering a site
  // that has already asked us to stop.
  class Gate {
    constructor() {
      this.until = 0;
      this.onWait = null; // (ms) => void, so the UI can explain the pause
      this.shouldStop = null; // set by a run, so Stop also ends a long wait
    }
    pause(ms) {
      const until = Date.now() + ms;
      if (until <= this.until) return;
      this.until = until;
      this.onWait?.(ms);
    }
    async wait(signal) {
      while (Date.now() < this.until) {
        if (this.shouldStop?.()) throw new TidyError("aborted");
        await sleep(Math.min(this.until - Date.now(), 250), signal);
      }
    }
  }

  const MAX_WAIT_MS = 120000;

  function retryAfterMs(response, attempt) {
    const header = response.headers?.get?.("retry-after");
    if (header) {
      const seconds = Number(header);
      if (Number.isFinite(seconds)) return Math.min(Math.max(seconds, 1) * 1000, MAX_WAIT_MS);
      const date = Date.parse(header);
      if (Number.isFinite(date)) return Math.min(Math.max(date - Date.now(), 1000), MAX_WAIT_MS);
    }
    return Math.min(5000 * 2 ** attempt, 60000);
  }

  function kindForStatus(status) {
    if (status === 401) return "auth";
    if (status === 403) return "blocked";
    if (status === 404 || status === 410) return "missing";
    if (status === 429) return "rate";
    if (status >= 500) return "server";
    return "shape";
  }

  /**
   * @param {string} url
   * @param {object} opts
   * @param {Gate}   opts.gate
   * @param {"json"|"text"} [opts.expect]
   * @param {number} [opts.rateRetries]  how many slow-downs to sit through
   * @param {number} [opts.retries]      retries for 5xx and dropped connections
   */
  async function request(url, opts) {
    const {
      gate,
      signal,
      method = "GET",
      headers = {},
      body,
      expect = "json",
      rateRetries = 5,
      retries = 2,
      retryBaseMs = 800,
    } = opts;

    let rateAttempt = 0;
    let attempt = 0;

    for (;;) {
      try {
        await gate.wait(signal);
      } catch (error) {
        // Stopped while waiting. If an earlier try died mid-request it may
        // have gone through, so don't claim this was never sent.
        throw attempt > 0 ? new TidyError("network", "Stopped after a failed attempt") : error;
      }

      let response;
      try {
        response = await fetch(url, { method, headers, body, signal, credentials: "include" });
      } catch (error) {
        if (signal?.aborted) throw new TidyError("aborted");
        if (attempt++ < retries) {
          await sleep(retryBaseMs * 2 ** (attempt - 1), signal);
          continue;
        }
        throw new TidyError("network", error?.message);
      }

      if (response.ok) {
        const text = await response.text();
        if (expect === "text") return text;
        if (!text.trim()) return null; // 204, or an empty 200
        try {
          return JSON.parse(text);
        } catch {
          throw new TidyError("shape", "Expected JSON", { status: response.status });
        }
      }

      const kind = kindForStatus(response.status);
      if (kind === "rate" && rateAttempt < rateRetries) {
        gate.pause(retryAfterMs(response, rateAttempt++));
        continue;
      }
      if (kind === "server" && attempt++ < retries) {
        await sleep(retryBaseMs * 2 ** (attempt - 1), signal);
        continue;
      }
      throw new TidyError(kind, `HTTP ${response.status}`, { status: response.status });
    }
  }

  function readCookie(name) {
    const hit = (globalThis.document?.cookie || "").split("; ").find((c) => c.startsWith(`${name}=`));
    if (!hit) return null;
    const raw = hit.slice(name.length + 1);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  Object.assign(Tidy, { TidyError, Gate, request, sleep, readCookie });
})();
