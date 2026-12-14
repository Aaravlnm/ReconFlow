import { prisma, type Order } from "@reconx/db";
import type { OrderStatus } from "@reconx/shared";

export class OrderRepository {
  findById(id: string): Promise<Order | null> {
    return prisma.order.findUnique({ where: { id } });
  }

  updateStatus(id: string, status: OrderStatus): Promise<Order> {
    return prisma.order.update({ where: { id }, data: { status } });
  }
}
