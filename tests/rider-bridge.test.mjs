import test from "node:test";
import assert from "node:assert/strict";
import { resolveOperation } from "../supabase/functions/rider-service/bridge.mjs";

test("company operations use the company path", () => {
  for (const op of ["rider_review", "rider_add_bike", "rider_assign_bike", "rider_assign_order"])
    assert.equal(resolveOperation(op).company, true);
  assert.equal(resolveOperation("rider_workspace", { p_view: "company" }).company, true);
  assert.equal(resolveOperation("rider_update_delivery", { p_status: "resume" }).company, true);
});
test("rider operations preserve delivery and shift parameters", () => {
  assert.deepEqual(resolveOperation("rider_update_delivery", {
    p_order_id: 42, p_status: "picked_up",
  }), { action: "update_delivery", company: false,
    args: { order_id: 42, status: "picked_up", note: "" } });
  assert.deepEqual(resolveOperation("rider_set_shift", { p_online: true }),
    { action: "shift", company: false, args: { online: true } });
  assert.throws(() => resolveOperation("unknown"));
  assert.throws(() => resolveOperation("rider_workspace", { p_view: "unknown" }));
});
test("checkout quotes and company accounting use their respective paths", () => {
  assert.deepEqual(resolveOperation("checkout_quote", { area: "Wuse", items: [{ id: 1 }] }),
    { quote: { area: "Wuse", items: [{ id: 1 }] }, company: false });
  assert.equal(resolveOperation("account_workspace").company, true);
  assert.equal(resolveOperation("account_command", { action: "tariff" }).company, true);
  assert.throws(() => resolveOperation("account_command", { action: "unknown" }));
});

test("push registration uses the rider path", () => {
  assert.deepEqual(resolveOperation("push_register", { token: "device-token" }),
    { push: "register", token: "device-token", company: false });
  assert.deepEqual(resolveOperation("push_unregister"), { push: "unregister", company: false });
});
