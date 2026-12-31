import { GoogleAuth } from "npm:google-auth-library@9.15.1";

const credentials = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
export const pushConfigured = Boolean(credentials);
let auth: GoogleAuth | undefined;

export async function sendPush(token: string, orderId: string) {
  if (!credentials) throw new Error("Push is not configured.");
  const account = JSON.parse(credentials);
  auth ||= new GoogleAuth({ credentials: account, scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
  const accessToken = await auth.getAccessToken();
  if (!accessToken) throw new Error("Push credentials unavailable.");
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message: { token,
      notification: { title: "Jovick Rider", body: "A new delivery is waiting." },
      data: { order_id: orderId },
    } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Push delivery failed.");
}
