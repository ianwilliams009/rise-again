// Text helpers for Rise and Thrive.
//
// Any user-facing text field may be a plain string (English) or an object
// keyed by language code, e.g. {"en": "Start", "ht": "Kòmanse"}
// (settings.i18n.pattern). Read every field through t() so a translation can
// be added later by editing the data files only.
//
// Two sources of text:
//   data/programmes.json  programme, question and result text (per country)
//   data/ui.json          interface text: buttons, headings, status messages
//
// Pure functions, no I/O: runs the same in the browser and in Node.

export const FALLBACK_LANG = "en";

/**
 * Replace {name} placeholders with values from vars. A placeholder with no
 * value is left as it is, so a missing value is visible rather than blank.
 */
export function interpolate(text, vars = {}) {
  return text.replace(/\{(\w+)\}/g, (whole, name) =>
    vars[name] === undefined || vars[name] === null ? whole : String(vars[name]),
  );
}

/**
 * Read a text field in the given language.
 * Falls back to defaultLang, then English, then the first language present.
 * A missing field gives "" so a gap in the data never breaks a screen.
 */
export function t(field, lang = FALLBACK_LANG, vars, defaultLang = FALLBACK_LANG) {
  if (field === null || field === undefined) return "";
  let text;
  if (typeof field === "string") {
    text = field;
  } else if (typeof field === "object" && !Array.isArray(field)) {
    text = field[lang] ?? field[defaultLang] ?? field[FALLBACK_LANG] ?? Object.values(field)[0] ?? "";
  } else {
    text = String(field);
  }
  return vars ? interpolate(text, vars) : text;
}

/**
 * Format a Jamaican dollar amount the way the question labels do:
 * J$500,000 below a million, J$5 million and J$2.5 million above.
 * The words come from data/ui.json so they can be translated.
 */
export function formatJMD(amount, ui, lang = FALLBACK_LANG) {
  if (amount === null || amount === undefined) return "";
  const symbol = t(ui?.currency_symbol ?? "J$", lang);
  const locale = t(ui?.number_locale ?? "en-JM", lang);
  if (amount >= 1_000_000) {
    const millions = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(amount / 1_000_000);
    return t(ui?.amount_millions ?? "{symbol}{n} million", lang, { symbol, n: millions });
  }
  return symbol + new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount);
}

/**
 * Bind the text sources to one language, so screens can write
 *   const { ui, text, money } = createTranslator(settings, uiText, "en");
 *   ui("back")                          -> interface text from data/ui.json
 *   text(question.text)                 -> a field from data/programmes.json
 *   text(rs.wording, { programme })     -> with placeholders filled in
 *   money(5000000)                      -> "J$5 million"
 * A missing ui key returns the key itself and warns once, so a screen still
 * renders on a slow phone; the tests check that keys in use exist.
 */
export function createTranslator(settings, uiText, lang) {
  const defaultLang = settings?.i18n?.default ?? FALLBACK_LANG;
  const active = lang ?? defaultLang;
  const strings = uiText?.strings ?? {};
  const warned = new Set();

  const text = (field, vars) => t(field, active, vars, defaultLang);
  const ui = (key, vars) => {
    if (!(key in strings)) {
      if (!warned.has(key)) {
        warned.add(key);
        if (typeof console !== "undefined") console.warn(`Missing ui text: ${key}`);
      }
      return key;
    }
    return text(strings[key], vars);
  };
  const money = (amount) => formatJMD(amount, strings, active);

  return { lang: active, text, ui, money };
}
