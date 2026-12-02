import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { match, allPass } from "../src/matcher.js";
import { createTranslator } from "../src/t.js";
import {
  partnersFor, documentsFor, termsFor, getFormalExtras, shareText, whatsappLink, programmeById,
} from "../src/result.js";

const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const settings = load("../data/programmes.json");
const tr = createTranslator(settings, load("../data/ui.json"));
const tc = (id) => settings.test_cases.find((t) => t.id === id).answers;
const ids = (groups) => groups.flatMap((g) => g.partners.map((p) => p.id));

describe("partnersFor()", () => {
  test("only lenders on the programme's channels", () => {
    // Tool Loan goes through microfinance partners only.
    const all = ids(partnersFor(settings, "tool_loan"));
    const byId = Object.fromEntries(settings.partners.list.map((p) => [p.id, p]));
    assert.ok(all.length > 0);
    for (const id of all) assert.ok(byId[id].channel.split("+").includes("mfi"), id);
    assert.ok(all.includes("first_heritage_cooperative_credit_union"), "afi+mfi counts as mfi");
    assert.ok(!all.includes("jmmb"));
  });

  test("no lenders for a programme with no apply_through", () => {
    assert.deepEqual(partnersFor(settings, "vta"), []);
  });

  test("groups follow the kind order, lenders listed for the programme first", () => {
    const groups = partnersFor(settings, "m5_recovery", { kindOrder: ["bank", "credit_union", "microfinance"] });
    assert.deepEqual(groups.map((g) => g.kind), ["bank", "credit_union", "microfinance"]);
    assert.deepEqual(groups[0].partners.slice(0, 2).map((p) => p.id), ["jmmb", "jn_bank"]);
    assert.equal(groups[0].partners[0].confirmed, true);
  });

  test("parish filter keeps island-wide lenders and puts local ones first", () => {
    const stThomas = ids(partnersFor(settings, "m5_recovery", { parish: "St. Thomas" }));
    assert.ok(!stThomas.includes("st_elizabeth_cooperative_credit_union"));
    assert.ok(stThomas.includes("access_financial_services"), "no parishes listed = shown everywhere");
    const cu = partnersFor(settings, "m5_recovery", { parish: "St. Elizabeth" }).find((g) => g.kind === "credit_union");
    assert.equal(cu.partners[0].id, "st_elizabeth_cooperative_credit_union");
    assert.equal(cu.partners[0].local, true);
  });
});

describe("documentsFor()", () => {
  test("a programme's own list, else the typical list", () => {
    assert.deepEqual(documentsFor(settings, "m5_recovery"), programmeById(settings, "m5_recovery").documents);
    assert.deepEqual(documentsFor(settings, "orbit"), settings.typical_documents);
  });
});

describe("termsFor()", () => {
  test("M5 shows its cap and rate wording, never a minimum", () => {
    const lines = termsFor(programmeById(settings, "m5_recovery"), tr);
    assert.ok(lines.includes("Up to J$50 million"));
    assert.ok(lines.includes("8% fixed on the Refinance and Reboot tracks"));
    assert.ok(!lines.some((l) => /20 million/.test(l)));
  });

  test("no rate is shown without interest_display", () => {
    const lines = termsFor(programmeById(settings, "msme_loan"), tr);
    assert.ok(!lines.some((l) => l.includes("%")), lines.join(" / "));
  });

  test("the voucher shows its value range", () => {
    assert.deepEqual(termsFor(programmeById(settings, "vta"), tr), ["J$50,000 to J$200,000"]);
  });
});

describe("getFormalExtras()", () => {
  test("the grant only for hurricane-affected users; the voucher always", () => {
    const hit = getFormalExtras(settings, tc("unregistered_vendor"), allPass).map((x) => x.id);
    assert.deepEqual(hit, ["msme_restoration_grant", "vta"]);
    const notHit = getFormalExtras(settings, tc("new_idea"), allPass).map((x) => x.id);
    assert.deepEqual(notHit, ["vta"]);
  });
});

describe("shareText()", () => {
  test("says 'may be eligible', includes what to say, and nothing personal", () => {
    const answers = tc("marcia");
    const text = shareText(settings, match(settings, answers), tr);
    assert.match(text, /You may be eligible for: M5 Business Recovery Programme/);
    assert.match(text, /I am asking about the DBJ M5 Business Recovery Programme\./);
    assert.match(text, /guide, not an approval/);
    assert.doesNotMatch(text, /qualif/i);
    assert.ok(!text.includes(answers.parish));
  });

  test("a no-match result shares the next step", () => {
    const r = { best_match: null, no_match: settings.no_match_paths.at(-1) };
    assert.match(shareText(settings, r, tr), /DBJ officer/);
  });

  test("the link encodes the text", () => {
    assert.equal(whatsappLink("a b\nc"), "https://wa.me/?text=a%20b%0Ac");
  });
});

