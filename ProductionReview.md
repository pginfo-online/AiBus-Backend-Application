# AiBus backend release review

23 December 2026 · UAT and Cashfree sandbox · **Hold production rollout**

## What was verified

The [route inventory and observations](ApiCoverage.md) cover 181 canonical method and path combinations, including support. The sweep exercised 56 admin reads with a local super admin and used anonymous requests for the other 125. It returned 55 HTTP 200, two 302, 21 400, 81 401, one 403 and 21 404. Seven admin lookups lacked a fixture and returned 404. A separate access test expected and received 401 on 124 protected routes. The tests do not establish success for every operation, role, request shape or error branch. The root, interactive docs and repeated mount aliases are outside this count.

- The original 69 tests passed. The revised suite passed 80 tests across 15 files, including Cashfree signature, order binding, failed attempt, settlement and replay cases. The clean npm install built and passed. npm audit reported 13 production findings before updates and zero after. This covers known advisories in that lockfile only.
- Local mobile, offer and ticket contracts passed, including OTP, refresh, profile, passenger CRUD, idempotent retry, invalid offers, owner-only PDF access and lookup by ticket, PNR and booking number. SMS was simulated and email delivery disabled.
- The direct IAMGDS adapter test booked one demo seat and cancelled it. The supplier returned ₹210 and the wallet returned to its starting balance. Three separate HTTP checkouts for 24, 25 and 26 December produced confirmed tickets with PNRs, cancellation and three completed Cashfree sandbox refunds of ₹210 each. No live payment was made.
- The late-capture test expired the local hold before payment verification. The backend recorded ₹210, issued no ticket and completed a ₹210 Cashfree refund. The booking and payment both reached REFUNDED. Together with the three cancellations, all four backend payment refunds settled for ₹840.
- A standalone ₹10.01 sandbox order progressed through ACTIVE, PAID and verified SUCCESS. A refund progressed from PENDING to SUCCESS. A ₹12.34 customer top-up was credited once during concurrent API verification and locally signed webhook replay. Duplicate agent confirmations credited ₹101 once and produced two ledger entries. The top-up balances are test fixtures.
- Five simultaneous OTP verifications produced one success and four rejections. The local warm-cache test issued 400 requests per endpoint at concurrency 20 with a raised test rate limit. City search p50/p95/p99 was 13/18/36 ms and bus search was 5/10/16 ms. This excludes cold starts, real network distance, write contention and sustained traffic. It cannot predict million-user capacity.

## Request flow and architecture

Express mounts domain routers in `src/app/index.ts`. Requests pass through request IDs, Helmet, CORS, input parsing and HTTP logging. Routes add JWT checks, permissions, Zod parsing and optional idempotency records. Output is normally JSON with success and data or error. Redirects, HTML checkout, PDF, CSV, health and server-sent events have different contracts. Use `node scripts/route-inventory.cjs --schemas` for middleware-level request JSON schemas. 117 routes expose at least one middleware schema. Additional controller checks and transformed values require source review.

Prisma and PostgreSQL hold authoritative booking, wallet, ticket, refund and webhook state. Redis coordinates seat and payment locks, shared OTPs, rate limiting and inventory caches. BullMQ workers run in the API process. A periodic scanner repairs missed queue handoffs from durable rows. SSE updates are in-process hints. Clients must fetch current booking status after a reconnect. The search path coalesces requests, uses indexed city lookups and limits chart enrichment to ten services per search. Remaining results retain search fares. Selecting a service refreshes its authoritative layout before the hold.

The retail checkout path explicitly sets agentId to null. Agent top-up and ledger tests do not demonstrate an end-to-end agency booking. Retain this distinction until product rules define the agency checkout, commission and credit path.

## IAMGDS contract

