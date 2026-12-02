import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAnswers, toggleMulti, isAnswered, emptyAnswers } from "../src/answers.js";

const settings = JSON.parse(readFileSync(new URL("../data/programmes.json", import.meta.url), "utf8"));
const q = (id) => settings.questions.find((x) => x.id === id);

// Keep only the fields the matcher reads.
const shape = (answers) =>
  Object.fromEntries(Object.keys(settings.matcher.answers_shape).map((k) => [k, answers[k]]));

describe("buildAnswers()", () => {
  // What each test case's person would tap, question by question.
  const taps = {
    marcia: { purpose: ["recover", "equipment"], sector: "food_agro", trading_time: 96, stage: "registered",
      amount_jmd: "b2", money_handling: ["credit_union", "cash"] },
    unregistered_vendor: { purpose: ["recover", "working_capital"], sector: "distribution_retail", trading_time: 42,
      stage: "unregistered", amount_jmd: "b1", money_handling: ["cash", "partner_plan"] },
    welder: { purpose: ["tools"], sector: "trades", trading_time: 42, stage: "registered", amount_jmd: "b1",
      money_handling: ["bank"] },
    new_idea: { purpose: ["skills"], sector: "services_other", trading_time: 0, stage: "unregistered",
      amount_jmd: "unsure", money_handling: ["skip"] },
    unsure_everything: { purpose: ["expand"], sector: "agriculture", trading_time: 96, stage: "registered",
      amount_jmd: "unsure", money_handling: ["skip"] },
  };

  for (const tc of settings.test_cases) {
    test(`taps for ${tc.id} give the test case's answers`, () => {
      const answers = shape(buildAnswers(settings, taps[tc.id]));
      // Parish is asked on the result screen, not in the questions.
      assert.deepEqual(answers, { ...tc.answers, parish: null });
    });
  }

  test("'Other' stores the sub-choice, never 'other'", () => {
    assert.equal(buildAnswers(settings, { sector: "creative" }).sector, "creative");
  });

  test("hurricane_impact defaults to false and 'recover' sets it", () => {
    assert.equal(buildAnswers(settings, { purpose: ["equipment"] }).hurricane_impact, false);
    assert.equal(buildAnswers(settings, { purpose: ["equipment", "recover"] }).hurricane_impact, true);
  });

  test("'Not started yet' (value 0) is a real answer", () => {
    assert.equal(buildAnswers(settings, { trading_time: 0 }).months_trading, 0);
  });

  test("no taps gives all-null answers apart from defaults", () => {
    assert.deepEqual(shape(buildAnswers(settings, {})), { ...emptyAnswers(settings), hurricane_impact: false });
  });
});

describe("toggleMulti()", () => {
  const mh = q("money_handling");
  test("adds and removes", () => {
    assert.deepEqual(toggleMulti(mh, [], "cash"), ["cash"]);
    assert.deepEqual(toggleMulti(mh, ["cash", "bank"], "cash"), ["bank"]);
  });
  test("'Prefer not to say' clears the others, and the others clear it", () => {
    assert.deepEqual(toggleMulti(mh, ["cash", "bank"], "skip"), ["skip"]);
    assert.deepEqual(toggleMulti(mh, ["skip"], "cash"), ["cash"]);
  });
  test("'Recovering from Hurricane Melissa' is not exclusive", () => {
    assert.deepEqual(toggleMulti(q("purpose"), ["equipment"], "recover"), ["equipment", "recover"]);
  });
});

test("isAnswered()", () => {
  assert.equal(isAnswered(q("purpose"), []), false);
  assert.equal(isAnswered(q("purpose"), ["tools"]), true);
  assert.equal(isAnswered(q("trading_time"), 0), true);
  assert.equal(isAnswered(q("trading_time"), undefined), false);
});
