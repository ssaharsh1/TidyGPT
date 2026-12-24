// Gemini, through the same batchexecute calls its own web app makes.
// Undocumented and positional: every index is checked before it is trusted.
(() => {
  const Tidy = globalThis.Tidy;
  const { TidyError, Gate, request } = Tidy;

  const LIST = "MaZiqc";
  const READ = "hNvQHb";
  const DELETE = "GzXR5e";

  const PAGE = 100; // the endpoint's own cap
  const READ_TURNS = 1000;
  // Recent and pinned are separate lists that can overlap.
  const COLLECTIONS = [0, 1];

  const gate = new Gate();
  let tokens = null;
  let requestId = 10000 + Math.floor(Math.random() * 89999);

  // Second and third Google accounts live under /u/1, /u/2... Dropping the
  // prefix would silently act on the first account instead.
  const accountPrefix = () => location.pathname.match(/^\/u\/\d+/)?.[0] || "";

  function findTokens(html) {
    const read = (key) => {
      const hit = html.match(new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`));
      if (!hit) return null;
      try {
        return JSON.parse(`"${hit[1]}"`);
      } catch {
        return null;
      }
    };
    const at = read("SNlM0e");
    return at ? { at, build: read("cfb2h"), sid: read("FdrFJe") } : null;
  }

  async function connect(signal, { fresh = false } = {}) {
    if (tokens && !fresh) return tokens;
    if (!fresh) {
      for (const script of document.scripts) {
        if (script.textContent.includes("SNlM0e")) tokens = findTokens(script.textContent);
        if (tokens) return tokens;
      }
    }
    tokens = findTokens(await request(`${accountPrefix()}/app`, { gate, signal, expect: "text" }));
    if (!tokens) throw new TidyError("auth", "Not signed in to Gemini");
    return tokens;
  }

  async function rpc(id, args, signal, { allowEmpty = false } = {}) {
    for (let attempt = 0; ; attempt++) {
      const { at, build, sid } = await connect(signal, { fresh: attempt > 0 });
      requestId += 100000;
      const query = new URLSearchParams({ rpcids: id, "source-path": `${accountPrefix()}/app`, rt: "c", _reqid: requestId });
      if (build) query.set("bl", build);
      if (sid) query.set("f.sid", sid);

      try {
        const text = await request(`${accountPrefix()}/_/BardChatUi/data/batchexecute?${query}`, {
          gate,
          signal,
          method: "POST",
          expect: "text",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "X-Same-Domain": "1" },
          body: new URLSearchParams({ "f.req": JSON.stringify([[[id, JSON.stringify(args), null, "generic"]]]), at }),
        });
        return parseReply(text, id, allowEmpty);
      } catch (error) {
        // A stale page token comes back as 400. Refresh it once.
        if (attempt === 0 && (error.status === 400 || error.status === 401)) continue;
        if (error.status === 400) throw new TidyError("auth", "Gemini session expired");
        throw error;
      }
    }
  }

  // Google RPC status codes, carried in the sixth slot of a failed row.
  const CODE_KIND = { 5: "missing", 7: "blocked", 8: "rate", 13: "server", 14: "server", 16: "auth" };

  function parseReply(text, id, allowEmpty) {
    for (const line of text.split("\n")) {
      if (!line.startsWith("[")) continue; // the )]}' guard and length markers
      let frame;
      try {
        frame = JSON.parse(line);
      } catch {
        continue;
      }
      for (const row of Array.isArray(frame) ? frame : []) {
        if (row?.[0] !== "wrb.fr" || row[1] !== id) continue;
        if (typeof row[2] === "string") {
          try {
            return JSON.parse(row[2]);
          } catch {
            throw new TidyError("shape", "Unreadable reply from Gemini");
          }
        }
        const code = row[5]?.[0];
        if (Number.isInteger(code)) throw new TidyError(CODE_KIND[code] || "shape", `Gemini error ${code}`);
        if (allowEmpty) return null;
        throw new TidyError("shape", "Empty reply from Gemini");
      }
    }
    throw new TidyError("shape", "No reply from Gemini");
  }

  const NO_TEXT = "[non-text response]";
  const STAND_IN = /https?:\/\/googleusercontent\.com\/(\w+)\/\S+/g;
  // Nothing in a reply is labelled, so a picture is known by its type, or by
  // an address where Google keeps them (/a/ is for profile photos).
  const PICTURE = /^(image|video|audio)\/[\w.+-]+$|^https?:\/\/\w+\.googleusercontent\.com\/(?!a\/|a-\/)/;
  const hasPicture = (value) => (Array.isArray(value) ? value.some(hasPicture) : typeof value === "string" && PICTURE.test(value));

  /** Every upload mentioned in a prompt: a list with its name, id and type. */
  function uploadsIn(value) {
    if (!Array.isArray(value)) return [];
    if (typeof value[11] === "string" && /^\w+\/[\w.+-]+$/.test(value[11])) {
      return [{ name: typeof value[2] === "string" ? value[2] : "", id: value[5] || value[2], kind: value[11].startsWith("image/") ? "Image" : "File" }];
    }
    return value.flatMap(uploadsIn);
  }

  const bare = (id) => id.replace(/^c_/, "");

  Tidy.providers.gemini = {
    id: "gemini",
    name: "Gemini",
    gate,
    concurrency: 2,
    get home() {
      return `${accountPrefix()}/app`;
    },
    views: [{ id: "active", actions: ["delete"] }],
    undo: {},
    reset() {
      tokens = null;
    },
    linkFor: (id) => `a[href$="/app/${CSS.escape(bare(id))}"]`,
    urlFor: (id) => `${accountPrefix()}/app/${bare(id)}`,
    isOpen: (id) => location.pathname.endsWith(`/app/${bare(id)}`),

    async listPage(view, cursor, signal) {
      const { collection = 0, token = null } = cursor || {};
      const body = await rpc(LIST, [PAGE, token, [COLLECTIONS[collection], null, 1]], signal);
      const rows = body?.[2] ?? [];
      if (!Array.isArray(body) || !Array.isArray(rows)) throw new TidyError("shape", "Unexpected list from Gemini");

      const items = rows
        .filter((row) => typeof row?.[0] === "string")
        .map((row) => {
          const at = Number.isFinite(row[5]?.[0]) ? row[5][0] * 1000 : null;
          return {
            id: row[0],
            title: typeof row[1] === "string" ? row[1] : "",
            createdAt: null, // Gemini only sends one date
            updatedAt: at,
            starred: !!row[2],
            project: false,
            archived: false,
          };
        });
      if (rows.length && !items.length) throw new TidyError("shape", "Unexpected chats from Gemini");

      const following = typeof body[1] === "string" && body[1] ? body[1] : null;
      if (following && following !== token) return { items, next: { collection, token: following, overlap: collection > 0 } };
      if (collection + 1 < COLLECTIONS.length) {
        return { items, next: { collection: collection + 1, token: null, overlap: true } };
      }
      return { items, next: null };
    },

    async act(item, action, signal) {
      if (action !== "delete") throw new TidyError("shape", `Unsupported action: ${action}`);
      await rpc(DELETE, [item.id], signal, { allowEmpty: true });
      // The reply carries no outcome, so the engine re-reads the list to check.
      return { confirmed: false };
    },

    async readChat(item, signal) {
      const body = await rpc(READ, [item.id, READ_TURNS, null, 1, [1], [4], null, 1], signal);
      const turns = body?.[0];
      if (!Array.isArray(turns)) throw new TidyError("shape", "Unexpected chat from Gemini");
      // More turns than one request returns. Half a backup is worse than none,
      // because the user may delete the original on the strength of it.
      if (typeof body[1] === "string" && body[1]) throw new TidyError("shape", "Chat too long to back up");

      const messages = [];
      let incomplete = false; // it had images or files, which we don't download
      const named = new Set();
      for (const turn of turns.slice().reverse()) {
        const at = Number.isFinite(turn?.[4]?.[0]) ? turn[4][0] * 1000 : null;
        const prompt = turn?.[2]?.[0]?.[0];
        const reply = turn?.[3]?.[0]?.[0]?.[1]?.[0];
        // Later prompts list earlier uploads again, so name each one only once.
        const uploads = uploadsIn(turn?.[2]).filter(({ id }) => !named.has(id) && named.add(id));
        const asked = [typeof prompt === "string" ? prompt : "", ...uploads.map(({ kind, name }) => Tidy.notSaved(kind, name))];
        if (!uploads.length && !named.size && hasPicture(turn?.[2])) asked.push(Tidy.notSaved("Image or file"));
        // A picture or document in a reply is a stand-in address in its text.
        const said = typeof reply === "string" ? reply.replace(STAND_IN, (_, kind) => Tidy.notSaved(/image/.test(kind) ? "Image" : "Embedded item")) : "";
        const answered = [said, said === (reply || "") && hasPicture(turn?.[3]) ? Tidy.notSaved("Image or file") : ""];
        if (asked.length > 1 || answered[1] || said !== (reply || "")) incomplete = true;

        if (asked.some(Boolean)) messages.push({ role: "user", text: asked.filter(Boolean).join("\n\n"), at });
        messages.push({ role: "assistant", text: answered.filter(Boolean).join("\n\n") || NO_TEXT, at });
      }
      if (turns.length && !messages.some((m) => m.text !== NO_TEXT)) {
        throw new TidyError("shape", "No text found in this Gemini chat");
      }
      return { messages, raw: body, incomplete };
    },
  };
})();
