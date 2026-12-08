import { prisma } from "@/lib/prisma";
import { resolveDateRange } from "@/lib/services/reports";
import { ReportPreset } from "@/lib/types";
import { z } from "zod";

export const OrderQuerySchema = z.object({
  preset: z.enum(["last_month", "this_month", "last_30_days", "last_90_days", "all"]).default("all"),
  status: z.enum(["all", "pending", "completed", "cancelled", "refunded"]).default("all"),
  region: z.enum(["ALL", "NA", "EMEA", "APAC", "LATAM"]).default("ALL"),
  category: z.string().optional(),
  search: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export type OrderQueryInput = z.input<typeof OrderQuerySchema>;

export interface OrderDTO {
  id: string;
  orderNumber: string;
  quantity: number;
  totalAmount: number;
  status: string;
  region: string;
  createdAt: string;
  customerName: string;
  productSku: string;
  productName: string;
  productCategory: string;
}

export interface OrderQueryResult {
  orders: OrderDTO[];
  totalCount: number;
  totalRevenue: number;
}

export async function queryOrders(rawInput: OrderQueryInput = {}): Promise<OrderQueryResult> {
  const input = OrderQuerySchema.parse(rawInput);

  let dateFilter: { gte: Date; lte: Date } | undefined;
  if (input.preset !== "all") {
    const { start, end } = resolveDateRange(input.preset as ReportPreset);
    dateFilter = { gte: start, lte: end };
  }

  const rows = await prisma.order.findMany({
    where: {
      ...(dateFilter ? { createdAt: dateFilter } : {}),
      ...(input.status !== "all" ? { status: input.status } : {}),
      ...(input.region !== "ALL" ? { region: input.region } : {}),
      ...(input.category && input.category !== "all" && input.category !== "ALL"
        ? { product: { category: input.category } }
        : {}),
      ...(input.search
        ? {
            OR: [
              { orderNumber: { contains: input.search } },
              { product: { name: { contains: input.search } } },
              { product: { sku: { contains: input.search } } },
              { user: { name: { contains: input.search } } },
            ],
          }
        : {}),
    },
    include: {
      user: { select: { name: true } },
      product: { select: { sku: true, name: true, category: true } },
    },
    orderBy: { createdAt: "desc" },
    take: input.limit,
  });

  const orders: OrderDTO[] = rows.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    quantity: o.quantity,
    totalAmount: o.totalAmount,
    status: o.status,
    region: o.region,
    createdAt: o.createdAt.toISOString(),
    customerName: o.user.name,
    productSku: o.product.sku,
    productName: o.product.name,
    productCategory: o.product.category,
  }));

  const totalRevenue = Number(orders.reduce((sum, o) => sum + o.totalAmount, 0).toFixed(2));
  return {
    orders,
    totalCount: orders.length,
    totalRevenue,
  };
}
