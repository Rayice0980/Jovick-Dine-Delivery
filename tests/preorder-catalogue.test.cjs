const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs
  .readFileSync(path.join(__dirname, "../scripts/preorder-catalogue.js"), "utf8")
  .replace(/^import .*;\s*/, "");

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.textContent = "";
    this.classList = { toggle() {} };
  }
  append(...nodes) { this.children.push(...nodes); }
  get lastChild() { return this.children.at(-1); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener() {}
}

async function renderCatalogue(availabilityResult, publicMenuResult) {
  const elements = Object.fromEntries(
    ["preorderDishCatalogue", "preorderCatalogueNote", "preorderCatalogueCount",
      "viewAllPreorderDishes"].map((id) => [id, new Element("div")]),
  );
  let onReady;
  const document = {
    getElementById: (id) => elements[id] || null,
    createElement: (tag) => new Element(tag),
    addEventListener: (event, callback) => { if (event === "DOMContentLoaded") onReady = callback; },
  };
  const supabase = {
    async rpc() {
      return publicMenuResult || { data: null, error: { message: "Unavailable" } };
    },
    from(table) {
      const result = table === "dish_catalog"
        ? { data: [{ id: 1, name: "Jollof Rice", category: "Rice", description: "Rice dish" }], error: null }
        : availabilityResult;
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        then(resolve, reject) {
          return (result instanceof Error ? Promise.reject(result) : Promise.resolve(result))
            .then(resolve, reject);
        },
      };
    },
  };
  vm.runInNewContext(source, { document, supabase, supabaseConfigured: true });
  await onReady();
  return elements;
}

test("shows live availability when it is returned", async () => {
  const elements = await renderCatalogue({ data: [{ dish_id: 1, price: 2500 }], error: null });
  const card = elements.preorderDishCatalogue.children[0];
  assert.ok(card.children.some((child) => child.textContent.includes("Available now")));
  assert.ok(card.children.some((child) => child.textContent.includes("₦2,500")));
});

test("keeps dishes visible without offering preorders when availability fails", async () => {
  const elements = await renderCatalogue({ data: null, error: { message: "Request failed" } });
  const card = elements.preorderDishCatalogue.children[0];
  assert.ok(card.children.some((child) => child.textContent === "Jollof Rice"));
  assert.ok(card.children.some((child) => child.textContent === "Availability could not be checked"));
  assert.ok(!card.children.some((child) => child.tag === "button"));
  assert.match(elements.preorderCatalogueNote.textContent, /could not be checked/);
});

test("offers a preorder when availability is known and empty", async () => {
  const elements = await renderCatalogue(
    { data: [], error: null }, { data: [], error: null },
  );
  const card = elements.preorderDishCatalogue.children[0];
  assert.ok(card.children.some((child) => child.tag === "button" && child.textContent === "Request pre-order"));
});

test("uses the public menu when the direct availability list is empty", async () => {
  const elements = await renderCatalogue(
    { data: [], error: null },
    { data: [{ name: "Jollof Rice", price: 3200 }], error: null },
  );
  const card = elements.preorderDishCatalogue.children[0];
  assert.ok(card.children.some((child) => child.textContent.includes("Available now")));
  assert.ok(!card.children.some((child) => child.tag === "button"));
});

test("uses the public menu when direct availability is unavailable", async () => {
  const elements = await renderCatalogue(
    { data: null, error: { message: "Request failed" } },
    { data: [{ name: "Jollof Rice", price: 3200 }], error: null },
  );
  const card = elements.preorderDishCatalogue.children[0];
  assert.ok(card.children.some((child) => child.textContent.includes("Available now")));
  assert.ok(card.children.some((child) => child.textContent.includes("₦3,200")));
});

test("keeps the catalogue when the availability request rejects", async () => {
  const elements = await renderCatalogue(new Error("Connection failed"));
  const card = elements.preorderDishCatalogue.children[0];
  assert.ok(card.children.some((child) => child.textContent === "Jollof Rice"));
  assert.ok(!card.children.some((child) => child.tag === "button"));
});
