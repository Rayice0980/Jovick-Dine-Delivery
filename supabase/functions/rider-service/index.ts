import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import postgres from "npm:postgres@3.4.5";
import { resolveOperation } from "./bridge.mjs";
import { createPaystackClient } from "./paystack.mjs";
import { pushConfigured, sendPush } from "./push.ts";

const databaseUrl = Deno.env.get("SUPABASE_DB_URL");
const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_ANON_KEY");
const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
const publicUrl = Deno.env.get("JOVICK_PUBLIC_URL");
const paymentMode = Deno.env.get("PAYSTACK_MODE") || "test";
const paymentsEnabled = Boolean(publicUrl &&
  ((paymentMode === "test" && paystackKey?.startsWith("sk_test_")) ||
   (paymentMode === "live" && paystackKey?.startsWith("sk_live_"))));
const paystack = createPaystackClient(paystackKey, fetch, paymentMode);
const sql = databaseUrl ? postgres(databaseUrl, { prepare: false, max: 1, idle_timeout: 20 }) : null;
async function flushPush() {
  if (!sql || !pushConfigured) return;
  try {
    const pending = await sql`with candidates as (
      select q.id, d.token from jovick_rider_ops.push_outbox q
      join jovick_rider_ops.push_devices d on d.rider_id = q.rider_id
      join jovick_rider_ops.deliveries l on l.order_id = q.order_id and l.rider_id = q.rider_id
      where q.sent_at is null and q.next_attempt_at <= now() and q.attempts < 8
        and q.offered_at > now() - interval '30 minutes' and l.status = 'offered'
      order by q.id limit 20 for update of q skip locked
    ) update jovick_rider_ops.push_outbox q
      set attempts = q.attempts + 1, next_attempt_at = now() + interval '2 minutes'
      from candidates c where q.id = c.id returning q.id, q.order_id, c.token`;
    await Promise.all(pending.map(async (item) => {
      try {
        await sendPush(item.token, String(item.order_id));
        await sql`update jovick_rider_ops.push_outbox set sent_at = now() where id = ${item.id}`;
      } catch { /* Retry on a later dispatch refresh. */ }
    }));
  } catch { /* Notification delivery must not interrupt dispatch. */ }
}
async function requestPushFlush() {
  const work = flushPush();
  const runtime = (globalThis as unknown as { EdgeRuntime?: { waitUntil: (p: Promise<void>) => void } }).EdgeRuntime;
  if (runtime) runtime.waitUntil(work);
  else await work;
}
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  if (!sql || !url || !key) return reply({ error: "Rider service is not configured." }, 503);
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply({ error: "Sign in to continue." }, 401);
  const client = createClient(url, key, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: identity, error: identityError } = await client.auth.getUser(token);
  if (identityError || !identity.user) return reply({ error: "Please sign in again." }, 401);
  let operation;
  try {
    const body = await req.text();
    if (body.length > 8192) return reply({ error: "Request is too large." }, 400);
    const input = JSON.parse(body);
    operation = resolveOperation(input.operation, input.parameters || {});
  } catch {
    return reply({ error: "Invalid rider request." }, 400);
  }
  if (!operation) return reply({ error: "Invalid rider request." }, 400);
  if (operation.company) {
    const { error } = await client.rpc("admin_list_restaurants");
    if (error) return reply({ error: "Company administrator access required." }, 403);
  }
  try {
    if (operation.push) {
      if (operation.push === "unregister") {
        await sql`delete from jovick_rider_ops.push_devices where rider_id = ${identity.user.id}::uuid`;
        return reply({ ok: true });
      }
      if (typeof operation.token !== "string" || !operation.token.length || operation.token.length > 4096)
        return reply({ error: "Invalid notification token." }, 400);
      const rows = await sql`insert into jovick_rider_ops.push_devices(rider_id, token)
        select id, ${operation.token} from jovick_rider_ops.riders
        where id = ${identity.user.id}::uuid and approval = 'approved'
        on conflict (rider_id) do update set token = excluded.token, updated_at = now()
        returning rider_id`;
      if (!rows.length) return reply({ error: "An approved rider account is required." }, 400);
      await requestPushFlush();
      return reply({ ok: true, configured: pushConfigured });
    }
    if (operation.payment) {
      if (operation.payment === "list") {
        const orders = await sql`select o.id as order_id, a.collection_state,
          p.paid_at, p.provider_mode, p.reference is not null as started
          from public.orders o join jovick_rider_ops.order_accounts a on a.order_id = o.id
          left join jovick_rider_ops.payment_attempts p on p.order_id = o.id
          where o.customer_id = ${identity.user.id}::uuid`;
        return reply({ available: paymentsEnabled, mode: paymentMode, orders });
      }
      if (!paymentsEnabled) return reply({ error: "Online payments are not configured." }, 503);
      const orderId = String(operation.orderId || "");
      if (!/^\d+$/.test(orderId)) return reply({ error: "Invalid order." }, 400);
      let owner = identity.user.id;
      if (operation.company) {
        const [order] = await sql`select customer_id from public.orders where id = ${orderId}::bigint`;
        if (!order) return reply({ error: "Order not found." }, 404);
        owner = order.customer_id;
      }
      const record = async (action: string, details: unknown = {}) => {
        const [row] = await sql`select jovick_rider_ops.payment_record(
          ${owner}::uuid, ${orderId}::bigint, ${action}::text, ${JSON.stringify(details)}::jsonb
        ) as result`;
        return row.result;
      };
      const attempt = await record(operation.payment === "start" ? "start" : "status", { mode: paymentMode });
      if (attempt.mode !== paymentMode) return reply({ error: "Payment mode does not match this order." }, 400);
      if (attempt.paid) return reply({ paid: true, mode: attempt.mode });
      if (operation.payment === "check") {
        const result = await paystack.verify(attempt);
        if (result.paid) await record("paid", result);
        return reply(result);
      }
      if (attempt.url) return reply({ url: attempt.url });
      if (!identity.user.email) return reply({ error: "An email address is required." }, 400);
      const callback = new URL("dashboard.html", publicUrl!.endsWith("/") ? publicUrl! : publicUrl! + "/");
      callback.searchParams.set("payment_order", orderId);
      const checkoutUrl = await paystack.initialize(attempt, identity.user.email, callback.toString());
      await record("initialized", { url: checkoutUrl });
      return reply({ url: checkoutUrl });
    }
    if (operation.quote) {
      const [result] = await sql`select jovick_rider_ops.checkout_quote(
        ${identity.user.id}::uuid, ${String(operation.quote.area || "")}::text,
        ${JSON.stringify(operation.quote.items)}::jsonb
      ) as result`;
      return reply(result.result);
    }
    if (operation.accounts) {
      const [result] = await sql`select jovick_rider_ops.account_workspace() as result`;
      return reply(result.result);
    }
    if (operation.accountAction) {
      const [result] = await sql`select jovick_rider_ops.account_command(
        ${operation.accountAction}::text, ${JSON.stringify(operation.args)}::jsonb
      ) as result`;
      return reply(result.result);
    }
    if (operation.workspace) {
      const [result] = await sql`select jovick_rider_ops.workspace(${identity.user.id}::uuid, ${operation.workspace}::text) as result`;
      if (operation.workspace === "company") await requestPushFlush();
      return reply(result.result);
    }
    const [result] = await sql`select jovick_rider_ops.command(
      ${identity.user.id}::uuid, ${operation.action}::text, ${JSON.stringify(operation.args)}::jsonb
    ) as result`;
    if (operation.action === "assign_order") await requestPushFlush();
    return reply(result.result);
  } catch (error) {
    const dbError = error as { code?: string; message?: string };
    if (dbError.code === "P0001") return reply({ error: dbError.message }, 400);
    if (dbError.code === "23505") return reply({ error: "This assignment or application already exists." }, 409);
    return reply({ error: "The rider service could not complete the request." }, 503);
  }
});
