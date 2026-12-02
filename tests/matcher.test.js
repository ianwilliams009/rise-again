import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { match, evaluateCondition, pickTier, SUPPORTED_OPS } from "../src/matcher.js";

const settings = JSON.parse(readFileSync(new URL("../data/programmes.json", import.meta.url), "utf8"));

// ---------------------------------------------------------------------------
// The test cases in the settings file
// ---------------------------------------------------------------------------

describe("settings test_cases", () => {
  for (const tc of settings.test_cases) {
    test(`${tc.id}: ${tc.story}`, () => {
      const r = match(settings, tc.answers);
      const e = tc.expect;

      if ("best_match" in e) {
        assert.equal(r.provisional, false, "should not be provisional");
        assert.equal(r.best_match?.id, e.best_match);
      }
      if ("provisional_best_match" in e) {
        assert.equal(r.provisional, true, "should be provisional");
        assert.equal(r.best_match?.id, e.provisional_best_match);
      }
      if ("runner_up" in e) assert.equal(r.runner_up?.id, e.runner_up);
      if ("add_ons" in e) assert.deepEqual(r.add_ons.map((a) => a.id), e.add_ons);
      if ("also_available" in e) assert.deepEqual(r.also_available.map((a) => a.id), e.also_available);
      if ("routing" in e) assert.equal(r.routing?.id, e.routing);
      if ("get_formal" in e) assert.equal(r.get_formal, e.get_formal);
      if ("dead_end" in e) assert.equal(r.dead_end, e.dead_end);
      // "error": false is covered by match() returning without throwing.
    });
  }
});

// ---------------------------------------------------------------------------
// The settings file itself: catch data mistakes before a user does
// ---------------------------------------------------------------------------

describe("settings file", () => {
  const fields = new Set(Object.keys(settings.matcher.answers_shape));

  // Every condition list in the file, with where it lives.
  const conditionLists = [
    ...settings.programmes.flatMap((p) => [
      [`${p.id}.eligibility`, p.eligibility],
      [`${p.id}.when`, p.when],
      [`${p.id}.small_amount_routing.when`, p.small_amount_routing?.when],
    ]),
    ...settings.no_match_paths.map((p) => [`no_match_paths.${p.id}`, p.when]),
    ...settings.also_available.map((a) => [`also_available.${a.id}`, a.when]),
    ["get_formal.when", settings.get_formal.when],
  ].filter(([, list]) => list);

  test("every condition uses a known op and a known answer field", () => {
    for (const [where, list] of conditionLists) {
      for (const c of list) {
        assert.ok(SUPPORTED_OPS.includes(c.op), `${where}: unknown op ${c.op}`);
        assert.ok(fields.has(c.field), `${where}: unknown field ${c.field}`);
      }
    }
  });

  test("the file's op list matches the matcher's", () => {
    assert.deepEqual([...SUPPORTED_OPS].sort(), Object.keys(settings.matcher.ops).sort());
  });

  test("every matchable programme has a unique priority", () => {
    const priorities = settings.programmes.filter((p) => p.eligibility).map((p) => p.priority);
    assert.equal(new Set(priorities).size, priorities.length);
  });

  test("programmes only reference partners that exist", () => {
    const ids = new Set(settings.partners.list.map((p) => p.id));
    for (const p of settings.programmes) {
      for (const id of p.partner_ids ?? []) assert.ok(ids.has(id), `${p.id}: unknown partner ${id}`);
    }
  });

  test("the last no_match path always applies, so there is never a dead end", () => {
    assert.deepEqual(settings.no_match_paths.at(-1).when, []);
  });
});

// ---------------------------------------------------------------------------
// Behaviour the rules in CLAUDE.md and matching_notes require
// ---------------------------------------------------------------------------

const base = {
  purposes: ["equipment"],
  sector: "manufacturing",
  months_trading: 42,
  registered: true,
  amount_min: 500000,
  amount_max: 5000000,
  hurricane_impact: false,
  money_handling: ["bank"],
  parish: null,
};

