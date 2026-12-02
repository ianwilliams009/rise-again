// The home screen (landing page). All words come from the data files:
// settings.meta.welcome (heading, points, button) and settings.meta.landing, the
// programme list and how_it_works, and data/ui.json for interface text.

import { h } from "./dom.js";

// Order of programme cards: loans first, then the guarantee, the voucher, grants.
const TYPE_ORDER = ["loan", "guarantee", "grant_voucher", "grant"];

/**
 * ctx: { settings, tr, onStart, install }
 * install: { available(): boolean, prompt(): Promise } or null.
 * Returns { nodes, mount } — call mount() once the nodes are on the page.
 */
export function homeScreen(ctx) {
  const { settings, tr, onStart } = ctx;
  const meta = settings.meta;
  const w = meta.welcome;
  const l = meta.landing ?? {};

  const heroStart = h("button", { class: "primary on-dark", id: "hero-start", onclick: onStart }, tr.text(w.button));

  const hero = h("section", { class: "hero" },
    h("div", { class: "hero-brand" },
      h("img", { src: "icon.svg", alt: "", width: 40, height: 40 }),
      h("span", {}, tr.ui("app_name")),
      l.dbj
        ? h("img", { class: "hero-dbj", src: l.dbj.logo, alt: tr.text(l.dbj.logo_alt), title: tr.text(l.dbj.text), width: 52, height: 52 })
        : null),
    meta.tagline ? h("p", { class: "hero-tagline" }, tr.text(meta.tagline)) : null,
    h("h1", {}, tr.text(w.heading)),
    w.body ? h("p", { class: "hero-body" }, tr.text(w.body)) : null,
    (w.points ?? []).length
      ? h("ul", { class: "facts" }, w.points.map((f) => h("li", {}, tr.text(f))))
      : null,
    w.start_note ? h("p", { class: "start-note" }, tr.text(w.start_note)) : null,
    heroStart,
    installButton(ctx),
  );

  const parts = [hero];

  if (l.hurricane) {
    parts.push(h("section", { class: "callout" },
      h("div", { class: "note" },
        h("h2", {}, tr.text(l.hurricane.heading)),
        h("p", {}, tr.text(l.hurricane.body)))));
  }

  if ((l.steps ?? []).length) {
    parts.push(h("section", { class: "home-section" },
      h("h2", {}, tr.text(l.steps_heading)),
      h("ol", { class: "steps" }, l.steps.map((s, i) => h("li", {},
        h("span", { class: "step-num", "aria-hidden": "true" }, String(i + 1)),
        h("div", {}, h("h3", {}, tr.text(s.title)), h("p", {}, tr.text(s.body))))))));
  }

  const cards = programmeCards(ctx);
  if (cards.length) {
    parts.push(h("section", { class: "home-section" },
      h("h2", {}, tr.text(l.programmes_heading)),
      l.programmes_intro ? h("p", { class: "muted" }, tr.text(l.programmes_intro)) : null,
      h("div", { class: "carousel", role: "list", tabindex: "0", "aria-label": tr.text(l.programmes_heading) }, cards),
      h("p", { class: "muted small swipe-hint", "aria-hidden": "true" }, tr.ui("landing_programmes_scroll"), " →")));
  }

  if ((l.privacy_points ?? []).length) {
    parts.push(h("section", { class: "home-section privacy" },
      h("h2", {}, tr.text(l.privacy_heading)),
      h("ul", { class: "list ticks" }, l.privacy_points.map((p) => h("li", {}, tr.text(p))))));
  }

  const hiw = settings.how_it_works;
  if (hiw) {
    parts.push(h("section", { class: "home-section" },
      h("h2", {}, tr.text(l.dbj_heading)),
      h("p", {}, tr.text(hiw.summary)),
      h("ol", { class: "list" }, hiw.steps.map((s) => h("li", {}, tr.text(s))))));
  }

  const ctaStart = h("button", { class: "primary", onclick: onStart }, tr.text(w.button));
  parts.push(h("section", { class: "cta" },
    h("h2", {}, tr.text(l.cta_heading)),
    ctaStart));

  parts.push(h("footer", { class: "home-footer" },
    h("p", {}, tr.text(meta.disclaimer)),
    l.draft_note ? h("p", {}, tr.text(l.draft_note)) : null,
    h("p", { class: "home-footer-name" }, tr.ui("app_name"))));

  // Start bar pinned to the bottom while neither Start button is on screen.
  const bar = h("div", { class: "start-bar", hidden: true },
    h("button", { class: "primary", onclick: onStart }, tr.ui("landing_start_bar")));
  parts.push(bar);

  const mount = () => {
    if (!("IntersectionObserver" in window)) return;
    const visible = new Set();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target));
      bar.hidden = visible.size > 0;
    });
    io.observe(heroStart);
    io.observe(ctaStart);
  };

  return { nodes: parts, mount };
}

/** One card per programme and grant, from the data. */
function programmeCards(ctx) {
  const { settings, tr } = ctx;
  const badge = (item) => (item.verified === true
    ? null
    : h("span", { class: "badge" }, tr.text(settings.result_screen.unverified_badge)));
  const rank = (type) => (TYPE_ORDER.indexOf(type) + 1 || TYPE_ORDER.length + 1);

  const programmes = [...settings.programmes]
    .sort((a, b) => rank(a.type) - rank(b.type) || (a.priority ?? 99) - (b.priority ?? 99))
    .map((p) => ({ type: p.type, name: p.name, summary: p.plain_summary, item: p }));
  const grants = (settings.also_available ?? [])
    .map((a) => ({ type: "grant", name: a.name, summary: a.plain_summary, item: a }));

  return [...programmes, ...grants].map(({ type, name, summary, item }) =>
    h("article", { class: `prog-card type-${type}`, role: "listitem" },
      h("p", { class: "prog-type" }, tr.ui(`type_${type}`)),
      h("h3", {}, tr.text(name)),
      h("p", { class: "small" }, tr.text(summary)),
      badge(item)));
}

/** "Add to home screen", shown only when the browser offers it (Android Chrome). */
function installButton(ctx) {
  const { tr, install } = ctx;
  if (!install?.available()) return null;
  const wrap = h("div", { class: "install" },
    h("button", {
      class: "link on-dark",
      onclick: async () => {
        await install.prompt();
        wrap.remove();
      },
    }, tr.ui("landing_install")),
    h("span", { class: "small" }, tr.ui("landing_install_note")));
  return wrap;
}
