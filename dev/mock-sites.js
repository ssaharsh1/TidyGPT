// Stand-ins for the three sites' servers, used by the tests and by
// dev/harness.html. They hold state, so a chat that reads as deleted here
// really was asked to be deleted.
//
// `faults` is a list of functions (url, options, call) => Response | "drop" |
// "drop-after" | undefined, tried in order on every request.
(() => {
  const DAY = 86400000;
  const TOPICS = [
    "Trip to Lisbon in May", "Fix the login redirect loop", "Cover letter for a design role", "Sourdough starter won’t rise",
    "Explain compound interest", "SQL query for monthly revenue", "Birthday ideas for Dad", "Python script to rename photos",
    "Why is my basil dying?", "Rewrite this email politely", "Marathon training plan", "Café names, and a logo brief",
    "Compare two laptops", "Regex for phone numbers", "Summarize the lease agreement", "Spanish practice: past tense",
    "New chat", "Meeting notes to action items", "Is this mole normal?", "Budget spreadsheet formulas",
  ];

  function makeChats(count, { now = Date.now(), prefix = "chat" } = {}) {
    return Array.from({ length: count }, (_, i) => {
      // Denser recently, thinning out into the past, like a real history.
      const age = Math.pow(i / Math.max(count, 1), 1.7) * 900 * DAY + i * 60000;
      return {
        id: `${prefix}-${String(i).padStart(4, "0")}`,
        title: TOPICS[(i * 7) % TOPICS.length],
        at: now - age,
        starred: i % 23 === 5,
        project: i % 31 === 9,
        archived: false,
      };
    });
  }

  const json = (body, status = 200, headers = {}) =>
    new Response(body === null ? null : JSON.stringify(body), { status, headers });
  const iso = (ms) => new Date(ms).toISOString();

  const servers = {
    chatgpt(db) {
      return (url, { method = "GET", body, headers = {} }) => {
        if (url.pathname === "/api/auth/session") return json(db.signedOut ? {} : { accessToken: `token-${db.token}` });
        if (headers.Authorization !== `Bearer token-${db.token}`) return json({ detail: "expired" }, 401);
        if (url.pathname === "/backend-api/conversations") {
          const offset = Number(url.searchParams.get("offset"));
          const archived = url.searchParams.get("is_archived") === "true";
          const rows = db.chats.filter((c) => c.archived === archived).sort((a, b) => b.at - a.at);
          return json({
            items: rows.slice(offset, offset + Number(url.searchParams.get("limit"))).map((c) => ({
              id: c.id, title: c.title, create_time: iso(c.at - DAY), update_time: iso(c.at), is_starred: c.starred, is_archived: c.archived,
            })),
            total: null,
          });
        }
        const id = decodeURIComponent(url.pathname.match(/^\/backend-api\/conversation\/(.+)$/)?.[1] || "");
        const chat = db.chats.find((c) => c.id === id);
        if (!chat) return json({ detail: "not found" }, 404);
        if (method === "PATCH") {
          const change = JSON.parse(body);
          if ("is_archived" in change) chat.archived = change.is_archived;
          if (change.is_visible === false) db.chats.splice(db.chats.indexOf(chat), 1);
          return json({ success: true });
        }
        return json({
          title: chat.title,
          current_node: "c",
          mapping: {
            root: { id: "root", children: ["a"] },
            a: { id: "a", parent: "root", children: ["b", "c"], message: {
              author: { role: "user" },
              content: { parts: [`About: ${chat.title}`, ...(chat.image ? [{ content_type: "image_asset_pointer" }] : [])] },
              metadata: chat.image ? { attachments: [{ name: "photo.png", mime_type: "image/png" }] } : {},
            } },
            b: { id: "b", parent: "a", children: [], message: { author: { role: "assistant" }, content: { parts: ["An abandoned branch"] } } },
            c: { id: "c", parent: "a", children: [], message: { author: { role: "assistant" }, content: { parts: ["Here is the answer."] } } },
          },
        });
      };
    },

    claude(db) {
      return (url, { method = "GET", body }) => {
        if (url.pathname === "/api/organizations") {
          return json([{ uuid: "api-org", capabilities: ["api"] }, { uuid: "org-1", capabilities: ["chat"] }]);
        }
        const path = url.pathname.match(/^\/api\/organizations\/org-1\/chat_conversations(?:\/(.+))?$/);
        if (!path) return json({}, 404);
        const remove = (id) => {
          const index = db.chats.findIndex((c) => c.id === id);
          if (index >= 0) db.chats.splice(index, 1);
          return index >= 0;
        };
        if (!path[1]) {
          const offset = Number(url.searchParams.get("offset"));
          return json(
            db.chats.slice(offset, offset + Number(url.searchParams.get("limit"))).map((c) => ({
              uuid: c.id, name: c.title, created_at: iso(c.at - DAY), updated_at: iso(c.at), is_starred: c.starred, project_uuid: c.project ? "p" : null,
            }))
          );
        }
        if (path[1] === "delete_many" && method === "POST") {
          JSON.parse(body).conversation_uuids.forEach(remove);
          return json(null, 200); // says nothing about each chat, on purpose
        }
        if (method === "DELETE") return remove(path[1]) ? new Response(null, { status: 204 }) : json({}, 404);
        const chat = db.chats.find((c) => c.id === path[1]);
        if (!chat) return json({}, 404);
        return json({
          current_leaf_message_uuid: "m2",
          chat_messages: [
            { uuid: "m1", sender: "human", content: [{ type: "text", text: `About: ${chat.title}` }], files: chat.image ? [{ file_uuid: "f", file_kind: "image", file_name: "photo.png" }] : [] },
            { uuid: "mx", parent_message_uuid: "m1", sender: "assistant", content: [{ type: "text", text: "An abandoned branch" }] },
            { uuid: "m2", parent_message_uuid: "m1", sender: "assistant", content: [{ type: "text", text: "Here is the answer." }] },
          ],
        });
      };
    },

    gemini(db) {
      const reply = (id, payload, code = null) => {
        const row = ["wrb.fr", id, payload === null ? null : JSON.stringify(payload), null, null, code && [code], "generic"];
        return new Response(`)]}'\n\n99\n${JSON.stringify([row])}\n25\n[["e",4,null,null,99]]\n`);
      };
      return (url, { body }) => {
        if (url.pathname.endsWith("/app")) {
          return new Response(db.signedOut ? "<html>Sign in</html>" : `<script>x={"SNlM0e":"at\\u003d${db.token}","cfb2h":"build","FdrFJe":"-12"}</script>`);
        }
        const form = new URLSearchParams(body);
        if (form.get("at") !== `at=${db.token}`) return new Response("", { status: 400 });
        const [[[id, args]]] = JSON.parse(form.get("f.req"));
        const input = JSON.parse(args);
        if (id === "MaZiqc") {
          const [size, token, [pinned]] = input;
          const rows = db.chats.filter((c) => !!pinned === c.starred || !pinned).sort((a, b) => b.at - a.at);
          const from = Number(token || 0);
          const page = rows.slice(from, from + Math.min(size, 40));
          const next = from + page.length < rows.length ? String(from + page.length) : null;
          return reply(id, [null, next, page.map((c) => [c.id, c.title, c.starred, null, null, [Math.floor(c.at / 1000), 0]])]);
        }
        const chat = db.chats.find((c) => c.id === input[0]);
        if (id === "GzXR5e") {
          if (!db.ignoreDeletes && chat) db.chats.splice(db.chats.indexOf(chat), 1);
          return reply(id, null);
        }
        if (id === "hNvQHb") {
          if (!chat) return reply(id, null, 5);
          // Gemini lists an upload again in every later prompt.
          const PHOTO = [[null, null, null, [[null, 1, "photo.png", null, null, "file-1", null, null, 9, null, null, "image/png"]]]];
          const turn = (q, a, media = null) => [null, null, [[q, null, null, null, media]], [[["rc", [a]]]], [Math.floor(chat.at / 1000), 0]];
          return reply(id, [[turn("Second question", "Second answer", chat.image ? PHOTO : null), turn(`About: ${chat.title}`, "Here is the answer.", chat.image ? PHOTO : null)], db.longChats ? "more" : null]);
        }
        return reply(id, null, 3);
      };
    },
  };

  function createMock(site, { chats, faults = [], latency = 0, ...state } = {}) {
    const db = { chats, token: 1, ...state };
    const serve = servers[site](db);
    const calls = [];
    return {
      db,
      calls,
      faults,
      async fetch(input, options = {}) {
        const url = new URL(input, "https://mock.test");
        const call = { url, method: options.method || "GET", body: options.body };
        calls.push(call);
        if (latency) await new Promise((r) => setTimeout(r, latency * (0.6 + Math.random() * 0.8)));
        if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
        for (const fault of faults) {
          const result = fault(url, options, call);
          if (result === "drop") throw new TypeError("Failed to fetch");
          if (result === "drop-after") {
            serve(url, options); // it worked, but the answer never arrives
            throw new TypeError("Failed to fetch");
          }
          if (result) return result;
        }
        return serve(url, options);
      },
    };
  }

  globalThis.TidyMock = { makeChats, createMock };
})();
