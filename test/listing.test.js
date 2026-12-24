// Checks the translated store listing against the English one: node --test
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const locales = fs.readdirSync(path.join(ROOT, "_locales")).filter((name) => !name.startsWith("."));
const words = (name) => Object.fromEntries(Object.entries(JSON.parse(read(`_locales/${name}/messages.json`))).map(([key, { message }]) => [key, message]));
const NAMES = /ChatGPT|Claude|Gemini|OpenAI|Anthropic|Google|ZIP/g;
const facts = (line) => [...new Set(line.match(NAMES))].sort().concat(line.replace(/^\d\. /, "").match(/\d+/g) || []).join(" ");
const start = (line) => line.match(/^(?:• |\d\. )?/)[0] || (line ? "text" : "blank");

describe("store listing", () => {
  test("every language has a description, and nothing else does", () => {
    assert.deepEqual(fs.readdirSync(path.join(ROOT, "store/descriptions")).filter((name) => !name.startsWith(".")).sort(), locales.map((name) => `${name}.txt`).sort());
  });

  const english = read("store/descriptions/en.txt").split("\n");
  for (const name of locales) {
    test(name, () => {
      const text = read(`store/descriptions/${name}.txt`);
      const lines = text.split("\n");
      const label = words(name);
      assert.ok(text.length <= 16000, "the store's limit");
      assert.deepEqual(lines.map(start), english.map(start), "same lines in the same order");
      lines.forEach((line, i) => {
        assert.equal(facts(line), facts(english[i]), `line ${i + 1} has different names or numbers: ${line}`);
        assert.equal(line, line.trim(), `line ${i + 1} has stray spaces`);
        assert.doesNotMatch(line, /  |[{}<>]/, `line ${i + 1}`);
        if (name !== "en" && line) assert.notEqual(line, english[i], `line ${i + 1} is still in English`);
      });
      // Buttons are called what the extension calls them, wherever English names one.
      english.forEach((line, i) => {
        for (const [key, named] of [["cleanUp", /"Clean up"/], ["keep", /\bKeep\b/], ["delete", /choose Delete/], ["archive", /or Archive/]]) {
          if (named.test(line)) assert.ok(lines[i].includes(label[key]), `line ${i + 1} should call it ${label[key]}`);
        }
      });
    });
  }

  test("every language has headlines and chat titles for its screenshots", () => {
    const text = JSON.parse(read("dev/store-text.json"));
    assert.deepEqual(Object.keys(text).sort(), [...locales].sort());
    for (const [name, one] of Object.entries(text)) {
      assert.deepEqual(Object.keys(one), Object.keys(text.en), name);
      assert.ok(Object.values(one).flat().every((line) => line && line === line.trim()), name);
      assert.ok(new Set(one.titles).size >= 12, `${name} needs more titles`);
    }
  });
});
