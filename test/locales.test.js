// Checks every translation against the English file: node --test
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const locales = fs.readdirSync(path.join(ROOT, "_locales")).filter((name) => !name.startsWith("."));
const catalog = Object.fromEntries(
  locales.map((name) => [name, Object.fromEntries(Object.entries(JSON.parse(read(`_locales/${name}/messages.json`))).map(([k, v]) => [k, v.message]))])
);
const en = catalog.en;
const slots = (text) => [...new Set(text.match(/\$\d/g) || [])].sort().join();
const others = locales.filter((name) => name !== "en");

// Words that really are the same as in English.
const SAME = {
  de: ["viewActive"], es: ["viewActive"], fr: ["viewActive"], it: [], nl: ["viewActive"], pt_BR: ["viewActive"],
};
const SAME_ANYWHERE = /^(shown_|progress$)/;

/** ui/i18n.js running with one language's file, the way Chrome serves it. */
function textFor(name) {
  const getMessage = (key, subs = []) => (catalog[name][key] ?? en[key] ?? "").replace(/\$(\d)/g, (_, i) => [].concat(subs)[i - 1] ?? "");
  const context = vm.createContext({ Intl, chrome: { i18n: { getMessage } } });
  vm.runInContext(read("ui/i18n.js"), context);
  return context.Tidy.text;
}

describe("translations", () => {
  for (const name of locales) {
    test(name, () => {
      const text = catalog[name];
      assert.deepEqual(Object.keys(text), Object.keys(en), "same keys, same order");
      assert.equal(text.lang, name.replace("_", "-"));
      assert.deepEqual(Intl.getCanonicalLocales(text.lang), [text.lang]);

      // Chrome Web Store limits.
      assert.ok(text.extName.length <= 75, `name is ${text.extName.length} characters`);
      assert.ok(text.extDescription.length <= 132, `description is ${text.extDescription.length} characters`);

      const oneMeansOne = [0, 2, 21, 101].every((n) => new Intl.PluralRules(text.lang).select(n) !== "one");
      for (const [key, value] of Object.entries(text)) {
        assert.ok(value.trim() === value && value, `${key} is blank or has stray spaces`);
        // Some of these are placed into HTML, so none may contain any.
        if (key !== "extName") assert.doesNotMatch(value, /[<>&"]/, key);
        // "One chat" may be spelled out, but only where that form is used for 1 alone.
        const spelledOut = key.endsWith("_one") && oneMeansOne && !slots(value);
        if (!spelledOut) assert.equal(slots(value), slots(en[key]), `${key} has the wrong placeholders`);
      }
      for (const brand of ["ChatGPT", "Claude", "Gemini"]) {
        for (const key of ["extName", "extDescription", "popupIntro"]) assert.ok(text[key].includes(brand), `${key} lost ${brand}`);
      }
    });
  }

  test("nothing was left in English", () => {
    const left = others.flatMap((name) =>
      Object.keys(en).filter((key) => /[a-z]/i.test(en[key].replace(/\$\d/g, "")) && catalog[name][key] === en[key] && !SAME_ANYWHERE.test(key) && !SAME[name]?.includes(key)).map((key) => `${name}.${key}`)
    );
    assert.deepEqual(left, []);
  });

  test("buttons that do different things never share a label", () => {
    for (const name of locales) {
      const text = catalog[name];
      for (const group of [["delete", "archive", "unarchive", "keep", "cancel"], ["undo", "cancel", "back"], ["noticeContinue", "cancel"], ["deleting", "archiving", "unarchiving"], ["on", "off"], ["review", "reviewNo"]]) {
        assert.equal(new Set(group.map((key) => text[key])).size, group.length, `${name}: ${group.map((key) => text[key])}`);
      }
    }
  });

  test("every text the code asks for exists", () => {
    const code = ["popup.js", "popup.html", "embeddedUI.js", "bulkOperations.js", "ui/cleaner.js", "manifest.json"].map(read).join("\n");
    const asked = [...code.matchAll(/\bt\(\s*["'](\w+)["']|data-(?:text|label)="(\w+)"|__MSG_(\w+)__/g)].map((m) => m[1] || m[2] || m[3]);
    const counted = [...code.matchAll(/\btn\(\s*["'](\w+)["']/g)].flatMap((m) => [`${m[1]}_one`, `${m[1]}_other`]);
    assert.ok(asked.length > 40 && counted.length > 10);
    assert.deepEqual([...asked, ...counted].filter((key) => !(key in en)), []);
  });

  test("every text is read up front, so an update can't take it away", () => {
    const keys = read("ui/i18n.js").match(/const KEYS = `([^`]+)`/)[1].trim().split(/\s+/);
    assert.deepEqual(keys, Object.keys(en));
    let connected = true;
    const getMessage = (key, subs = []) => {
      if (!connected) throw new Error("Extension context invalidated.");
      return (en[key] ?? "").replace(/\$(\d)/g, (_, i) => [].concat(subs)[i - 1] ?? "");
    };
    const context = vm.createContext({ Intl, chrome: { i18n: { getMessage } } });
    vm.runInContext(read("ui/i18n.js"), context);
    connected = false;
    assert.equal(context.Tidy.text.tn("doneDelete", 1234), "1,234 chats deleted");
    assert.equal(context.Tidy.text.t("refresh", "Claude"), "Refresh Claude");
    assert.equal(context.Tidy.isConnected(), false);
  });

  test("counts and dates follow the language", () => {
    assert.equal(textFor("de").tn("doneDelete", 1), "1 Chat gelöscht");
    assert.equal(textFor("de").tn("doneDelete", 1234), "1.234 Chats gelöscht");
    assert.equal(textFor("he").tn("confirmDelete", 1), "למחוק צ׳אט אחד?");
    assert.equal(textFor("he").direction, "rtl");
    assert.equal(textFor("ar").direction, "rtl");
    assert.equal(textFor("pt_BR").monthYear(Date.UTC(2025, 2, 15)), "Março de 2025");
    const month = (index) => new Date(2026, index, 1).getTime();
    assert.equal(textFor("en").monthRange(month(0), month(2)).replace(/\s/g, " "), "Jan – Mar 2026");
    for (const name of locales) {
      const text = textFor(name);
      assert.equal(text.monthRange(month(4), month(4)), text.shortMonth(month(4)), `${name}: one month isn't written as a range`);
      assert.match(text.t("cutoffRange", text.monthRange(new Date(2024, 10, 1).getTime(), month(2))), /2024|٢٠٢٤|2567/, name); // Thai counts years from the Buddha
    }
    // Languages with more plural forms than we write must not slip into English.
    for (const name of others) {
      const text = textFor(name);
      const english = textFor("en");
      for (const count of [0, 1, 2, 3, 5, 11, 21, 100, 1000000]) {
        for (const key of ["confirmDelete", "doneArchive", "leftUnknown"]) assert.notEqual(text.tn(key, count), english.tn(key, count), `${name} ${key} ${count}`);
      }
    }
  });
});
