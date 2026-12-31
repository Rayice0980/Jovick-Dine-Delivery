import test from "node:test";
import assert from "node:assert/strict";
import { transitionDelivery, reviewApplication, assignCompanyBike, setRiderShift } from "../supabase/functions/_shared/rider-workflow.mjs";

const initial = () => ({ status: "queued", order_status: "preparing", rider_id: null });
const step = (d, action) => transitionDelivery(d, action, "2026-10-13T12:00:00Z");

test("delivery moves the restaurant order only at pickup and completion", () => {
  let d = initial();
  d = step(d, { type: "offer", rider_id: "r1" });
  d = step(d, { type: "accept" });
  assert.equal(d.order_status, "preparing");
  d = step(d, { type: "pickup" });
  assert.equal(d.order_status, "out_for_delivery");
  d = step(d, { type: "deliver" });
  assert.equal(d.order_status, "delivered");
  assert.ok(d.delivered_at);
  assert.throws(() => step(d, { type: "pickup" }));
});
test("declining returns the delivery to the queue", () => {
  const offered = step(initial(), { type: "offer", rider_id: "r1" });
  const d = step(offered, { type: "decline" });
  assert.equal(d.status, "queued");
  assert.equal(d.rider_id, null);
});
test("issues retain pickup progress when resumed", () => {
  let d = step(initial(), { type: "offer", rider_id: "r1" });
  d = step(d, { type: "accept" });
  d = step(d, { type: "pickup" });
  assert.throws(() => step(d, { type: "issue", note: "" }));
  d = step(d, { type: "issue", note: "Address unclear" });
  assert.equal(step(d, { type: "resume" }).status, "picked_up");
  assert.equal(step(d, { type: "cancel" }).order_status, "cancelled");
});
test("unconfirmed and cancelled orders cannot be offered", () => {
  for (const order_status of ["received", "cancelled", "delivered"])
    assert.throws(() => step({ ...initial(), order_status }, { type: "offer", rider_id: "r1" }));
});
test("approval, company bike assignment and shift changes follow the workflow", () => {
  const rider = reviewApplication({ id: "r1", approval: "pending" }, "approved");
  const assigned = assignCompanyBike(rider, { id: "b1", rider_id: null }, false);
  assert.equal(assigned.bike.rider_id, "r1");
  const online = setRiderShift(assigned.rider, true, false);
  assert.throws(() => setRiderShift(online, false, true));
  assert.equal(setRiderShift(online, false, false).location, null);
  assert.throws(() => assignCompanyBike(online, { id: "b2" }, false));
});
