# Paystack payments

The browser offers hosted payment in My Orders after a restaurant confirms.
Each restaurant order has its own payment reference and amount. The service
records the result after checking with Paystack. A company administrator can
also check an unfinished payment from the rider desk.

## Test setup

The Edge Function reads these environment values in the test project.

| Variable | Purpose |
| --- | --- |
| `PAYSTACK_SECRET_KEY` | Paystack test key for the test environment |
| `PAYSTACK_MODE` | `test` by default, or `live` for an approved live rollout |
| `JOVICK_PUBLIC_URL` | Public website base URL used for the return to My Orders |

Without a matching key and base URL, online payment controls stay unavailable.
Test transactions are recorded separately and do not mark the order collected.
Do not use test orders to fulfill real deliveries.

## Accounting

Jovick's commission is 10% of the food subtotal. The delivery fee is recorded
for the delivery team. Paystack's processing fee is recorded separately.
Restaurant and delivery payouts remain manual and are recorded after payment
and delivery. Automatic split settlement and transfers are not implemented.

Confirmation currently uses the return page or the company check action.
Webhook processing, refund and dispute handling, and periodic reconciliation
remain necessary for a production payment operation. Review processing fees
and payout arrangements before enabling live mode.
