import test from "node:test";
import assert from "node:assert/strict";
import { initialState, applyAction, activeJob, dispatch, readState } from "../scripts/rider-store.mjs";

test("company approves an application and assigns its own bike", () => {
  let s = applyAction(initialState(), { type: "apply", name: "Sample rider", phone: "08000000002", zone: "Wuse" });
  const id = s.riders.at(-1).id;
  assert.throws(() => applyAction(s, { type: "assign_bike", riderId: id, bikeId: "bike-2" }));
  s = applyAction(s, { type: "review", id, approval: "approved" });
  s = applyAction(s, { type: "assign_bike", riderId: id, bikeId: "bike-2" });
  s = applyAction(s, { type: "shift", id, online: true });
  assert.equal(s.riders.at(-1).bikeId, "bike-2");
  assert.equal(s.riders.at(-1).online, true);
});

test("dispatch and rider complete a delivery", () => {
  let s = applyAction(initialState(), { type: "shift", id: "rider-1", online: true });
  s = applyAction(s, { type: "create_job", reference: "TEST-1", pickup: "Kitchen", destination: "Wuse", phone: "08000000001" });
  const id = s.jobs[0].id;
  s = applyAction(s, { type: "assign_job", id, riderId: "rider-1" });
  assert.ok(activeJob(s, "rider-1"));
  for (const status of ["accepted", "picked_up", "delivered"])
    s = applyAction(s, { type: "job_status", id, riderId: "rider-1", status });
  assert.equal(s.jobs[0].status, "delivered");
  assert.equal(activeJob(s, "rider-1"), undefined);
});

test("location is shared only during a shift and cleared when it ends", () => {
  const location = { type: "location", id: "rider-1", lat: 9.06, lng: 7.49 };
  assert.throws(() => applyAction(initialState(), location));
  let s = applyAction(initialState(), { type: "shift", id: "rider-1", online: true });
  s = applyAction(s, location);
  assert.equal(s.riders[0].location.lat, 9.06);
  s = applyAction(s, { type: "shift", id: "rider-1", online: false });
  assert.equal(s.riders[0].location, null);
});

test("reported issues can be resolved and local changes persist", () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  dispatch({ type: "shift", id: "rider-1", online: true }, storage);
  dispatch({ type: "create_job", reference: "TEST-2", pickup: "Kitchen", destination: "Garki", phone: "08000000001" }, storage);
  const id = readState(storage).jobs[0].id;
  dispatch({ type: "assign_job", id, riderId: "rider-1" }, storage);
  dispatch({ type: "job_status", id, riderId: "rider-1", status: "accepted" }, storage);
  dispatch({ type: "job_status", id, riderId: "rider-1", status: "issue", note: "Kitchen delayed" }, storage);
  dispatch({ type: "resolve_issue", id, resolution: "resume" }, storage);
  assert.equal(readState(storage).jobs[0].status, "accepted");
});
