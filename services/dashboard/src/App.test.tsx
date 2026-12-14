import { expect, it, vi, afterEach } from "vitest";
import { fireEvent, screen, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { setToken } from "./api/client";

afterEach(() => {
  vi.unstubAllGlobals();
  setToken();
});
it("keeps orders private, hides viewer writes and signs out with the session token", async () => {
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/auth/login"))
      return Response.json({ username: "sam", role: "viewer", token: "session", expiresIn: 1800 });
    if (new Headers(init.headers).get("Authorization") !== "Bearer session")
      return new Response(null, { status: 401 });
    return Response.json({ orders: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/orders"]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: "sam" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "example" } });
  fireEvent.click(screen.getByText("Sign in"));
  await screen.findByText("Sign out");
  expect(screen.queryByText("Create order")).toBeNull();
  fireEvent.click(screen.getByText("Sign out"));
  await screen.findByText("Sign in");
  const logout = fetcher.mock.calls.find(([url]) => url.endsWith("/auth/logout"));
  expect(new Headers(logout?.[1].headers).get("Authorization")).toBe("Bearer session");
});
