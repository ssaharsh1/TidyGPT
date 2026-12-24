// Saves chats to a ZIP on the user's own computer: readable Markdown plus the
// site's raw data. Nothing is uploaded anywhere.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});

  const pad = (n) => String(n).padStart(2, "0");
  function day(ms) {
    if (ms === null || ms === undefined) return "undated";
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** The time is in the name so a second backup that day isn't mistaken for the first. */
  function backupName(siteName, ms) {
    const d = new Date(ms);
    return `${siteName}-backup-${day(ms)}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.zip`;
  }

  /** A name every desktop file system accepts, unique through the chat's id. */
  function fileStem(item) {
    const title = (item.title || "Untitled")
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[. ]+|[. ]+$/g, "");
    const short = [...title].slice(0, 60).join("").trim() || "Untitled";
    return `${day(item.updatedAt)} ${short} (${item.id.slice(-8)})`;
  }

  /** Marks the spot where the text can't show something that was there. */
  const notSaved = (kind, name) => `[${kind} not saved${name ? `: ${name}` : ""}]`;

  function toMarkdown(item, messages, siteName) {
    const lines = [`# ${(item.title || "Untitled").replace(/\s+/g, " ")}`, "", `${siteName} chat, last used ${day(item.updatedAt)}`, ""];
    for (const message of messages) {
      lines.push(`## ${message.role === "user" ? "You" : siteName}`, "", message.text, "");
    }
    return lines.join("\n");
  }

  // --- ZIP, uncompressed. Small enough to own, so there's no dependency. ---
  const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  /** @param {{name: string, text: string}[]} files */
  function zip(files, now = new Date()) {
    const encoder = new TextEncoder();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [];
    const directory = [];
    let offset = 0;

    for (const file of files) {
      const name = encoder.encode(file.name);
      const data = encoder.encode(file.text);

      // Fields shared by the local header and the central directory entry.
      const common = new DataView(new ArrayBuffer(26));
      common.setUint16(0, 20, true); // version needed
      common.setUint16(2, 0x0800, true); // names are UTF-8
      common.setUint16(4, 0, true); // stored
      common.setUint16(6, time, true);
      common.setUint16(8, date, true);
      common.setUint32(10, crc32(data), true);
      common.setUint32(14, data.length, true);
      common.setUint32(18, data.length, true);
      common.setUint16(22, name.length, true);

      parts.push(new Uint8Array([0x50, 0x4b, 3, 4]), new Uint8Array(common.buffer), name, data);

      const tail = new DataView(new ArrayBuffer(14));
      tail.setUint32(10, offset, true); // where the local header starts
      directory.push(
        new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]),
        new Uint8Array(common.buffer),
        new Uint8Array(tail.buffer).slice(0, 14),
        name
      );
      offset += 30 + name.length + data.length;
    }

    const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...directory, end.buffer], { type: "application/zip" });
  }

  // The classic ZIP format counts files in 16 bits, and each chat makes two.
  const MAX_CHATS = 30000;

  /**
   * Reads every chat in full. A chat only counts as saved if all of it was
   * read: `missed` is what must not be deleted on the strength of this backup.
   * `leftOut` is the part of `saved` with images or files we don't download.
   */
  async function backup({ provider, items, shouldStop = () => false, onProgress }) {
    const files = [];
    const saved = [];
    const missed = [];
    const leftOut = [];
    const queue = items.slice(0, MAX_CHATS);
    missed.push(...items.slice(MAX_CHATS));
    let fatal = null;
    let settled = 0;

    provider.gate.shouldStop = shouldStop;
    try {
      const worker = async () => {
        while (queue.length && !fatal && !shouldStop()) {
          const item = queue.shift();
          try {
            const { messages, raw, incomplete } = await provider.readChat(item);
            const stem = fileStem(item);
            files.push(
              { name: `${stem}.md`, text: toMarkdown(item, messages, provider.name) },
              { name: `data/${stem}.json`, text: JSON.stringify(raw) }
            );
            saved.push(item);
            if (incomplete) leftOut.push(item);
          } catch (error) {
            missed.push(item);
            if (["auth", "blocked", "rate"].includes(error.kind)) fatal = error.kind;
          }
          onProgress?.({ settled: ++settled, total: items.length });
        }
      };
      await Promise.all(Array.from({ length: Math.min(provider.concurrency || 1, 3) }, worker));
    } finally {
      provider.gate.shouldStop = null;
    }
    missed.push(...queue);

    files.sort((a, b) => (a.name < b.name ? -1 : 1));
    return { saved, missed, leftOut, fatal, stopped: shouldStop(), blob: saved.length ? zip(files) : null };
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    // Revoking immediately can cancel the save in Chrome.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  Object.assign(Tidy, { backup, download, zip, toMarkdown, fileStem, backupName, notSaved });
})();
