import { expect, it } from "vitest";
import { series } from "./Overview";
it("keeps currencies separate and fills empty UTC days across a year boundary", () => {
  const row = { day: "2025-12-31", currency: "INR", payments: 100, refunds: 50 };
  expect(series("2026-01-01", [row, { ...row, currency: "USD", payments: 999 }], "INR", 2)).toEqual([
    row,
    { day: "2026-01-01", currency: "INR", payments: 0, refunds: 0 },
  ]);
});
