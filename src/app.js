// Rise & Thrive app: splash, home screen, one question per screen, then the result.
// All text and rules come from data/programmes.json and data/ui.json.
// Answers live in memory only: nothing is stored or sent anywhere.

import { match } from "./matcher.js";
import { createTranslator } from "./t.js";
import { buildAnswers, toggleMulti, isAnswered, isExclusive } from "./answers.js";
import { h } from "./dom.js";
import { resultScreen } from "./result-view.js";
import { homeScreen } from "./home-view.js";

const app = document.getElementById("app");

let settings = null;
let tr = null; // { ui, text, money, lang }

// The only state. Kept in memory; reloading the page starts again.
const state = {
  screen: "welcome", // "welcome" | "question" | "result"
  index: 0, // current question
  selections: {}, // { [questionId]: value | value[] }
  subOpen: false, // the "Other" sub-list is showing
  parish: null, // chosen on the result screen to filter lenders
  ticks: new Set(), // Get formal checklist items ticked
  // Optional name and phone, typed after the result, used only to fill in
  // lender emails. Memory only: never stored, never sent by the app.
  contact: null,
  contactDecided: false, // filled in or skipped, so later Email taps go straight through
};

// ---------------------------------------------------------------------------
// Screen transitions. The old screen slides out, then the new one slides in:
// forward moves left (new screen from the right), Back moves right; home and
// result fade. Only when the screen changes, not when an answer is ticked.
// Taps are blocked while a screen is leaving, so a quick double tap cannot
// answer the next question by accident. Off when the phone asks for reduced
// motion: the screen just swaps.
// ---------------------------------------------------------------------------

const MOTION = {
  outMs: 200, // old screen leaves
  inMs: 460, // new question arrives
  fadeInMs: 520, // home and result arrive
  slidePx: 56,
  cardMs: 480, // each result card
  cardGapMs: 90, // delay between result cards
};
const EASE_IN = "cubic-bezier(.4,0,1,1)";
const EASE_OUT = "cubic-bezier(.16,.84,.3,1)";

let direction = "forward"; // "forward" | "back" | "fade"
let lastScreen = null;
let running = []; // animations started here
let pending = null; // a screen waiting for the old one to leave
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canAnimate = () => !reduceMotion.matches && typeof app.animate === "function";

