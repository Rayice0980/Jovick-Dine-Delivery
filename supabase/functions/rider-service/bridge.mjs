// Translate the browser's operations to the internal persistence commands.
export function resolveOperation(operation, parameters = {}) {
  const p = parameters;
  if (operation === "push_register") return { push: "register", token: p.token, company: false };
  if (operation === "push_unregister") return { push: "unregister", company: false };
  if (operation === "payment_list") return { payment: "list", company: false };
  if (operation === "payment_start" || operation === "payment_check")
    return { payment: operation === "payment_start" ? "start" : "check", orderId: p.order_id, company: false };
  if (operation === "payment_reconcile")
    return { payment: "check", orderId: p.order_id, company: true };
  if (operation === "checkout_quote")
    return { quote: { area: p.area, items: p.items }, company: false };
  if (operation === "account_workspace") return { accounts: true, company: true };
  if (operation === "account_command") {
    if (!["tariff", "collect", "restaurant_paid", "delivery_paid"].includes(p.action))
      throw new Error("Unknown accounting action.");
    return { accountAction: p.action, args: p.args || {}, company: true };
  }
  const operations = {
    rider_apply: ["apply", { phone: p.p_phone, area: p.p_area }],
    rider_review: ["review", { rider_id: p.p_rider_id, decision: p.p_decision }],
    rider_add_bike: ["add_bike", { reference: p.p_reference, model: p.p_model }],
    rider_assign_bike: ["assign_bike", { rider_id: p.p_rider_id, bike_id: p.p_bike_id }],
    rider_set_shift: ["shift", { online: p.p_online }],
    rider_assign_order: ["assign_order", { order_id: p.p_order_id, rider_id: p.p_rider_id }],
    rider_report_location: ["location", { lat: p.p_lat, lng: p.p_lng }],
    rider_stop_location: ["stop_location", {}],
  };
  if (operation === "rider_workspace") {
    if (!["rider", "company"].includes(p.p_view)) throw new Error("Unknown workspace.");
    return { workspace: p.p_view, company: p.p_view === "company" };
  }
  if (operation === "rider_update_delivery") {
    if (!["accepted", "declined", "picked_up", "delivered", "issue", "resume", "cancelled"].includes(p.p_status))
      throw new Error("Unknown delivery update.");
    return { action: "update_delivery", company: ["resume", "cancelled"].includes(p.p_status),
      args: { order_id: p.p_order_id, status: p.p_status, note: p.p_note || "" } };
  }
  if (!Object.hasOwn(operations, operation)) throw new Error("Unknown rider operation.");
  const [action, args] = operations[operation];
  return { action, args, company: ["review", "add_bike", "assign_bike", "assign_order"].includes(action) };
}
