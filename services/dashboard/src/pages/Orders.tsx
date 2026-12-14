import { ExportCsv } from "../components/ExportCsv";
import { useState, useEffect } from "react";
import { useCreateOrder, useOrders, useTriggerPayment } from "../api/hooks";
import { StatusPill } from "../components/StatusPill";
import { formatMinorUnits } from "../lib/money";

export function Orders({ canCreate }: { canCreate: boolean }) {
  const createOrder = useCreateOrder();
  const triggerPayment = useTriggerPayment();
  const [amount, setAmount] = useState("5000");
  const [currency, setCurrency] = useState("USD");

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [notice, notify] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);
  const orders = useOrders(50, status, search, pages.at(-1));
  const pending = search !== query.trim();
  const rows = pending ? undefined : orders.data?.orders;
  const next = orders.data?.nextCursor;
  function feedback(success: string) {
    notify("");
    return { onSuccess: () => notify(success), onError: (error: Error) => notify(error.message) };
  }

  function handleCreateOrder(event: React.FormEvent) {
    event.preventDefault();
    createOrder.mutate({ amount: Number(amount), currency }, feedback("Order created."));
  }

  return (
    <div>
      <h2>Orders</h2>

      {canCreate && (
        <div className="card">
          <h3>Create an order</h3>
          <form className="form-row" onSubmit={handleCreateOrder}>
            <input
              type="number"
              aria-label="Amount in minor units"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount (minor units)"
              min={1}
            />
            <input
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              required
              pattern="[A-Z]{3}"
              aria-label="Currency"
              style={{ width: 85 }}
            />
            <button type="submit" disabled={createOrder.isPending}>
              {createOrder.isPending ? "Creating…" : "Create order"}
            </button>
          </form>
        </div>
      )}

      <div role="status">{notice}</div>
      <p className="muted">Search all orders · 50 per page</p>
      <div className="form-row">
        <input
          type="search"
          placeholder="Order ID or currency"
          aria-label="Order ID or currency"
          value={query}
          maxLength={64}
          onChange={(e) => {
            setPages([]);
            setQuery(e.target.value);
          }}
        />
        <select
          aria-label="Order status"
          value={status}
          onChange={(e) => {
            setPages([]);
            setStatus(e.target.value);
          }}
        >
          <option value="">All statuses</option>
          {["CREATED", "PAID", "REFUNDED", "CANCELLED"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <ExportCsv
          name="orders"
          rows={rows}
          columns={{
            order_id: (r) => r.id,
            amount_minor: (r) => r.amount,
            currency: (r) => r.currency,
            status: (r) => r.status,
            created_at: (r) => r.createdAt,
          }}
        />
      </div>
      {(pages.length > 0 || next) && (
        <div className="form-row">
          <button
            className="secondary"
            disabled={!pages.length}
            onClick={() => setPages((p) => p.slice(0, -1))}
          >
            Previous
          </button>
          <span>Page {pages.length + 1}</span>
          <button
            className="secondary"
            disabled={pending || !next}
            onClick={() => next && setPages((p) => [...p, next])}
          >
            Next
          </button>
        </div>
      )}
      {orders.isError ? (
        <p role="alert">Could not load orders.</p>
      ) : !rows ? (
        <p>Loading orders…</p>
      ) : !rows.length ? (
        <p>{search || status ? "No matching orders." : "No orders yet."}</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Created</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((order) => (
                <tr key={order.id}>
                  <td className="mono">{order.id.slice(0, 12)}</td>
                  <td>{formatMinorUnits(order.amount, order.currency)}</td>
                  <td>
                    <StatusPill status={order.status} />
                  </td>
                  <td className="muted">{new Date(order.createdAt).toLocaleString()}</td>
                  <td>
                    {canCreate && order.status === "CREATED" ? (
                      <button
                        className="secondary"
                        disabled={triggerPayment.isPending}
                        onClick={() =>
                          triggerPayment.mutate(
                            {
                              orderId: order.id,
                              amount: order.amount,
                              currency: order.currency,
                            },
                            feedback("Payment request sent."),
                          )
                        }
                      >
                        Trigger payment
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
