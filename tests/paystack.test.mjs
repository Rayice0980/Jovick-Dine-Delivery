import test from "node:test";
import assert from "node:assert/strict";
import { createPaystackClient } from "../supabase/functions/rider-service/paystack.mjs";

test("hosted checkout uses the stored amount and reference", async () => {
  let request;
  const client = createPaystackClient("sk_test_example", async (url, options) => {
    request = { url, body: JSON.parse(options.body) };
    return Response.json({ status: true, data: {
      reference: "jovick-1", authorization_url: "https://checkout.paystack.com/example",
    } });
  });
  const url = await client.initialize({ reference: "jovick-1", amount_kobo: 850000 },
    "buyer@example.com", "https://example.com/dashboard.html?payment_order=1");
  assert.equal(url, "https://checkout.paystack.com/example");
  assert.equal(request.body.amount, "850000");
  assert.equal(request.body.currency, "NGN");
});
test("only matching successful payments are recorded", async () => {
  const attempt = { reference: "jovick-1", amount_kobo: 850000 };
  const response = (data) => async () => Response.json({ status: true, data });
  const valid = { status: "success", reference: "jovick-1", amount: 850000, currency: "NGN", domain: "test", fees: 100 };
  assert.equal((await createPaystackClient("key", response(valid)).verify(attempt)).paid, true);
  for (const change of [{ amount: 10 }, { currency: "USD" }, { reference: "other" }, { domain: "live" }])
    await assert.rejects(createPaystackClient("key", response({ ...valid, ...change })).verify(attempt));
  assert.equal((await createPaystackClient("key", response({ status: "pending" })).verify(attempt)).paid, false);
});
