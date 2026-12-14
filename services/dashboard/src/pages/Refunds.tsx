import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiGet, apiPost } from "../api/client";
import { formatMinorUnits as money } from "../lib/money";

type Payment = { amount: number; currency: string };
type Refund = Payment & { orderId: string; gatewayEventId: string; receivedAt: string };
type Data = { history: Refund[]; orders: (Payment & { id: string; remaining: number })[] };
type Request = { orderId: string; reason: string; amount: number; requestId: string };

export function Refunds({ canRefund }: { canRefund: boolean }) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ["refunds"],
    queryFn: () => apiGet<Data>("/refunds"),
    refetchInterval: 10000,
  });
  const [id, select] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [retry, setRetry] = useState<Request>();
  const order = list.data?.orders.find((o) => o.id === id);
  const save = useMutation({
    mutationFn: (input: Request) => apiPost<Refund>("/refunds", input),
    onSuccess: () => {
      select("");
      setAmount("");
      setReason("");
      setRetry(undefined);
    },
    onError: (e, input) => {
      if (!(e instanceof ApiError) || e.status >= 500) setRetry(input);
    },
    onSettled: () => client.invalidateQueries(),
  });
  return (
    <div>
      <h2>Refunds</h2>
      {list.isLoading && <p>Loading refunds…</p>}
      {list.isError && <p role="alert">Could not refresh refunds.</p>}
      {canRefund && (
        <section className="card">
          <h3>Record a simulated refund</h3>
          <p className="muted">Choose from the latest 50 paid orders. No money will be sent.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (order && reason.trim() && !save.isPending)
                save.mutate({
                  orderId: id,
                  amount: Number(amount),
                  reason: reason.trim(),
                  requestId: crypto.randomUUID(),
                });
            }}
          >
            <fieldset disabled={save.isPending || !!retry} style={{ border: 0, padding: 0 }}>
              <select
                aria-label="Paid order"
                required
                value={id}
                onChange={(e) => {
                  select(e.target.value);
                  setAmount("");
                  save.reset();
                }}
              >
                <option value="">Select a paid order</option>
                {list.data?.orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} · {money(o.remaining, o.currency)} available
                  </option>
                ))}
              </select>
              {order && (
                <>
                  <p>
                    Paid {money(order.amount, order.currency)} · Available{" "}
                    {money(order.remaining, order.currency)}
                  </p>
                  <div className="form-row">
                    <label>
                      Amount in minor units{" "}
                      <input
                        required
                        type="number"
                        min="1"
                        max={order.remaining}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>
                    <button
                      className="secondary"
                      type="button"
                      onClick={() => setAmount(String(order.remaining))}
                    >
                      Use full balance
                    </button>
                    <input
                      aria-label="Reason"
                      placeholder="Reason for refund"
                      required
                      maxLength={200}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <button disabled={!reason.trim() || !amount}>
                      Record refund {amount && money(Number(amount), order.currency)}
                    </button>
                  </div>
                </>
              )}
            </fieldset>
          </form>
          {save.isPending && <p role="status">Recording refund…</p>}
          {save.isSuccess && (
            <p role="status">
              Recorded {money(save.data.amount, save.data.currency)} for {save.data.orderId}.
            </p>
          )}
          {save.isError &&
            (retry ? (
              <p role="alert">
                Result unknown. <button onClick={() => save.mutate(retry)}>Retry same request</button>
              </p>
            ) : (
              <p role="alert">Refund declined. Check the available balance.</p>
            ))}
        </section>
      )}
      <h3>Recent refunds</h3>
      {list.data?.history.length === 0 ? (
        <p>No refunds recorded yet.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Refund event</th>
                <th>Amount</th>
                <th>Recorded</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.history.map((r) => (
                <tr key={r.gatewayEventId}>
                  <td className="mono">{r.orderId}</td>
                  <td className="mono">{r.gatewayEventId}</td>
                  <td>{money(r.amount, r.currency)}</td>
                  <td>{new Date(r.receivedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
