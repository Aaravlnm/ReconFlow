import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Mismatches } from "./Mismatches";

vi.mock("../api/hooks", () => ({
  useMismatches: () => ({
    data: {
      mismatches: [
        {
          id: "1",
          reason: "MISSING",
          createdAt: 0,
          paymentEvent: {
            gatewayEventId: "gateway-long-id-123",
            orderId: null,
            amount: 50,
            currency: "USD",
          },
        },
        {
          id: "2",
          reason: "AMOUNT",
          createdAt: 0,
          paymentEvent: {
            gatewayEventId: "event2",
            orderId: "order456",
            amount: 60,
            currency: "USD",
          },
        },
      ],
    },
  }),
}));

it("searches complete IDs and reasons and handles missing orders", () => {
  render(<Mismatches />);
  const search = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
  search(" ID-123 ");
  expect(screen.queryByText("AMOUNT")).toBeNull();
  expect(screen.getByText("MISSING")).toBeInTheDocument();
  search("456");
  expect(screen.getByText("AMOUNT")).toBeInTheDocument();
  search("missing");
  expect(screen.getByText("Showing 1 of 2")).toBeInTheDocument();
  search("unknown");
  expect(screen.getByText("Showing 0 of 2")).toBeInTheDocument();
  search("");
  expect(screen.getByText("Showing 2 of 2")).toBeInTheDocument();
});
