// Local workflow demonstration. Use sample details only.
export const KEY = "jovick-rider-operations-demo-v2";
export function initialState() {
  return {
    version: 2,
    bikes: [
      { id: "bike-1", code: "JVC-001", model: "Delivery motorcycle" },
      { id: "bike-2", code: "JVC-002", model: "Delivery motorcycle" },
    ],
    riders: [{ id: "rider-1", name: "Demo rider", phone: "", approval: "approved", bikeId: "bike-1", online: false, location: null }],
    jobs: [],
  };
}
const id = () => crypto.randomUUID();
const check = (ok, message) => { if (!ok) throw new Error(message); };
const text = (v, max = 120) => String(v || "").trim().slice(0, max);
const phone = (v) => String(v || "").replace(/[\s()-]/g, "");
const validPhone = (v) => /^\+?[0-9]{10,15}$/.test(v);
export const activeJob = (s, riderId) => s.jobs.find((j) =>
  j.riderId === riderId && ["offered", "accepted", "picked_up", "issue"].includes(j.status));

export function applyAction(original, a) {
  const s = structuredClone(original);
  const rider = (key) => s.riders.find((r) => r.id === key);
  const bike = (key) => s.bikes.find((b) => b.id === key);
  const job = (key) => s.jobs.find((j) => j.id === key);
  const now = new Date().toISOString();
  switch (a.type) {
    case "apply": {
      const name = text(a.name), contact = phone(a.phone), zone = text(a.zone);
      check(name && validPhone(contact) && zone, "Enter a name, valid phone number and preferred area.");
      check(!s.riders.some((r) => r.phone && r.phone === contact), "An application with that phone already exists.");
      s.riders.push({ id: id(), name, phone: contact, zone, approval: "pending", bikeId: null, online: false, location: null, appliedAt: now });
      break;
    }
    case "review": {
      const r = rider(a.id);
      check(r?.approval === "pending" && ["approved", "declined"].includes(a.approval), "This application cannot be reviewed.");
      r.approval = a.approval; break;
    }
    case "add_bike": {
      const code = text(a.code, 40).toUpperCase(), model = text(a.model);
      check(code && model && !s.bikes.some((b) => b.code === code), "Enter a unique company bike reference and model.");
      s.bikes.push({ id: id(), code, model }); break;
    }
    case "assign_bike": {
      const r = rider(a.riderId), b = bike(a.bikeId);
      check(r?.approval === "approved" && b && !s.riders.some((x) => x.bikeId === b.id), "Choose an approved rider and an unassigned bike.");
      check(!r.online && !activeJob(s, r.id), "End the rider's shift before changing bikes.");
      r.bikeId = b.id; r.location = null; break;
    }
    case "release_bike": {
      const r = rider(a.id);
      check(r?.bikeId && !r.online && !activeJob(s, r.id), "End the shift and finish active jobs before releasing the bike.");
      r.bikeId = null; r.location = null; break;
    }
    case "shift": {
      const r = rider(a.id);
      check(r?.approval === "approved" && (!a.online || r.bikeId), "Approval and a company bike are required.");
      check(a.online || !activeJob(s, r.id), "Finish your active delivery before ending the shift.");
      r.online = Boolean(a.online);
      if (!r.online) r.location = null;
      break;
    }
    case "disconnect": {
      const r = rider(a.id);
      if (r) { r.online = false; r.location = null; }
      break;
    }
    case "location": {
      const r = rider(a.id), lat = Number(a.lat), lng = Number(a.lng);
      check(r?.online && Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180, "Location is unavailable.");
      r.location = { lat, lng, updatedAt: now }; break;
    }
    case "stop_location": {
      const r = rider(a.id);
      if (r) r.location = null;
      break;
    }
    case "create_job": {
      const reference = text(a.reference, 60), pickup = text(a.pickup), destination = text(a.destination, 200), contact = phone(a.phone);
      check(reference && pickup && destination && validPhone(contact), "Enter a reference, pickup, destination and valid contact number.");
      check(!s.jobs.some((j) => j.reference === reference), "That order reference already exists.");
      s.jobs.push({ id: id(), reference, pickup, destination, phone: contact, riderId: null, status: "queued", createdAt: now });
      break;
    }
    case "assign_job": {
      const j = job(a.id), r = rider(a.riderId);
      check(j?.status === "queued" && r?.approval === "approved" && r.online && r.bikeId && !activeJob(s, r.id), "Choose an available approved rider.");
      j.riderId = r.id; j.status = "offered"; break;
    }
    case "job_status": {
      const j = job(a.id);
      const next = { offered: ["accepted", "declined"], accepted: ["picked_up", "issue"], picked_up: ["delivered", "issue"] };
      check(j && j.riderId === a.riderId && next[j.status]?.includes(a.status), "This update is unavailable.");
      if (a.status === "declined") { j.status = "queued"; j.riderId = null; }
      else if (a.status === "issue") {
        const note = text(a.note, 300);
        check(note, "Describe the issue.");
        j.previousStatus = j.status; j.status = "issue"; j.issue = note;
      } else j.status = a.status;
      break;
    }
    case "resolve_issue": {
      const j = job(a.id);
      check(j?.status === "issue" && ["resume", "cancelled"].includes(a.resolution), "This issue cannot be resolved.");
      j.status = a.resolution === "resume" ? j.previousStatus : "cancelled";
      delete j.previousStatus; break;
    }
    default: throw new Error("Unknown action.");
  }
  return s;
}
export function readState(storage = localStorage) {
  try {
    const s = JSON.parse(storage.getItem(KEY));
    if (s?.version === 2 && Array.isArray(s.bikes) && Array.isArray(s.riders) && Array.isArray(s.jobs)) return s;
  } catch {}
  const s = initialState();
  storage.setItem(KEY, JSON.stringify(s));
  return s;
}
export function dispatch(action, storage = localStorage) {
  const s = applyAction(readState(storage), action);
  storage.setItem(KEY, JSON.stringify(s));
  return s;
}