describe("guarantee note", () => {
  test("the tier figures apply only where the guarantee pairs with the loan", () => {
    // The view shows tier figures only when pairs is true.
    assert.equal(match(settings, tc("marcia")).add_ons[0].pairs, true);
    assert.equal(match(settings, tc("welder")).add_ons[0].pairs, false, "Tool Loan is not in cef.pairs_with");
  });
});

describe("why it fits", () => {
  test("soft cautions are never listed as a reason", () => {
    const r = match(settings, tc("marcia"));
    const softLabels = programmeById(settings, "m5_recovery").eligibility.filter((c) => c.soft).map((c) => c.label);
    for (const label of softLabels) assert.ok(!r.best_match.met.includes(label), label);
    assert.ok(r.best_match.met.includes("Affected by Hurricane Melissa"));
  });
});

describe("email a lender", () => {
  // Marcia's taps (see tests/answers.test.js).
  const selections = { purpose: ["recover", "equipment"], sector: "food_agro", trading_time: 96, stage: "registered",
    amount_jmd: "b2", money_handling: ["credit_union", "cash"] };
  const result = match(settings, tc("marcia"));
  const partner = settings.partners.list.find((p) => p.id === "st_elizabeth_cooperative_credit_union");

  test("the draft names the lender and programme, and says 'may be eligible'", async () => {
    const { emailDraft } = await import("../src/result.js");
    const d = emailDraft(settings, { result, selections, partner, tr });
    assert.equal(d.subject, "Enquiry about the DBJ M5 Business Recovery Programme");
    assert.match(d.body, /^Hello St\. Elizabeth Cooperative Credit Union,/);
    assert.match(d.body, /may be eligible/);
    assert.doesNotMatch(d.subject + d.body, /qualif/i);
  });

  test("the draft carries the tapped answers as labels, not money handling", async () => {
    const { emailDraft } = await import("../src/result.js");
    const d = emailDraft(settings, { result, selections, partner, tr });
    assert.match(d.body, /- Type of business: Food, baking or processing/);
    assert.match(d.body, /- Trading for: More than five years/);
    assert.match(d.body, /- Financing needed: J\$500,000 to J\$5 million/);
    assert.match(d.body, /- Needed for: Recovering from Hurricane Melissa, Equipment or machinery/);
    assert.doesNotMatch(d.body, /Credit union|Cash/, "money handling is for lender order only");
    assert.match(d.body, /- Proof of need/);
  });

  test("name and phone are left blank for the person to fill in", async () => {
    const { emailDraft } = await import("../src/result.js");
    const d = emailDraft(settings, { result, selections, partner, tr });
    assert.match(d.body, /\nName: \nPhone: \n/);
  });

  test("To is blank until DBJ confirms the lender's address", async () => {
    const { emailDraft, mailtoLink } = await import("../src/result.js");
    assert.equal(partner.email, null);
    const d = emailDraft(settings, { result, selections, partner, tr });
    assert.match(mailtoLink(d), /^mailto:\?subject=Enquiry%20about/);
    const withAddress = emailDraft(settings, { result, selections, partner: { ...partner, email: "loans@example.com" }, tr });
    assert.match(mailtoLink(withAddress), /^mailto:loans@example\.com\?subject=/);
  });

  test("unanswered questions are left out of the draft", async () => {
    const { emailDraft } = await import("../src/result.js");
    const d = emailDraft(settings, { result, selections: { sector: "food_agro" }, partner, tr });
    assert.match(d.body, /Type of business/);
    assert.doesNotMatch(d.body, /Trading for/);
  });

  test("every lender has an email slot", () => {
    for (const p of settings.partners.list) assert.ok("email" in p, p.id);
  });
});

describe("name and phone in the email (optional, never stored)", () => {
  const result = match(settings, tc("marcia"));
  const partner = { name: "Test Credit Union", email: null };

  test("typed details fill the Name and Phone lines", async () => {
    const { emailDraft } = await import("../src/result.js");
    // Made-up person only.
    const d = emailDraft(settings, { result, partner, tr, contact: { name: "Marcia Test", phone: "876-555-0100" } });
    assert.match(d.body, /\nName: Marcia Test\nPhone: 876-555-0100\n/);
  });

  test("skipping leaves the lines blank", async () => {
    const { emailDraft } = await import("../src/result.js");
    assert.match(emailDraft(settings, { result, partner, tr }).body, /\nName: \nPhone: \n/);
    assert.match(emailDraft(settings, { result, partner, tr, contact: { name: "", phone: "" } }).body, /\nName: \nPhone: \n/);
  });

  test("details are tidied to one line each", async () => {
    const { cleanContact } = await import("../src/result.js");
    assert.deepEqual(cleanContact({ name: "  Marcia \n Bcc: x@y.com ", phone: "+1 (876) 555-0100 ext" }),
      { name: "Marcia Bcc: x@y.com", phone: "+1 (876) 555-0100" });
    assert.equal(cleanContact({ name: "a".repeat(200) }).name.length, 80);
    assert.deepEqual(cleanContact(null), { name: "", phone: "" });
  });

  test("the WhatsApp text never includes them", () => {
    // shareText has no contact input at all; this guards against adding one.
    assert.equal(shareText.length, 3);
  });
});
