import { useState } from "react";
import { useMismatches } from "../api/hooks";
import { formatMinorUnits } from "../lib/money";

export function Mismatches() {
  const mismatches = useMismatches(50);

  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const rows = mismatches.data?.mismatches ?? [];
  const visible = rows.filter(({ reason, paymentEvent }) =>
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
      <p role="status">
        {mismatches.isError
          ? "Could not refresh mismatches."
          : !mismatches.data
            ? "Loading…"
            : `Showing ${visible.length} of ${rows.length}`}
      </p>
      <table>
        <thead>
          <tr>
            <th>Reason</th>
            <th>Payment event</th>
            <th>Amount</th>
            <th>Order</th>
            <th>When</th>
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
            </tr>
          ))}
        </tbody>
      </table>
      {mismatches.data?.mismatches.length === 0 ? (
        <p className="muted">No mismatches — clean reconciliation run.</p>
      ) : null}
    </div>
  );
}
