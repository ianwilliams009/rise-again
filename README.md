# Rise and Thrive

A phone-first finder that helps micro and small business owners in Jamaica see which Development Bank of Jamaica (DBJ) financing programmes they **may be eligible** for, and where to go next.

Six tap-only questions, about two minutes, no name needed.

**Live:** https://ianwilliams009.github.io/rise-again/

> **Draft.** The programme information was compiled from public web sources on 2 December 2026 and has **not** been confirmed by DBJ. Every programme is marked "To be confirmed with DBJ" in the app. This is a guide, not an approval: a lender makes every credit decision.

## What it does

- Asks six questions: what the money is for, type of business, time trading, registration, amount, and how the business handles money.
- Shows the programme that may fit best, a runner-up, why it may fit, key terms, the DBJ guarantee, a government grant for businesses hit by Hurricane Melissa, and what to bring.
- Lists partner lenders by type, filtered by parish, with what to say at the lender.
- Unregistered businesses get a "Get formal" checklist above a provisional result. Never a dead end.
- **Send to WhatsApp** and **Email** open a draft in the person's own app. They choose who to send it to and tap send themselves.
- Works offline after the first visit, and can be added to a phone's home screen.

## Privacy

- No account, no tracking, no analytics, no server.
- Answers stay in the page's memory and are gone on reload. Nothing is written to the phone's storage.
- Name and phone are optional, asked only to fill in a lender email, and never saved or sent by the app.
- Demos and tests use made-up people only.

## How it is built

Plain HTML, CSS and JavaScript modules. No framework, no build step, no dependencies. About 30 KB compressed.

| Path | What it is |
| --- | --- |
| `data/programmes.json` | Every programme, rule, question, lender and piece of result text, for Jamaica. The single source of truth. |
| `data/ui.json` | Interface text shared by every country (buttons, headings, messages). |
| `src/matcher.js` | Deterministic matcher. Plain code evaluates the rules in the JSON; no AI decides eligibility. |
| `src/answers.js` | Turns tapped options into the answers the matcher reads. |
| `src/home-view.js` | The home screen (landing page). The splash screen is plain HTML in `index.html`. |
| `src/result.js`, `src/result-view.js` | What the result screen shows, and how it is drawn. |
| `src/t.js` | Text and translation helpers. |
| `src/app.js`, `index.html`, `styles.css` | The app. |
| `sw.js` | Service worker for offline use. |
| `tests/` | Node's built-in test runner. |

Programme rules are never written in code. To change a programme, edit `data/programmes.json` and run the tests.

## Run it

Needs [Node.js](https://nodejs.org/) 22 or later.

```sh
npm start   # http://localhost:8080
npm test    # all tests, including the test cases in data/programmes.json
```

## Translations

English first. French, Haitian Creole and Spanish are planned. Any text field in the data files can be a plain string or an object keyed by language, for example `{"en": "Back", "ht": "Retounen"}`.

## Project rules

See [CLAUDE.md](CLAUDE.md).
