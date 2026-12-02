// The result screen. Sections appear in the order of
// settings.result_screen.sections; Get formal sits above them for
// unregistered users. All text comes from the data files.

import { h, external } from "./dom.js";
import { allPass } from "./matcher.js";
import {
  programmeById, alsoById, partnersFor, documentsFor, termsFor, getFormalExtras, shareText, whatsappLink,
  emailDraft, mailtoLink, cleanContact, supportPartners, supportDraft, whatsappTo,
} from "./result.js";

/**
 * ctx: { settings, tr, result, answers, state, onStartAgain }
 * state.parish and state.ticks (a Set) live in memory only.
 * Returns the nodes for the screen.
 */
export function resultScreen(ctx) {
  const { settings, tr, result: r } = ctx;
  const rs = settings.result_screen;
  const parts = [];

  if (r.get_formal) parts.push(getFormalPanel(ctx));

  parts.push(h(r.get_formal ? "h2" : "h1", { id: "results-heading" },
    r.provisional ? tr.ui("result_heading_provisional") : tr.ui("result_heading")));

  if (!r.best_match) {
    parts.push(noMatchSection(ctx));
  } else {
    for (const id of rs.sections) {
      const build = SECTIONS[id];
      const node = build ? build(ctx) : null;
      if (node) parts.push(node);
    }
  }
  if (!r.best_match) parts.push(SECTIONS.reminder(ctx));

  parts.push(actions(ctx));
  return parts;
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

const badge = (ctx, item) =>
  item && item.verified !== true
    ? h("span", { class: "badge" }, ctx.tr.text(ctx.settings.result_screen.unverified_badge))
    : null;

const list = (items, cls) => (items.length ? h("ul", { class: cls ?? "list" }, items.map((i) => h("li", {}, i))) : null);

/** A card for a matched programme. m is a matcher match; level is the heading tag. */
function programmeCard(ctx, m, { label, level = "h2", detail = true }) {
  const { tr, settings, result: r } = ctx;
  const p = programmeById(settings, m.id);
  const name = tr.text(m.name);
  return h("section", { class: "card" },
    label ? h("p", { class: "eyebrow" }, label) : null,
    h(level, { class: "card-title" }, tr.text(settings.result_screen.wording, { programme: name })),
    badge(ctx, m),
    r.provisional && m.needs_registration !== undefined
      ? h("p", { class: "status" }, m.needs_registration ? tr.ui("status_needs_registration") : tr.ui("status_available_now"))
      : null,
    p?.plain_summary ? h("p", {}, tr.text(p.plain_summary)) : null,
    m.checks?.length
      ? h("div", { class: "note small" }, h("p", {}, tr.ui("status_possible")), list(m.checks.map((c) => tr.text(c))))
      : null,
    detail ? termsBlock(ctx, p) : null,
  );
}

function termsBlock(ctx, p) {
  const { tr } = ctx;
  const lines = termsFor(p, tr);
  const tracks = (p?.tracks ?? []).map((t) => h("span", {}, h("strong", {}, tr.text(t.label)), ": ", tr.text(t.use)));
  if (!lines.length && !tracks.length) return null;
  return h("div", { class: "terms" },
    lines.length ? h("h3", {}, tr.ui("result_terms")) : null,
    list(lines),
    tracks.length ? h("h3", {}, tr.ui("terms_tracks")) : null,
    list(tracks),
  );
}

function grantCard(ctx, a) {
  const { tr } = ctx;
  return h("section", { class: "card grant" },
    h("p", { class: "eyebrow" }, tr.text(a.label)),
    h("h3", { class: "card-title" }, tr.text(a.name)),
    badge(ctx, a),
    h("p", {}, h("strong", {}, tr.ui("grant_heading"))),
    h("p", {}, tr.text(a.plain_summary)),
    list((a.schemes ?? []).map((s) =>
      h("span", {}, tr.ui("grant_scheme", { name: tr.text(s.name), amount: tr.money(s.max_value_jmd) }),
        s.for ? h("span", { class: "muted small block" }, tr.text(s.for)) : null))),
    h("p", { class: "small muted" }, tr.ui("grant_not_dbj")),
    a.apply ? h("p", {}, external(a.apply, tr.ui("grant_apply"))) : null,
  );
}

/** A card for a programme that is not the matcher's pick (e.g. the voucher on Get formal). */
function plainProgrammeCard(ctx, p) {
  const { tr } = ctx;
  return h("section", { class: "card" },
    h("h3", { class: "card-title" }, tr.text(p.name)),
    badge(ctx, p),
    h("p", {}, tr.text(p.plain_summary)),
    list(termsFor(p, ctx.tr)),
    (p.sources ?? [])[0] ? h("p", { class: "small" }, external(p.sources[0], p.sources[0])) : null,
  );
}

// ---------------------------------------------------------------------------
// Sections, keyed by the ids in result_screen.sections
// ---------------------------------------------------------------------------

const SECTIONS = {
  best_match: (ctx) => programmeCard(ctx, ctx.result.best_match, { label: ctx.tr.ui("result_best_match") }),

  why_it_fits: (ctx) => {
    const met = ctx.result.best_match.met ?? [];
    if (!met.length) return null;
    return h("section", { class: "section" },
      h("h3", {}, ctx.tr.ui("result_why_it_fits")),
      list(met.map((m) => ctx.tr.text(m)), "list ticks"));
  },

  runner_up: (ctx) => {
    const { result: r, tr } = ctx;
    if (!r.runner_up) return null;
    const others = r.others ?? [];
    return h("div", {},
      programmeCard(ctx, r.runner_up, { label: tr.ui("result_runner_up"), level: "h3", detail: false }),
      others.length
        ? h("details", { class: "card" },
          h("summary", {}, tr.ui("result_others")),
          others.map((m) => programmeCard(ctx, m, { level: "h3", detail: false })))
        : null,
    );
  },

  guarantee_note: (ctx) => {
    const { result: r, tr, settings } = ctx;
    const gn = settings.result_screen.guarantee_note;
    const addOn = r.add_ons.find((a) => a.id === gn.programme);
    if (!addOn) return null;
    const p = programmeById(settings, addOn.id);
    // The note shows on every loan result (guarantee_note.show); the tier
    // figures only where the guarantee is listed as pairing with the loan.
    const tier = addOn.pairs ? addOn.tier : null;
    return h("section", { class: "note" },
      h("h3", {}, tr.ui("guarantee_heading")),
      h("p", {}, tr.text(gn.text)),
      tier
        ? h("p", { class: "small" }, tr.ui("guarantee_tier",
          { label: tr.text(tier.label), pct: tier.cover_pct, amount: tr.money(tier.max_loan_jmd) }))
        : null,
      p?.how_to_access ? h("p", { class: "small" }, tr.text(p.how_to_access)) : null,
      badge(ctx, addOn),
    );
  },

  also_available: (ctx) => {
    const items = ctx.result.also_available.map((a) => alsoById(ctx.settings, a.id)).filter(Boolean);
    if (!items.length) return null;
    return h("div", {}, h("h2", { class: "section-title" }, ctx.tr.ui("result_also_available")),
      items.map((a) => grantCard(ctx, a)));
  },

  where_to_go: (ctx) => {
    const { settings, tr, result: r, state } = ctx;
    const best = r.best_match;
    const p = programmeById(settings, best.id);
    const hiw = settings.how_it_works;
    const pf = settings.result_screen.parish_filter;
    const hasLenders = (p?.apply_through ?? []).length > 0;

    const lenders = h("div", { id: "lenders" });
    const fill = () => lenders.replaceChildren(...lenderGroups(ctx));
    ctx.refreshLenders = fill;
    fill();

    const select = h("select", {
      id: "parish",
      onchange: (e) => {
        state.parish = e.target.value || null;
        fill();
      },
    },
    h("option", { value: "" }, tr.ui("where_parish_any")),
    (pf.options ?? []).map((name) => h("option", { value: name, selected: state.parish === name }, name)));

    return h("section", { class: "section", id: "where" },
      h("h2", { class: "section-title" }, tr.ui("result_where_to_go")),
      r.routing ? h("div", { class: "note" }, h("h3", {}, tr.ui("where_routing_heading")), h("p", {}, tr.text(r.routing.message))) : null,
      hasLenders
        ? h("div", { class: "card" },
          h("h3", {}, tr.ui("result_what_to_say")),
          h("p", { class: "say" }, tr.text(settings.result_screen.what_to_say, { programme: tr.text(best.name) })))
        : null,
      hasLenders ? h("label", { for: "parish", class: "label" }, tr.text(pf.text)) : null,
      hasLenders ? select : null,
      hasLenders ? lenders : null,
      hasLenders
        ? h("details", { class: "card" },
          h("summary", {}, tr.ui("result_how_it_works")),
          h("p", {}, tr.text(hiw.summary)),
          h("ol", { class: "list" }, hiw.steps.map((s) => h("li", {}, tr.text(s)))))
        : null,
    );
  },

  what_to_bring: (ctx) => {
    const { settings, tr, result: r } = ctx;
    return h("section", { class: "section" },
      h("h2", { class: "section-title" }, tr.ui("result_what_to_bring")),
      list(documentsFor(settings, r.best_match.id).map((d) => tr.text(d))),
      h("h3", {}, tr.ui("result_heads_up")),
      list((settings.result_screen.heads_up ?? []).map((x) => tr.text(x))),
    );
  },

  // Off until personal_data.optional_contact_step.enabled and DBJ approves the wording.
  contact_step: () => null,

  reminder: (ctx) => h("p", { class: "note reminder" }, ctx.tr.text(ctx.settings.result_screen.reminder)),

  source: (ctx) => {
    const { settings, tr, result: r } = ctx;
    const p = programmeById(settings, r.best_match.id);
    if (!p?.sources?.length) return null;
    return h("details", { class: "card small" },
      h("summary", {}, tr.ui("result_sources")),
      list(p.sources.map((s) => external(s, s)), "list links"),
      p.last_checked ? h("p", { class: "muted" }, tr.ui("result_last_checked", { date: p.last_checked })) : null,
      p.checked_against ? h("p", { class: "muted" }, tr.ui("result_checked_against", { what: tr.text(p.checked_against) })) : null,
    );
  },
};

function lenderGroups(ctx) {
  const { settings, tr, result: r, state } = ctx;
  const groups = partnersFor(settings, r.best_match.id, { kindOrder: r.partner_kind_order, parish: state.parish });
  const out = [];
  const emailOf = Object.fromEntries((settings.partners?.list ?? []).map((p) => [p.id, p.email ?? null]));
  // Concept only: addresses marked email_is_test are labelled so nobody mistakes them for real ones.
  const testEmail = new Set((settings.partners?.list ?? []).filter((p) => p.email && p.email_is_test).map((p) => p.id));
  if (state.parish && !groups.some((g) => g.partners.some((p) => p.local))) {
    out.push(h("p", { class: "small muted" }, tr.ui("where_no_lenders")));
  }
  if (groups.length) {
    out.push(h("p", { class: "small muted" }, tr.ui("where_email_note")));
    if (groups.some((g) => g.partners.some((p) => testEmail.has(p.id)))) {
      out.push(h("p", { class: "small test-note" }, tr.ui("where_test_email_note")));
    }
    const summary = contactSummary(ctx);
    if (summary) out.push(summary);
  }
  const draftFor = (p) => emailDraft(settings, {
    result: r, selections: state.selections, partner: { name: p.name, email: emailOf[p.id] }, contact: state.contact, tr,
  });
  groups.forEach((g, i) => {
    out.push(h("details", { class: "card lenders", open: i === 0 },
      h("summary", {}, tr.ui(`where_lender_kind_${g.kind}`), " ",
        h("span", { class: "muted small" }, tr.ui("where_count", { n: g.partners.length }))),
      h("ul", { class: "lender-list" }, g.partners.map((p) => {
        const draft = draftFor(p);
        return h("li", {},
          h("span", { class: "lender-name" },
            p.name,
            p.local ? h("span", { class: "tag" }, tr.ui("where_local")) : null,
            p.confirmed ? h("span", { class: "tag" }, tr.ui("where_listed")) : null,
            testEmail.has(p.id) ? h("span", { class: "tag test" }, tr.ui("where_test_email")) : null),
          h("a", {
            class: "email-link",
            href: mailtoLink(draft),
            "aria-label": tr.ui("where_email_label", { lender: p.name }),
            onclick: (e) => {
              // First Email tap: offer to fill in name and phone, then open the draft.
              if (state.contactDecided) return;
              e.preventDefault();
              openContactSheet(ctx, () => { window.location.href = mailtoLink(draftFor(p)); });
            },
          }, tr.ui("where_email")));
      })),
    ));
  });
  return out;
}

// ---------------------------------------------------------------------------
// Get formal, no match, actions
// ---------------------------------------------------------------------------

function getFormalPanel(ctx) {
  const { settings, tr, state, answers } = ctx;
  const gf = settings.get_formal;
  const total = gf.checklist.length;
  const progress = h("p", { class: "muted small", "aria-live": "polite" });
  const updateProgress = () => {
    progress.textContent = tr.ui("get_formal_progress", { done: state.ticks.size, total });
  };
  updateProgress();

  const items = gf.checklist.map((item) => {
    const btn = h("button", {
      class: "option multi",
      "aria-pressed": String(state.ticks.has(item.id)),
      onclick: () => {
        if (state.ticks.has(item.id)) state.ticks.delete(item.id);
        else state.ticks.add(item.id);
        const on = state.ticks.has(item.id);
        btn.setAttribute("aria-pressed", String(on));
        btn.querySelector(".mark").textContent = on ? "✓" : "";
        updateProgress();
      },
    },
    h("span", { class: "mark", "aria-hidden": "true" }, state.ticks.has(item.id) ? "✓" : ""),
    h("span", {},
      tr.text(item.label),
      item.optional ? h("span", { class: "tag" }, tr.ui("get_formal_optional")) : null,
      item.where ? h("span", { class: "muted small block" }, tr.ui("get_formal_where", { place: tr.text(item.where) })) : null,
      item.note ? h("span", { class: "muted small block" }, tr.text(item.note)) : null));
    return h("li", {}, btn);
  });

  const extras = getFormalExtras(settings, answers, allPass).map((x) =>
    x.schemes ? grantCard(ctx, x) : plainProgrammeCard(ctx, x));

  return h("section", { class: "get-formal" },
    h("h1", {}, tr.text(gf.title)),
    h("p", {}, tr.text(gf.intro)),
    progress,
    h("ul", { class: "options" }, items),
    h("p", { class: "note" }, tr.text(gf.encouragement)),
    supportBlock(ctx),
    extras,
    h("button", {
      class: "primary",
      onclick: () => document.getElementById("results-heading")?.scrollIntoView({ behavior: "smooth" }),
    }, tr.ui("get_formal_see_options")),
  );
}

/**
 * Help to get formal: one card per support organisation (get_formal.support),
 * each with Email and WhatsApp buttons that open a draft in the person's own
 * app. Built when tapped, so it lists the checklist steps ticked by then.
 */
function supportBlock(ctx) {
  const { settings, tr, result, state } = ctx;
  const support = settings.get_formal.support;
  const orgs = supportPartners(settings);
  if (!support || !orgs.length) return null;

  const draft = (org, channel) => supportDraft(settings, {
    result, selections: state.selections, ticks: state.ticks, org, contact: state.contact, tr, channel,
  });

  const card = (org) => {
    const email = h("a", {
      class: "email-link",
      href: mailtoLink(draft(org, "email")),
      "aria-label": tr.ui("support_email_label", { org: tr.text(org.name) }),
      onclick: (e) => {
        if (state.contactDecided) {
          e.currentTarget.href = mailtoLink(draft(org, "email"));
          return;
        }
        // First Email tap: offer to fill in name and phone, then open the draft.
        e.preventDefault();
        openContactSheet(ctx, () => { window.location.href = mailtoLink(draft(org, "email")); });
      },
    }, tr.ui("support_email"));
    const whatsapp = h("a", {
      class: "email-link",
      href: whatsappTo(org.whatsapp, draft(org, "whatsapp").body),
      target: "_blank", rel: "noopener noreferrer",
      "aria-label": tr.ui("support_whatsapp_label", { org: tr.text(org.name) }),
      onclick: (e) => { e.currentTarget.href = whatsappTo(org.whatsapp, draft(org, "whatsapp").body); },
    }, tr.ui("support_whatsapp"));

    return h("div", { class: "card support-card" },
      h("h3", {}, tr.text(org.name)),
      badge(ctx, org),
      h("p", { class: "small" }, tr.text(org.helps_with)),
      org.website ? h("p", { class: "small" }, external(org.website, tr.ui("support_website"))) : null,
      h("div", { class: "support-actions" }, email, whatsapp));
  };

  return h("section", { class: "support" },
    h("h2", { class: "section-title" }, tr.text(support.heading)),
    h("p", {}, tr.text(support.intro)),
    orgs.map(card),
    h("p", { class: "small muted" }, tr.text(support.send_note)));
}

function noMatchSection(ctx) {
  const { settings, tr, result: r } = ctx;
  const nm = r.no_match;
  if (!nm) return null;
  const suggested = (nm.suggest ?? []).map((id) => programmeById(settings, id)).filter(Boolean);
  return h("section", {},
    h("div", { class: "card" },
      h("h2", { class: "card-title" }, tr.ui("no_match_heading")),
      h("p", {}, tr.text(nm.message)),
      nm.contact ? h("p", {}, external(nm.contact, tr.ui("no_match_contact"))) : null),
    suggested.length ? h("h2", { class: "section-title" }, tr.ui("result_suggested")) : null,
    suggested.map((p) => plainProgrammeCard(ctx, p)),
  );
}

function actions(ctx) {
  const { settings, tr, result: r, onStartAgain } = ctx;
  const hasLenders = r.best_match && (programmeById(settings, r.best_match.id)?.apply_through ?? []).length > 0;
  return h("div", { class: "actions" },
    h("a", { class: "primary", href: whatsappLink(shareText(settings, r, tr)), target: "_blank", rel: "noopener noreferrer" },
      tr.ui("action_share")),
    hasLenders
      ? h("button", {
        class: "secondary",
        onclick: () => {
          document.getElementById("where")?.scrollIntoView({ behavior: "smooth" });
          document.getElementById("parish")?.focus({ preventScroll: true });
        },
      }, tr.ui("action_find_partner"))
      : null,
    h("button", { class: "secondary", onclick: onStartAgain }, tr.ui("nav_start_again")),
  );
}

// ---------------------------------------------------------------------------
// Optional name and phone for lender emails
// Held in state.contact (memory only). Never stored, never sent by the app,
// never in the WhatsApp text. Used only to fill in the email draft.
// ---------------------------------------------------------------------------

/** One line above the lenders once the person has filled in or skipped. */
function contactSummary(ctx) {
  const { tr, state } = ctx;
  if (!state.contactDecided) return null;
  const c = state.contact;
  const details = [c?.name, c?.phone].filter(Boolean).join(", ");
  const change = h("button", { class: "link inline", onclick: () => openContactSheet(ctx) },
    details ? tr.ui("contact_edit") : tr.ui("contact_add"));
  return details
    ? h("p", { class: "small contact-summary" }, tr.ui("contact_using", { details }), " ", change)
    : h("p", { class: "small contact-summary" }, change);
}

/**
 * A sheet asking for name and phone, both optional. "Fill in my email" or
 * "Skip" records the choice and calls onDone (which opens the draft).
 * Closing it any other way (Esc, back) does nothing.
 */
function openContactSheet(ctx, onDone) {
  const { tr, state } = ctx;
  const nameInput = h("input", {
    id: "contact-name", type: "text", autocomplete: "name", maxlength: 80,
    autocapitalize: "words", enterkeyhint: "next",
  });
  const phoneInput = h("input", {
    id: "contact-phone", type: "tel", autocomplete: "tel", inputmode: "tel", maxlength: 24, enterkeyhint: "done",
  });
  nameInput.value = state.contact?.name ?? "";
  phoneInput.value = state.contact?.phone ?? "";

  const finish = (contact) => {
    state.contact = contact;
    state.contactDecided = true;
    close();
    ctx.refreshLenders?.();
    onDone?.();
  };

  const form = h("form", {
    onsubmit: (e) => {
      e.preventDefault();
      const c = cleanContact({ name: nameInput.value, phone: phoneInput.value });
      finish(c.name || c.phone ? c : null);
    },
  },
  h("h2", { id: "contact-title" }, tr.ui("contact_heading")),
  h("p", {}, tr.ui("contact_intro")),
  h("label", { for: "contact-name", class: "label" }, tr.ui("contact_name")),
  nameInput,
  h("label", { for: "contact-phone", class: "label" }, tr.ui("contact_phone")),
  phoneInput,
  h("p", { class: "small muted" }, tr.ui("contact_privacy")),
  h("div", { class: "actions" },
    h("button", { type: "submit", class: "primary" }, tr.ui("contact_fill")),
    h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, tr.ui("contact_skip")),
  ));

  const dialog = h("dialog", { class: "sheet", "aria-labelledby": "contact-title" }, form);
  // Remove the sheet, and what was typed into it, from the page when it closes.
  dialog.addEventListener("close", () => dialog.remove());
  function close() {
    if (dialog.open && typeof dialog.close === "function") dialog.close();
    else dialog.remove();
  }

  document.body.append(dialog);
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  nameInput.focus();
}
