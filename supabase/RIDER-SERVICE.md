# Rider service integration contract

The browser adapter calls the `rider-service` Edge Function. The function maps
the operation names below to the internal persistence functions.
The existing `orders` records remain the source of deliveries. The company
assigns its own bikes and riders to restaurant orders. No rental or payment
workflow is involved.

## Workspace

`rider_workspace(p_view)` returns a JSON object. The rider view contains
`rider` (null before application) and `deliveries`. The company view contains
`riders`, `bikes` and `orders`.

Rider fields used by the UI are `id`, `name`, `approval` (pending, approved,
rejected), `bike_reference`, `online`, `busy` and optional `location`
containing `lat`, `lng`, `updated_at`. Bike fields are `id`, `reference`,
`model` and `rider_id`.

Delivery and order fields are `order_id`, `order_number`, `status`, `pickup`,
`destination` and `phone`. Company orders also include `rider_id` and
`dispatchable`. Delivery statuses used by the rider screen are offered,
accepted, picked_up, delivered and issue. The service must map these to the
existing restaurant order lifecycle and preserve restaurant preparation status.

## Actions

The adapter expects these RPC names and arguments.

| Operation | Arguments |
| --- | --- |
| rider_apply | p_phone, p_area |
| rider_review | p_rider_id, p_decision |
| rider_add_bike | p_reference, p_model |
| rider_assign_bike | p_rider_id, p_bike_id |
| rider_set_shift | p_online |
| rider_assign_order | p_order_id, p_rider_id |
| rider_update_delivery | p_order_id, p_status, p_note |
| rider_report_location | p_lat, p_lng |
| rider_stop_location | none |

The service should record delivery transition times, prevent duplicate active
assignments, handle declined offers and reported issues, and return the updated
workspace on the next read. Location reports are shift-scoped and should expire
when updates stop. The browser's location stop on page exit is best effort.

## Status

Two local migrations define the rider records and internal command and workspace
queries in the `jovick_rider_ops` schema. The local `rider-service` Edge Function
connects the browser adapter to those queries. The migrations have not been
applied to the live project. The migrations were exercised against a local
PostgreSQL-compatible fixture in `tools/pg-test/rider-integration.mjs`.
The Edge Function passed a Deno type check and has not been tested in Supabase.

The business transition functions are in
`supabase/functions/_shared/rider-workflow.mjs`. They return updated records
without saving them. The delivery service must persist related changes together
and connect them to the RPCs above. The functions are covered by
`tests/rider-delivery-transitions.test.mjs`.

Real dispatch and tracking cannot be tested until the migrations and function
are installed in a test environment and the full order flow is exercised. Email confirmation
must return to the rider page on the deployed site.
