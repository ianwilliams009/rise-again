# Rise & Thrive

A phone-first finder that helps Jamaican micro and small business owners see which DBJ financing programmes they may be eligible for, and where to go next. Six tap-only questions, about two minutes, no name needed.

Key files:
- `data/programmes.json`: every programme, rule, question, partner and piece of result text. It is the single source of truth.
- `data/ui.json`: interface text (buttons, headings, status messages) that is the same in every country.
- `index.html`, `styles.css`, `src/app.js`: the app. Plain HTML, CSS and JavaScript modules, no framework and no build step.
- `src/result.js`: what the result screen shows (lenders by channel, kind and parish; documents; terms; share text), as pure tested functions. `src/result-view.js`: draws it, section by section in the order of `result_screen.sections`. `src/home-view.js`: the home screen (landing page), built from `meta.welcome`, `meta.landing`, the programme list and `how_it_works`. `src/dom.js`: the `h()` element helper.
- Splash screen: plain HTML in `index.html`, so it shows before any script or data loads; `src/app.js` fades it once the home screen is ready (first open at least 9.8 s: the Hurricane Melissa scene, storm.jpg, holds for 7 s like the campaign clip, then dissolves into the logo).
- `src/matcher.js`: the deterministic matcher. `src/answers.js`: turns tapped options into matcher answers, using each question's `answer_field`, `sets` and `default_sets`. `src/t.js`: text helpers (`t`, `createTranslator`, `formatJMD`).
- `tests/`: run with `npm test` (Node's built-in runner, no dependencies).
- `npm start`: local server on http://localhost:8080 (`scripts/serve.js`).
- `docs/brief.md`: the project brief (not yet added).

## Rules

### Content and wording
- Always say "you may be eligible". Never say "you qualify", "approved", "guaranteed" or anything similar.
- A lender makes every credit decision. Every result screen shows the reminder: "This is a guide, not an approval. The lender makes the decision."
- Items with `verified: false` show the badge "To be confirmed with DBJ".
- Show a rate only from `terms.interest_display`; `interest_note` is for the team. A programme without `interest_display` shows no rate.
- Do not show the M5 minimum loan size until DBJ confirms it. Use 8% fixed for M5, stated as applying to the Refinance and Reboot tracks only.

### Programme rules come from the JSON
- Never hard-code programmes, amounts, rates, sectors, partners or eligibility rules in code. Read them from `data/programmes.json`.
- One settings file per country (`jm.json` pattern). No country rules in code.
- The matcher is deterministic plain code that follows `matcher.steps`, `matcher.ops` and `matcher.null_rule`. No AI decides eligibility.
- AI may only map a free-text answer to an option value, or rewrite `why_it_fits` in plain language. It must not add programmes, figures or eligibility claims that are not in the JSON.
- `rules_reference` is background for humans. Code reads `eligibility` and `when`.
- The `test_cases` in the JSON must keep passing. Run them after any change to the matcher or the data.

### Questions
- Tap-only: every question is answered by tapping an option. Free text is optional and never required.
- "Not sure yet" and "Prefer not to say" (null answers) must never cause an error or a no-match.
- `money_handling` changes which lender is suggested first. It never excludes a programme.
- Time-in-business rules use `months_trading`, not time since registration.
- Unregistered users see the Get formal checklist above a provisional result. Never a dead end.

### Personal data
- No personal data is collected. Nothing is asked before the result, and answers are not saved. The only thing the app stores is `rt-intro-seen` in localStorage, so the full splash intro plays on the first open only; it says nothing about the person.
- Never ask for anything in `personal_data.never_ask` (TRN, ID number, date of birth, home address, bank details, income or credit score).
- The features under `personal_data` (contact step, demographics, anonymous insights) stay off by default. The finder must work fully with them off.
- Use made-up (synthetic) data only, in demos, tests and screenshots. Never store real personal data.
- Contacting a lender is always done by the person, one lender at a time: Send to WhatsApp and Email open a draft in their own app, and they tap send. The app never sends anything, never BCCs several lenders, and never auto-sends leads. Real referrals wait for the contact step in `personal_data.optional_contact_step` and its conditions.
- On the first Email tap, the person may type their name and phone (both optional, skippable) to fill in the drafts. These are the only typed fields in the app. They live in memory only (`state.contact`): never written to storage, never sent by the app, never in the WhatsApp text or any statistics, and cleared on Start again or reload. Never ask for email address here; the email goes from their own account.
- Unregistered users can also message a support organisation (JBDC first) for help to get formal, from `get_formal.support`. Same rules as lenders: a draft in their own email or WhatsApp, one organisation at a time, name and phone only in the email. Support emails and WhatsApp numbers stay `null` until DBJ confirms them.
- Lender email addresses live in `partners.list[].email`; with `null`, the draft opens with To blank. For the concept they are test addresses, `dbjreferral@` on each lender's real web domain, with `email_is_test: true` so the app shows a "Test address" tag. Those mailboxes do not exist. Replace them with addresses DBJ confirms before any real use, and set `email_is_test` to false.

### Phone-first and weak signal
- Design for a small phone screen first: large tap targets, one question per screen, short plain sentences.
- Must work on weak or patchy signal: small page weight, no heavy frameworks or large images, works offline once loaded, and degrades gracefully when the network drops.
- The matcher runs on the device. Getting a result needs no server round trip.
- `sw.js` (service worker) caches every file on the first visit, answers from the cache at once, and refreshes in the background. When you add, remove or rename a file the app loads, add it to `PRECACHE` in `sw.js` and bump `VERSION`; `tests/offline.test.js` fails if the list is incomplete. Keep the whole finder under 100 KB compressed (also tested).
- The built-in browser pane in the Claude app does not run service workers; test offline behaviour in a normal Chrome or Edge.

### Language
- English first.
- Keep all user-facing text out of the code so it can be translated later (planned: fr, ht, es). Programme, question and result text goes in `data/programmes.json`; interface text goes in `data/ui.json`. No user-facing strings in `src/`. Two exceptions, because they must show before `data/ui.json` loads: the splash words in `index.html` and the load-failure message in `src/app.js`.
- Any text field may be a string or an object keyed by language code. Read every field through `t()`, or through `ui()`, `text()` and `money()` from `createTranslator`.
