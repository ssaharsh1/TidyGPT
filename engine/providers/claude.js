// Claude, through the endpoints its own web app uses.
// Undocumented: every response is checked before it is trusted.
(() => {
  const Tidy = globalThis.Tidy;
  const { TidyError, Gate, request, readCookie } = Tidy;

  const PAGE = 100;
  const gate = new Gate();
  let base = null;

  const toMs = (value) => {
    const ms = value ? Date.parse(value) : NaN;
    return Number.isFinite(ms) ? ms : null;
  };

  async function connect(signal) {
    if (base) return base;
    const orgs = await request("/api/organizations", { gate, signal });
    if (!Array.isArray(orgs)) throw new TidyError("shape", "Unexpected organization list from Claude");
    if (!orgs.length) throw new TidyError("auth", "Not signed in to Claude");

    // Some accounts belong to several organizations (personal, team, API).
    // Match the one on screen; only then fall back to one that can chat.
    const active = readCookie("lastActiveOrg");
    const org =
      orgs.find((o) => o.uuid === active) || orgs.find((o) => o.capabilities?.includes?.("chat")) || orgs[0];
    if (!org?.uuid) throw new TidyError("shape", "Unexpected organization from Claude");

    base = `/api/organizations/${org.uuid}/chat_conversations`;
    return base;
  }

  const json = (body) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  Tidy.providers.claude = {
    id: "claude",
    name: "Claude",
    gate,
    concurrency: 3,
    batchSize: 50,
    home: "/new",
    views: [{ id: "active", actions: ["delete"] }],
    undo: {},
    reset() {
      base = null;
    },
    linkFor: (id) => `a[href$="/chat/${CSS.escape(id)}"]`,
    urlFor: (id) => `/chat/${id}`,
    isOpen: (id) => location.pathname.endsWith(`/chat/${id}`),
    batchable: (action) => action === "delete",

    async listPage(view, cursor, signal) {
      const offset = cursor?.offset || 0;
      const data = await request(`${await connect(signal)}?limit=${PAGE}&offset=${offset}`, { gate, signal });
      const rows = Array.isArray(data) ? data : data?.data;
      if (!Array.isArray(rows)) throw new TidyError("shape", "Unexpected list from Claude");
      return {
        items: rows.map((raw) => ({
          id: raw.uuid,
          title: raw.name || "",
          createdAt: toMs(raw.created_at),
          updatedAt: toMs(raw.updated_at) ?? toMs(raw.created_at),
          starred: !!raw.is_starred,
          project: !!(raw.project_uuid || raw.project),
          archived: false,
        })),
        next:
          rows.length && rows[0].uuid !== cursor?.first ? { offset: offset + rows.length, first: rows[0].uuid } : null,
      };
    },

    async act(item, action, signal) {
      if (action !== "delete") throw new TidyError("shape", `Unsupported action: ${action}`);
      await request(`${await connect(signal)}/${encodeURIComponent(item.id)}`, {
        gate,
        signal,
        method: "DELETE",
        ...json(item.id),
        expect: "text",
      });
      return { confirmed: true };
    },

    async actMany(items, action, signal) {
      if (action !== "delete") throw new TidyError("shape", `Unsupported action: ${action}`);
      const res = await request(`${await connect(signal)}/delete_many`, {
        gate,
        signal,
        method: "POST",
        ...json({ conversation_uuids: items.map((item) => item.id) }),
      });
      // The per-chat outcome isn't documented anywhere we could find. Use it
      // if it's there; anything not named is left unconfirmed, and the engine
      // checks those against a fresh list.
      const ids = (list) =>
        new Set((Array.isArray(list) ? list : []).map((entry) => (typeof entry === "string" ? entry : entry?.uuid)));
      return { confirmed: ids(res?.deleted), failed: ids(res?.failed) };
    },

    async readChat(item, signal) {
      const raw = await request(
        `${await connect(signal)}/${encodeURIComponent(item.id)}?tree=True&rendering_mode=messages&render_all_tools=true`,
        { gate, signal }
      );
      if (!Array.isArray(raw?.chat_messages)) throw new TidyError("shape", "Unexpected chat from Claude");
      const messages = visibleThread(raw)
        .map((message) => ({
          role: message.sender === "human" ? "user" : "assistant",
          text: messageText(message),
          at: toMs(message.created_at),
        }))
        .filter((message) => message.text);
      return { messages, raw };
    },
  };

  // Edited prompts leave old branches behind. Follow the current one; the raw
  // JSON in the backup keeps them all.
  function visibleThread(raw) {
    const byId = new Map(raw.chat_messages.map((message) => [message.uuid, message]));
    const thread = [];
    let message = byId.get(raw.current_leaf_message_uuid);
    while (message && !thread.includes(message)) {
      thread.push(message);
      message = byId.get(message.parent_message_uuid);
    }
    return thread.length ? thread.reverse() : raw.chat_messages;
  }

  function messageText(message) {
    const parts = [];
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block?.type === "text" && block.text) parts.push(block.text);
      }
    }
    if (!parts.length && message.text) parts.push(message.text);
    for (const file of message.attachments || []) {
      parts.push(`[Attachment: ${file.file_name || "file"}]`);
      if (file.extracted_content) parts.push(file.extracted_content);
    }
    for (const file of message.files || []) parts.push(`[File: ${file.file_name || "file"}]`);
    return parts.join("\n\n").trim();
  }
})();
