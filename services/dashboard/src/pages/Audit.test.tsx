import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Review } from "./Audit";
import { apiPost } from "../api/client";
import type { Mismatch } from "../api/types";

afterEach(cleanup);

vi.mock("../api/client", () => ({ apiGet: async () => ({ entries: [] }), apiPost: vi.fn(async () => ({})) }));
const row: Mismatch = {
  id: "case",
  revision: 1,
  reviewStatus: "INVESTIGATING",
  createdAt: "",
  reason: "MISSING_ORDER",
  detail: { message: "Missing" },
  paymentEvent: {
    id: "p",
    gatewayEventId: "evt",
    amount: 100,
    currency: "USD",
    gatewayStatus: "SUCCESS",
    orderId: null,
  },
};
it("requires a review note and sends the displayed revision", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Review row={row} role="operator" />
    </QueryClientProvider>,
  );
  await screen.findByText("No activity yet.");
  const button = screen.getByText("Resolve");
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Review note"), { target: { value: "Confirmed return" } });
  fireEvent.click(button);
  await waitFor(() =>
    expect(apiPost).toHaveBeenCalledWith("/mismatches/case/review", {
      revision: 1,
      action: "RESOLVE",
      note: "Confirmed return",
    }),
  );
});
it("shows evidence without editing controls for viewers", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Review row={row} role="viewer" />
    </QueryClientProvider>,
  );
  await screen.findByText("No activity yet.");
  expect(screen.queryByRole("textbox")).toBeNull();
});
