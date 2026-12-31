import { supabase } from "./supabase-client.js";
import { createRiderApi } from "./rider-api.mjs";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./supabase-config.js";

const api = createRiderApi(supabase);
const view = document.body.dataset.riderPage === "dispatch" ? "company" : "rider";
const root = document.getElementById("riderWorkspace");
const notice = document.getElementById("riderMessage");
let watch = null, sharing = false, lastReport = 0, editing = false;
let snapshot = "", seenOffers = null, polling = false, worker;
const nativeApp = !!window.Capacitor?.isNativePlatform?.();
let nativeBridge, nativeWatch = null;
let pushEnabled = false;
if (view === "rider" && !nativeApp && "serviceWorker" in navigator)
  navigator.serviceWorker.register("./sw.js").then((registration) => { worker = registration; }).catch(() => {});
async function nativeServices() {
  return nativeBridge ||= await import("./native-bridge.bundle.mjs");
}

function observeOffers(data) {
  if (view !== "rider") return;
  const current = new Set((data.deliveries || []).filter((d) => d.status === "offered").map((d) => d.order_id));
  if (seenOffers && [...current].some((id) => !seenOffers.has(id))) {
    message("A new delivery is waiting.");
    if (nativeApp) {
      if (!pushEnabled) nativeServices().then((bridge) => bridge.alertDelivery()).catch(() => {});
    } else if ("Notification" in window && Notification.permission === "granted") {
      if (worker) worker.showNotification("Jovick Rider", { body: "A new delivery is waiting." }).catch(() => {});
      else { try { new Notification("Jovick Rider", { body: "A new delivery is waiting." }); } catch {} }
    }
  }
  seenOffers = current;
}

