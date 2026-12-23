// Helpers for driving the cleanup screen from the console on dev/harness.html:
//   await import("/dev/drive.js"); await Drive.open();
(() => {
  const root = () => document.getElementById("tidy-cleaner")?.shadowRoot;
  const stage = () => root()?.querySelector("dialog").innerText.replace(/\n+/g, " | ").slice(0, 400);
  async function until(check, ms = 20000) {
    const started = Date.now();
    while (Date.now() - started < ms) {
      try {
        const value = check();
        if (value) return value;
      } catch {} // not on screen yet
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error(`Timed out. On screen: ${stage()}`);
  }
  const button = (text) => [...root().querySelectorAll("button")].find((b) => b.textContent.startsWith(text));
  window.Drive = {
    root, stage, until, button,
    async open() {
      (await until(() => document.getElementById("tidy-gpt-trigger"))).click();
      return until(() => root().querySelector(".row") || button("Try again") || root().querySelector(".note"));
    },
    pick(count) {
      const rows = [...root().querySelectorAll(".row")].filter((r) => !r.querySelector("input").disabled).slice(0, count);
      rows.forEach((r) => r.querySelector("input").click());
      return rows.map((r) => r.querySelector("a").getAttribute("href").split("/").pop());
    },
    async act(label) {
      button(label).click();
      (await until(() => root().querySelector(".names") && button(label))).click();
      await until(() => button("Refresh"), 40000);
      return stage();
    },
    has: (bareId) => window.mock.db.chats.some((c) => c.id.replace(/^c_/, "") === bareId),
  };
})();
