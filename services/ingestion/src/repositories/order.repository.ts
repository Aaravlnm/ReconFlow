import { prisma, type Order, type OrderStatus } from "@payrecon/db";

export interface CreateOrderData {
  amount: number;
  currency: string;
}

export interface ListOrdersFilter {
  status?: OrderStatus;
  limit: number;
  q?: string;
  cursor?: string;
}

export class OrderRepository {
  create(data: CreateOrderData, actor: string): Promise<Order> {
    return prisma.$transaction(async (tx) => {
      const order = await tx.order.create({ data });
      await tx.auditEntry.create({
        data: {
          actor,
          subject: "ORDER",
          subjectId: order.id,
          action: "ORDER_CREATED",
          note: order.amount + " " + order.currency + " minor units",
        },
      });
      return order;
    });
  }

  findById(id: string): Promise<Order | null> {
    return prisma.order.findUnique({ where: { id } });
  }

  list(filter: ListOrdersFilter): Promise<Order[]> {
    return prisma.order.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.q
          ? {
              OR: [
                { id: { contains: filter.q.toLowerCase() } },
                { currency: { contains: filter.q.toUpperCase() } },
              ],
            }
          : {}),
      },
      take: filter.limit,
      ...(filter.cursor ? { cursor: { id: filter.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }
}
