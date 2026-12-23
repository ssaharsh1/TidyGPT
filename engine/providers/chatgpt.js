// ChatGPT, through the endpoints its own web app uses.
// Undocumented: every response is checked before it is trusted.
(() => {
  const Tidy = globalThis.Tidy;
  const { TidyError, Gate, request, readCookie } = Tidy;

  const PAGE = 100;
  const gate = new Gate();
  let session = null;

  // `total` can be null or capped, so only an empty page ends the walk, or one
  // that starts where the last one did (the server ignoring our offset).
  function advance(cursor, rows, first) {
    if (!rows.length || first === cursor?.first) return null;
    return { offset: (cursor?.offset || 0) + rows.length, first };
  }

  const toMs = (value) => {
    if (value === null || value === undefined) return null;
    // Lists send ISO strings, conversation details send epoch seconds.
    const ms = typeof value === "number" ? value * 1000 : Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  };

  async function connect(signal) {
    if (session) return session;
    const data = await request("/api/auth/session", { gate, signal });
    if (!data?.accessToken) throw new TidyError("auth", "Not signed in to ChatGPT");

    const headers = { Authorization: `Bearer ${data.accessToken}` };

    // Team and Enterprise chats live in a separate workspace, chosen by a
    // cookie. Without this header we would list the personal account instead
    // of the one on screen.
    const workspace = readCookie("_account");
    if (workspace && workspace !== "personal") {
      const check = await request("/backend-api/accounts/check/v4-2023-04-27", { gate, signal, headers });
      const accountId = check?.accounts?.[workspace]?.account?.account_id;
      if (accountId) headers["Chatgpt-Account-Id"] = accountId;
    }

    session = { headers };
    return session;
  }

  // Tokens expire during long sessions; one refresh, then give up.
  async function call(path, opts = {}) {
    for (let attempt = 0; ; attempt++) {
      const { headers } = await connect(opts.signal);
      try {
        return await request(path, {
          gate,
          ...opts,
          headers: { ...headers, ...(opts.body ? { "Content-Type": "application/json" } : {}) },
        });
      } catch (error) {
        if (error.kind !== "auth" || attempt > 0) throw error;
        session = null;
      }
    }
  }

  function toItem(raw) {
    return {
      id: raw.id,
      title: raw.title || "",
      createdAt: toMs(raw.create_time),
      updatedAt: toMs(raw.update_time) ?? toMs(raw.create_time),
      starred: !!(raw.is_starred || raw.pinned_time),
      project: false,
      archived: raw.is_archived === true,
    };
  }

  async function patch(id, body, opts = {}) {
    const res = await call(`/backend-api/conversation/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      ...opts,
    });
    if (res?.success === false) throw new TidyError("not_applied", "ChatGPT declined the change");
    return { confirmed: res?.success === true };
  }

  const PATCH_FOR = {
    archive: { is_archived: true },
    unarchive: { is_archived: false },
    delete: { is_visible: false },
  };

  Tidy.providers.chatgpt = {
    id: "chatgpt",
    name: "ChatGPT",
    gate,
    concurrency: 3,
    home: "/",
    views: [
      { id: "active", actions: ["archive", "delete"] },
      { id: "archived", actions: ["unarchive", "delete"] },
    ],
    undo: { archive: "unarchive", unarchive: "archive" },
    reset() {
      session = null;
    },
    linkFor: (id) => `a[href$="/c/${CSS.escape(id)}"]`,
    urlFor: (id) => `/c/${id}`,
    isOpen: (id) => location.pathname.endsWith(`/c/${id}`),

    async listPage(view, cursor, signal) {
      const offset = cursor?.offset || 0;
      const archived = view === "archived";
      const data = await call(
        `/backend-api/conversations?offset=${offset}&limit=${PAGE}&order=updated&is_archived=${archived}`,
        { signal }
      );
      if (!Array.isArray(data?.items)) throw new TidyError("shape", "Unexpected list from ChatGPT");
      return {
        // Filtered here as well: if the server ever ignores is_archived, the
        // wrong view must come up short rather than show the wrong chats.
        items: data.items.map(toItem).filter((item) => item.id && item.archived === archived),
        next: advance(cursor, data.items, data.items[0]?.id),
      };
    },

    async act(item, action, signal) {
      const body = PATCH_FOR[action];
      if (!body) throw new TidyError("shape", `Unsupported action: ${action}`);

      if (action !== "delete" || !item.archived) return patch(item.id, body, { signal });

      // Deleting an archived chat directly can return a server error, so
      // unarchive it first when that happens, and put it back if the delete
      // still doesn't go through.
      try {
        return await patch(item.id, body, { signal, retries: 0 });
      } catch (error) {
        if (error.kind !== "server") throw error;
      }
      await patch(item.id, PATCH_FOR.unarchive, { signal });
      try {
        return await patch(item.id, body, { signal });
      } catch (error) {
        await patch(item.id, PATCH_FOR.archive, { signal }).catch(() => {});
        throw error;
      }
    },

    async readChat(item, signal) {
      const raw = await call(`/backend-api/conversation/${encodeURIComponent(item.id)}`, { signal });
      if (!raw?.mapping) throw new TidyError("shape", "Unexpected chat from ChatGPT");
      return { messages: flatten(raw), raw };
    },
  };

  // A chat is a tree (edits create branches). Walk back from the current leaf
  // to get the thread the user sees. The raw JSON keeps every branch.
  function flatten(raw) {
    const nodes = raw.mapping;
    let id = raw.current_node;
    if (!id || !nodes[id]) id = Object.keys(nodes).find((key) => !nodes[key].children?.length);

    const messages = [];
    const visited = new Set();
    while (id && nodes[id] && !visited.has(id)) {
      visited.add(id);
      const message = nodes[id].message;
      const role = message?.author?.role;
      if ((role === "user" || role === "assistant") && !message.metadata?.is_visually_hidden_from_conversation) {
        const text = contentText(message.content);
        if (text) messages.push({ role, text, at: toMs(message.create_time) });
      }
      id = nodes[id].parent;
    }
    return messages.reverse();
  }

  function contentText(content) {
    if (!content) return "";
    if (Array.isArray(content.parts)) {
      return content.parts
        .map((part) => {
          if (typeof part === "string") return part;
          if (typeof part?.text === "string") return part.text;
          return part?.content_type ? `[${part.content_type.replace(/_/g, " ")}]` : "";
        })
        .filter(Boolean)
        .join("\n\n")
        .trim();
    }
    return typeof content.text === "string" ? content.text.trim() : "";
  }
})();