describe("matcher behaviour", () => {
  test("null answers pass a condition", () => {
    assert.equal(evaluateCondition({ field: "amount_min", op: "lte", value: 1 }, { amount_min: null }), true);
    assert.equal(evaluateCondition({ field: "registered", op: "is_true" }, {}), true);
  });

  test("an unknown op throws instead of guessing", () => {
    assert.throws(() => evaluateCondition({ field: "sector", op: "like", value: "x" }, { sector: "x" }));
  });

  test("all-null answers never throw and never dead-end", () => {
    const answers = Object.fromEntries(Object.keys(settings.matcher.answers_shape).map((k) => [k, null]));
    const r = match(settings, answers);
    assert.equal(r.dead_end, false);
  });

  test("money_handling never changes which programmes match", () => {
    const ids = (mh) => {
      const r = match(settings, { ...base, money_handling: mh });
      return [r.best_match, r.runner_up, ...r.others].filter(Boolean).map((m) => m.id);
    };
    const expected = ids(["bank"]);
    for (const mh of [[], ["cash"], ["credit_union"], ["partner_plan", "mobile_wallet"]]) {
      assert.deepEqual(ids(mh), expected, `money_handling ${JSON.stringify(mh)}`);
    }
  });

  test("money_handling sets the order of lender kinds", () => {
    assert.deepEqual(match(settings, { ...base, money_handling: ["bank"] }).partner_kind_order,
      settings.partners.suggest_order.bank_users);
    assert.deepEqual(match(settings, { ...base, money_handling: ["cash"] }).partner_kind_order,
      settings.partners.suggest_order.cash_partner_wallet_users);
    assert.equal(match(settings, { ...base, money_handling: [] }).partner_kind_order, null);
  });

  test("a soft condition failing gives a possible match with a check", () => {
    // Creative business hit by the hurricane: M5's sector condition is soft.
    const r = match(settings, { ...base, sector: "creative", purposes: ["recover"], hurricane_impact: true });
    const m5 = [r.best_match, r.runner_up, ...r.others].find((m) => m?.id === "m5_recovery");
    assert.equal(m5.status, "possible");
    assert.ok(m5.checks.length > 0);
  });

  test("time trading is used, not time since registration", () => {
    // Trading 11 years, just registered: the guarantee add-on still applies.
    const r = match(settings, settings.test_cases.find((t) => t.id === "marcia").answers);
    assert.equal(r.add_ons[0].tier.id, "small");
  });

  test("unregistered users get Get formal plus a result, and see which need registration", () => {
    const r = match(settings, { ...base, registered: false });
    assert.equal(r.get_formal, true);
    assert.ok(r.best_match);
    assert.equal(r.best_match.needs_registration, true);
  });

  test("no guarantee note on a non-loan best match", () => {
    const r = match(settings, settings.test_cases.find((t) => t.id === "new_idea").answers);
    assert.equal(r.best_match.type, "grant_voucher");
    assert.deepEqual(r.add_ons, []);
  });

  test("small-amount routing needs a known amount", () => {
    const hit = { ...base, purposes: ["recover"], sector: "food_agro", hurricane_impact: true };
    assert.equal(match(settings, hit).routing?.id, "mfi_first");
    assert.equal(match(settings, { ...hit, amount_min: null, amount_max: null }).routing, null);
  });
});

describe("guarantee tier", () => {
  const cef = settings.programmes.find((p) => p.id === "cef");
  const tier = (months, min, max) => pickTier(cef, { months_trading: months, amount_min: min, amount_max: max })?.id;

  test("follows the tier_rule order", () => {
    assert.equal(tier(36, 0, 500000), "small");
    assert.equal(tier(36, 10000000, 30000000), "general");
    assert.equal(tier(18, 0, 500000), "startup");
  });

  test("unknown amount picks the largest tier the trading time allows", () => {
    assert.equal(tier(36, null, null), "general");
    assert.equal(tier(18, null, null), "startup");
  });

  test("no tier when the amount is above every ceiling or trading is too short", () => {
    assert.equal(tier(36, 30000000, null), "general");
    assert.equal(tier(18, 5000000, 10000000), undefined);
    assert.equal(tier(6, 0, 500000), undefined);
  });
});

describe("ranking and loan caps", () => {
  const all = (r) => [r.best_match, r.runner_up, ...r.others].filter(Boolean);

  test("a full match ranks above a possible one", () => {
    // Creative business hit by the hurricane: ORBIT fits fully, M5's sector is to be confirmed.
    const r = match(settings, { ...base, sector: "creative", purposes: ["recover", "equipment"], hurricane_impact: true });
    assert.equal(r.best_match.id, "orbit");
    assert.equal(r.best_match.status, "match");
    const m5 = all(r).find((m) => m.id === "m5_recovery");
    assert.equal(m5.status, "possible");
    for (const m of all(r).filter((x) => x.status === "match")) {
      assert.ok(all(r).indexOf(m) < all(r).indexOf(m5), `${m.id} should rank above M5`);
    }
  });

  const food = { ...base, sector: "food_agro", purposes: ["equipment"] };
  const over30 = { amount_min: 30000000, amount_max: null }; // "Over J$30 million"
  const upTo30 = { amount_min: 10000000, amount_max: 30000000 }; // "J$10 million to J$30 million"

  test("'Over J$30 million' does not fit a J$30 million cap", () => {
    const r = match(settings, { ...food, ...over30 });
    const ids = all(r).map((m) => m.id);
    assert.ok(!ids.includes("orbit"), "ORBIT stops at J$30 million");
    assert.ok(ids.includes("agribiz"), "AgriBiz goes to J$40 million");
    assert.deepEqual(r.add_ons, [], "the guarantee stops at J$30 million");
  });

  test("'J$10 million to J$30 million' still fits a J$30 million cap", () => {
    const r = match(settings, { ...food, ...upTo30 });
    assert.ok(all(r).some((m) => m.id === "orbit"));
    assert.deepEqual(r.add_ons.map((a) => a.id), ["cef"]);
  });

  test("'Over J$30 million' can still fit M5, which lends up to J$50 million", () => {
    const r = match(settings, { ...food, ...over30, purposes: ["recover"], hurricane_impact: true });
    assert.equal(r.best_match.id, "m5_recovery");
  });
});

test("every hard rule has a label, so 'Why it may fit' always has reasons", () => {
  for (const p of settings.programmes) {
    for (const c of p.eligibility ?? []) {
      if (!c.soft) assert.ok(c.label, `${p.id}: ${c.field} ${c.op} has no label`);
    }
  }
});

test("a provisional result never lists 'Registered business' as a reason it fits", () => {
  const r = match(settings, settings.test_cases.find((t) => t.id === "unregistered_vendor").answers);
  assert.equal(r.provisional, true);
  assert.ok(!r.best_match.met.includes("Registered business"), r.best_match.met.join(" / "));
  assert.ok(r.best_match.met.includes("Affected by Hurricane Melissa"));
  // A registered person still sees it.
  const reg = match(settings, settings.test_cases.find((t) => t.id === "marcia").answers);
  assert.ok(reg.best_match.met.includes("Registered business"));
});
