// Deterministic matcher for Rise and Thrive.
//
// Every programme, rule, threshold and message comes from the settings file
// (data/programmes.json). This file only knows how to evaluate conditions and
// follow the steps in settings.matcher.steps. Do not add programme rules here.
//
// Pure functions, no I/O: runs the same in the browser and in Node.

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

const asList = (v) => (Array.isArray(v) ? v : [v]);

const OPS = {
  eq: (a, v) => a === v,
  ne: (a, v) => a !== v,
  lt: (a, v) => a < v,
  lte: (a, v) => a <= v,
  gte: (a, v) => a >= v,
  in: (a, v) => v.includes(a),
  any_in: (a, v) => asList(a).some((x) => v.includes(x)),
  none_in: (a, v) => !asList(a).some((x) => v.includes(x)),
  is_true: (a) => a === true,
  is_false: (a) => a === false,
};

export const SUPPORTED_OPS = Object.keys(OPS);

/**
 * Evaluate one condition against the answers.
 * null_rule: a null or missing answer ("Not sure yet", "Prefer not to say")
 * always passes. An unknown op is a data error and throws, so it is caught
 * by the tests rather than silently passing or failing a user.
 */
export function evaluateCondition(cond, answers) {
  const fn = OPS[cond.op];
  if (!fn) throw new Error(`Unknown op "${cond.op}" on field "${cond.field}"`);
  const answer = answers[cond.field];
  if (answer === null || answer === undefined) return true;
  return fn(answer, cond.value);
}

/** True when every condition in the list passes. An empty list passes. */
export function allPass(conditions = [], answers) {
  return conditions.every((c) => evaluateCondition(c, answers));
}

// ---------------------------------------------------------------------------
// Programmes
// ---------------------------------------------------------------------------

/**
 * Step 1 for one programme.
 * Returns null when a hard condition fails. Otherwise returns a match with
 * status "match" (all pass) or "possible" (only soft conditions failed; the
 * failed labels go in `checks`, to show as "check this with the lender").
 */
export function assessProgramme(programme, answers) {
  const met = [];
  const checks = [];
  for (const cond of programme.eligibility ?? []) {
    if (evaluateCondition(cond, answers)) {
      // Soft labels are cautions ("Start-ups are generally not targeted"),
      // shown only when they fail, never as a reason a programme fits.
      if (cond.label && !cond.soft) met.push(cond.label);
    } else if (cond.soft) {
      checks.push(cond.label ?? cond.field);
    } else {
      return null;
    }
  }
  return {
    id: programme.id,
    name: programme.name,
    type: programme.type,
    priority: programme.priority,
    status: checks.length ? "possible" : "match",
    met,
    checks,
    verified: programme.verified === true,
  };
}

/** Programmes that are matched directly (not add-ons such as the CEF guarantee). */
function matchableProgrammes(settings) {
  return settings.programmes.filter((p) => Array.isArray(p.eligibility) && p.role !== "add_on");
}

/**
 * Steps 1 and 2: assess every programme; full matches before possible ones
 * (a soft condition failed), then by priority (lowest first).
 */
export function findMatches(settings, answers) {
  const possible = (m) => (m.status === "possible" ? 1 : 0);
  return matchableProgrammes(settings)
    .map((p) => assessProgramme(p, answers))
    .filter(Boolean)
    .sort((a, b) => possible(a) - possible(b) || (a.priority ?? Infinity) - (b.priority ?? Infinity));
}

// ---------------------------------------------------------------------------
// Add-ons, routing and partner order
// ---------------------------------------------------------------------------

/** The amount to compare against a ceiling: the top of the band, else the bottom. */
const amountForFit = (answers) => answers.amount_max ?? answers.amount_min ?? null;

/**
 * Pick a guarantee tier, following the add-on's tier_rule:
 * eligible = months_trading >= min_months_trading and the amount fits under
 * max_loan_jmd; prefer the tier with the longest trading requirement, then the
 * smallest ceiling (small, general, startup). When the amount is unknown the
 * ceiling is not checked and the largest ceiling wins, so the user is not
 * shown a tier that may be too small.
 */
export function pickTier(addOn, answers) {
  const months = answers.months_trading;
  const amount = amountForFit(answers);
  const amountKnown = amount !== null;
  const candidates = (addOn.tiers ?? []).filter(
    (t) =>
      (months === null || months === undefined || months >= t.min_months_trading) &&
      (!amountKnown || amount <= t.max_loan_jmd),
  );
  candidates.sort(
    (a, b) =>
      b.min_months_trading - a.min_months_trading ||
      (amountKnown ? a.max_loan_jmd - b.max_loan_jmd : b.max_loan_jmd - a.max_loan_jmd),
  );
  const t = candidates[0];
  return t ? { id: t.id, label: t.label, cover_pct: t.cover_pct, max_loan_jmd: t.max_loan_jmd } : null;
}

