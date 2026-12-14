import { it, expect, vi, afterEach } from "vitest";
import { sample } from "./demo";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  window.history.replaceState({}, "", "/");
});
it("keeps guest navigation and mutation attempts off the network", async () => {
  window.history.replaceState({}, "", "/?demo=1");
  vi.resetModules();
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const client = await import("./client");
  expect(await client.apiGet("/stats")).toMatchObject({ total: 92 });
  await expect(client.apiGet("/audit")).rejects.toThrow();
  await expect(client.apiPost("/orders", {})).rejects.toMatchObject({ status: 403 });
  await expect(client.apiUpload("/settlements", new File([], "demo.csv"))).rejects.toMatchObject({
    status: 403,
  });
  await expect(client.gatewayPost("/payments", {})).rejects.toMatchObject({ status: 403 });
  expect(fetcher).not.toHaveBeenCalled();
});
it("serves 90 distinct orders and balanced bookings for matched events", () => {
  const first = sample("/orders?limit=50") as { nextCursor: string; orders: { id: string }[] };
  const last = sample("/orders?limit=50&cursor=" + first.nextCursor) as typeof first;
  expect(new Set([...first.orders, ...last.orders].map((o) => o.id)).size).toBe(90);
  const { entries } = sample("/ledger?limit=500") as { entries: { amount: number; direction: string }[] };
  expect(entries).toHaveLength(178);
  expect(entries.reduce((sum, e) => sum + (e.direction === "DEBIT" ? 1 : -1) * e.amount, 0)).toBe(0);
});
