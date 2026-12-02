import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { t, interpolate, formatJMD, createTranslator } from "../src/t.js";

const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const settings = load("../data/programmes.json");
const uiText = load("../data/ui.json");

describe("t()", () => {
  test("a plain string is returned as it is", () => {
    assert.equal(t("Start", "ht"), "Start");
  });

  test("an object picks the language, then the default, then English, then any", () => {
    const f = { en: "Back", ht: "Retounen" };
    assert.equal(t(f, "ht"), "Retounen");
    assert.equal(t(f, "fr"), "Back");
    assert.equal(t({ en: "Back", es: "Atrás" }, "fr", undefined, "es"), "Atrás");
    assert.equal(t({ es: "Atrás" }, "fr"), "Atrás");
  });

  test("a missing field gives empty text, never an error", () => {
    assert.equal(t(undefined), "");
    assert.equal(t(null, "ht"), "");
    assert.equal(t({}, "en"), "");
  });

  test("placeholders are filled, and a missing value stays visible", () => {
    assert.equal(interpolate("I am asking about the DBJ {programme}.", { programme: "ORBIT Loan" }),
      "I am asking about the DBJ ORBIT Loan.");
    assert.equal(interpolate("Hello {name}", {}), "Hello {name}");
    assert.equal(t({ en: "Question {n} of {total}" }, "en", { n: 2, total: 6 }), "Question 2 of 6");
  });
});

describe("formatJMD()", () => {
  const s = uiText.strings;
  test("matches the style of the question labels", () => {
    assert.equal(formatJMD(500000, s), "J$500,000");
    assert.equal(formatJMD(5000000, s), "J$5 million");
    assert.equal(formatJMD(2500000, s), "J$2.5 million");
    assert.equal(formatJMD(50000, s), "J$50,000");
  });

  test("unknown amount gives empty text", () => {
    assert.equal(formatJMD(null, s), "");
  });
});

describe("createTranslator()", () => {
  test("reads ui text, settings text and money in one language", () => {
    const { ui, text, money, lang } = createTranslator(settings, uiText);
    assert.equal(lang, "en");
    assert.equal(ui("nav_back"), "Back");
    assert.equal(ui("nav_progress", { n: 1, total: 6 }), "Question 1 of 6");
    assert.equal(text(settings.meta.welcome.button), "Start");
    assert.equal(text(settings.result_screen.wording, { programme: "ORBIT Loan" }),
      "You may be eligible for: ORBIT Loan");
    assert.equal(money(30000000), "J$30 million");
  });

  test("a translated ui value is used when present", () => {
    const translated = { strings: { ...uiText.strings, nav_back: { en: "Back", ht: "Retounen" } } };
    assert.equal(createTranslator(settings, translated, "ht").ui("nav_back"), "Retounen");
    assert.equal(createTranslator(settings, translated, "es").ui("nav_back"), "Back");
  });

  test("a missing ui key shows the key instead of breaking the screen", () => {
    const { ui } = createTranslator(settings, uiText);
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(ui("no_such_key"), "no_such_key");
    } finally {
      console.warn = warn;
    }
  });
});

// ---------------------------------------------------------------------------
// The text files themselves
// ---------------------------------------------------------------------------

/** Collect every string in a value, with its path. */
function strings(value, path = "") {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

describe("text files", () => {
  test("every ui value is non-empty text, or a language object with English", () => {
    for (const [key, value] of Object.entries(uiText.strings)) {
      if (typeof value === "string") {
        assert.ok(value.trim(), `${key} is empty`);
      } else {
        assert.ok(value && typeof value.en === "string" && value.en.trim(), `${key} has no English text`);
      }
    }
  });

  test("translations keep the same placeholders as English", () => {
    const names = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [key, value] of Object.entries(uiText.strings)) {
      if (typeof value !== "object") continue;
      for (const [lang, text] of Object.entries(value)) {
        assert.deepEqual(names(text), names(value.en), `${key}.${lang}`);
      }
    }
  });

  // Text a user can see. Background notes for the team (meta, matcher,
  // matching_notes, rules_reference, verify) are left out: they quote the
  // banned words in order to forbid them.
  const userFacing = [
    ["ui", uiText.strings],
    ["welcome", settings.meta.welcome],
    ["disclaimer", settings.meta.disclaimer],
    ["tagline", settings.meta.tagline],
    ["landing", settings.meta.landing],
    ["how_it_works_summary", settings.how_it_works.summary],
    ["how_it_works", settings.how_it_works.steps],
    ["questions", settings.questions.map(({ text, help, options }) => ({ text, help, options }))],
    ["programmes", settings.programmes.map(({ name, plain_summary, tracks, how_to_access }) =>
      ({ name, plain_summary, tracks, how_to_access }))],
    ["also_available", settings.also_available.map(({ name, label, plain_summary, schemes }) =>
      ({ name, label, plain_summary, schemes }))],
    ["no_match_paths", settings.no_match_paths.map(({ message }) => message)],
    ["result_screen", settings.result_screen],
    ["get_formal", { ...settings.get_formal, support: { ...settings.get_formal.support, note: undefined, verify: undefined } }],
    ["typical_documents", settings.typical_documents],
  ];

  test("no user-facing text says 'qualify' or 'approved'", () => {
    const banned = /\b(you qualify|qualif(y|ies|ied)|approved|guaranteed approval)\b/i;
    for (const [source, value] of userFacing) {
      for (const [path, text] of strings(value, source)) {
        assert.doesNotMatch(text, banned, `${path}: "${text}"`);
      }
    }
  });

  test("no user-facing text asks for something on the never_ask list", () => {
    const fields = settings.personal_data.optional_contact_step.fields.map((f) => f.label);
    const neverAsk = settings.personal_data.never_ask.map((s) => s.toLowerCase());
    for (const label of fields) {
      assert.ok(!neverAsk.includes(label.toLowerCase()), `contact field asks for ${label}`);
    }
  });
  test("the home screen has every piece of text it reads", () => {
    const l = settings.meta.landing;
    for (const key of ["steps_heading", "programmes_heading", "privacy_heading", "dbj_heading", "cta_heading"]) {
      assert.ok(t(l[key]), `meta.landing.${key} is missing`);
    }
    assert.ok(l.steps.every((s) => t(s.title) && t(s.body)), "each step needs a title and body");
    for (const key of ["landing_start_bar", "landing_install", "landing_install_note", "landing_programmes_scroll"]) {
      assert.ok(key in uiText.strings, `ui.json is missing ${key}`);
    }
    const types = new Set([...settings.programmes.map((p) => p.type), "grant"]);
    for (const type of types) assert.ok(`type_${type}` in uiText.strings, `ui.json is missing type_${type}`);
  });
});