/**
 * Step 4: add-ons (guarantees) whose `when` passes, shown on loan results only
 * (result_screen.guarantee_note.when: "best match type is loan").
 */
function findAddOns(settings, answers, best) {
  if (!best || best.type !== "loan") return [];
  return settings.programmes
    .filter((p) => p.role === "add_on" && allPass(p.when, answers))
    .map((p) => ({
      id: p.id,
      name: p.name,
      tier: pickTier(p, answers),
      pairs: (p.pairs_with ?? []).includes(best.id),
      verified: p.verified === true,
    }));
}

/** Step 4: also_available items (for example the government grant) whose `when` passes. */
function findAlsoAvailable(settings, answers) {
  return (settings.also_available ?? [])
    .filter((a) => allPass(a.when, answers))
    .map((a) => ({ id: a.id, name: a.name, verified: a.verified === true }));
}

/** Step 4: the best match's small_amount_routing, if its `when` passes. */
function findRouting(settings, answers, best) {
  if (!best) return null;
  const programme = settings.programmes.find((p) => p.id === best.id);
  const r = programme?.small_amount_routing;
  if (!r || !allPass(r.when, answers)) return null;
  // A null amount passes the null rule, but "Not sure yet" is not a small
  // amount, so routing needs a known amount.
  if (amountForFit(answers) === null) return null;
  const first = r.partner_type_first ?? [];
  return {
    id: first.length ? `${first[0]}_first` : "routed",
    message: r.message,
    partner_type_first: first,
  };
}

/**
 * Order of lender kinds to suggest, from money_handling
 * (partners.suggest_order). money_handling never excludes a programme.
 * Credit union users are matched before bank users because a credit union is
 * the more familiar door for someone who uses both. With no answer, null:
 * show lenders in the file's order.
 */
export function partnerKindOrder(settings, answers, routing) {
  const order = settings.partners?.suggest_order ?? {};
  const mh = answers.money_handling ?? [];
  let kinds = null;
  if (mh.includes("credit_union")) kinds = order.credit_union_users;
  else if (mh.includes("bank")) kinds = order.bank_users;
  else if (mh.some((m) => ["cash", "partner_plan", "mobile_wallet"].includes(m)))
    kinds = order.cash_partner_wallet_users;

  if (!routing) return kinds ?? null;
  // Routing for small amounts: lead with microfinance and credit unions,
  // keeping the user's own preference between those two.
  const base = kinds ?? order.cash_partner_wallet_users ?? ["microfinance", "credit_union", "bank"];
  const lead = base.filter((k) => k === "microfinance" || k === "credit_union");
  return [...lead, ...base.filter((k) => !lead.includes(k))];
}

// ---------------------------------------------------------------------------
// The full match
// ---------------------------------------------------------------------------

/**
 * Run the matcher on one set of answers (shape: settings.matcher.answers_shape).
 * Follows settings.matcher.steps.
 */
export function match(settings, answers) {
  const getFormal = allPass(settings.get_formal?.when, answers) && answers.registered === false;

  // Step 3: unregistered users get a provisional result, assessed as if registered.
  const assessed = getFormal ? { ...answers, registered: true } : answers;
  const matches = findMatches(settings, assessed);

  if (getFormal) {
    // Mark which results only fit once registered, and which fit already.
    const nowIds = new Set(findMatches(settings, answers).map((m) => m.id));
    for (const m of matches) m.needs_registration = !nowIds.has(m.id);
    // The provisional run assumed registration, so a met condition on a field
    // Get formal checks ("Registered business") is not a reason it fits yet.
    const formalFields = new Set((settings.get_formal?.when ?? []).map((c) => c.field));
    const assumed = new Set(
      matchableProgrammes(settings).flatMap((p) => (p.eligibility ?? []).filter((c) => formalFields.has(c.field) && c.label).map((c) => c.label)),
    );
    for (const m of matches) m.met = m.met.filter((label) => !assumed.has(label));
  }

  const [best = null, runnerUp = null, ...others] = matches;
  const routing = findRouting(settings, assessed, best);

  let noMatch = null;
  if (!best) {
    const path = (settings.no_match_paths ?? []).find((p) => allPass(p.when, answers));
    if (path) {
      noMatch = { id: path.id, message: path.message, suggest: path.suggest ?? [], contact: path.contact ?? null };
    }
  }

  return {
    provisional: getFormal,
    get_formal: getFormal,
    best_match: best,
    runner_up: runnerUp,
    others,
    add_ons: findAddOns(settings, assessed, best),
    also_available: findAlsoAvailable(settings, answers),
    routing,
    partner_kind_order: partnerKindOrder(settings, answers, routing),
    no_match: noMatch,
    dead_end: !best && !noMatch && !getFormal,
  };
}
