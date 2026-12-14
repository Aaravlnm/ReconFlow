import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { Refunds } from "./Refunds";
import { apiPost } from "../api/client";
vi.mock("../api/client", () => ({
  apiGet: async () => ({
    history: [],
    orders: [{ id: "order", amount: 500, currency: "USD", remaining: 320 }],
  }),
  apiPost: vi.fn(async () => ({ amount: 320, currency: "USD", orderId: "order" })),
}));
it("submits the remaining amount for an admin", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Refunds canRefund />
    </QueryClientProvider>,
  );
  await screen.findByText(/available/);
  fireEvent.change(screen.getByLabelText("Paid order"), { target: { value: "order" } });
  fireEvent.click(screen.getByText("Use full balance"));
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Returned" } });
  fireEvent.click(screen.getByText(/Record refund /));
  await screen.findByText(/Recorded .* for order/);
  expect(apiPost).toHaveBeenCalledWith("/refunds", {
    orderId: "order",
    amount: 320,
    reason: "Returned",
    requestId: expect.any(String),
  });
});
