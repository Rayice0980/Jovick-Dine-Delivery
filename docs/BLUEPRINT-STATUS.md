# Jovick delivery blueprint

## Implemented locally

- Buyer checkout, restaurant preparation, rider approval, company bike
  assignment, dispatch, pickup and delivery status updates.
- Company location view and rider-controlled location sharing.
- Delivery quotes per restaurant order. The initial fallback is ₦2,000.
  Company administrators can set an area tariff in the rider desk.
- Accounting records for 10% of the food subtotal to Jovick, the remaining
  food subtotal to the restaurant and the delivery fee to the delivery team.
  Collection and payout records are entered manually after payment is confirmed.
- Native rider push registration, queued FCM delivery attempts, background location
  watcher and native HTTP reporting. Buyer order-status refresh remains available.
- Hosted Paystack checkout and return-page confirmation, with a company
  reconciliation action. The integration is locally tested using simulated
  responses and requires provider configuration.
- Buyer, restaurant and rider installable web shells and separate Capacitor
  Android and iOS projects.

## Verification

The JavaScript tests cover page wiring, workflow transitions and service routing.
The PostgreSQL-compatible local test exercises the new migrations, a quote,
assignment, delivery and account records using a minimal fixture.
The Edge Function passes a local Deno type check. Capacitor projects have been
generated and synced. These checks do not establish a successful live deployment.

## Outstanding before launch

- Run the migrations and Edge Function in a Supabase test project and exercise
  separate buyer, restaurant, company and rider accounts. The pricing migration
  requires the new quote flow and must be rolled out with the updated checkout.
- Review the provisional ₦2,000 fallback and configure actual area prices.
  The current tariff uses named areas and a fallback, not measured road distance.
- Configure and test Paystack in staging. Webhooks, refunds, disputes,
  periodic reconciliation and automatic payouts remain outstanding.
- Native payment return links need device integration. Online payment is
  currently available through the website.
- Configure Firebase/APNs, build on native platforms and verify push and locked-screen
  location on physical devices. Push retries currently depend on dispatch refreshes.
  See [rider notification setup](RIDER-NOTIFICATIONS.md).
- Build and test on Android and iOS devices. App-store signing and publication
  require the company's developer accounts.
- Publish the verified web and backend releases together after staging tests.
