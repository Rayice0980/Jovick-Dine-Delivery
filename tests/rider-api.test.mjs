import test from "node:test";
import assert from "node:assert/strict";
import { createRiderApi } from "../scripts/rider-api.mjs";

test("rider operations call the shared service with order identifiers", async () => {
  const calls = [];
  const api = createRiderApi({ functions: { invoke: async (name, options) => {
    calls.push([name, options.body]); return { data: { ok: true }, error: null };
  } } });
  await api.workspace("company");
  await api.assignOrder(42, "rider-id");
  await api.update(42, "picked_up");
  assert.deepEqual(calls, [
    ["rider-service", { operation: "rider_workspace", parameters: { p_view: "company" } }],
    ["rider-service", { operation: "rider_assign_order", parameters: { p_order_id: 42, p_rider_id: "rider-id" } }],
    ["rider-service", { operation: "rider_update_delivery", parameters: { p_order_id: 42, p_status: "picked_up", p_note: "" } }],
  ]);
});
test("missing service is reported without falling back to fake orders", async () => {
  const api = createRiderApi({ functions: { invoke: async () => ({ error: {} }) } });
  await assert.rejects(api.workspace("rider"), /not deployed/);
  await assert.rejects(createRiderApi(null).workspace("rider"), /not configured/);
});
