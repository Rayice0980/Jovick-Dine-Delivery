import { KEY, readState, dispatch, activeJob } from "./rider-store.mjs";

const page = document.body.dataset.riderPage;
const root = document.getElementById("riderWorkspace");
const message = document.getElementById("riderMessage");
let selected = sessionStorage.getItem("jovick-demo-rider") || "";
let watchId = null;
let trackingRider = null;
let lastLocationAt = 0;
let offers = new Set();
let firstRender = true;
let registration;

function el(tag, text = "", cls = "") {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function panel(title, copy = "") {
  const p = el("section", "", "fleet-panel");
  p.append(el("h2", title));
  if (copy) p.append(el("p", copy, "panel-copy"));
  root.append(p);
  return p;
}
function say(text, error = false) {
  message.textContent = text;
  message.classList.toggle("error", error);
}
function act(action, success, after) {
  try {
    const state = dispatch(action);
    if (after) after(state);
    render();
    say(success);
  } catch (error) { say(error.message || "Could not complete that action.", true); }
}
function button(parent, label, callback, secondary = false) {
  const b = el("button", label, secondary ? "fleet-button secondary" : "fleet-button");
  b.type = "button"; b.addEventListener("click", callback); parent.append(b);
  return b;
}
function actionButton(parent, label, action, success, secondary = false) {
  return button(parent, label, () => act(action, success), secondary);
}
function field(form, label, name, options = null, type = "text") {
  const wrap = el("label", label, "fleet-field");
  const input = el(options ? "select" : "input");
  if (options) {
    for (const [value, title] of options) {
      const o = el("option", title); o.value = value; input.append(o);
    }
  } else {
    input.type = type; input.maxLength = name === "note" ? 300 : 200;
  }
  input.name = name; input.required = true;
  wrap.append(input); form.append(wrap);
  return input;
}
function form(parent, label, submit) {
  const f = el("form", "", "fleet-form");
  parent.append(f);
  return [f, () => {
    const b = el("button", label, "fleet-button"); b.type = "submit"; f.append(b);
    f.addEventListener("submit", (e) => {
      e.preventDefault(); submit(Object.fromEntries(new FormData(f)));
    });
  }];
}
function row(parent, title, detail, status = "") {
  const r = el("article", "", "fleet-row");
  r.append(el("h3", title), el("p", detail, "panel-copy"));
  if (status) r.append(el("span", status.replaceAll("_", " "), "fleet-status"));
  parent.append(r);
  return r;
}
function actions(parent) { const a = el("div", "", "row-actions"); parent.append(a); return a; }
function link(parent, label, href, external = false) {
  const a = el("a", label, "fleet-button secondary");
  a.href = href;
  if (external) { a.target = "_blank"; a.rel = "noopener"; }
  parent.append(a);
}
const bike = (s, id) => s.bikes.find((b) => b.id === id)?.code || "No bike";
const rider = (s, id) => s.riders.find((r) => r.id === id);
const maps = (place) => "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(place);

function trackingPanel(s) {
  const p = panel("Company tracking", "Last reported position during an online shift. Updates require the rider page to remain active.");
  p.id = "trackingPanel";
  fillTracking(p, s);
}
function fillTracking(p, s) {
  p.querySelectorAll(".fleet-row, .fleet-empty").forEach((n) => n.remove());
  const online = s.riders.filter((r) => r.approval === "approved" && r.online);
  if (!online.length) p.append(el("p", "No riders online.", "fleet-empty"));
  for (const r of online) {
    const loc = r.location;
    const age = loc ? Date.now() - new Date(loc.updatedAt).getTime() : Infinity;
    const label = loc ? "Last seen " + new Date(loc.updatedAt).toLocaleTimeString() + (age > 120000 ? " · stale" : "") : "Location not sharing";
    const item = row(p, r.name, bike(s, r.bikeId) + " · " + label, "online");
    if (loc) link(actions(item), "View last position", "https://www.google.com/maps?q=" + encodeURIComponent(loc.lat + "," + loc.lng), true);
  }
}
function desk(s) {
  const applications = panel("Rider applications", "Review applications before assigning a company bike.");
  const pending = s.riders.filter((r) => r.approval === "pending");
  if (!pending.length) applications.append(el("p", "No applications awaiting review.", "fleet-empty"));
  for (const r of pending) {
    const item = row(applications, r.name, r.phone + " · " + r.zone, r.approval);
    const a = actions(item);
    actionButton(a, "Approve", { type: "review", id: r.id, approval: "approved" }, "Rider approved.");
    actionButton(a, "Decline", { type: "review", id: r.id, approval: "declined" }, "Application declined.", true);
  }
  const roster = panel("Company riders", "Assign company-owned bikes to approved riders.");
  for (const r of s.riders.filter((r) => r.approval !== "pending")) {
    const item = row(roster, r.name, (r.phone || "Demo account") + " · " + bike(s, r.bikeId), r.approval + (r.online ? " · online" : " · offline"));
    if (r.approval !== "approved" || r.online || activeJob(s, r.id)) continue;
    const free = s.bikes.filter((b) => !s.riders.some((x) => x.bikeId === b.id));
    if (free.length) {
      const [f, end] = form(item, "Assign bike", (v) =>
        act({ type: "assign_bike", riderId: r.id, bikeId: v.bikeId }, "Company bike assigned."));
      field(f, "Available company bike", "bikeId", free.map((b) => [b.id, b.code + " · " + b.model])); end();
    }
    if (r.bikeId) actionButton(actions(item), "Release bike", { type: "release_bike", id: r.id }, "Bike released.", true);
  }
  const bikes = panel("Company bikes", "Inventory owned by Jovick.");
  for (const b of s.bikes) {
    const owner = s.riders.find((r) => r.bikeId === b.id);
    row(bikes, b.code, b.model + (owner ? " · " + owner.name : ""), owner ? "assigned" : "available");
  }
  const [bf, be] = form(bikes, "Add company bike", (v) => act({ type: "add_bike", ...v }, "Bike added."));
  field(bf, "Bike reference", "code"); field(bf, "Model", "model"); be();
  trackingPanel(s);
  const jobs = panel("Delivery dispatch", "Offer a delivery to an available rider. This form creates a sample job.");
  for (const j of s.jobs) {
    const item = row(jobs, j.reference, j.pickup + " → " + j.destination + " · " + (rider(s, j.riderId)?.name || "Unassigned"), j.status);
    if (j.issue) item.append(el("p", "Issue · " + j.issue, "panel-copy"));
    if (j.status === "queued") {
      const free = s.riders.filter((r) => r.approval === "approved" && r.online && r.bikeId && !activeJob(s, r.id));
      if (!free.length) item.append(el("p", "No available riders.", "panel-copy"));
      else {
        const [f, end] = form(item, "Offer delivery", (v) =>
          act({ type: "assign_job", id: j.id, riderId: v.riderId }, "Delivery offered."));
        field(f, "Available rider", "riderId", free.map((r) => [r.id, r.name])); end();
      }
    } else if (j.status === "issue") {
      const a = actions(item);
      actionButton(a, "Resume delivery", { type: "resolve_issue", id: j.id, resolution: "resume" }, "Delivery resumed.");
      actionButton(a, "Cancel delivery", { type: "resolve_issue", id: j.id, resolution: "cancelled" }, "Delivery cancelled.", true);
    }
  }
  const [jf, je] = form(jobs, "Create sample delivery", (v) => act({ type: "create_job", ...v }, "Sample delivery queued."));
  field(jf, "Order reference", "reference"); field(jf, "Restaurant pickup", "pickup");
  field(jf, "Delivery address", "destination"); field(jf, "Customer phone", "phone", null, "tel"); je();
}
function stopTracking(disconnect = false) {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  if (trackingRider) {
    try { dispatch({ type: disconnect ? "disconnect" : "stop_location", id: trackingRider }); } catch {}
  }
  trackingRider = null; lastLocationAt = 0;
}
function startTracking(r) {
  if (!navigator.geolocation) { say("Location is unavailable on this device.", true); return; }
  trackingRider = r.id;
  watchId = navigator.geolocation.watchPosition((position) => {
    if (Date.now() - lastLocationAt < 15000) return;
    try {
      dispatch({ type: "location", id: r.id, lat: position.coords.latitude, lng: position.coords.longitude });
      lastLocationAt = Date.now(); say("Location shared for this shift.");
    } catch (error) { stopTracking(); say(error.message, true); render(); }
  }, () => {
    stopTracking(); say("Location could not be shared. Check your device location permission.", true); render();
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
  say("Waiting for location permission and a position."); render();
}
function riderPage(s) {
  if (!s.riders.some((r) => r.id === selected)) selected = s.riders[0]?.id || "";
  const p = panel("Shift status", "Choose a sample rider to preview the workflow.");
  const label = el("label", "Demo rider", "fleet-field"), select = el("select");
  for (const r of s.riders) { const o = el("option", r.name); o.value = r.id; select.append(o); }
  select.value = selected;
  select.addEventListener("change", () => {
    stopTracking(true);
    if (selected) { try { dispatch({ type: "disconnect", id: selected }); } catch {} }
    selected = select.value; sessionStorage.setItem("jovick-demo-rider", selected);
    firstRender = true; render();
  });
  label.append(select); p.append(label);
  const r = rider(s, selected);
  if (r) {
    p.append(el("p", "Application · " + r.approval, "panel-copy"));
    p.append(el("p", "Company bike · " + bike(s, r.bikeId), "panel-copy"));
    if (r.approval === "approved" && r.bikeId) {
      const a = actions(p);
      button(a, r.online ? "End shift" : "Go online", () => {
        act({ type: "shift", id: r.id, online: !r.online }, "Shift updated.", () => {
          if (r.online) stopTracking();
        });
      }, r.online);
      if (r.online) {
        if (trackingRider === r.id) button(a, "Stop sharing location", () => { stopTracking(); render(); say("Location sharing stopped."); }, true);
        else button(a, "Share shift location", () => startTracking(r), true);
      }
    }
    p.append(el("p", r.online ? "Online · " + (trackingRider === r.id ? "Location sharing active" : "Location not sharing") : "Offline", "panel-copy"));
  }
  const jobs = panel("My deliveries", "Use these controls only when stopped safely.");
  const mine = s.jobs.filter((j) => j.riderId === selected);
  const currentOffers = new Set(mine.filter((j) => j.status === "offered").map((j) => j.id));
  if (!firstRender && [...currentOffers].some((id) => !offers.has(id))) {
    say("A new delivery is waiting.");
    if ("Notification" in window && Notification.permission === "granted") {
      registration?.showNotification("Jovick Rider", { body: "A delivery is waiting." }).catch(() => {});
    }
  }
  offers = currentOffers; firstRender = false;
  if (!mine.length) jobs.append(el("p", "No assigned deliveries yet.", "fleet-empty"));
  for (const j of mine) {
    const item = row(jobs, j.reference, "Pickup · " + j.pickup + " | Destination · " + j.destination, j.status);
    const a = actions(item);
    if (["offered", "accepted", "picked_up"].includes(j.status)) {
      link(a, "Call customer", "tel:" + j.phone);
      link(a, "Pickup directions", maps(j.pickup), true);
      link(a, "Delivery directions", maps(j.destination), true);
    }
    const update = (status) => ({ type: "job_status", id: j.id, riderId: selected, status });
    if (j.status === "offered") {
      actionButton(a, "Accept", update("accepted"), "Delivery accepted.");
      actionButton(a, "Decline", update("declined"), "Returned to dispatch.", true);
    } else if (j.status === "accepted") actionButton(a, "Confirm pickup", update("picked_up"), "Pickup confirmed.");
    else if (j.status === "picked_up") actionButton(a, "Confirm delivery", update("delivered"), "Delivery completed.");
    if (["accepted", "picked_up"].includes(j.status)) {
      const details = el("details"); details.append(el("summary", "Report a delivery issue")); item.append(details);
      const [f, end] = form(details, "Send issue", (v) => act({ ...update("issue"), note: v.note }, "Issue sent to the company desk."));
      field(f, "Describe the issue", "note"); end();
    }
  }
  const apply = panel("Rider application", "Submit a sample application for company review.");
  const [f, end] = form(apply, "Submit application", (v) =>
    act({ type: "apply", ...v }, "Application submitted for review.", (state) => {
      selected = state.riders.at(-1).id; sessionStorage.setItem("jovick-demo-rider", selected); firstRender = true;
    }));
  field(f, "Rider name", "name"); field(f, "Phone", "phone", null, "tel"); field(f, "Preferred area", "zone"); end();
  button(apply, "Enable local notifications", async () => {
    if (!("Notification" in window)) { say("Notifications are unavailable on this device.", true); return; }
    const permission = await Notification.requestPermission();
    say(permission === "granted" ? "Local notifications enabled while this page is active." : "Notifications were not enabled.");
  }, true);
}
function render() {
  const s = readState();
  root.replaceChildren();
  if (page === "dispatch") desk(s); else riderPage(s);
}
function withoutLocation(s) {
  if (!s) return "";
  return JSON.stringify({ ...s, riders: s.riders.map(({ location, ...r }) => r) });
}
window.addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  try {
    const old = JSON.parse(e.oldValue), next = JSON.parse(e.newValue);
    if (withoutLocation(old) === withoutLocation(next)) {
      const p = document.getElementById("trackingPanel");
      if (p && next) fillTracking(p, next);
      return;
    }
  } catch {}
  render();
});
window.addEventListener("pagehide", () => {
  if (page === "rider" && selected) { stopTracking(true); try { dispatch({ type: "disconnect", id: selected }); } catch {} }
});
if (page === "dispatch") setInterval(() => {
  const p = document.getElementById("trackingPanel"); if (p) fillTracking(p, readState());
}, 30000);
if (page === "rider" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").then((r) => { registration = r; }).catch(() => {});
}
render();
