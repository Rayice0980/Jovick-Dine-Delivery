// Business transitions for the shared rider service. Persistence is handled
// by the service calling this module inside a transaction.
export function transitionDelivery(delivery, action, now = new Date().toISOString()) {
  const d = { ...delivery };
  const orderStatus = d.order_status;
  const fail = () => { throw new Error("This delivery transition is unavailable."); };
  const event = (status) => {
    d.status = status;
    d[status + "_at"] = now;
  };
  if (["cancelled", "delivered"].includes(orderStatus)) fail();
  switch (action.type) {
    case "offer":
      if (d.status !== "queued" || !action.rider_id ||
          !["confirmed", "preparing", "out_for_delivery"].includes(orderStatus)) fail();
      d.rider_id = action.rider_id;
      event("offered");
      break;
    case "accept":
      if (d.status !== "offered") fail();
      event("accepted");
      break;
    case "decline":
      if (d.status !== "offered") fail();
      d.rider_id = null;
      event("queued");
      break;
    case "pickup":
      if (d.status !== "accepted") fail();
      event("picked_up");
      d.order_status = "out_for_delivery";
      break;
    case "deliver":
      if (d.status !== "picked_up") fail();
      event("delivered");
      d.order_status = "delivered";
      break;
    case "issue": {
      const note = String(action.note || "").trim();
      if (!["accepted", "picked_up"].includes(d.status) || !note || note.length > 300) fail();
      d.previous_status = d.status;
      d.issue_note = note;
      event("issue");
      break;
    }
    case "resume":
      if (d.status !== "issue" || !["accepted", "picked_up"].includes(d.previous_status)) fail();
      event(d.previous_status);
      delete d.previous_status;
      break;
    case "cancel":
      if (d.status !== "issue") fail();
      event("cancelled");
      d.order_status = "cancelled";
      delete d.previous_status;
      break;
    default: fail();
  }
  return d;
}

// These functions return changes for the caller to persist together.
export function reviewApplication(rider, decision, now = new Date().toISOString()) {
  if (rider.approval !== "pending" || !["approved", "rejected"].includes(decision))
    throw new Error("This application cannot be reviewed.");
  return { ...rider, approval: decision, reviewed_at: now };
}

export function assignCompanyBike(rider, bike, hasActiveDelivery) {
  if (rider.approval !== "approved" || rider.online || hasActiveDelivery ||
      rider.bike_id || bike.rider_id)
    throw new Error("Choose an available company bike and an approved off-shift rider.");
  return {
    rider: { ...rider, bike_id: bike.id },
    bike: { ...bike, rider_id: rider.id },
  };
}

export function setRiderShift(rider, online, hasActiveDelivery, now = new Date().toISOString()) {
  if (rider.approval !== "approved" || typeof online !== "boolean" ||
      (online && !rider.bike_id) || (!online && hasActiveDelivery))
    throw new Error("This shift change is unavailable.");
  return {
    ...rider, online, shift_updated_at: now,
    ...(!online ? { location: null } : {}),
  };
}
