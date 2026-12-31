// Hosted payment flow. All amounts are in kobo.
export function createPaystackClient(secret, fetcher = fetch, mode = "test") {
  async function request(path, body) {
    if (!secret) throw new Error("Online payments are not configured.");
    const response = await fetcher("https://api.paystack.co" + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok || !result.status || !result.data)
      throw new Error("Paystack could not complete the request.");
    return result.data;
  }
  return {
    async initialize(attempt, email, callbackUrl) {
      const data = await request("/transaction/initialize", {
        email, amount: String(attempt.amount_kobo), currency: "NGN",
        reference: attempt.reference, callback_url: callbackUrl,
      });
      if (data.reference !== attempt.reference || !data.authorization_url)
        throw new Error("The payment link could not be created.");
      return data.authorization_url;
    },
    async verify(attempt) {
      const data = await request("/transaction/verify/" + encodeURIComponent(attempt.reference));
      if (data.status !== "success") return { paid: false, status: data.status };
      if (data.reference !== attempt.reference || data.currency !== "NGN" || data.domain !== mode ||
          Number(data.amount) !== Number(attempt.amount_kobo))
        throw new Error("The payment does not match the order.");
      return { paid: true, reference: data.reference, amount_kobo: data.amount, mode,
        fee_kobo: data.fees ?? null };
    },
  };
}
