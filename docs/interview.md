# ReconFlow system design and interview guide

## A 60-second introduction

ReconFlow compares three records of a payment. An order says what the customer owes, a gateway event reports what happened, and a settlement file shows what cleared. I extended Vinit Sikri’s MIT-licensed PayRecon project with role-based access, versioned case reviews, refund handling, automatic resolution of verified delays, and a dashboard. The most important design choice was deciding when software has enough evidence to book a payment. A late success needs an untouched delay case, an unpaid order, and a matching settlement row. Conflicts go to a person.

## Three-minute demo

1. Open the [read-only demo](https://reconflow-aaravlnm-2kki.onrender.com/?demo=1). The 92 events are 90 payment attempts and two refunds. Explain why 89 matched events include refund events. Switch the payment chart to 30 days.
2. Open **Mismatches**. Select the investigating case. The order expects $25 and the gateway reports $30. Show the evidence and review history. A delay rule cannot resolve an amount discrepancy.
3. In **Orders**, filter by REFUNDED and export the two rows. In **Ledger**, filter by pending settlement. Explain how balanced entries can still await settlement.
4. Open **Settlements** and select the sample file. Explain which parts of this demo are browser fixtures. Use the [integration tests](../services/ingestion/test/integration/settlement.integration.test.ts) to demonstrate backend behavior separately.

## Interview questions

**How do you prevent duplicate bookings?**

A unique payment ID guards ingestion. Redis Streams can redeliver work, so a worker also checks the stored state under an order lock. For late successes, a conditional update claims an untouched case at revision zero. A single PostgreSQL transaction commits the review, ledger pair, order, payment state and audit evidence. A Redis lock alone can expire before work finishes.

**What if the database write succeeds and the queue write fails?**

PostgreSQL and Redis have separate commit boundaries. A future improvement is a transactional outbox. Insert the payment and outbox record together, let a relay publish pending records, and make consumers tolerate repeated deliveries. Monitor the oldest unpublished record and retry count.

**How does the system handle simultaneous reviews?**

Each update includes the revision the operator saw. If another user changes the case first, the stale update fails. Refresh the history before submitting a new decision. Even a comment changes the revision and prevents unattended resolution.

**Why use a composite index?**

For a status filter, PostgreSQL can seek to the status and read the newest rows in index order. The ID breaks timestamp ties. Fetching 51 rows tells the API whether a 50-row page has a successor. Substring searches can still scan rows. Inspect EXPLAIN ANALYZE before adding a trigram index.

**What did the benchmark measure?**

Run `npm run benchmark:orders` against a local test database. In one 100,000-row run, median SQL execution for the first status-filtered page fell from 9.959 ms to 0.039 ms. There were two warmups and 20 measured samples per configuration. Network latency, rendering, writes and concurrent traffic were outside the measurement.

**What would you change for production?**

Separate worker capacity from web traffic, scope every query and cache key by tenant, authenticate settlement sources, and add recovery for interrupted batches. Monitor queue age, unresolved amounts by currency, refund conflicts and API p95 latency. Test recovery before processing real money.
