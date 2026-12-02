// What the result screen shows, worked out from the matcher's result and the
// settings file. Pure functions, no DOM: tested in Node, used by the view.

export const programmeById = (settings, id) => settings.programmes.find((p) => p.id === id) ?? null;
export const alsoById = (settings, id) => (settings.also_available ?? []).find((a) => a.id === id) ?? null;

/** Channels a partner uses: "afi+mfi" -> ["afi", "mfi"]. */
const channelsOf = (partner) => String(partner.channel ?? "").split("+");

/**
 * Lenders to suggest for a programme, grouped by kind (bank, credit union,
 * microfinance).
 *  - Only partners on one of the programme's apply_through channels.
 *  - Parish filter: a partner with no parishes listed is shown everywhere
 *    (partners.note); one with parishes is shown only in those parishes.
 *  - Groups follow kindOrder (from the matcher); within a group, partners
 *    listed for this programme come first, then the file's order.
 */
export function partnersFor(settings, programmeId, { kindOrder = null, parish = null } = {}) {
  const programme = programmeById(settings, programmeId);
  const channels = programme?.apply_through ?? [];
  if (!channels.length) return [];

  const list = (settings.partners?.list ?? [])
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => channelsOf(p).some((c) => channels.includes(c)))
    .filter(({ p }) => !parish || p.island_wide === true || !(p.parishes?.length) || p.parishes.includes(parish))
    .map(({ p, i }) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      confirmed: (p.programmes_confirmed ?? []).includes(programmeId),
      local: Boolean(parish && p.parishes?.includes(parish)),
      verified: p.verified === true,
      order: i,
    }));

  const kindsInFile = [...new Set(list.map((p) => p.kind))];
  const kinds = [...(kindOrder ?? []).filter((k) => kindsInFile.includes(k)),
    ...kindsInFile.filter((k) => !(kindOrder ?? []).includes(k))];

  return kinds.map((kind) => ({
    kind,
    partners: list
      .filter((p) => p.kind === kind)
      .sort((a, b) => b.local - a.local || b.confirmed - a.confirmed || a.order - b.order)
      .map(({ order, ...rest }) => rest),
  }));
}

/** The programme's own document list, or the typical list when it has none. */
export function documentsFor(settings, programmeId) {
  const docs = programmeById(settings, programmeId)?.documents;
  return docs?.length ? docs : settings.typical_documents ?? [];
}

/**
 * Key terms as short lines of text. Only figures that are safe to show:
 * no minimum loan (not confirmed), and a rate only from terms.interest_display.
 * tr is a translator from createTranslator().
 */
export function termsFor(programme, tr) {
  const t = programme?.terms ?? {};
  const lines = [];
  if (t.max_loan_jmd) lines.push(tr.ui("terms_max_loan", { amount: tr.money(t.max_loan_jmd) }));
  if (t.min_value_jmd && t.max_value_jmd) {
    lines.push(tr.ui("terms_value_range", { min: tr.money(t.min_value_jmd), max: tr.money(t.max_value_jmd) }));
  }
  if (t.interest_display) lines.push(tr.text(t.interest_display));
  if (t.max_tenure_years) lines.push(tr.ui("terms_tenure", { years: t.max_tenure_years }));
  if (t.moratorium_months) lines.push(tr.ui("terms_moratorium", { months: t.moratorium_months }));
  return lines;
}

/** Extra cards on the Get formal panel: also_show items whose own `when` passes. */
export function getFormalExtras(settings, answers, allPass) {
  return (settings.get_formal?.also_show ?? [])
    .map((id) => alsoById(settings, id) ?? programmeById(settings, id))
    .filter((item) => item && (!item.when || allPass(item.when, answers)));
}

/**
 * Plain text to share (for example to WhatsApp). Contains the result only:
 * no answers, no parish, nothing that identifies the person.
 */
export function shareText(settings, result, tr) {
  const rs = settings.result_screen;
  const lines = [tr.ui("share_text_intro")];
  if (result.best_match) {
    const name = tr.text(result.best_match.name);
    lines.push(tr.text(rs.wording, { programme: name }));
    if (result.runner_up) lines.push(tr.text(rs.wording, { programme: tr.text(result.runner_up.name) }));
    lines.push(tr.text(rs.what_to_say, { programme: name }));
  } else if (result.no_match) {
    lines.push(tr.text(result.no_match.message));
    if (result.no_match.contact) lines.push(result.no_match.contact);
  }
  lines.push(tr.ui("share_text_reminder"));
  return lines.join("\n");
}

/** A WhatsApp share link for the text. The person picks who to send it to. */
export const whatsappLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// ---------------------------------------------------------------------------
// Email a lender (stage 1): a draft the person sends from their own email app
// ---------------------------------------------------------------------------

/** The label of the option(s) chosen for a question, or null when unanswered. */
export function choiceLabel(settings, questionId, chosen, tr) {
  const q = settings.questions.find((x) => x.id === questionId);
  if (!q || chosen === undefined || chosen === null) return null;
  const options = q.options.flatMap((o) => [o, ...(o.opens ?? [])]);
  const values = Array.isArray(chosen) ? chosen : [chosen];
  const labels = values.map((v) => options.find((o) => o.value === v)).filter(Boolean).map((o) => tr.text(o.label));
  return labels.length ? labels.join(", ") : null;
}

