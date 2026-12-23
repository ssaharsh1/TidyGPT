// Text lookup. Every visible string on the cleanup screen comes from
// _locales/<lang>/messages.json, so translating it needs no code changes.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});
  // The language these files are actually showing, which isn't always the
  // browser's: a Finnish browser gets our English, and English text with
  // Finnish dates in it reads like a mistake.
  const language = chrome.i18n.getMessage("lang") || "en";
  const plural = new Intl.PluralRules(language);
  const number = new Intl.NumberFormat(language);

  const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String)) || key;

  /** Counted text: looks up key_one, key_few..., falling back to key_other. */
  function tn(key, count, ...subs) {
    const values = [number.format(count), ...subs.map(String)];
    return (
      chrome.i18n.getMessage(`${key}_${plural.select(count)}`, values) ||
      chrome.i18n.getMessage(`${key}_other`, values) ||
      key
    );
  }

  const monthYear = new Intl.DateTimeFormat(language, { month: "long", year: "numeric" });
  const shortMonth = new Intl.DateTimeFormat(language, { month: "short", year: "numeric" });
  const dayMonth = new Intl.DateTimeFormat(language, { day: "numeric", month: "short" });

  // Many languages write months in lower case, even where a heading starts.
  const capitalize = (text) => text.charAt(0).toLocaleUpperCase(language) + text.slice(1);

  Tidy.text = {
    language,
    direction: ["ar", "he"].includes(language) ? "rtl" : "ltr",
    t,
    tn,
    n: (value) => number.format(value),
    monthYear: (ms) => capitalize(monthYear.format(ms)),
    shortMonth: (ms) => shortMonth.format(ms),
    dayMonth: (ms) => dayMonth.format(ms),
  };
})();
