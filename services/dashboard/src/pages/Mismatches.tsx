import { ExportCsv } from "../components/ExportCsv";
import { Review } from "./Audit";
import { useState } from "react";
import { useMismatches } from "../api/hooks";
import { formatMinorUnits } from "../lib/money";

export function Mismatches({ role = "viewer" }: { role?: string }) {
  const mismatches = useMismatches(50);

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [status, filter] = useState("");
  const term = query.trim().toLowerCase();
  const rows = mismatches.data?.mismatches ?? [];
  const active = rows.find((r) => r.id === selected);
  const visible = rows
    .filter((r) => !status || (r.reviewStatus ?? "OPEN") === status)
    .filter(({ reason, paymentEvent }) =>
      [reason, paymentEvent.gatewayEventId, paymentEvent.orderId].some((value) =>
        value?.toLowerCase().includes(term),
      ),
    );

  return (
    <div>
      <h2>Mismatches</h2>
      <label>
        Search latest 50 mismatches{" "}
        <input
          type="search"
          placeholder="Reason, event or order ID"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <select aria-label="Review status" value={status} onChange={(e) => filter(e.target.value)}>
        <option value="">All cases</option>
        <option value="OPEN">Open</option>
        <option value="INVESTIGATING">Investigating</option>
        <option value="RESOLVED">Resolved</option>
      </select>
      <ExportCsv
        name="mismatches"
        rows={visible}
        columns={{
          case_id: (r) => r.id,
          gateway_event_id: (r) => r.paymentEvent.gatewayEventId,
          order_id: (r) => r.paymentEvent.orderId,
          reason: (r) => r.reason,
          amount_minor: (r) => r.paymentEvent.amount,
          currency: (r) => r.paymentEvent.currency,
          review_status: (r) => r.reviewStatus ?? "OPEN",
          created_at: (r) => r.createdAt,
        }}
      />
      {active && (
        <>
          <button className="secondary" onClick={() => setSelected("")}>
            Close details
          </button>
          <Review key={active.id} row={active} role={role} />
        </>
      )}
      <p role="status">
        {mismatches.isError
          ? "Could not refresh mismatches."
          : !mismatches.data
            ? "Loading…"
            : `Showing ${visible.length} of ${rows.length}`}
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Reason</th>
              <th>Payment event</th>
              <th>Amount</th>
              <th>Order</th>
              <th>When</th>
              <th>Review</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((m) => (
              <tr key={m.id}>
                <td>{m.reason}</td>
                <td className="mono">{m.paymentEvent.gatewayEventId.slice(0, 12)}</td>
                <td>{formatMinorUnits(m.paymentEvent.amount, m.paymentEvent.currency)}</td>
                <td className="mono">{m.paymentEvent.orderId ? m.paymentEvent.orderId.slice(0, 8) : "—"}</td>
                <td className="muted">{new Date(m.createdAt).toLocaleString()}</td>
                <td>
                  <button className="secondary" onClick={() => setSelected(m.id)}>
                    {m.reviewStatus ?? "OPEN"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mismatches.data?.mismatches.length === 0 ? (
        <p className="muted">No mismatches — clean reconciliation run.</p>
      ) : null}
    </div>
  );
}
