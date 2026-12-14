import { expect, it, vi } from "vitest";
import { buildApp } from "./app";
import { getEnv } from "./config/env";
it("requires payment permission from ingestion before simulating payments", async () => {
  vi.stubEnv("INGESTION_WEBHOOK_URL", "http://localhost:3000/webhooks/payments");
  vi.stubEnv("WEBHOOK_HMAC_SECRET", "integration-test-only");
  const { app } = buildApp(getEnv());
  const check = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", check);
  try {
    const request = { method: "POST" as const, url: "/payments" };
    expect((await app.inject(request)).statusCode).toBe(401);
    expect(check).not.toHaveBeenCalled();
    const headers = { authorization: "Bearer test" };
    expect((await app.inject({ ...request, headers })).statusCode).toBe(403);
    expect(check).toHaveBeenCalledWith(
      new URL("http://localhost:3000/auth/payment-access"),
      expect.objectContaining({ headers }),
    );
  } finally {
    await app.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
