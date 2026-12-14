export const REDIS_NAMESPACE = process.env.REDIS_NAMESPACE || "reconx";

/** Redis Streams key carrying newly-ingested payment events for reconciliation. */
export const PAYMENT_EVENTS_STREAM = REDIS_NAMESPACE + ":payment-events";

/** Consumer group all reconciliation-worker replicas share, so each stream entry is processed exactly once across the fleet. */
export const RECONCILIATION_CONSUMER_GROUP = "reconciliation-workers";
