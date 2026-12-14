import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowLeftRight, CircleCheck, TriangleAlert, Clock3, Scale } from "lucide-react";
import { apiGet } from "../api/client";
import { useOrders, useStatsSummary, useTrialBalance } from "../api/hooks";
import { StatusPill } from "../components/StatusPill";
import { formatMinorUnits as money } from "../lib/money";

type Day = { day: string; currency: string; payments: number; refunds: number };
export function series(today: string, rows: Day[], currency: string, length: number) {
  const days = new Map(rows.filter((d) => d.currency === currency).map((d) => [d.day, d]));
  return Array.from({ length }, (_, i) => {
    const day = new Date(Date.parse(today) - (length - i - 1) * 86400000).toISOString().slice(0, 10);
    return days.get(day) ?? { day, currency, payments: 0, refunds: 0 };
  });
}
function Volume() {
  const { data, isError } = useQuery({
    queryKey: ["stats", "activity"],
    queryFn: () => apiGet<{ today: string; days: Day[] }>("/stats/activity"),
    refetchInterval: 30000,
  });
  const [span, setSpan] = useState(7);
  const [selected, choose] = useState("");
  const [hover, focus] = useState<number>();
  if (!data) return <section className="card">{isError ? "Volume unavailable" : "Loading volume…"}</section>;
  const currencies = [...new Set(data.days.map((d) => d.currency))];
  const currency = currencies.includes(selected) ? selected : (currencies[0] ?? "USD");
  const days = series(data.today, data.days, currency, span);
  const total = days.reduce((n, d) => n + d.payments, 0);
  const refunds = days.reduce((n, d) => n + d.refunds, 0);
  const max = Math.max(100, ...days.map((d) => d.payments));
  const step = 10 ** Math.floor(Math.log10(max / 4));
  const top = Math.ceil(max / 4 / step) * step * 4;
  const x = (i: number) => (i * 600) / (days.length - 1);
  const y = (d: Day) => 170 - (165 * d.payments) / top;
  const line = days
    .map((d, i) =>
      i === 0
        ? "M0 " + y(d)
        : "C" +
          (x(i) - x(1) / 2) +
          " " +
          y(days[i - 1]!) +
          " " +
          (x(i) - x(1) / 2) +
          " " +
          y(d) +
          " " +
          x(i) +
          " " +
          y(d),
    )
    .join(" ");
  const date = (day: string) =>
    new Date(day).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  const point = hover === undefined ? undefined : days[hover];
  return (
    <section className="card volume">
      <div className="row">
        <h3>Payment volume</h3>
        <div>
          {currencies.length > 1 && (
            <select aria-label="Currency" value={currency} onChange={(e) => choose(e.target.value)}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
          <select
            aria-label="Time range"
            value={span}
            onChange={(e) => {
              focus(undefined);
              setSpan(Number(e.target.value));
            }}
          >
            {[7, 14, 30].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
        </div>
      </div>
      <strong className="number">{money(total, currency)}</strong>
      <div className="muted">
        {currency} · {money(refunds, currency)} refunded · UTC
      </div>
      <div className="plot" onMouseLeave={() => focus(undefined)}>
        {[0, 1, 2, 3, 4].map((n) => (
          <div className="guide" key={n} style={{ bottom: ((n * 165) / 4 / 170) * 100 + "%" }}>
            <span>
              {((top * n) / 400).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 })}
            </span>
          </div>
        ))}
        <svg viewBox="0 0 600 170" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="fill" x2="0" y2="1">
              <stop stopColor="#5866ff" stopOpacity=".32" />
              <stop offset="1" stopColor="#5866ff" stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path fill="url(#fill)" d={line + " L600 170 H0Z"} />
          <path d={line} fill="none" stroke="var(--blue)" strokeWidth="3" vectorEffect="non-scaling-stroke" />
        </svg>
        {days.map((d, i) => (
          <button
            key={d.day}
            className="point"
            style={{ left: x(i) / 6 + "%", width: 100 / span + "%" }}
            aria-label={date(d.day) + " " + money(d.payments, currency)}
            onFocus={() => focus(i)}
            onBlur={() => focus(undefined)}
            onMouseEnter={() => focus(i)}
            onClick={() => focus(i)}
          >
            {(i === span - 1 || hover === i) && <i style={{ top: y(d) / 1.7 + "%" }} />}
            {(span === 7 || [0, 1, 2, 3, 4, 5].some((n) => Math.round((n * (span - 1)) / 5) === i)) && (
              <span>{date(d.day)}</span>
            )}
          </button>
        ))}
        {point && (
          <div className="tooltip" style={{ left: Math.min(76, Math.max(24, x(hover!) / 6)) + "%" }}>
            {date(point.day)} · {money(point.payments, currency)}
            <br />
            {money(point.refunds, currency)} refunded
          </div>
        )}
      </div>
    </section>
  );
}

export function Overview() {
  const stats = useStatsSummary(),
    balance = useTrialBalance(),
    orders = useOrders(5);
  const counts = stats.data?.counts,
    total = stats.data?.total ?? 0;
  const groups = [
    { name: "Matched", n: counts?.MATCHED ?? 0, color: "#19b58c", icon: CircleCheck },
    { name: "Mismatched", n: counts?.MISMATCHED ?? 0, color: "#f58a4f", icon: TriangleAlert },
    { name: "Pending", n: counts?.PENDING ?? 0, color: "#8193ff", icon: Clock3 },
    { name: "Failed", n: counts?.FAILED ?? 0, color: "#e85174", icon: TriangleAlert },
    { name: "Dead lettered", n: counts?.DEAD_LETTERED ?? 0, color: "#9d79db", icon: TriangleAlert },
  ];
  let end = 0;
  const gradient = groups
    .map((g) => {
      const start = end;
      end += (100 * g.n) / (total || 1);
      return g.color + " " + start + "% " + end + "%";
    })
    .join(",");
  const cards = [
    { name: "Total events", n: total, color: "#5966ee", icon: ArrowLeftRight },
    ...groups.slice(0, 3),
  ];
  return (
    <div className="overview">
      <div className="row">
        <h2>Overview</h2>
        <Link className="balance" to="/ledger">
          <Scale />{" "}
          {balance.data ? (balance.data.overallNet === 0 ? "Ledger balanced" : "Check ledger") : "Ledger"}
        </Link>
      </div>
      {stats.isError && <p role="alert">Unable to refresh reconciliation data.</p>}
      <div className="metrics">
        {cards.map(({ name, n, color, icon: Icon }) => (
          <div key={name} className="card">
            <div className="row">
              {name}
              <span className="badge" style={{ color, background: color + "19" }}>
                <Icon />
              </span>
            </div>
            <strong className="number">{stats.data ? n.toLocaleString() : "—"}</strong>
          </div>
        ))}
      </div>
      <div className="charts">
        <Volume />
        <section className="card">
          <h3>Reconciliation</h3>
          <div
            className="donut"
            style={{ background: total ? "conic-gradient(" + gradient + ")" : "var(--line)" }}
          >
            <div>
              <b>{total ? ((100 * groups[0]!.n) / total).toFixed(1) + "%" : "—"}</b>Match rate
            </div>
          </div>
          {groups.map((g) => (
            <div className="legend" key={g.name}>
              <i style={{ background: g.color }} />
              {g.name}
              <b>{stats.data ? g.n : "—"}</b>
            </div>
          ))}
        </section>
      </div>
      <section className="card recent">
        <div className="row">
          <h3>Recent orders</h3>
          <Link to="/orders">
            View all <ArrowRight />
          </Link>
        </div>
        {orders.data?.orders.length ? (
          <table>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Date</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.data.orders.map((o) => (
                <tr key={o.id}>
                  <td className="mono" title={o.id}>
                    {o.id.slice(0, 12)}
                  </td>
                  <td>{new Date(o.createdAt).toLocaleString()}</td>
                  <td>{money(o.amount, o.currency)}</td>
                  <td>
                    <StatusPill status={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>
            {orders.isError ? "Orders unavailable" : orders.isLoading ? "Loading orders…" : "No orders yet."}
          </p>
        )}
      </section>
      {balance.data && (
        <details className="card">
          <summary>Trial balance · minor units across currencies</summary>
          {balance.data.accounts.map((a) => (
            <p key={a.accountType}>
              {a.accountType} · {a.net.toLocaleString()}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
