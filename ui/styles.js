// Styles for the cleanup screen. It lives in a shadow root, so nothing here
// reaches the site and nothing on the site reaches in.
//
// Two colours carry meaning and are used for nothing else: --cut is what's
// leaving for good, --keep is what's protected.
(() => {
  const Tidy = (globalThis.Tidy = globalThis.Tidy || {});
  Tidy.styles = `
:host { all: initial; }
* { box-sizing: border-box; margin: 0; }

dialog {
  --surface: #ffffff;
  --sunk: #f1f1ef;
  --ink: #1c1b1a;
  --mid: #5d5a56;
  --line: rgb(28 27 26 / 0.13);
  --bar: #c3c1bc;
  --bar-out: #e6e5e2;
  --cut: #c23723;
  --cut-fill: #c93a26;
  --keep: #23704f;
  --keep-fill: #3f9a73;
  --shade: rgb(20 19 18 / 0.42);

  position: fixed;
  inset: 0;
  margin: auto;
  width: min(720px, calc(100vw - 32px));
  height: min(760px, calc(100dvh - 32px));
  max-width: none;
  max-height: none;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 24px 70px rgb(0 0 0 / 0.28);
  overflow: hidden;
  font: 400 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif;
  -webkit-font-smoothing: antialiased;
}
dialog[open] { display: flex; flex-direction: column; }
dialog.dark {
  --surface: #1d1c1e;
  --sunk: #29282b;
  --ink: #f1efeb;
  --mid: #aeaaa4;
  --line: rgb(241 239 235 / 0.14);
  --bar: #69666a;
  --bar-out: #343236;
  --cut: #ff8a75;
  --cut-fill: #d2402b;
  --keep: #7bcba4;
  --keep-fill: #4fa57e;
  --shade: rgb(0 0 0 / 0.6);
  color-scheme: dark;
}
dialog::backdrop { background: var(--shade); }
/* Steps aside while the site's own menus are being worked. */
dialog.docked {
  inset-block: auto 20px;
  inset-inline: auto 20px;
  width: min(360px, calc(100vw - 40px));
  height: auto;
  z-index: 2147483000;
}
dialog.docked .stage { padding: 24px 22px; }

button, input { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
[tabindex="-1"]:focus-visible { outline: none; }
[hidden] { display: none !important; }

/* --- Header ------------------------------------------------------------ */
header { display: flex; align-items: center; gap: 16px; padding-block: 16px 14px; padding-inline: 22px 12px; }
h1 { font-size: 18px; font-weight: 650; letter-spacing: -0.015em; }
.tabs { flex: none; display: flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--sunk); }
.tabs button { white-space: nowrap; border: 0; background: none; padding: 4px 11px; border-radius: 6px; font-size: 13px; color: var(--mid); }
.tabs button[aria-pressed="true"] { background: var(--surface); color: var(--ink); font-weight: 550; box-shadow: 0 1px 2px rgb(0 0 0 / 0.14); }
.dark .tabs button[aria-pressed="true"] { background: #434146; }
.close { margin-inline-start: auto; width: 36px; height: 36px; display: grid; place-items: center; border: 0; border-radius: 8px; background: none; color: var(--mid); }
.close:hover { background: var(--sunk); color: var(--ink); }

/* --- Timeline: the history itself is the control ------------------------ */
.timeline { padding: 0 22px 16px; }
.plot { position: relative; height: 76px; cursor: ew-resize; touch-action: pan-y; user-select: none; }
/* The handles hang a little below the bars; this makes that part count too. */
.plot::after { content: ""; position: absolute; inset: 0 0 -9px; }
.bars { position: absolute; inset: 0 9px 0; display: flex; align-items: flex-end; gap: 2px; border-bottom: 1px solid var(--line); }
.bar { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; border-radius: 2px 2px 0 0; overflow: hidden; background: var(--bar); transition: background 0.15s; }
.bar.out { background: var(--bar-out); }
.bar i { display: block; transition: height 0.18s ease-out; }
.bar .going { background: var(--cut-fill); }
.bar .going.soft { background: var(--ink); }
.bar .staying { background: var(--keep-fill); }
.bar.out i { opacity: 0.4; }
.plot input {
  appearance: none; position: absolute; inset: 0; width: 100%; height: calc(100% + 9px); background: none; pointer-events: none; outline: none;
}
.plot input::-webkit-slider-runnable-track { height: 100%; background: none; }
.plot input::-webkit-slider-thumb {
  appearance: none; width: 18px; height: 100%; border: 0;
  background:
    radial-gradient(circle at 50% calc(100% - 9px), var(--surface) 0 3px, var(--ink) 3.5px 8px, transparent 8.5px),
    linear-gradient(var(--ink), var(--ink)) 50% 0 / 2px calc(100% - 9px) no-repeat;
}
.plot:not(.pressed) input:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--ink); outline-offset: 1px; border-radius: 6px; }
.scale { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-top: 14px; font-size: 13px; color: var(--mid); }
.scale span { flex: none; }
.scale strong { font-weight: 600; color: var(--ink); font-size: 14px; }

/* --- Filters ------------------------------------------------------------ */
.filters { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; padding: 0 22px 12px; }
.search { flex: 1 1 220px; height: 36px; padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
.search::placeholder { color: var(--mid); }
.check { display: inline-flex; align-items: center; gap: 9px; cursor: pointer; }
.filters .check { font-size: 13px; color: var(--mid); }

input[type="checkbox"] {
  appearance: none; flex: none; width: 17px; height: 17px; border: 1.5px solid var(--mid); border-radius: 5px; background: var(--surface) center / 11px no-repeat; cursor: pointer;
}
input[type="checkbox"]:checked, input[type="checkbox"]:indeterminate { background-color: var(--ink); border-color: var(--ink); }
input[type="checkbox"]:checked { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23fff' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2 6.4 4.7 9 10 3.2'/%3E%3C/svg%3E"); }
.dark input[type="checkbox"]:checked { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%231d1c1e' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2 6.4 4.7 9 10 3.2'/%3E%3C/svg%3E"); }
input[type="checkbox"]:indeterminate { background-image: linear-gradient(var(--surface), var(--surface)); background-size: 9px 2px; }
input[type="checkbox"]:disabled { opacity: 0.35; cursor: default; }

/* --- List ---------------------------------------------------------------- */
.all { display: flex; align-items: center; padding: 9px 22px; border-block: 1px solid var(--line); background: var(--sunk); font-weight: 550; }
.list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 10px 14px; }
.month { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 9px; padding: 13px 12px 7px; background: var(--surface); font-size: 13px; font-weight: 600; }
.month span { font-weight: 400; color: var(--mid); }
.row { display: flex; align-items: center; gap: 4px; min-height: 38px; padding-inline: 12px 6px; border-radius: 8px; }
.row { user-select: none; }
.row:hover { background: var(--sunk); }
.row .check { flex: 1; min-width: 0; align-self: stretch; }
.row .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row.safe .check { cursor: default; }
.row.safe .name { color: var(--mid); }
.row time { flex: none; margin-inline: 10px 6px; font-size: 13px; color: var(--mid); font-variant-numeric: tabular-nums; }
.row a { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 7px; color: var(--mid); opacity: 0; }
.row a:hover { background: var(--line); color: var(--ink); }
.row:hover a, .row a:focus-visible { opacity: 1; }
.hold { flex: none; min-width: 84px; height: 28px; padding: 0 10px; border: 0; border-radius: 7px; background: none; font-size: 13px; color: var(--mid); }
.hold:hover { background: var(--line); color: var(--ink); }
.hold[aria-pressed="true"], .tag { color: var(--keep); font-weight: 550; }
.tag { flex: none; min-width: 84px; padding: 0 10px; text-align: center; font-size: 13px; white-space: nowrap; }
.note { padding: 56px 24px; text-align: center; color: var(--mid); }

/* --- Footer -------------------------------------------------------------- */
footer { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; padding: 13px 22px; border-top: 1px solid var(--line); }
footer .count { display: flex; flex-wrap: wrap; gap: 0 9px; margin-inline-end: auto; color: var(--mid); }
footer .count b { font-weight: 600; color: var(--ink); }
.link { border: 0; background: none; padding: 0; color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }

.btn { min-height: 36px; padding: 0 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); font-weight: 550; font-variant-numeric: tabular-nums; }
.btn:hover { background: var(--sunk); }
.btn.solid { background: var(--ink); border-color: var(--ink); color: var(--surface); }
.btn.solid:hover { opacity: 0.88; }
.btn.cut { background: var(--cut-fill); border-color: var(--cut-fill); color: #fff; }
.btn.cut:hover { filter: brightness(0.92); }
.btn:disabled { opacity: 0.4; cursor: default; pointer-events: none; }

/* --- One-thing-at-a-time views: loading, confirm, progress, result -------- */
.stage { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; justify-content: safe center; gap: 10px; padding: 24px clamp(24px, 12%, 96px) 40px; }
.stage.top { justify-content: flex-start; padding-top: 12px; padding-bottom: 24px; }
.stage h2 { font-size: 24px; font-weight: 650; letter-spacing: -0.022em; line-height: 1.2; font-variant-numeric: tabular-nums; }
.stage p { color: var(--mid); max-width: 52ch; }
.stage p.cut { color: var(--cut); font-weight: 550; }
.stage p.keep { color: var(--keep); }
.facts { margin: 8px 0 0; padding: 0; border-bottom: 1px solid var(--line); list-style: none; }
.facts li { padding: 11px 0; border-top: 1px solid var(--line); text-wrap: pretty; }
.names { flex: 1; min-height: 80px; overflow-y: auto; margin: 8px 0; padding: 6px 0; border-block: 1px solid var(--line); list-style: none; }
.names li { display: flex; justify-content: space-between; gap: 16px; padding: 5px 0; }
.names li span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.names li span:last-child { flex: none; color: var(--mid); font-size: 13px; }
.offer { align-items: flex-start; padding: 4px 0; }
.offer input { margin-top: 2px; }
.offer small { display: block; font-size: 13px; color: var(--mid); }
.track { height: 6px; margin: 8px 0 4px; border-radius: 3px; background: var(--sunk); overflow: hidden; }
.track i { display: block; height: 100%; width: 0; border-radius: 3px; background: var(--ink); transition: width 0.2s ease-out; }
.track.cut i { background: var(--cut-fill); }
.track.busy i { width: 30%; animation: slide 1.3s ease-in-out infinite alternate; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
.actions .link { margin-inline-start: 8px; }
/* Asked once, after a cleanup that went well. Quieter than the real buttons. */
.review { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 18px; margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--line); }
.review p { flex: 1 0 100%; max-width: none; } /* or a short link fits beside it */
.review .link { padding: 4px 0; }
.review button.link { color: var(--mid); }
@keyframes slide { to { margin-inline-start: 70%; } }

@media (max-width: 560px) {
  dialog { width: 100vw; height: 100dvh; border-radius: 0; border: 0; }
  .actions .link { margin-inline-start: 0; }
  .row a { opacity: 1; }
  .row time { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before { transition: none !important; }
  .track.busy i { animation: none; width: 100%; opacity: 0.4; }
}
`;
})();
