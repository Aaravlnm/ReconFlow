CREATE INDEX "orders_createdAt_id_idx" ON "orders" ("createdAt", "id");
CREATE INDEX "orders_status_createdAt_id_idx" ON "orders" ("status", "createdAt", "id");
CREATE INDEX "payment_events_receivedAt_idx" ON "payment_events" ("receivedAt");
CREATE INDEX "mismatches_paymentEventId_idx" ON "mismatches" ("paymentEventId");
CREATE INDEX "mismatches_createdAt_id_idx" ON "mismatches" ("createdAt", "id");
CREATE INDEX "ledger_entries_orderId_idx" ON "ledger_entries" ("orderId");
