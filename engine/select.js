// Which chats are showing, and which may be touched. Pure functions: no DOM,
// no storage, so the rules that protect people's chats are easy to test.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});

  const fold = (text) =>
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();

  /** Every word must appear in the title, in any order, ignoring accents. */
  function matchesQuery(item, query) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const title = fold(item.title);
    return words.every((word) => title.includes(word));
  }

  /**
   * @param {number|null} after   only chats last used at this moment or later
   * @param {number|null} before  only chats last used before this moment
   */
  function filterItems(items, { query = "", after = null, before = null } = {}) {
    return items.filter((item) => {
      const { updatedAt } = item;
      // No date means we can't say when it was, so a date filter leaves it out.
      if ((after !== null || before !== null) && updatedAt === null) return false;
      if (after !== null && updatedAt < after) return false;
      if (before !== null && updatedAt >= before) return false;
      return !query.trim() || matchesQuery(item, query);
    });
  }

  /** Why a chat is off limits, or null if it can be selected. */
  function keepReason(item, { kept, keepSpecial }) {
    if (kept.has(item.id)) return "kept";
    if (keepSpecial && item.starred) return "starred";
    if (keepSpecial && item.project) return "project";
    return null;
  }

  const monthStart = (ms) => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  };

  /**
   * One entry per calendar month from the oldest chat to the newest, gaps
   * included, so distance on the timeline means time. `end` is exclusive.
   */
  function timeline(items) {
    const dated = items.filter((item) => item.updatedAt !== null);
    if (!dated.length) return [];
    let oldest = Infinity;
    let newest = -Infinity;
    const counts = new Map();
    for (const { updatedAt } of dated) {
      oldest = Math.min(oldest, updatedAt);
      newest = Math.max(newest, updatedAt);
      const key = monthStart(updatedAt).getTime();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const months = [];
    const cursor = monthStart(oldest);
    const last = monthStart(newest).getTime();
    while (cursor.getTime() <= last) {
      const start = cursor.getTime();
      cursor.setMonth(cursor.getMonth() + 1);
      months.push({ start, end: cursor.getTime(), count: counts.get(start) || 0 });
    }
    return months;
  }

  /** Groups an already-sorted list by month, with undated chats last. */
  function groupByMonth(items) {
    const groups = [];
    const undated = [];
    for (const item of items) {
      if (item.updatedAt === null) {
        undated.push(item);
        continue;
      }
      const start = monthStart(item.updatedAt).getTime();
      const current = groups[groups.length - 1];
      if (current?.start === start) current.items.push(item);
      else groups.push({ start, items: [item] });
    }
    if (undated.length) groups.push({ start: null, items: undated });
    return groups;
  }

  Object.assign(Tidy, { filterItems, keepReason, timeline, groupByMonth });
})();
