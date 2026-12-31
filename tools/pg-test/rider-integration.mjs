import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const rider = "11111111-1111-4111-8111-111111111111";
const buyer = "22222222-2222-4222-8222-222222222222";
const restaurant = "33333333-3333-4333-8333-333333333333";

test("migrations support a complete quoted rider delivery", async () => {
  const db = new PGlite();
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const command = (actor, action, args = {}) => query(
    "select jovick_rider_ops.command($1::uuid,$2::text,$3::jsonb) as result",
    [actor, action, JSON.stringify(args)]);
  try {
    await db.exec(`
      create table public.profiles(id uuid primary key, full_name text);
      create table public.restaurants(id uuid primary key, business_address text);
      create table public.menu_items(id bigint primary key, restaurant_id uuid, is_available boolean);
      create table public.dish_preorder_requests(id uuid primary key, accepted_restaurant_id uuid, customer_id uuid, status text);
      create table public.orders(id bigint primary key, order_number text, customer_id uuid,
        delivery_address text, customer_phone text, delivery_area text, subtotal integer,
        delivery_fee integer, total integer, status text, created_at timestamptz default now(),
        updated_at timestamptz default now());
      create table public.order_items(order_id bigint, restaurant_id uuid);
    `);
    for (const file of [
      "20261013120000_rider_persistence.sql",
      "20261013121000_rider_workspace_queries.sql",
      "20261013130000_delivery_accounting.sql",
      "20261013140000_online_payment_records.sql",
      "20261013150000_rider_notifications.sql",
    ]) {
      await db.exec(await readFile(new URL("../../supabase/migrations/" + file, import.meta.url), "utf8"));
    }
    await query("insert into public.profiles values ($1,'Rider'),($2,'Buyer')", [rider, buyer]);
    await query("insert into public.restaurants values ($1,'Wuse kitchen')", [restaurant]);
    await query("insert into public.menu_items values (1,$1,true)", [restaurant]);
    const secondRestaurant = "44444444-4444-4444-8444-444444444444";
    await query("insert into public.restaurants values ($1,'Jabi kitchen')", [secondRestaurant]);
    await query("insert into public.menu_items values (2,$1,true)", [secondRestaurant]);
    await command(rider, "apply", { phone: "08012345678", area: "Wuse" });
    await command(buyer, "review", { rider_id: rider, decision: "approved" });
    await command(buyer, "add_bike", { reference: "JVC-1", model: "Bike" });
    const [bike] = await query("select id from jovick_rider_ops.bikes");
    await command(buyer, "assign_bike", { rider_id: rider, bike_id: bike.id });
    await command(rider, "shift", { online: true });
    await command(rider, "location", { lat: 9.06, lng: 7.49 });
    await query("select jovick_rider_ops.account_command('tariff',$1::jsonb)",
      [JSON.stringify({ area: "Jabi", fee: 3500 })]);
    const [jabi] = await query("select jovick_rider_ops.checkout_quote($1,'Jabi',$2::jsonb) as result",
      [buyer, JSON.stringify([{ id: 1, qty: 1 }])]);
    assert.equal(jabi.result.delivery_total, 3500);
    await assert.rejects(query(`insert into public.orders(id,order_number,customer_id,delivery_area,
      subtotal,delivery_fee,total,status) values (2,'JVC-2',$1,'Unquoted',1000,0,1000,'received')`, [buyer]));
    const [quote] = await query("select jovick_rider_ops.checkout_quote($1,'Wuse',$2::jsonb) as result",
      [buyer, JSON.stringify([{ id: 1, qty: 1 }])]);
    assert.equal(quote.result.delivery_total, 2000);
    const [multi] = await query("select jovick_rider_ops.checkout_quote($1,'Wuse',$2::jsonb) as result",
      [buyer, JSON.stringify([{ id: 1, qty: 2 }, { id: 2, qty: 1 }])]);
    assert.equal(multi.result.deliveries, 2);
    assert.equal(multi.result.delivery_total, 4000);
    await query(`insert into public.orders(id,order_number,customer_id,delivery_address,customer_phone,
      delivery_area,subtotal,delivery_fee,total,status)
      values (1,'JVC-1',$1,'Home','08012345678','Wuse',6500,0,6500,'preparing')`, [buyer]);
    await query("insert into public.order_items values (1,$1)", [restaurant]);
    const [account] = await query("select * from jovick_rider_ops.order_accounts where order_id=1");
    assert.equal(account.jovick_commission, 650);
    assert.equal(account.restaurant_due, 5850);
    assert.equal(account.delivery_due, 2000);
    await command(buyer, "assign_order", { order_id: 1, rider_id: rider });
    const [offer] = await query("select order_id,rider_id,sent_at from jovick_rider_ops.push_outbox");
    assert.equal(Number(offer.order_id), 1);
    assert.equal(offer.rider_id, rider);
    assert.equal(offer.sent_at, null);
    for (const status of ["accepted", "picked_up", "delivered"])
      await command(rider, "update_delivery", { order_id: 1, status });
    const [order] = await query("select status,total from public.orders where id=1");
    assert.deepEqual(order, { status: "delivered", total: 8500 });
    await query("select jovick_rider_ops.account_command('collect','{\"order_id\":1}'::jsonb)");
    for (const action of ["restaurant_paid", "delivery_paid"])
      await query("select jovick_rider_ops.account_command($1,$2::jsonb)", [action, JSON.stringify({ order_id: 1 })]);
    const [workspace] = await query("select jovick_rider_ops.workspace($1,'company') as result", [buyer]);
    assert.equal(workspace.result.riders[0].location.lat, 9.06);
    assert.equal(workspace.result.orders[0].status, "delivered");
    await query(`insert into public.orders(id,order_number,customer_id,delivery_area,subtotal,delivery_fee,total,status)
      values (2,'JVC-2',$1,'Wuse',1000,0,1000,'confirmed')`, [buyer]);
    const payment = (action, details = {}) => query(
      "select jovick_rider_ops.payment_record($1,2,$2,$3::jsonb) as result",
      [buyer, action, JSON.stringify(details)]);
    const [started] = await payment("start", { mode: "test" });
    await payment("initialized", { url: "https://checkout.paystack.com/example" });
    await assert.rejects(payment("paid", { reference: started.result.reference, amount_kobo: 1, mode: "test" }));
    await payment("paid", { reference: started.result.reference, amount_kobo: 300000, mode: "test" });
    const [testAccount] = await query("select collection_state from jovick_rider_ops.order_accounts where order_id=2");
    assert.equal(testAccount.collection_state, "uncollected");
    await assert.rejects(payment("start", { mode: "live" }));
    await query(`insert into public.orders(id,order_number,customer_id,delivery_area,subtotal,delivery_fee,total,status)
      values (3,'JVC-3',$1,'Wuse',2000,0,2000,'confirmed')`, [buyer]);
    const livePayment = (action, details = {}) => query(
      "select jovick_rider_ops.payment_record($1,3,$2,$3::jsonb) as result",
      [buyer, action, JSON.stringify(details)]);
    const [liveStart] = await livePayment("start", { mode: "live" });
    const liveResult = { reference: liveStart.result.reference, amount_kobo: 400000, mode: "live", fee_kobo: 1000 };
    await livePayment("paid", liveResult);
    await livePayment("paid", liveResult);
    const [liveAccount] = await query("select collection_state from jovick_rider_ops.order_accounts where order_id=3");
    assert.equal(liveAccount.collection_state, "collected");
    await command(rider, "shift", { online: false });
  } finally { await db.close(); }
});
