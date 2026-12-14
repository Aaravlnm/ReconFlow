# ReconFlow architecture

The [service diagram](../README.md#architecture) shows the logical components. The Render demo runs them on one instance. PostgreSQL holds the financial records. Redis handles delivery, sessions, retry scheduling and short-lived activity summaries.

## Follow a payment

```mermaid
sequenceDiagram
    participant U as Operator
    participant A as API
    participant G as Mock gateway
    participant P as PostgreSQL
    participant R as Redis Streams
    participant W as Worker
    U->>A: Create order
    A->>P: Save order and audit entry
    U->>G: Simulate payment
    G->>A: Signed webhook
    A->>P: Persist unique payment event
    A->>R: Queue event ID
    R->>W: Deliver event ID
    W->>P: Read payment and order
    alt Successful payment agrees with order
        W->>P: Lock order and book balanced entries
    else Reconciliation rule fails
        W->>P: Record mismatch for review
    end
    U->>A: Admin uploads settlement CSV
    A->>P: Compare each statement row with its payment
```

## What the dashboard means

| Signal | Evidence | Operational meaning |
| --- | --- | --- |
| Matched event | Gateway status and order passed reconciliation | A matched failure can contribute to the match rate without adding revenue. |
| Payment volume | Matched successful events grouped by UTC receipt date and currency | Gross payments and refunds are displayed separately. |
| Balanced ledger | Total debits equal total credits | Check settlement records separately to establish whether funds cleared. |
| Resolved review | Case history records a review decision | Manual closure alone leaves the original financial entries intact. |

## Late webhook example

An order for 5,000 USD minor units receives a successful webhook after the delay threshold. The worker records a delay case. An admin later uploads one settlement row for that event and amount. If the order is still CREATED, the currency matches, the date is valid and the case passes [all eligibility checks](../README.md#settlement-backed-resolution), the API locks the order and commits these changes together.

- Mark the order PAID and the event MATCHED.
- Debit gateway receivable and credit merchant payable by 5,000 minor units each. Link both settled entries to the statement row.
- Advance the review revision, close the case and record AUTO_RESOLVE with the upload actor and evidence IDs.

A second payment, prior review activity or conflicting evidence requires investigation. File hashes identify repeated uploads. The transaction covers one eligible booking. A batch can contain multiple independently processed rows.

## Deployment and limits

The public Fastify process serves the UI and proxies /api and /gateway to local services. The worker consumes streams in the same Render instance. A sleeping instance pauses processing. The activity cache assumes one shared workspace. A multi-tenant deployment would need tenant-scoped queries, authorization and cache keys.

Check /health for process availability and /api/health/ready for dependencies. Use a separate disposable PostgreSQL database and Redis instance for integration tests because the suite clears test tables.