function node(tag, text, cls = "") {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function message(text, error = false) {
  notice.textContent = text;
  notice.classList.toggle("error", error);
}
function panel(title) {
  const p = node("section", "", "fleet-panel");
  p.append(node("h2", title)); root.append(p); return p;
}
function row(p, title, detail) {
  const r = node("article", "", "fleet-row");
  r.append(node("h3", title), node("p", detail, "panel-copy")); p.append(r); return r;
}
function button(p, label, fn) {
  const b = node("button", label, "fleet-button secondary"); b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try { await fn(); } catch (e) { message(e.message, true); }
    finally { b.disabled = false; }
  };
  p.append(b);
}
function form(p, fields, label, submit) {
  const f = node("form", "", "fleet-form"); p.append(f);
  for (const [name, title, type = "text", options] of fields) {
    const l = node("label", title, "fleet-field");
    const input = node(options ? "select" : "input");
    if (options) for (const [value, caption] of options) {
      const o = node("option", caption); o.value = value; input.append(o);
    }
    else { input.type = type; input.maxLength = 200; }
    input.name = name; input.required = true; l.append(input); f.append(l);
  }
  const b = node("button", label, "fleet-button"); b.type = "submit"; f.append(b);
  f.onsubmit = async (e) => {
    e.preventDefault(); b.disabled = true;
    try { await submit(Object.fromEntries(new FormData(f))); }
    catch (error) { message(error.message, true); }
    finally { b.disabled = false; }
  };
}
function link(p, label, href, external = false) {
  const a = node("a", label, "fleet-button secondary"); a.href = href;
  if (external) { a.target = "_blank"; a.rel = "noopener"; } p.append(a);
}
async function change(operation, success) {
  await operation(); await load(); message(success);
}
function stopWatch() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  if (nativeWatch !== null) nativeBridge.stopLocation(nativeWatch).catch(() => {});
  nativeWatch = null;
  watch = null; sharing = false; lastReport = 0;
}
async function share() {
  if (nativeApp) {
    sharing = true;
    try {
      const bridge = await nativeServices();
      const id = await bridge.startLocation(async (p) => {
        if (!sharing || Date.now() - lastReport < 15000) return;
        lastReport = Date.now();
        try {
          const { data, error } = await supabase.auth.getSession();
          if (error || !data.session) throw new Error("Please sign in again to share location.");
          const response = await bridge.postLocation({ url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY },
            data.session, p.coords.latitude, p.coords.longitude);
          if (response.status < 200 || response.status >= 300) throw new Error("Location could not be shared. Check your connection and sign-in.");
          message("Shift location shared.");
        }
        catch (e) { stopWatch(); message(e.message, true); }
      }, () => { stopWatch(); message("Location unavailable.", true); });
      if (!sharing) await bridge.stopLocation(id);
      else nativeWatch = id;
      message("Location sharing started.");
    } catch (e) { stopWatch(); throw e; }
    return;
  }
  if (!navigator.geolocation) throw new Error("Location is unavailable on this device.");
  sharing = true;
  watch = navigator.geolocation.watchPosition(async (p) => {
    if (!sharing || Date.now() - lastReport < 15000) return;
    lastReport = Date.now();
    try { await api.location(p.coords.latitude, p.coords.longitude); message("Shift location shared."); }
    catch (e) { stopWatch(); message(e.message, true); }
  }, () => { stopWatch(); message("Location permission or position unavailable.", true); },
  { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
  message("Waiting for your location.");
}
function authScreen() {
  const p = panel("Sign in to Jovick");
  const credentials = [["email", "Email", "email"], ["password", "Password", "password"]];
  form(p, credentials, "Sign in", async (v) => {
    const { error } = await supabase.auth.signInWithPassword(v);
    if (error) throw error;
    await load();
  });
  if (view === "rider") {
    const q = panel("Create an account");
    form(q, [...credentials, ["name", "Full name"]], "Register", async (v) => {
      const { data, error } = await supabase.auth.signUp({
        email: v.email, password: v.password,
        options: { emailRedirectTo: location.href.split("?")[0],
          data: { full_name: v.name, account_type: "customer" } }
      });
      if (error) throw error;
      if (data.session) await load();
      else message("Check your email to confirm your account, then sign in.");
    });
  }
}
function riderScreen(data) {
  const r = data.rider;
  if (!r) {
    const p = panel("Apply to ride");
    form(p, [["phone", "Phone", "tel"], ["area", "Preferred area"]], "Submit application",
      (v) => change(() => api.apply(v.phone, v.area), "Application submitted."));
    return;
  }
  const p = panel("My shift");
  p.append(node("p", "Application · " + r.approval + " | Bike · " + (r.bike_reference || "Unassigned"), "panel-copy"));
  if (nativeApp)
    button(p, "Enable delivery alerts", async () => {
      if (r.approval !== "approved") throw new Error("Your rider application must be approved first.");
      const bridge = await nativeServices();
      const token = await bridge.registerPush(
        (value) => api.registerPush(value).catch(() => { pushEnabled = false; }),
        () => { load().catch((e) => message(e.message, true)); });
      const result = await api.registerPush(token);
      if (!result.configured) {
        await api.unregisterPush().catch(() => {});
        await bridge.unregisterPush().catch(() => {});
        throw new Error("Company push delivery is not configured yet.");
      }
      pushEnabled = true;
      message("Delivery alerts enabled.");
    });
  else if ("Notification" in window && Notification.permission !== "granted")
    button(p, "Enable delivery alerts", async () => {
      const permission = await Notification.requestPermission();
      message(permission === "granted" ? "Foreground delivery alerts enabled." : "Delivery alerts were not enabled.");
    });
  if (r.approval === "approved" && r.bike_reference) {
    button(p, r.online ? "End shift" : "Go online", async () => {
      await api.shift(!r.online);
      if (r.online) { stopWatch(); await api.stopLocation(); }
      await load(); message("Shift updated.");
    });
    if (r.online) button(p, sharing ? "Stop location sharing" : "Share shift location", async () => {
      if (sharing) { stopWatch(); await api.stopLocation(); message("Location sharing stopped."); }
      else await share();
      await load();
    });
  }
  const jobs = panel("My deliveries");
  if (!data.deliveries?.length) jobs.append(node("p", "No deliveries assigned."));
  for (const j of data.deliveries || []) {
    const item = row(jobs, j.order_number, j.status + " · " + j.pickup + " → " + j.destination);
    if (["offered", "accepted", "picked_up"].includes(j.status)) {
      if (j.phone) link(item, "Call customer", "tel:" + String(j.phone).replace(/[^+\d]/g, ""));
      for (const [label, address] of [["Pickup directions", j.pickup], ["Delivery directions", j.destination]])
        if (address) link(item, label, "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(address), true);
    }
    const next = { offered: [["Accept", "accepted"], ["Decline", "declined"]],
      accepted: [["Confirm pickup", "picked_up"]], picked_up: [["Confirm delivery", "delivered"]] };
    for (const [label, status] of next[j.status] || [])
      button(item, label, () => change(() => api.update(j.order_id, status), "Delivery updated."));
    if (["accepted", "picked_up"].includes(j.status))
      form(item, [["note", "Describe the issue"]], "Report issue",
        (v) => change(() => api.update(j.order_id, "issue", v.note), "Issue reported."));
  }
}
function companyScreen(data) {
  const p = panel("Rider applications and assignments");
  for (const r of data.riders || []) {
    const item = row(p, r.name, r.approval + " · " + (r.bike_reference || "No bike") + (r.online ? " · Online" : ""));
    if (r.approval === "pending")
      item.append(node("p", [r.phone, r.area].filter(Boolean).join(" · "), "panel-copy"));
    if (r.approval === "pending")
      for (const decision of ["approved", "rejected"])
        button(item, decision === "approved" ? "Approve" : "Reject",
          () => change(() => api.review(r.id, decision), "Application reviewed."));
    const free = (data.bikes || []).filter((b) => !b.rider_id);
    if (r.approval === "approved" && !r.online && !r.bike_reference && free.length)
      form(item, [["bike", "Company bike", "text", free.map((b) => [b.id, b.reference])]], "Assign bike",
        (v) => change(() => api.assignBike(r.id, v.bike), "Bike assigned."));
    if (r.online && r.location) {
      item.append(node("p", "Last reported " + new Date(r.location.updated_at).toLocaleString(), "panel-copy"));
      link(item, "View position", "https://www.google.com/maps?q=" + encodeURIComponent(r.location.lat + "," + r.location.lng), true);
    }
  }
  const bikes = panel("Company bikes");
  for (const b of data.bikes || []) row(bikes, b.reference, b.model);
  form(bikes, [["reference", "Bike reference"], ["model", "Model"]], "Add bike",
    (v) => change(() => api.addBike(v.reference, v.model), "Bike added."));
  const orders = panel("Delivery dispatch");
  for (const o of data.orders || []) {
    const item = row(orders, o.order_number, o.status + " · " + o.pickup + " → " + o.destination);
    const free = (data.riders || []).filter((r) => r.online && r.bike_reference && !r.busy);
    if (!o.rider_id && free.length && o.dispatchable)
      form(item, [["rider", "Available rider", "text", free.map((r) => [r.id, r.name])]], "Offer delivery",
        (v) => change(() => api.assignOrder(o.order_id, v.rider), "Delivery offered."));
    if (o.status === "issue")
      for (const status of ["resume", "cancelled"])
        button(item, status === "resume" ? "Resume" : "Cancel delivery",
          () => change(() => api.update(o.order_id, status), "Issue resolved."));
  }
  const accounts = panel("Delivery pricing and accounts");
  accounts.append(node("p", "Amounts are records of expected shares. Mark payments only after confirming the actual transfer.", "panel-copy"));
  api.accounts().then((data) => {
    const money = (v) => "₦" + Number(v).toLocaleString("en-NG");
    for (const t of data.tariffs || []) row(accounts, t.area === "*" ? "Default delivery fee" : t.area, money(t.fee));
    form(accounts, [["area", "Area (* for default)"], ["fee", "Fee in naira", "number"]], "Save tariff",
      (v) => change(() => api.account("tariff", v), "Delivery tariff saved."));
    for (const a of data.accounts || []) {
      const item = row(accounts, a.order_number,
        "Restaurant " + money(a.restaurant_due) + " · Jovick " + money(a.jovick_commission) +
        " · Delivery " + money(a.delivery_due) + " · " + a.collection_state);
      if (a.needs_review) item.append(node("p", "Payment needs manual review.", "panel-copy"));
      if (a.online_paid_at)
        item.append(node("p", (a.provider_mode === "test" ? "Test" : "Online") + " payment confirmed.", "panel-copy"));
      if (a.provider_fee_kobo != null)
        item.append(node("p", "Paystack fee · " + money(Number(a.provider_fee_kobo) / 100), "panel-copy"));
      else if (a.payment_reference)
        button(item, "Check Paystack payment", async () => {
          const result = await api.paymentReconcile(a.order_id);
          if (result.paid) { await load(); message("Payment confirmation recorded."); }
          else message("Payment status · " + (result.status || "pending"));
        });
      if (a.status === "delivered" && a.collection_state === "uncollected")
        button(item, "Record collection", async () => {
          if (confirm("Confirm the customer payment was actually collected?"))
            await change(() => api.account("collect", { order_id: a.order_id }), "Collection recorded.");
        });
      if (a.collection_state === "collected") {
        for (const [action, label, recorded] of [
          ["restaurant_paid", "restaurant", a.restaurant_paid_at],
          ["delivery_paid", "delivery team", a.delivery_paid_at],
        ]) {
          if (recorded) item.append(node("p", "Payment to " + label + " recorded.", "panel-copy"));
          else button(item, "Record payment to " + label, async () => {
            if (confirm("Confirm the payment to the " + label + " was actually made?"))
              await change(() => api.account(action, { order_id: a.order_id }), "Payment recorded.");
          });
        }
      }
    }
  }).catch((e) => accounts.append(node("p", e.message, "panel-copy")));
}
async function load(loadedData) {
  if (!supabase) { root.replaceChildren(); message("Supabase is not configured.", true); return; }
  const { data: session, error } = await supabase.auth.getSession();
  if (error) throw error;
  root.replaceChildren();
  if (!session.session) { authScreen(); return; }
  let data;
  try { data = loadedData || await api.workspace(view); }
  catch (error) {
    const p = panel("Rider service unavailable");
    p.append(node("p", error.message, "panel-copy"));
    button(p, "Retry", load);
    button(p, "Sign out", async () => {
      if (pushEnabled) { await api.unregisterPush().catch(() => {}); pushEnabled = false; }
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      await load();
    });
    message("The shared rider workspace could not be loaded.", true);
    return;
  }
  editing = false;
  observeOffers(data);
  snapshot = JSON.stringify(data);
  button(root, "Sign out", async () => {
    stopWatch();
    if (pushEnabled) {
      await api.unregisterPush().catch(() => {});
      await (await nativeServices()).unregisterPush().catch(() => {});
      pushEnabled = false;
    }
    const { error } = await supabase.auth.signOut();
    if (error) throw error; await load(); message("Signed out.");
  });
  if (view === "rider") riderScreen(data); else companyScreen(data);
}
load().catch((e) => { root.replaceChildren(); message(e.message, true); });
// Refresh only when no form is being edited.
root.addEventListener("input", () => { editing = true; });
setInterval(async () => {
  if (document.hidden || polling || !snapshot) return;
  polling = true;
  try {
    const data = await api.workspace(view);
    observeOffers(data);
    if (JSON.stringify(data) !== snapshot && !editing && !root.contains(document.activeElement))
      await load(data);
  } catch {} finally { polling = false; }
}, 30000);
window.addEventListener("pagehide", () => {
  if (sharing) {
    stopWatch();
    api.stopLocation().catch(() => {});
  }
});
