# Jovick Dine Delivery

A Nigerian multi-restaurant food marketplace built with HTML, CSS, vanilla JavaScript and Supabase.

## Run locally

Open the project in VS Code and use Live Server. The workspace is configured for port 5501. Open http://127.0.0.1:5501/index.html.

Use a local HTTP server rather than opening HTML files directly. The browser loads the Supabase JavaScript client from a CDN, so an internet connection is required for the live features.

## Main pages

| Page | Purpose |
| --- | --- |
| index.html | Home |
| foods.html | Available meals, search, shared catalogue and pre-order requests |
| signup.html / login.html | Customer and restaurant accounts |
| dashboard.html | Customer profile, orders, ratings and issue reports |
| checkout.html | Delivery details and order submission |
| restaurant-dashboard.html | Menu, daily availability, pre-orders and incoming orders |
| admin-login.html / admin-dashboard.html | Restaurant application review |
| about.html / features.html / contact.html / faq.html | Informational pages |
| dispatch.html | Company rider applications, bike assignments, dispatch and tracking workspace |
| rider/index.html | Installable rider workspace, delivery actions and shift location sharing |

## Rider operations integration

Open `dispatch.html` or follow **Rider desk** from the admin workspace. Bikes
belong to the company. There is no rental workflow.

The rider and company pages use the service adapter in
`scripts/rider-api.mjs`, connected locally to the `rider-service` Edge Function.
Local migrations define internal rider persistence and workspace queries.
The migrations and function have not been deployed or verified in Supabase. See
[the service contract](supabase/RIDER-SERVICE.md). No live database changes have
been made.

The earlier local workflow model remains in `scripts/rider-store.mjs` for
automated workflow tests. Location sharing requires permission and HTTPS or
localhost. Browser tracking may pause when backgrounded. Background push and
continuous tracking require mobile integration. Native iOS and Android apps
remain future work.

Shared browser behavior lives in scripts/app.js. Page scripts and styles are in scripts/ and styles/. Database setup and migration files are in supabase/.

## Supabase setup

See [the setup guide](supabase/SETUP.md) for the dedicated project and local Auth URL configuration. The repository contains database migrations, but their presence does not confirm they have all been applied to the live project.

Checkout submits orders per restaurant and records a payment preference.
The local accounting migration adds delivery quotes and commission records.
Hosted Paystack payments require configuration. Automatic payouts are not
integrated. See [payment setup](docs/PAYMENTS.md) and the
[blueprint status](docs/BLUEPRINT-STATUS.md) for rollout and mobile limitations.

## Local checks

With Node.js installed, run

```sh
node tests/project-wiring.test.cjs
node tests/preorder-catalogue.test.cjs
node tests/rider-workflow.test.mjs
node tests/rider-api.test.mjs
node tests/rider-delivery-transitions.test.mjs
node tests/rider-bridge.test.mjs
```

These tests check local page references, duplicate element IDs, relative script imports and catalogue rendering with simulated responses. They do not verify the live database or authenticated workflows.

## Current verification status

The public menu and signed-out navigation have been checked locally. The wider catalogue can display its dishes when availability cannot be checked. A live availability request returned an error during testing and remains unresolved.

Before launch, verify the applied migrations and complete a test order with the appropriate accounts. Confirm the deployed URL and redirect settings in Supabase Authentication.
