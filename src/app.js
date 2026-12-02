// Build Back app: welcome, one question per screen, then the result.
// All text and rules come from data/programmes.json and data/ui.json.
// Answers live in memory only: nothing is stored or sent anywhere.

import { match } from "./matcher.js";
import { createTranslator } from "./t.js";
import { buildAnswers, toggleMulti, isAnswered, isExclusive } from "./answers.js";

const app = document.getElementById("app");

let settings = null;
let tr = null; // { ui, text, money, lang }

// The only state. Kept in memory; reloading the page starts again.
const state = {
  screen: "welcome", // "welcome" | "question" | "result"
  index: 0, // current question
  selections: {}, // { [questionId]: value | value[] }
  subOpen: false, // the "Other" sub-list is showing
};

// ---------------------------------------------------------------------------
// Small DOM helper: h("p", { class: "x" }, "text", child, ...)
// Text is always set as text, never as HTML.
// ---------------------------------------------------------------------------

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false || c === "") continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function show(...nodes) {
  app.replaceChildren(...nodes);
  // Move focus to the heading so screen readers announce the new screen.
  const heading = app.querySelector("h1, h2");
  if (heading) {
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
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
    render();
  } else {
    history.back();
  }
}

function startAgain() {
  state.selections = {};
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

function renderWelcome() {
  const w = settings.meta.welcome;
  show(
    h("p", { class: "muted small" }, tr.ui("app_name")),
    h("h1", {}, tr.text(w.heading)),
    h("p", {}, tr.text(w.body)),
    h("div", { class: "spacer" }),
    h("div", { class: "footer" },
      h("button", { class: "primary", onclick: () => go("question", 0) }, tr.text(w.button)),
      h("p", { class: "muted small", style: "margin-top:12px" }, tr.text(settings.meta.disclaimer)),
    ),
  );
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

// Interim result screen. Step 4 replaces this with the full result.
function renderResult() {
  const answers = buildAnswers(settings, state.selections);
  const r = match(settings, answers);
  const rs = settings.result_screen;
  const nameOf = (m) => tr.text(m.name);

  const parts = [];
  if (r.get_formal) {
    parts.push(h("div", { class: "card" },
      h("h2", {}, tr.text(settings.get_formal.title)),
      h("p", {}, tr.text(settings.get_formal.intro)),
    ));
  }
  parts.push(h(r.get_formal ? "h2" : "h1", {},
    r.provisional ? tr.ui("result_heading_provisional") : tr.ui("result_heading")));

  if (r.best_match) {
    parts.push(h("div", { class: "card" },
      h("p", { class: "muted small" }, tr.ui("result_best_match")),
      h("p", {}, h("strong", {}, tr.text(rs.wording, { programme: nameOf(r.best_match) }))),
      r.best_match.checks.length
        ? h("p", { class: "small" }, tr.ui("status_possible"), " ", r.best_match.checks.join("; "))
        : null,
    ));
    if (r.runner_up) {
      parts.push(h("div", { class: "card" },
        h("p", { class: "muted small" }, tr.ui("result_runner_up")),
        h("p", {}, tr.text(rs.wording, { programme: nameOf(r.runner_up) })),
      ));
    }
  } else if (r.no_match) {
    parts.push(h("div", { class: "card" },
      h("h2", {}, tr.ui("no_match_heading")),
      h("p", {}, tr.text(r.no_match.message)),
    ));
  }

  parts.push(h("p", { class: "note" }, tr.text(rs.reminder)));
  parts.push(h("div", { class: "spacer" }));
  parts.push(h("div", { class: "footer" },
    h("button", { class: "primary", onclick: startAgain }, tr.ui("nav_start_again")),
  ));
  show(...parts);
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
  } catch (err) {
    console.error(err);
    // ui.json may be what failed to load, so this message cannot come from it.
    show(
      h("p", { class: "loading" }, "We could not load the finder. Check your signal and try again."),
      h("button", { class: "primary", onclick: start }, "Try again"),
    );
  }
}

start();
