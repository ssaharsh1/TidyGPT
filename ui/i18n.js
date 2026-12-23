// Text lookup. Every visible string on the cleanup screen comes from
// _locales/<lang>/messages.json, so translating it needs no code changes.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});
  const language = chrome.i18n.getUILanguage();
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

  Tidy.text = {
    t,
    tn,
    n: (value) => number.format(value),
    monthYear: (ms) => monthYear.format(ms),
    shortMonth: (ms) => shortMonth.format(ms),
    dayMonth: (ms) => dayMonth.format(ms),
  };
})();
