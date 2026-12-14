# ReconX

Maintained by [Aarav](https://github.com/Aaravlnm) · TypeScript · React · Fastify · PostgreSQL · Redis

ReconX compares payment notifications with orders and bank settlement files. Operators can inspect mismatches and check whether ledger entries balance.

[Try the demo without signing in](https://reconflow-aaravlnm-2kki.onrender.com/?demo=1) · [Architecture walkthrough](docs/architecture.md) · [Local setup](#setup) · [Benchmark](#dashboard-performance)

Explore 90 synthetic orders in a read-only dashboard. The demo runs in the browser without a workspace account or access to the server’s transaction data. Render may take a minute to wake up.

![ReconX overview with payment volume, match rate and recent orders](docs/images/overview.png)

[Workspace sign-in](https://reconflow-aaravlnm-2kki.onrender.com/)

<details>
<summary>See the landing page, mismatch review and mobile dashboard</summary>

![Landing page](docs/images/welcome.png)
![Investigation of a five-dollar difference](docs/images/review.png)
<img src="docs/images/mobile.png" width="320" alt="Mobile dashboard in dark mode" />

</details>

## Explore the dashboard

1. Open **Overview** to compare payment volume and refunds across 7, 14 or 30 days. Select a currency to keep totals separate.
2. Search **Orders** by ID or currency, filter by status and page through results. Operators can create orders and simulate payments.
3. Inspect **Mismatches** to review event details and case history. Admins can upload settlement files and inspect automatic decisions in **Audit log**.
4. Use **Export CSV** on Orders, Ledger or Mismatches to download the visible rows, up to 50 at a time. Exports include full IDs, UTC timestamps, amounts in minor units and currency codes.

## ReconX development

Aarav maintains the dashboard, role-based access, refund workflows, case reviews and settlement-backed resolution in this repository. The [order benchmark](#dashboard-performance) includes a reproducible query and its local measurements.

- **Settlement lookups** — Fetch payment details in groups of 500 unique event IDs before processing rows. Each group sees data at lookup time. Later arrivals require reconciliation. Writes remain per row.
- **Mismatch search** — Filter the latest 50 records by reason, full payment event ID or order ID.

## Highlights

- **Idempotent webhook intake** — Redis `SETNX` fast path + a DB unique-constraint backstop, so a redelivered or duplicated payment notification is never double-processed.
- **Redis Streams consumer group + distributed lock** — at-least-once delivery with a `SET NX PX` lock closing the gap `XCLAIM` reassignment can otherwise open.
- **Exponential backoff retries with dead-lettering** — every failed message gets its own independent backoff curve via a Redis sorted set, not a blanket retry policy.
- **Double-entry ledger** — every settled payment books a balanced debit/credit pair inside a DB transaction; `/ledger/balance` proves the books net to zero, live.
- **Two independent reconciliations** — the real-time webhook path and a second, separate bank-settlement-file path have to *agree* before a ledger entry is considered settled.
- **Real integration tests** — against live Postgres/Redis, not mocks, across all three backend services.

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        DASH["Dashboard SPA<br/>React + Vite"]
    end

    subgraph MG["mock-gateway (Fastify)"]
        SIM["Simulation service<br/>random delay / failure / pending / duplicate"]
    end

    subgraph ING["ingestion (Fastify)"]
        ORD["Orders API"]
        WH["Webhook intake<br/>HMAC verify + idempotency"]
        STATS["Stats / dashboard API"]
        LEDGER["Ledger API<br/>entries + trial balance"]
        SETTLE["Settlements API<br/>CSV upload + batch matching"]
        DOCS["Swagger UI /docs"]
    end

    subgraph WRK["reconciliation-worker"]
        CONS["Stream consumer<br/>consumer group + distributed lock"]
        REC["reconcile() — pure matching logic"]
        LEDGERFN["createLedgerEntries()<br/>pure double-entry logic"]
        RETRY["Retry scheduler<br/>sorted-set backoff"]
    end

    PG[("Postgres<br/>orders, payment_events, mismatches,<br/>dead_letter_events, ledger_entries,<br/>settlement_batches/records")]
    R[("Redis<br/>idempotency keys, streams,<br/>distributed locks, retry schedule")]

    DASH -.->|"CORS"| ORD
    DASH -.->|"CORS"| SIM
    DASH -.-> STATS
    DASH -.-> LEDGER
    DASH -.-> SETTLE

    SIM -.->|"async, signed webhook<br/>+ retries + duplicates"| WH
    WH -->|"SETNX idempotency check"| R
    WH -->|"upsert PaymentEvent"| PG
    WH -->|"XADD payment-events"| R
    ORD --> PG
    STATS --> PG
    LEDGER --> PG
    SETTLE -->|"match against PaymentEvent,<br/>flip LedgerEntry to SETTLED"| PG
    R -->|"XREADGROUP"| CONS
    CONS -->|"lock payment-event:id"| R
    CONS --> REC
    REC -->|"update Order status,<br/>write Mismatch rows"| PG
    REC -->|"on PAID / REFUNDED"| LEDGERFN
    LEDGERFN -->|"balanced debit/credit pair,<br/>same DB transaction"| PG
    CONS -.->|"failure: schedule"| RETRY
    RETRY -.->|"due: XADD requeue"| R
```

**Why three backend services, not one monolith:** ingestion must respond to webhooks fast (ack pattern) and shouldn't block on reconciliation logic; the worker needs independent horizontal scaling and its own retry/backoff loop; the mock gateway needs to simulate an external, unreliable third party, which only makes sense as a genuinely separate process.

**Why a fourth service for the dashboard, not folded into ingestion:** it's a static SPA build (`vite build` → nginx), a fundamentally different deployment artifact than the three Fastify/Node services — bundling it into ingestion would mean shipping a browser bundle and a Node server from the same container image for no operational benefit.

**Two reconciliations, not one:** the webhook path (ingestion → worker) answers "did the gateway *tell us* this payment succeeded?" — but a webhook is the gateway's word, not proof money moved. The settlement-file path (bank statement CSV → `/settlements`) answers the second, independent question: "does the bank's own T+1 record agree?" A `LedgerEntry` only becomes `SETTLED` once both have agreed — this two-sided check is exactly how real payment/banking infra reconciles, not a simplification of it.

## Tech stack & why

| Concern | Choice | Why |
|---|---|---|
| Framework | Fastify 5 | Built-in schema-based serialization, first-class TS, encapsulated plugin system (used deliberately for the raw-body webhook parser) |
| Database | PostgreSQL + Prisma | Relational integrity (FK constraints actively used — see Design Decisions) + generated types |
| Cache/queue/locks | Redis (ioredis) | One dependency covers idempotency (SETNX), the queue (Streams), and distributed locks (SET NX PX) — see below on why not Kafka |
| Queue | Redis Streams | Consumer groups give at-least-once delivery + per-consumer pending-entry tracking without a second piece of infrastructure. Upstash Kafka would mean a second free-tier account and stricter message caps for no capability this project actually needs |
| Validation | Zod | Runtime validation with inferred static types, one schema for both |
| Bundling | esbuild | Internal packages (`@reconx/shared`, `@reconx/db`) ship raw TypeScript with no build step, for zero-friction local dev via `tsx`. esbuild inlines that source into a single file for the Docker production build — see Design Decisions |
| Tests | Vitest | Faster startup than Jest, native TS/ESM, Jest-compatible API |
| Frontend | React + Vite + TypeScript, TanStack Query, react-router-dom | A small operator dashboard, not a customer-facing app — Vite's dev-server speed and zero-config TS matter more here than a metaframework. TanStack Query polls every 2-3s rather than pushing over SSE/WebSockets: this system already has multi-second inherent latency (mock-gateway's simulated delay, retry backoff), so push buys no visible responsiveness for the cost of a second protocol and its own connection-lifecycle bugs |
| CSV parsing | csv-parse | Settlement-file ingestion — a well-known, well-typed library beats hand-rolling quote/escape/CRLF handling for a feature meant to demonstrate real-world reconciliation, not parser trivia |

## Repository layout

```
packages/
  shared/    # errors, logger, config loader, zod schemas, HMAC, Redis client, queue types
  db/        # Prisma schema + generated client singleton + dev-only demo-settlement-CSV script
services/
  mock-gateway/           # simulates the payment provider
  ingestion/              # orders/webhook/ledger/settlements/stats APIs, Swagger docs
  reconciliation-worker/  # stream consumer, matching logic, double-entry ledger booking, retries, dead-letter queue
  dashboard/              # React/Vite operator dashboard — orders, ledger, mismatches, settlements
```

Each service follows the same layered structure: `routes → controllers → services → repositories`, with a `buildApp(env)` composition root (see `services/*/src/app.ts`) that constructs every dependency once and threads it through closures — nothing reaches for a module-level singleton, which is what makes the integration tests able to spin up a fully wired app against a real test database.

### Upgrading an existing installation

New local Compose projects use the `reconx` database and volume names. Back up an existing database before switching. Retain the previous Compose configuration for access to its data until you migrate it. Set `REDIS_NAMESPACE` consistently on ingestion and worker processes to reuse an existing stream. The hosted demo keeps its original Redis namespace. The gateway and ingestion API now use the `x-reconx-signature` webhook header and should be upgraded together.

## Deploy on Render

[Deploy with Render](https://render.com/deploy?repo=https://github.com/Aaravlnm/ReconFlow)

The default `render.yaml` runs the dashboard, API, mock gateway and reconciliation worker on one Singapore web service. Review the plan before creating the Blueprint. A sleeping instance pauses the worker until another request wakes it. Use disposable demo data only.

| Render setting | Value |
| --- | --- |
| `DATABASE_URL` | Direct Neon PostgreSQL URL with TLS and pooling disabled. The service applies the committed migrations at startup. |
| `REDIS_URL` | Dedicated Upstash Redis TCP URL beginning with `rediss://`. Use the complete URL including the password and port. |

Enter these only in Render's environment variable fields. Keep them out of Git and frontend variables. Render generates the signing keys and `ADMIN_PASSWORD`. Sign in as `admin` with the generated password from Render's Environment tab. The authenticated workspace starts with one admin and invalidates existing sessions on restart. The local multi-user setup below remains available.

Check `/health` for all three services and `/api/health/ready` for PostgreSQL and Redis. After signing in, create an order and trigger a payment to verify stream processing. The older multi-service example is in `render.split.yaml`.

## Setup

### 1. Prerequisites
- Node.js 20+
- Docker Desktop (for local Postgres/Redis, and to run the full stack in containers)

### 2. Local development

```bash
npm install
cp .env.example .env          # generate your own WEBHOOK_HMAC_SECRET, see comment in the file
npm run account -- alice admin
npm run db:generate
docker compose up -d postgres redis
npm run db:migrate            # applies packages/db/prisma/migrations
```

Save the generated password when it appears. Sign in as `alice` at `http://localhost:5173` after starting the services. Create more accounts with `npm run account -- <username> <role>` and restart ingestion after changes.

| Permission | Viewer | Operator | Admin |
| --- | --- | --- | --- |
| Read dashboards and case histories | Yes | Yes | Yes |
| Create orders and simulate payments | No | Yes | Yes |
| Investigate, comment and resolve | No | Yes | Yes |
| Reopen cases and browse the audit log | No | No | Yes |
| Record simulated refunds and upload settlements | No | No | Yes |

The account command stores bcrypt hashes in `AUTH_USERS` and generates a JWT signing key in `JWT_SECRET` in the ignored root `.env`. For hosted ingestion, supply both values as secrets, without the outer shell quotes. Use HTTPS and trusted API and gateway hosts. Both receive the bearer token. The dashboard keeps it in memory for up to 30 minutes. Reloading requires another login. Sign out to revoke the session in Redis. Health checks and API docs are public. Webhooks use a separate HMAC key.

Run each service in its own terminal.

```bash
npm run dev:ingestion          # http://localhost:3000  (Swagger UI at /docs)
npm run dev:mock-gateway       # http://localhost:4000
npm run dev:worker             # http://localhost:4100 (health only; the worker itself has no HTTP API)
npm run dev:dashboard          # http://localhost:5173
```

For the command-line demo, send a JSON object with `username` and `password` to `POST /auth/login` on the ingestion service. Set the shell variable `TOKEN` to the response’s `token` value.

```bash
curl -H "Authorization: Bearer $TOKEN" -X POST http://localhost:3000/orders -H "Content-Type: application/json" \
  -d '{"amount": 5000, "currency": "USD"}'

curl -H "Authorization: Bearer $TOKEN" -X POST http://localhost:4000/payments -H "Content-Type: application/json" \
  -d '{"orderId": "<id from above>", "amount": 5000, "currency": "USD"}'

# wait a few seconds for the mock gateway's simulated delay, then:
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/stats
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/ledger/balance   # should always net to zero
```

Or skip the curls entirely and drive the same flow from the dashboard at `http://localhost:5173` — create an order, trigger a payment, and watch Overview/Orders/Ledger update.

Try a settlement upload (the second, bank-statement-side reconciliation):

```bash
# --silent suppresses npm's own banner lines, which would otherwise get
# written into the redirected file ahead of the real CSV header
npm run --silent settlement:demo-csv --workspace=@reconx/db > settlement.csv
curl -H "Authorization: Bearer $TOKEN" -F "file=@settlement.csv;type=text/csv" http://localhost:3000/settlements
```

The generated CSV deliberately includes a matched row, an amount-mismatched row, and an unmatched row, so one upload demonstrates all three outcomes — check `/settlements/:id` (or the Settlements page) for the breakdown, and `/ledger` to see the matched entries flip from `PENDING_SETTLEMENT` to `SETTLED`.

### 3. Full stack via Docker

Prepare the root `.env` and admin account as above before starting containers.

```bash
docker compose up -d --build
```

Brings up Postgres, Redis, and all four services, wired together on the compose network. Ingestion is on `:3000`, mock-gateway on `:4000`, the worker's health endpoint on `:4100`, the dashboard on `:5173`.

### 4. Tests

Use disposable local PostgreSQL and Redis instances. Integration tests delete test records.

```bash
npm test                       # unit + integration, all workspaces
```

Integration tests run against the same docker-compose Postgres/Redis (real infra, not mocks) — they need `npm run account -- alice admin
npm run db:generate
docker compose up -d postgres redis` and a migrated database first.

## Design decisions

### Idempotency
Every webhook's `gatewayEventId` doubles as its idempotency key (mirroring how providers like Stripe key dedup off the event's own id). On receipt: `Redis SETNX key EX <ttl>` — first delivery wins and proceeds; a losing SETNX means "already seen," and the handler acks 200 immediately without reprocessing or re-publishing to the queue. This is the fast path (~1ms, no DB round trip), which matters because the endpoint must ack quickly.

A DB-level unique constraint on `gatewayEventId` backs this up for the case where a Redis key has TTL'd out before a genuine duplicate is redelivered — `PaymentEventRepository.upsertPending` is a Prisma `upsert`, not a `create`, so a late duplicate updates nothing rather than throwing.

### Why the FK column can be null
`PaymentEvent.orderId` has a real foreign-key constraint, which raises an interesting problem: the mock gateway can (and does) fire a webhook for an order that technically doesn't exist yet from the gateway's perspective of timing. Rather than reject the webhook, ingestion resolves `orderId` to `null` when the order isn't found yet (the intended order id still lives in `rawPayload`, unconstrained). The reconciliation worker re-resolves it from `rawPayload` on each attempt and backfills the column once the order shows up — this is what actually handles the "delayed order creation" out-of-order case, not just "delayed webhook."

### Distributed locking
Redis Streams consumer groups already guarantee each message is delivered to one consumer at a time, which should make locking redundant — but two things can still cause double-processing: `XCLAIM`/`XAUTOCLAIM` reassigning a message to a different consumer while the original is still mid-flight, or the retry scheduler (see below) re-publishing a message while an earlier attempt hasn't finished. `DistributedLock` (`SET key token PX ttl NX`, release via a compare-and-delete Lua script) closes that gap cheaply. It's insurance, not the primary concurrency-control mechanism.

### Retry strategy
Redis Streams has no native per-message delay — there's no way to say "redeliver this specific message in 8 seconds." Instead of leaving failed messages unacked in the stream's pending-entries list (which only supports a single idle-time threshold via `XCLAIM`, not independent per-message backoff), failures are acked immediately and the payment-event id is written into a Redis **sorted set** (`reconx:retry-schedule`) with score = ready-at timestamp, computed via exponential backoff with jitter. A poller loop re-publishes due entries back onto the main stream. This gives every message its own independent backoff curve. After `RECONCILIATION_MAX_ATTEMPTS`, the event is written to `dead_letter_events` and marked `DEAD_LETTERED` instead of being rescheduled again.

### Reconciliation states
`PENDING` / `MATCHED` / `MISMATCHED` come out of the pure `reconcile()` function (`services/reconciliation-worker/src/services/reconciliation.service.ts`) — it never touches the database and is exhaustively unit tested. `FAILED` and `DEAD_LETTERED`, by contrast, are set by the *orchestration* layer (`StreamConsumer`) when processing itself throws (a DB outage, say) — they describe a failure to reach a verdict, not a business-level mismatch.

### Money as integer minor units
All amounts are stored and passed between services as integers (cents), never floats — the same approach Stripe uses. `packages/shared/src/money.ts` is the only place major/minor conversion happens.

### Double-entry ledger
A successful payment debits gateway receivables and credits merchant payables. A refund reverses both directions. Failed payments move no money. Each booking writes both ledger entries and the payment state in one PostgreSQL transaction.

### Mismatch review and audit trail

For an existing installation, run `npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma` and `npm run db:generate` before restarting the services. Existing cases start open. The audit log starts with new activity after migration.

1. Open **Mismatches** and select the status button beside a case. The filters cover the latest 50 cases.
2. Read the payment evidence, enter a note and choose **Investigate**. Add comments during the review. Everyone signed in can read case notes, so leave out sensitive information.
3. Record the outcome and select **Resolve**. This closes the case while preserving the original mismatch, reconciliation state and ledger. An admin can reopen it with a reason.

The API exposes case history at `GET /mismatches/:id/history`. Send `action` (INVESTIGATE, COMMENT, RESOLVE or REOPEN), `revision` and `note` to `POST /mismatches/:id/review`. Each accepted change increments the revision and appends an audit record in one transaction. A stale revision or invalid transition returns HTTP 409.

Admins can browse **Audit log** or use `GET /audit?before=<entry-id>` for older entries. The log covers order creation, refund booking, settlement batch completion and case reviews. PostgreSQL triggers block updates, deletes and truncation of audit records. Database administrators retain control of the schema.

### Simulated refunds

Sign in as an admin, open **Refunds**, and choose a paid order. Enter a reason and a positive amount in minor units, or select **Use full balance**. A partial refund leaves the order paid. Returning the remaining balance marks it refunded. The simulation records money movement locally. It never calls a bank or sends funds.

- `GET /refunds` returns the latest 50 matched refunds and up to 50 recent paid orders with their remaining balances. All signed-in users can view history.
- `POST /refunds` requires an admin bearer token and a JSON body with `orderId`, `amount`, `reason` and a fresh UUID `requestId`. Retry the same request with the same ID if the response is lost. The first booking returns 201, a replay returns 200, and conflicting reuse or insufficient balance returns 409.
- PostgreSQL locks the order before checking its remaining balance. Each refund creates a separate matched payment event with the original payment ID, actor and reason. Its reversal entries await settlement under its own event ID. A full gateway refund after a partial refund is flagged for review.

### Settlement reconciliation (bank statement files)
A settlement file is processed synchronously, inside the HTTP request (`SettlementService.processUpload`), not via a second Redis Streams pipeline — a deliberate scope decision. Uploads are a bounded, human-triggered, one-shot batch (dozens-hundreds of rows in practice), not the high-volume webhook path the queue infrastructure exists for; a background job would be more "production" for genuinely large files, but adds a second async pipeline for a case this system doesn't actually need to handle. Upload idempotency is by SHA-256 file hash (`SettlementBatch.fileHash`, unique) — re-uploading identical content returns the existing batch rather than reprocessing, mirroring the same "idempotency key on the thing itself" philosophy as the webhook path's `gatewayEventId`.

Per-record matching (`matchSettlementRecord`) is, again, a pure function: `MATCHED` / `AMOUNT_MISMATCH` / `UNMATCHED` from comparing the bank's reported amount/currency against the `PaymentEvent` looked up by `gatewayEventId`. A `MATCHED` record flips its corresponding `LedgerEntry` rows from `PENDING_SETTLEMENT` to `SETTLED` — this is the moment the system has *independent* confirmation (not just the gateway's webhook) that money actually moved.

### The dashboard: CORS and polling, not a BFF or push
`services/dashboard` calls ingestion and mock-gateway directly from the browser rather than through a backend-for-frontend — there's no aggregation or auth logic that would justify one. Both services register `@fastify/cors` scoped to a `DASHBOARD_ORIGIN` env var (default `http://localhost:5173`); mock-gateway needs it too, not just ingestion, since the Orders page's "trigger payment" action calls it directly. Data refreshes via TanStack Query polling every 2-3 seconds rather than a push channel (SSE/WebSockets) — see the Tech stack table for why push wasn't worth the added protocol and connection-lifecycle surface here.

### Why esbuild for the Docker build, but not for local dev
`@reconx/shared` and `@reconx/db` intentionally have no build step of their own (`package.json` `main` points straight at `src/index.ts`) — `tsx` executes TypeScript directly via the workspace's `node_modules` symlinks, so editing shared code hot-reloads consuming services with zero rebuild latency. Plain `node` in a production container can't do that (it can't parse `.ts`), so the Docker build stage bundles each service with esbuild instead, which inlines the internal packages' TypeScript source directly into one file. True npm packages that read their own files off disk at runtime — Prisma's native query engine, `@fastify/swagger-ui`'s bundled UI assets — are kept external from the bundle and supplied via a separate production-only `npm ci --omit=dev`, since bundling would silently break their `__dirname`-relative file access (see the comments in `services/ingestion/Dockerfile`).

## API documentation

Interactive Swagger UI is served by the ingestion service at `/docs` (`http://localhost:3000/docs` locally), with the raw OpenAPI 3.0 spec at `/docs/json`. Request validation is owned exclusively by the Zod schemas in each controller — the route-level schemas that power Swagger are response-only, so there's one source of truth for "is this input valid," not two validators that could disagree.

Selected endpoints on the ingestion service and mock gateway. On Render, prefix ingestion routes with `/api` and gateway routes with `/gateway`.

| Method | Path | Service | Purpose |
|---|---|---|---|
| POST | `/orders` | ingestion | Create a mock order |
| GET | `/orders` / `/orders/:id` | ingestion | List / fetch orders |
| POST | `/webhooks/payments` | ingestion | Internal — HMAC-signed gateway webhook intake, not for direct manual use |
| GET | `/stats/activity` | ingestion | Daily payment and refund amounts by currency |
| GET | `/stats` / `/stats/mismatches` | ingestion | Reconciliation state counts / recent mismatches |
| GET | `/ledger` / `/ledger/balance` | ingestion | Ledger entries / trial balance (debits vs credits per account) |
| POST | `/settlements` | ingestion | Upload a bank settlement CSV for batch reconciliation |
| GET | `/settlements` / `/settlements/:id` | ingestion | List batches / batch detail with per-record match status |
| POST | `/payments` | mock-gateway | Simulate a gateway payment for an order |
| GET | `/health`, `/health/ready` | all services | Liveness / readiness (DB + Redis) |

### Settlement-backed resolution

An admin settlement upload can resolve an untouched, open DELAYED_WEBHOOK case when a single successful event agrees with the original unpaid order and a unique settlement row on amount and currency. The settlement must fall between order creation and upload. Conflicting payments, prior settlements, ledger entries, other mismatch reasons or prior review activity leave the case for human review.

The order lock, review revision check, balanced settled entries, payment and order updates, and AUTO_RESOLVE audit entry share one transaction per eligible row. The original mismatch remains visible in case history. Only upload trusted statements. Reopening a review does not reverse a booking.

### Dashboard performance

- `GET /orders?limit=50&status=PAID&q=usd` searches across pages by ID fragment or currency. Pass the returned `nextCursor` as `cursor` with the same filters until it is null. The API supports 1–100 rows per request and sorts by creation time then ID, both descending. Changing filters resets the dashboard to page one. Substring searches can still scan many rows.
- `GET /stats/activity` shares a 10-second Redis cache across authenticated users in this single-workspace deployment. The key changes at UTC midnight. The chart polls every 30 seconds. The API allows 60 activity reads per user per minute, including cache hits. Login allows 15 attempts per source IP per minute. Both counters expire atomically and return HTTP 429 with Retry-After when exhausted.
- Apply the Prisma migrations before starting the API. Run `npm run benchmark:orders` against a local PostgreSQL database configured in `.env`. The script uses a temporary table with 100,000 generated orders, 20% CREATED, and repeated timestamps. It measures PostgreSQL execution time for the newest 51 CREATED rows, including the extra row used to detect another page. Each configuration gets two warmups and 20 measured runs.

| Local query plan | Median | p95 |
| --- | ---: | ---: |
| Primary key and status indexes | 9.959 ms | 12.703 ms |
| Added composite index on status, createdAt and id | 0.039 ms | 0.149 ms |

These measurements cover one first-page query. They exclude network, API processing and browser rendering. Hardware, data distribution, concurrent load and PostgreSQL settings affect the results.

## License

ReconX extends an MIT-licensed payment reconciliation engine. The original code and ReconX modifications are distributed under the [MIT License](LICENSE).