// While a screen is leaving, ignore every tap on it (belt and braces with inert).
app.addEventListener("click", (e) => {
  if (app.inert) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

function stopRunning() {
  running.forEach((anim) => anim.cancel());
  running = [];
}

/** How the old screen leaves and the new one arrives, for this move. */
function moves(toScreen) {
  const fade = direction === "fade" || toScreen !== "question" || lastScreen?.startsWith("welcome") || lastScreen?.startsWith("result");
  if (fade) {
    return {
      out: [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-8px)" }],
      in: [{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }],
      inMs: MOTION.fadeInMs,
    };
  }
  const sign = direction === "back" ? 1 : -1; // forward: old goes left, new comes from the right
  const d = MOTION.slidePx;
  return {
    out: [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${sign * d}px)` }],
    in: [{ opacity: 0, transform: `translateX(${-sign * d}px)` }, { opacity: 1, transform: "none" }],
    inMs: MOTION.inMs,
  };
}

/**
 * Put nodes on screen. Returns a promise that settles once they are in place
 * (straight away when there is no transition), for code that needs the new
 * screen in the page, such as the home screen's start bar.
 */
function show(...nodes) {
  const screenKey = `${state.screen}:${state.index}:${state.subOpen}`;
  const changed = screenKey !== lastScreen;
  const animate = changed && lastScreen !== null && canAnimate() && app.childElementCount > 0;
  const m = animate ? moves(state.screen) : null;
  const toScreen = state.screen;
  lastScreen = screenKey;
  direction = "forward";

  if (pending) pending.cancel();
  stopRunning();

  const place = () => {
    app.classList.toggle("home", toScreen === "welcome");
    app.replaceChildren(...nodes);
    if (changed) {
      // Move focus to the heading so screen readers announce the new screen.
      const heading = app.querySelector("h1, h2");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
      }
      window.scrollTo(0, 0);
    }
  };

  if (!animate) {
    place();
    return Promise.resolve();
  }

  // Old screen leaves; taps are ignored until the new one has arrived.
  app.inert = true;
  const out = app.animate(m.out, { duration: MOTION.outMs, easing: EASE_IN, fill: "forwards" });
  running.push(out);
  return new Promise((resolve) => {
    let cancelled = false;
    pending = { cancel: () => { cancelled = true; app.inert = false; resolve(); } };
    // If the phone pauses animations (app in the background), swap anyway.
    const safety = new Promise((r) => setTimeout(r, MOTION.outMs + 250));
    Promise.race([out.finished.catch(() => null), safety]).then(() => {
      if (cancelled || pending === null) return;
      pending = null;
      out.cancel();
      place();
      running.push(app.animate(m.in, { duration: m.inMs, easing: EASE_OUT }));
      if (toScreen === "result") {
        // Let the result cards arrive one after another.
        [...app.children].slice(0, 10).forEach((el, i) => {
          running.push(el.animate([{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }],
            { duration: MOTION.cardMs, delay: 120 + i * MOTION.cardGapMs, easing: EASE_OUT, fill: "backwards" }));
        });
      }
      app.inert = false;
      resolve();
    });
  });
}

// ---------------------------------------------------------------------------
// Navigation. Each screen is a history entry, so the phone's back button
// moves back one question instead of leaving the finder.
// ---------------------------------------------------------------------------

function go(screen, index = 0, { replace = false } = {}) {
  state.screen = screen;
  state.index = index;
  state.subOpen = false;
  const entry = { screen, index };
  if (replace) history.replaceState(entry, "");
  else history.pushState(entry, "");
  render();
}

window.addEventListener("popstate", (e) => {
  const s = e.state ?? { screen: "welcome", index: 0 };
  direction = "back";
  state.screen = s.screen;
  state.index = s.index;
  state.subOpen = false;
  render();
});

function next() {
  const last = settings.questions.length - 1;
  if (state.index < last) go("question", state.index + 1);
  else go("result");
}

function back() {
  if (state.subOpen) {
    state.subOpen = false;
    direction = "back";
    render();
  } else {
    history.back();
  }
}

function startAgain() {
  state.selections = {};
  state.parish = null;
  state.ticks = new Set();
  state.contact = null;
  state.contactDecided = false;
  direction = "fade";
  go("welcome", 0);
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

function render() {
  if (state.screen === "question") renderQuestion();
  else if (state.screen === "result") renderResult();
  else renderWelcome();
}

// The home screen (landing page): see src/home-view.js.
function renderWelcome() {
  const home = homeScreen({ settings, tr, onStart: () => go("question", 0), install });
  show(...home.nodes).then(home.mount);
}

function renderQuestion() {
  const questions = settings.questions;
  const q = questions[state.index];
  const n = state.index + 1;
  const total = questions.length;
  const chosen = state.selections[q.id];

  const topbar = h("div", { class: "topbar" },
    h("button", { class: "link", onclick: back }, tr.ui("nav_back")),
    h("span", { class: "progress-text" }, tr.ui("nav_progress", { n, total })),
  );
  const progress = h("div", {
    class: "progress", role: "progressbar", "aria-label": tr.ui("nav_progress_label"),
    "aria-valuemin": 0, "aria-valuemax": total, "aria-valuenow": n,
  }, h("span", { style: `width:${(n / total) * 100}%` }));

  // "Other" opened: show its sub-options as a single choice.
  const parent = q.options.find((o) => o.opens && state.subOpen);
  if (parent) {
    show(topbar, progress,
      h("h2", {}, tr.ui("question_other_heading")),
      h("p", { class: "help" }, tr.ui("question_choose_one")),
      optionList(parent.opens, (o) => o.value === chosen, (o) => {
        state.selections[q.id] = o.value;
        next();
      }, false),
    );
    return;
  }

  if (q.multi_select) {
    const list = Array.isArray(chosen) ? chosen : [];
    const acks = q.options
      .filter((o) => o.acknowledgement && list.includes(o.value))
      .map((o) => h("p", { class: "note", role: "status" }, tr.text(o.acknowledgement)));

    show(topbar, progress,
      h("h2", {}, tr.text(q.text)),
      h("p", { class: "help" }, tr.text(q.help) || tr.ui("question_choose_any")),
      optionList(q.options, (o) => list.includes(o.value), (o) => {
        state.selections[q.id] = toggleMulti(q, list, o.value);
        renderQuestion();
        // Keep focus on the option just tapped after re-rendering.
        app.querySelector(`[data-value="${CSS.escape(String(o.value))}"]`)?.focus();
      }, true, q),
      ...acks,
      h("div", { class: "spacer" }),
      h("div", { class: "footer" },
        h("button", { class: "primary", disabled: !isAnswered(q, list), onclick: next }, tr.ui("nav_continue")),
      ),
    );
    return;
  }

  // Single choice: tapping an option moves straight on.
  const childValues = new Set(q.options.flatMap((o) => (o.opens ?? []).map((c) => c.value)));
  show(topbar, progress,
    h("h2", {}, tr.text(q.text)),
    q.help ? h("p", { class: "help" }, tr.text(q.help)) : h("p", { class: "help" }, tr.ui("question_choose_one")),
    optionList(q.options,
      (o) => o.value === chosen || (o.opens && childValues.has(chosen)),
      (o) => {
        if (o.opens) {
          state.subOpen = true;
          renderQuestion();
          return;
        }
        state.selections[q.id] = o.value;
        next();
      }, false),
  );
}

/** A list of large tap targets. Multi-choice options are toggle buttons. */
function optionList(options, isChosen, onTap, multi, question) {
  return h("ul", { class: "options" },
    options.map((o) => {
      const on = Boolean(isChosen(o));
      const exclusive = multi && question && isExclusive(question, o);
      return h("li", {},
        h("button", {
          class: `option ${multi && !exclusive ? "multi" : "single"}`,
          "aria-pressed": String(on),
          "data-value": String(o.value),
          onclick: () => onTap(o),
        },
        h("span", { class: "mark", "aria-hidden": "true" }, on ? "✓" : ""),
        h("span", {}, tr.text(o.label)),
        o.opens ? h("span", { class: "opens", "aria-hidden": "true" }, "›") : null,
        ),
      );
    }),
  );
}

// The result screen: see src/result-view.js.
function renderResult() {
  const answers = { ...buildAnswers(settings, state.selections), parish: state.parish };
  const result = match(settings, answers);
  show(...resultScreen({ settings, tr, result, answers, state, onStartAgain: startAgain }));
}

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------

async function loadJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function start() {
  try {
    const [s, uiText] = await Promise.all([loadJSON("data/programmes.json"), loadJSON("data/ui.json")]);
    settings = s;
    tr = createTranslator(settings, uiText);
    document.documentElement.lang = tr.lang;
    document.title = tr.ui("app_name");
    state.selections = {};
    go("welcome", 0, { replace: true });
    watchNetwork();
    hideSplash();
  } catch (err) {
    console.error(err);
    // ui.json may be what failed to load, so this message cannot come from it.
    show(
      h("p", { class: "loading" }, "We could not load the finder. Check your signal and try again."),
      h("button", { class: "primary", onclick: start }, "Try again"),
    );
    hideSplash();
  }
}

// ---------------------------------------------------------------------------
// Splash and "Add to home screen"
// ---------------------------------------------------------------------------

// Keep the splash up long enough to be seen (it is drawn before any script
// runs), then fade it. Opening again from the cache is near-instant, so the
// minimum keeps the brand moment without slowing a weak-signal first load.
// First open: storm scene, dissolve, sunrise and arrow. Later opens: the short
// logo animation only (index.html adds .splash-short; see styles.css).
const SPLASH_SHORT = document.documentElement.classList.contains("splash-short");
const SPLASH_MIN_MS = SPLASH_SHORT ? 2200 : 4200;
const INTRO_KEY = "rt-intro-seen";

function hideSplash() {
  const splash = document.getElementById("splash");
  if (!splash || splash.classList.contains("splash-out")) return;
  const wait = Math.max(0, SPLASH_MIN_MS - performance.now());
  setTimeout(() => {
    // Remember the full intro has played. Only this marker is stored.
    try { localStorage.setItem(INTRO_KEY, "1"); } catch { /* storage blocked: intro plays again, harmless */ }
    splash.classList.add("splash-out");
    splash.addEventListener("transitionend", () => splash.remove(), { once: true });
    setTimeout(() => splash.remove(), 1200); // in case transitions are off
  }, wait);
}

// Android Chrome offers to install the app; keep the offer so the home screen
// can show an "Add to home screen" button. Not shown once installed.
let installEvent = null;
const install = {
  available: () => Boolean(installEvent) && !matchMedia("(display-mode: standalone)").matches,
  prompt: async () => {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice.catch(() => null);
    installEvent = null;
  },
};
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e;
  if (state.screen === "welcome" && settings && window.scrollY < 40) render();
});
window.addEventListener("appinstalled", () => { installEvent = null; });

// ---------------------------------------------------------------------------
// Offline support
// ---------------------------------------------------------------------------

/** A small bar at the top saying when the phone is offline, and when it is back. */
function watchNetwork() {
  if (document.getElementById("net")) return;
  const bar = h("div", { id: "net", class: "net", role: "status", hidden: true });
  document.body.prepend(bar);
  let timer;
  const update = (online, announceBack) => {
    clearTimeout(timer);
    if (!online) {
      bar.textContent = tr.ui("network_offline");
      bar.className = "net offline";
      bar.hidden = false;
    } else if (announceBack) {
      bar.textContent = tr.ui("network_back_online");
      bar.className = "net online";
      bar.hidden = false;
      timer = setTimeout(() => { bar.hidden = true; }, 3000);
    } else {
      bar.hidden = true;
    }
  };
  window.addEventListener("offline", () => update(false));
  window.addEventListener("online", () => update(true, true));
  update(navigator.onLine, false);
}

// The service worker (sw.js) keeps a copy of the finder so it opens and works
// with no signal after the first visit.
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => console.warn("Offline support unavailable", err));
  });
}

start();
