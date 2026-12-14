import { expect, it, vi } from "vitest";
import { PaymentEventRepository } from "../src/repositories/payment-event.repository";
const findMany = vi.hoisted(() => vi.fn());
vi.mock("@payrecon/db", () => ({ prisma: { paymentEvent: { findMany } } }));

it("groups 10,000 unique IDs into 20 reads and leaves missing events absent", async () => {
  const ids = Array.from({ length: 10000 }, (_, i) => String(i));
  findMany.mockImplementation(({ where }) =>
    where.gatewayEventId.in
      .filter((id: string) => id !== "499")
      .map((gatewayEventId: string) => ({ gatewayEventId })),
  );
  const events = await new PaymentEventRepository().findForSettlement([...ids, "500"]);
  expect(findMany).toHaveBeenCalledTimes(20);
  expect(events.size).toBe(9999);
  expect(events.has("499")).toBe(false);
  expect(events.has("500")).toBe(true);
});
