const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const pages = fs.readdirSync(root).filter((name) => name.endsWith(".html"));

test("local page assets and links exist", () => {
  const missing = [];
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, page), "utf8");
    for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const ref = match[1].split(/[?#]/)[0];
      if (!ref || /^(?:https?:|mailto:|tel:|data:|\/\/)/i.test(ref)) continue;
      if (!fs.existsSync(path.resolve(root, ref))) missing.push(`${page}: ${ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("page element IDs are unique within each page", () => {
  const duplicates = [];
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, page), "utf8");
    const seen = new Set();
    for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
      if (seen.has(match[1])) duplicates.push(`${page}: ${match[1]}`);
      seen.add(match[1]);
    }
  }
  assert.deepEqual(duplicates, []);
});

test("relative JavaScript imports exist", () => {
  const missing = [];
  const scripts = path.join(root, "scripts");
  for (const file of fs.readdirSync(scripts).filter((name) => name.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(scripts, file), "utf8");
    for (const match of source.matchAll(/(?:from\s*|import\s*)["'](\.[^"']+)["']/g)) {
      if (!fs.existsSync(path.resolve(scripts, match[1]))) missing.push(`${file}: ${match[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});
