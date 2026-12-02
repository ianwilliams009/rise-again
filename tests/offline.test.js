import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const sw = read("sw.js").toString();

// The PRECACHE list from sw.js.
const precache = JSON.parse(
  sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, "]"),
);
const files = precache.filter((p) => p !== "./");

// Everything the finder needs to open and work offline.
const needed = [
  "index.html",
  "styles.css",
  "manifest.webmanifest",
  "icon.svg",
  ...readdirSync(new URL("src/", root)).filter((f) => f.endsWith(".js")).map((f) => `src/${f}`),
  ...readdirSync(new URL("data/", root)).filter((f) => f.endsWith(".json")).map((f) => `data/${f}`),
];

describe("offline", () => {
  test("the service worker caches every file the finder needs", () => {
    for (const f of needed) assert.ok(files.includes(f), `sw.js PRECACHE is missing ${f} (and bump VERSION)`);
  });

  test("every cached file exists", () => {
    for (const f of files) assert.ok(existsSync(new URL(f, root)), `sw.js PRECACHE lists ${f}, which does not exist`);
  });

  test("every file the page and scripts load is cached", () => {
    const html = read("index.html").toString();
    const refs = [...html.matchAll(/(?:href|src)="([^"#:]+)"/g)].map((m) => m[1]);
    for (const r of refs) assert.ok(files.includes(r), `index.html loads ${r}, not in PRECACHE`);
    for (const f of files.filter((x) => x.startsWith("src/"))) {
      for (const [, imp] of read(f).toString().matchAll(/from "\.\/([^"]+)"/g)) {
        assert.ok(files.includes(`src/${imp}`), `${f} imports ${imp}, not in PRECACHE`);
      }
    }
    for (const [, data] of read("src/app.js").toString().matchAll(/loadJSON\("([^"]+)"\)/g)) {
      assert.ok(files.includes(data), `app.js loads ${data}, not in PRECACHE`);
    }
  });

  test("the manifest is valid and its icon exists", () => {
    const m = JSON.parse(read("manifest.webmanifest"));
    assert.equal(m.display, "standalone");
    for (const icon of m.icons) assert.ok(files.includes(icon.src), icon.src);
  });

  test("the whole finder stays under 100 KB compressed (weak signal)", () => {
    const total = files.reduce((sum, f) => sum + gzipSync(read(f)).length, 0) + gzipSync(sw).length;
    assert.ok(total < 100 * 1024, `${Math.round(total / 1024)} KB compressed`);
  });
});
