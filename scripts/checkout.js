import { supabase, supabaseConfigured } from "./supabase-client.js";
import { createRiderApi } from "./rider-api.mjs";

document.addEventListener("DOMContentLoaded", async () => {
  const form = document.getElementById("checkoutForm");
  const summary = document.getElementById("checkoutSummary");
  const note = document.getElementById("checkoutNote");
  const submitButton = document.getElementById("placeOrderButton");
  const areaInput = document.getElementById("checkoutArea");
  const quoteLabel = document.getElementById("checkoutDeliveryQuote");
  const grandTotal = document.getElementById("checkoutGrandTotal");
  let quote = null, quoteKey = "", quoteSequence = 0, foodSubtotal = 0;
  const money = (value) => "₦" + Number(value).toLocaleString("en-NG");
  const cart = () => {
    try {
      const items = JSON.parse(localStorage.getItem("jovick-cart") || "[]");
      return Array.isArray(items)
        ? items.filter(
            (x) =>
              (x.preorderRequestId || Number.isInteger(Number(x.id))) &&
              Number.isInteger(Number(x.qty)) &&
              Number(x.qty) > 0,
          )
        : [];
    } catch {
      return [];
    }
  };
  function showNote(text, isError = false) {
    note.textContent = text;
    note.classList.toggle("is-error", isError);
    note.hidden = false;
  }
  function renderSummary(menuItems) {
    const items = cart();
    summary.replaceChildren();
    if (!items.length) {
      const p = document.createElement("p");
      p.append(document.createTextNode("Your bag is empty. "));
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = "foods.html";
      link.textContent = "Browse the menu";
      p.append(link);
      summary.append(p);
      submitButton.disabled = true;
      return;
    }
    let subtotal = 0;
    items.forEach((item) => {
      const food = item.preorderRequestId
        ? {
            name: item.name || "Accepted pre-order",
            price: Number(item.price || 0),
            restaurantName: item.restaurantName || "Accepting business",
          }
        : menuItems.get(Number(item.id));
      if (!food) return;
      const qty = Number(item.qty),
        line = food.price * qty;
      subtotal += line;
      const row = document.createElement("div");
      row.className = "cart-item";
      const details = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = food.name;
      const quantity = document.createElement("small");
      quantity.textContent =
        "Qty: " +
        qty +
        (item.preorderRequestId
          ? " · Private pre-order for " + food.restaurantName
          : "");
      details.append(name, quantity);
      const price = document.createElement("strong");
      price.textContent = money(line);
      row.append(details, price);
      summary.append(row);
    });
    const total = document.createElement("div");
    total.className = "cart-total";
    const label = document.createElement("span");
    label.textContent = "Food subtotal";
    const amount = document.createElement("strong");
    amount.textContent = money(subtotal);
    total.append(label, amount);
    summary.append(total);
    foodSubtotal = subtotal;
    if (!subtotal) {
      submitButton.disabled = true;
      showNote(
        "Your cart items could not be matched to the current menu. Return to the menu and add them again.",
        true,
      );
    }
  }

  function quoteItems() {
    return cart().map((item) => item.preorderRequestId
      ? { preorder_request_id: item.preorderRequestId, qty: Number(item.qty) }
      : { id: Number(item.id), qty: Number(item.qty) });
  }
  async function refreshQuote() {
    const sequence = ++quoteSequence;
    const area = areaInput.value, items = quoteItems();
    quote = null; quoteKey = ""; submitButton.disabled = true;
    quoteLabel.textContent = area ? "Checking…" : "Choose an area";
    grandTotal.textContent = "—";
    if (!area || !items.length || !foodSubtotal) return;
    try {
      const result = await createRiderApi(supabase).quote(area, items);
      if (sequence !== quoteSequence) return;
      if (!Number.isFinite(Number(result.delivery_total))) throw new Error("Invalid quote");
      quote = result; quoteKey = JSON.stringify([area, items]);
      quoteLabel.textContent = money(result.delivery_total) +
        (result.deliveries > 1 ? " · " + result.deliveries + " deliveries" : "");
      grandTotal.textContent = money(foodSubtotal + Number(result.delivery_total));
      submitButton.disabled = false;
    } catch {
      if (sequence !== quoteSequence) return;
      quoteLabel.textContent = "Delivery quote unavailable";
    }
  }

  if (!supabaseConfigured || !supabase) {
    showNote(
      "Ordering is temporarily unavailable because the database connection is not configured.",
      true,
    );
    submitButton.disabled = true;
    return;
  }
  let menuItems = new Map();
  try {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    const user = sessionData.session?.user;
    if (!user) {
      window.location.replace("login.html?next=checkout");
      return;
    }
    const [profileResult, menuResult] = await Promise.all([
      supabase
        .from("profiles")
        .select("full_name, phone, account_type")
        .eq("id", user.id)
        .single(),
      supabase.rpc("get_public_available_menu"),
    ]);
    if (profileResult.error) throw profileResult.error;
    if (menuResult.error) throw menuResult.error;
    if (profileResult.data.account_type !== "customer")
      throw new Error("Only customer accounts can place customer orders.");
    document.getElementById("checkoutName").value =
      profileResult.data.full_name || "";
    document.getElementById("checkoutPhone").value =
      profileResult.data.phone || "";
    document.getElementById("checkoutEmail").value = user.email || "";
    menuItems = new Map(
      menuResult.data.map((food) => [
        Number(food.id),
        { name: food.name, price: Number(food.price) },
      ]),
    );

    await syncAcceptedPreordersInBag(user.id);

    const requestedFor = document.getElementById("requestedFor");
    if (requestedFor) {
      const minTime = new Date(Date.now() + 15 * 60 * 1000);
      requestedFor.min = new Date(
        minTime.getTime() - minTime.getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16);
      requestedFor.max = new Date(
        Date.now() +
          30 * 24 * 60 * 60 * 1000 -
          new Date().getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16);
    }
    renderSummary(menuItems);
    await refreshQuote();
    areaInput.addEventListener("change", refreshQuote);
    let quoteTimer;
    areaInput.addEventListener("input", () => {
      ++quoteSequence; quote = null; submitButton.disabled = true;
      quoteLabel.textContent = "Checking…"; grandTotal.textContent = "—";
      clearTimeout(quoteTimer); quoteTimer = setTimeout(refreshQuote, 350);
    });
  } catch (error) {
    showNote(
      error.message ||
        "We couldn't prepare checkout. Please refresh and try again.",
      true,
    );
    submitButton.disabled = true;
    return;
  }

  async function syncAcceptedPreordersInBag(customerId) {
    const { data: requestResult, error: requestError } = await supabase.rpc(
      "get_my_preorder_bag",
    );
    if (requestError) throw requestError;
    const requests = requestResult || [];
    let savedCart = [];
    try {
      const parsed = JSON.parse(localStorage.getItem("jovick-cart") || "[]");
      savedCart = Array.isArray(parsed) ? parsed : [];
    } catch {
      savedCart = [];
    }
    const orderedIds = new Set(
      requests
        .filter((request) => request.status === "ordered")
        .map((request) => String(request.request_id)),
    );
    savedCart = savedCart.filter(
      (item) =>
        !item.preorderRequestId ||
        !orderedIds.has(String(item.preorderRequestId)),
    );
    requests
      .filter(
        (request) =>
          request.status === "accepted" && Number(request.accepted_price) > 0,
      )
      .forEach((request) => {
        const requestId = String(request.request_id);
        const privateItem = {
          id: "preorder:" + requestId,
          preorderRequestId: requestId,
          qty: Number(request.quantity),
          name: request.dish_name,
          price: Number(request.accepted_price),
          restaurantId: request.accepted_restaurant_id,
          restaurantName: request.restaurant_name || "Accepting business",
        };
        if (!Number.isInteger(privateItem.qty) || privateItem.qty < 1) return;
        const existing = savedCart.find(
          (item) => String(item.preorderRequestId || "") === requestId,
        );
        if (existing) Object.assign(existing, privateItem);
        else savedCart.push(privateItem);
      });
    localStorage.setItem("jovick-cart", JSON.stringify(savedCart));
    window.dispatchEvent(
      new CustomEvent("jovick:cart-updated", {
        detail: { source: "accepted-preorder" },
      }),
    );
    return savedCart;
  }
  async function refreshAcceptedPreordersInCheckout() {
    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const user = sessionData.session?.user;
      if (!user) return;
      await syncAcceptedPreordersInBag(user.id);
      renderSummary(menuItems);
      await refreshQuote();
    } catch (error) {
      console.error(
        "Accepted pre-orders could not be refreshed during checkout.",
        error,
      );
    }
  }
  window.setInterval(() => {
    if (document.visibilityState === "visible")
      refreshAcceptedPreordersInCheckout();
  }, 30000);
  window.addEventListener("focus", refreshAcceptedPreordersInCheckout);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const items = cart();
    if (!items.length) {
      showNote(
        "Your cart is empty. Please add a meal before placing your order.",
        true,
      );
      return;
    }
    if (
      items.some((item) =>
        item.preorderRequestId
          ? !item.name || !Number(item.price)
          : !menuItems.has(Number(item.id)),
      )
    ) {
      showNote(
        "One or more meals are no longer available. Return to the menu and add them again.",
        true,
      );
      return;
    }
    const values = new FormData(form);
    if (!quote || quoteKey !== JSON.stringify([String(values.get("area") || ""), quoteItems()])) {
      await refreshQuote();
      showNote("Review the delivery quote before placing your order.", true);
      return;
    }
    const payload = {
      p_customer_name: String(values.get("name") || "").trim(),
      p_customer_phone: String(values.get("phone") || "").trim(),
      p_customer_email: String(values.get("email") || "").trim(),
      p_delivery_address: String(values.get("address") || "").trim(),
      p_delivery_area: String(values.get("area") || "").trim(),
      p_payment_method: String(values.get("payment") || "").trim(),
      p_delivery_notes: String(values.get("notes") || "").trim(),
      p_items: items.map((item) =>
        item.preorderRequestId
          ? {
              preorder_request_id: item.preorderRequestId,
              qty: Number(item.qty),
            }
          : { id: Number(item.id), qty: Number(item.qty) },
      ),
      p_requested_for: values.get("requestedFor")
        ? new Date(String(values.get("requestedFor"))).toISOString()
        : null,
    };
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
    showNote("Submitting your order securely…");
    try {
      const { data, error } = await supabase.rpc(
        "place_customer_orders",
        payload,
      );
      if (error) throw error;
      const orders = Array.isArray(data) ? data : data ? [data] : [];
      if (!orders.length || orders.some((order) => !order?.order_number)) {
        throw new Error(
          "We couldn't confirm all order numbers. Check My Orders before trying again.",
        );
      }
      let savedTotals = new Map();
      try {
        const { data: saved } = await supabase.from("orders")
          .select("id,total").in("id", orders.map((order) => order.order_id));
        savedTotals = new Map((saved || []).map((order) => [String(order.id), order.total]));
      } catch {}
      localStorage.removeItem("jovick-cart");
      localStorage.removeItem("jovick-menu-cache");
      form.reset();
      const success = document.createElement("div");
      success.className = "order-success";
      const heading = document.createElement("h3");
      heading.textContent =
        orders.length > 1
          ? "Your orders have been received!"
          : "Your order has been received!";
      const amount = document.createElement("p");
      const totals = orders.map((order) => savedTotals.get(String(order.order_id)));
      amount.textContent = totals.every((total) => total != null)
        ? "Combined order total: " + money(totals.reduce((sum, total) => sum + Number(total), 0))
        : "View My Orders for your saved totals.";
      const status = document.createElement("p");
      status.textContent =
        "Each business has its own order to confirm and prepare. Payment has not been processed.";
      const orderList = document.createElement("ul");
      orders.forEach((order) => {
        const item = document.createElement("li");
        item.textContent =
          (order.restaurant_name || "Business") +
          " — Order " +
          order.order_number +
          " — " +
          (savedTotals.has(String(order.order_id)) ? money(savedTotals.get(String(order.order_id))) : "See saved total") +
          " — Awaiting confirmation";
        orderList.append(item);
      });
      const requestedFor = values.get("requestedFor");
      const schedule = requestedFor ? document.createElement("p") : null;
      if (schedule)
        schedule.textContent =
          "Requested time: " +
          new Date(String(requestedFor)).toLocaleString("en-NG", {
            dateStyle: "medium",
            timeStyle: "short",
          });
      const link = document.createElement("a");
      link.className = "btn";
      link.href = "dashboard.html#orders";
      link.textContent = "View my orders";
      success.append(heading, amount, status, orderList);
      if (schedule) success.append(schedule);
      success.append(link);
      summary.replaceChildren(success);
      showNote(
        orders.length > 1
          ? "Your checkout succeeded. Separate orders were sent to " +
              orders.length +
              " businesses."
          : "Order saved successfully. You can view it from your customer dashboard.",
      );
    } catch (error) {
      showNote(
        error.message ||
          "We couldn't place your order. Your cart is still saved; please try again.",
        true,
      );
    } finally {
      submitButton.disabled = !quote || !cart().length;
      submitButton.removeAttribute("aria-busy");
    }
  });
});