/**
 * Tidy the optional name and phone before they go into a draft: one line
 * each (no line breaks that could add lines to the email), trimmed, and
 * capped in length. Phone keeps only digits, spaces and + - ( ).
 */
export function cleanContact(contact) {
  const line = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return {
    name: line(contact?.name, 80),
    phone: line(String(contact?.phone ?? "").replace(/[^\d+\-() ]/g, ""), 24),
  };
}

/**
 * The email draft for one lender, from result_screen.email_draft.
 * Includes the person's tapped answers (as option labels) so the lender has
 * context. contact ({ name, phone }) is optional: typed by the person after
 * the result, held in memory only, and used only here. Without it the Name
 * and Phone lines stay blank for the person to fill in.
 * partner: { name, email } from partners.list. A null email leaves To blank.
 */
export function emailDraft(settings, { result, selections = {}, partner, contact = null, tr }) {
  const d = settings.result_screen.email_draft;
  const best = result.best_match;
  const programme = tr.text(best.name);
  const { name, phone } = cleanContact(contact);
  const vars = { programme, lender: partner.name, name, phone };

  const about = Object.entries(d.fields ?? {})
    .map(([qid, label]) => [tr.text(label), choiceLabel(settings, qid, selections[qid], tr)])
    .filter(([, value]) => value)
    .map(([label, value]) => `- ${label}: ${value}`);
  const docs = documentsFor(settings, best.id).map((doc) => `- ${tr.text(doc)}`);

  const body = [
    tr.text(d.greeting, vars),
    "",
    tr.text(d.intro, vars),
    ...(about.length ? ["", tr.text(d.about_heading), ...about] : []),
    ...(docs.length ? ["", tr.text(d.documents_heading), ...docs] : []),
    "",
    tr.text(d.contact_heading),
    ...(d.contact_lines ?? []).map((l) => tr.text(l, vars)),
    "",
    tr.text(d.closing),
  ].join("\n");

  return { to: partner.email ?? "", subject: tr.text(d.subject, vars), body };
}

/** A mailto: link. Opens the person's email app with the draft; nothing is sent until they tap send. */
export function mailtoLink({ to = "", subject, body }) {
  const q = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}?${q}`;
}

// ---------------------------------------------------------------------------
// Help to get formal: a message to a support organisation (for example JBDC)
// from get_formal.support. Same rules as lender emails: the person sends it
// from their own app, to one organisation at a time; the app sends nothing.
// ---------------------------------------------------------------------------

/** Support organisations to show on the Get formal panel. */
export const supportPartners = (settings) => settings.get_formal?.support?.partners ?? [];

/**
 * The message for one support organisation.
 * channel "email": includes the optional name and phone lines.
 * channel "whatsapp": never includes name or phone (WhatsApp shows who sent it).
 * ticks: Set of Get formal checklist ids the person has ticked.
 */
export function supportDraft(settings, { result, selections = {}, ticks = new Set(), org, contact = null, tr, channel = "email" }) {
  const d = settings.get_formal.support.draft;
  const { name, phone } = cleanContact(contact);
  const vars = { org: org.name, name, phone };

  const names = [result?.best_match, result?.runner_up].filter(Boolean).map((m) => tr.text(m.name));
  const programmes = names.join(tr.text(d.joiner ?? " and "));

  const about = Object.entries(d.fields ?? {})
    .map(([qid, label]) => [tr.text(label), choiceLabel(settings, qid, selections[qid], tr)])
    .filter(([, value]) => value)
    .map(([label, value]) => `- ${label}: ${value}`);
  const steps = settings.get_formal.checklist ?? [];
  const done = steps.filter((s) => ticks.has(s.id)).map((s) => `- ${tr.text(s.label)}`);
  const todo = steps.filter((s) => !ticks.has(s.id)).map((s) => `- ${tr.text(s.label)}`);

  const lines = [
    tr.text(d.greeting, vars),
    "",
    tr.text(d.intro, vars),
    ...(names.length ? [tr.text(d.programmes_line, { programmes })] : []),
    ...(about.length ? ["", tr.text(d.about_heading), ...about] : []),
    ...(done.length ? ["", tr.text(d.done_heading), ...done] : []),
    ...(todo.length ? ["", tr.text(d.todo_heading), ...todo] : []),
    ...(channel === "email"
      ? ["", tr.text(d.contact_heading), ...(d.contact_lines ?? []).map((l) => tr.text(l, vars))]
      : []),
    "",
    tr.text(d.closing),
  ];
  return { to: org.email ?? "", subject: tr.text(d.subject, vars), body: lines.join("\n") };
}

/**
 * A WhatsApp link with the text filled in. With a number, it opens a chat with
 * that number; without one, the person picks who to send it to.
 */
export function whatsappTo(number, text) {
  const digits = String(number ?? "").replace(/\D/g, "");
  return digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : whatsappLink(text);
}
