// Shared rider service contract. The server owns all workflow decisions.
export function createRiderApi(client) {
  async function call(name, args = {}) {
    if (!client) throw new Error("The shared service is not configured.");
    const { data, error } = await client.functions.invoke("rider-service", {
      body: { operation: name, parameters: args },
    });
    if (error) {
      let detail;
      try { detail = await error.context?.json(); } catch {}
      throw new Error(detail?.error || "The shared rider service is unavailable or not deployed.");
    }
    return data;
  }
  return {
    workspace: (view) => call("rider_workspace", { p_view: view }),
    quote: (area, items) => call("checkout_quote", { area, items }),
    accounts: () => call("account_workspace"),
    account: (action, args) => call("account_command", { action, args }),
    paymentList: () => call("payment_list"),
    paymentStart: (orderId) => call("payment_start", { order_id: orderId }),
    paymentCheck: (orderId) => call("payment_check", { order_id: orderId }),
    paymentReconcile: (orderId) => call("payment_reconcile", { order_id: orderId }),
    registerPush: (token) => call("push_register", { token }),
    unregisterPush: () => call("push_unregister"),
    apply: (phone, area) => call("rider_apply", { p_phone: phone, p_area: area }),
    review: (id, decision) => call("rider_review", { p_rider_id: id, p_decision: decision }),
    addBike: (reference, model) => call("rider_add_bike", { p_reference: reference, p_model: model }),
    assignBike: (riderId, bikeId) => call("rider_assign_bike", { p_rider_id: riderId, p_bike_id: bikeId }),
    shift: (online) => call("rider_set_shift", { p_online: online }),
    assignOrder: (orderId, riderId) => call("rider_assign_order", { p_order_id: orderId, p_rider_id: riderId }),
    update: (orderId, status, note = "") => call("rider_update_delivery", { p_order_id: orderId, p_status: status, p_note: note }),
    location: (lat, lng) => call("rider_report_location", { p_lat: lat, p_lng: lng }),
    stopLocation: () => call("rider_stop_location"),
  };
}