The [Partner Swagger](https://partnerapi.iamgds.com/doc/) and [Transaction Swagger](https://partnerapi.iamgds.com/doc/tran-doc.html) published five and seven operations respectively. The same UAT token authenticated both hosts. These are adapter-level observations from the demo route 4562 to 4292. All paths below start with `/ota/`.

| Host | Operation | Inputs | Observed output or handling |
|---|---|---|---|
| Partner | POST v1/Auth | Client ID and secret | String token, cached and omitted from logs |
| Partner | GET CityList | Authenticated request | 29,412 rows, including shared IDs for aliases |
| Partner | GET Search | fromCityId, toCityId, journeyDate | Two demo services on tested dates, empty inventory on later dates. RouteBusId changes with date |
| Partner | GET SearchBus | Search fields and busId | Selected operator and service information |
| Partner | GET Chart | Search fields and busId | Layout, availability, boarding and dropping point codes, fares and cancellation policy. Example totals ₹105 and ₹210 |
| Transaction | GET balance | Authenticated request | Numeric Balance, normalized to INR by adapter |
| Transaction | POST HoldSeats | Trip, point codes, ContactInfo, Passengers and optional GST | HoldId and fare. Passenger name, age, gender, seat and pricing travel in this request |
| Transaction | POST BookSeats | HoldId and total fare | TicketNo and PNRNo |
| Transaction | POST bookingstatusv2 | HoldId | Status 1 and identifiers. Ambiguous outcomes require status reconciliation |
| Transaction | GET BookingDetails | PNR and TicketNo | Booking details retrieved for the issued ticket |
| Transaction | GET IsCancellable | TicketNo, PNRNo and seatNos | Eligible for full cancellation on the demo service |
| Transaction | POST CancelSeats | Ticket, PNR and active seat list | Status 1 and ₹210 refund |

The supplied contracts contain no standalone passenger submission, hold release or cancellation-status operation. Never blindly repeat an uncertain BookSeats or CancelSeats request. Investigate unresolved cancellations with the operator. The backend accepts full-ticket cancellation only.

## Cashfree integration and client cutover

Use the [create order reference](https://www.cashfree.com/docs/api-reference/payments/latest/orders/create-order), [hosted checkout guide](https://www.cashfree.com/docs/payments/online/web/redirect), [signature guide](https://www.cashfree.com/docs/payments/online/webhooks/signature-verification), [refund reference](https://www.cashfree.com/docs/api-reference/payments/latest/refunds/create-refund) and [sandbox data](https://www.cashfree.com/docs/payments/online/resources/sandbox-environment). The implementation uses HTTPS REST, restricted origins, bounded timeouts, no redirects and stable mutation keys. Sandbox tests used the local 2026-01-01 header. The documented template default is 2025-01-01. Pin and qualify the chosen version with the merchant before release.

1. Search with `GET /api/v1/search`, request `GET /api/v1/buses/{busId}/chart` and submit `POST /api/v1/holds`. Use the local hold UUID. Validate passenger names, both phone fields and the actual boarding and dropoff codes. The server prices seats from the supplier.
2. Send the UUID as holdId to `POST /api/v1/bookings/checkout-session` with gateway CASHFREE or AUTO. Supply an Idempotency-Key per logical write and reuse it on retries. Keep booking.id, paymentIntent.merchantTxnId and gatewayOrderId. Both payment identifiers correspond to Cashfree order_id. A fully wallet-funded order has no external payment intent.
3. Open the relative paymentUrl on the API origin or use sdkPayload.orderId, paymentSessionId and environment. Use the server expiry and stop showing checkout before the cutoff. Cashfree rejected a sub-15-minute expiry in sandbox. The gateway order uses at least 16 minutes and can outlive the supplier hold. A late paid order must be reconciled and refunded.
4. POST the bookingId, merchantTxnId and gatewayOrderId to `/api/v1/payments/resume` to recover a pending session or `/api/v1/payments/verify` to reconcile. A payment ID is optional. The server checks PAID, a corresponding successful captured INR attempt and exact amount. A failed individual attempt can be followed by success. Only CONFIRMED with issued ticket identifiers constitutes successful travel fulfillment.
5. Configure the public HTTPS callback `/api/v1/payments/webhook/cashfree`. Preserve the exact request body, timestamp and signature headers. Successful events are authenticated and deduplicated by payment ID, then checked against Cashfree. Refund settlement uses the refund API and recovery polling. Other webhook types are acknowledged and ignored. Browser return URLs are configured server-side and carry no authority to fulfill.
6. Use `GET /api/v1/cancellations/{bookingId}/check` and `POST /api/v1/cancellations/{bookingId}` without seatNos. A 202 requires follow-up. Cancellation and refund completion are separate. Customer wallet intent and verify endpoints live under `/api/v1/users/wallet/topup`. Agents use `/api/v1/agents/wallet/topup` and its confirm endpoint.

## Release blockers and operational plan

| Priority | Risk and action |
|---|---|
| Block | The existing SMS host sends credentials and codes over HTTP and its HTTPS certificate failed hostname verification. Obtain a valid TLS endpoint and test real delivery. Verify email domain, delivery, bounce handling and retries. |
| Block | Web and Android clients still reference the retired gateway. Coordinate the SDK and callback contract release. Configure HTTPS returns and notifications, webhook delivery, domain approval, API version, live credentials and test genuine provider retries through the deployed proxy. Hosted HTML was fetched, not executed in a browser. |
| Block | Drain old orders, refunds, disputes and delayed jobs before cutover. Historical payments retain their original provider. The new worker cannot settle old-provider payments. Reconcile them separately and rotate shared credentials before launch. |
| Block | Verify migrations on a sanitized staging clone and compare schema drift. The historical chain omitted 18 tables. A guarded earlier migration restores missing models on clean installs. A fresh local deploy had an empty Prisma diff. Back up first and review partial schemas, index build locks, migration history and rollback. Never run db push against production. |
| High | Review guest UUID access, unverified phone account linking, retention of checkout sessions and idempotency data, staff delegation, all role combinations and direct admin supplier actions. Test suspension and revocation across replicas. Existing unverified phone records require a verified account-linking process. |
| High | Test all write workflows and validation boundaries, mixed-wallet refunds, partial provider failures, delayed delivery, poison jobs, concurrent requests, process crashes and database and Redis failover. Some transitions are now deliberately restricted. Admin status overrides cannot fabricate financial outcomes. |
| High | Set alerts for paid but unconfirmed bookings, unresolved cancellations, oldest pending refunds, webhook failures, queue lag, OTP storage failures, provider latency and pool saturation. Export structured counters and traces to an operational monitoring system and exercise incident runbooks. |
| Scale | Separate workers from API replicas, measure pool and provider capacity, load-test hot routes and cold inventory, evaluate shared event delivery and tune bounded recovery batches. Use cursor pagination or asynchronous exports for large reports. Validate backup restore, multi-zone failover and agreed service objectives before capacity claims. |

## Reproduction

Use a clean Node 22 environment. The repository tracks generated dependencies. Run `npm ci` from the updated lockfile before building and avoid shipping a pre-existing node_modules directory. Use a disposable PostgreSQL database named aibus_uat_* on localhost, isolated loopback Redis, separate JWT secrets, SMS simulation, no email key, UAT client 50 and sandbox credentials only. No secret belongs in these files. Set TRUST_PROXY_HOPS for the actual ingress path. The default trusts no forwarded hops.

```sh
npm ci
npm run build
npm test
npm audit
# Only after verifying the isolated database URL
npm run prisma:deploy
NODE_ENV=test AIBUS_UAT=local node scripts/route-smoke.cjs > smoke.tsv
node scripts/api-review.cjs smoke.tsv > ApiCoverage.md
NODE_ENV=test node scripts/access-contract.cjs
```

Start the local test server on port 4187 with identical isolated settings. Run the following in a second shell with the same settings. Select a future date with demo inventory. Allow the OTP cooldown between scripts that use the same phone. Run concurrency checks separately with suitable local rate limits.

```sh
export NODE_ENV=test SMS_SIMULATE=true AIBUS_UAT=local
node scripts/mobile-contract.cjs
node scripts/offer-contract.cjs
node scripts/local-concurrency.cjs "$JOURNEY_DATE"
export AIBUS_UAT=book-and-cancel
node scripts/uat-cycle.cjs "$JOURNEY_DATE"
node scripts/cashfree-uat.cjs "$JOURNEY_DATE"
node scripts/cashfree-uat.cjs wallet
node scripts/cashfree-uat.cjs agent
node scripts/cashfree-uat.cjs "$OTHER_JOURNEY_DATE" late
```

The last four commands create sandbox payments. The late case changes only the newly created test hold deadline in the disposable database. Check any unresolved transaction before rerunning. The ticket contract accepts UAT_TICKET_PHONE and UAT_TICKET_DATE for an existing cancelled fixture.
