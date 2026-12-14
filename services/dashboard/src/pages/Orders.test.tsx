import { it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Orders } from "./Orders";

afterEach(() => vi.unstubAllGlobals());
it("moves between order pages and restarts server search on filter changes", async () => {
  const requests: URLSearchParams[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const params = new URL(url, "http://localhost").searchParams;
    requests.push(params);
    const second = params.has("cursor");
    const id = params.get("q") ? "filtered" : second ? "older" : "recent";
    return Response.json({
      orders: [{ id, status: "PAID", amount: 100, currency: "USD", createdAt: "2026-01-01" }],
      nextCursor: second ? null : "after",
    });
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Orders canCreate={false} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Next"));
  await screen.findByText("older");
  expect(requests.at(-1)?.get("cursor")).toBe("after");
  fireEvent.click(screen.getByText("Previous"));
  await screen.findByText("recent");
  fireEvent.click(screen.getByText("Next"));
  await screen.findByText("older");
  fireEvent.change(screen.getByLabelText("Order status"), { target: { value: "PAID" } });
  await screen.findByText("recent");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "USD" } });
  await screen.findByText("filtered");
  expect(requests.at(-1)?.get("status")).toBe("PAID");
  expect(requests.at(-1)?.has("cursor")).toBe(false);
});
