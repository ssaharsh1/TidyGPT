// Text lookup. Every visible string on the cleanup screen comes from
// _locales/<lang>/messages.json, so translating it needs no code changes.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});
  /** False once Chrome has updated TidyGPT or turned it off under this page. */
  Tidy.isConnected = () => !!globalThis.chrome?.runtime?.id;

  // Read everything once, at the start. After an update this copy can no longer
  // ask Chrome for text, and that must not break a deletion that's under way.
  const KEYS = `
    lang extName extDescription cleanUp title close viewActive viewArchived loading loadingCount_one
    loadingCount_other waiting cutoffStart cutoffEnd cutoffAll cutoffBefore cutoffRange shown_one
    shown_other search keepSpecial selectAll_one selectAll_other clearSelection selectMonth undated untitled
    open keep kept keepHint unkeepHint starred project selected_one selected_other selectedNone
    hiddenByFilter showSelected showAll delete archive unarchive deleteN archiveN unarchiveN emptyActive
    emptyArchived noMatches confirmDelete_one confirmDelete_other confirmArchive_one confirmArchive_other
    confirmUnarchive_one confirmUnarchive_other warnDelete warnArchive warnUnarchive backupFirst backupHint
    backUp_one backUp_other back cancel backingUp backupDone_one backupDone_other backupCheck
    backupMissed_one backupMissed_other keepFiles_one keepFiles_other keepFilesHint backupNone deleting
    archiving unarchiving progress verifying clicking stop stopping doneDelete_one doneDelete_other
    doneArchive_one doneArchive_other doneUnarchive_one doneUnarchive_other leftSkipped_one
    leftSkipped_other leftUnknown_one leftUnknown_other leftFailed_one leftFailed_other tryAgain retryLeft
    undo refresh keepCleaning why_auth why_blocked why_rate why_network why_server why_shape loadFailed
    useSidebar actionTitle popupIntro popupReady popupSwitch on off deleteAndArchive review reviewAsk reviewNo done
    pickTitle pickHelp noticeTitle noticeChanged noticeReads noticeSignIn noticeMessages noticeStored noticeContinue
    privacyPolicy staleTitle staleHelp
  `;
  const texts = {};
  for (const key of KEYS.trim().split(/\s+/)) texts[key] = chrome.i18n.getMessage(key, ["$1", "$2", "$3"]);

  // The language these files are actually showing, which isn't always the
  // browser's: a Finnish browser gets our English, and English text with
  // Finnish dates in it reads like a mistake.
  const language = texts.lang || "en";
  const plural = new Intl.PluralRules(language);
  const number = new Intl.NumberFormat(language);

  const fill = (text, subs) => text.replace(/\$(\d)/g, (_, i) => subs[i - 1] ?? "");
  const t = (key, ...subs) => (texts[key] ? fill(texts[key], subs) : key);

  /** Counted text: looks up key_one, key_few..., falling back to key_other. */
  function tn(key, count, ...subs) {
    const text = texts[`${key}_${plural.select(count)}`] || texts[`${key}_other`];
    return text ? fill(text, [number.format(count), ...subs]) : key;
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
    /** "Jan – Mar 2026", or just "Jan 2026" when both are in the same month. */
    monthRange: (from, to) => shortMonth.formatRange(from, to),
    dayMonth: (ms) => dayMonth.format(ms),
  };
})();
