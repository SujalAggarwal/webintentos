import { prisma } from "@/lib/prisma";

export interface DashboardSummary {
  kpis: {
    totalProducts: number;
    lowStockProducts: number;
    totalOrders: number;
    totalRevenue: number;
    totalPayments: number;
    failedPayments: number;
    paymentSuccessRate: number;
    savedReports: number;
  };
  monthlyTrend: Array<{
    month: string;
    orders: number;
    revenue: number;
  }>;
  recentFailedPayments: Array<{
    id: string;
    paymentCode: string;
    amount: number;
    failureCode: string | null;
    gateway: string;
    customerName: string;
    createdAt: string;
  }>;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    actorRole: string;
    source: string;
    status: string;
    resourceType: string;
    resourceId: string | null;
    createdAt: string;
  }>;
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const [products, orders, payments, savedReports, recentAuditLogs] = await Promise.all([
    prisma.product.findMany({ select: { id: true, status: true, stock: true } }),
    prisma.order.findMany({ select: { id: true, totalAmount: true, createdAt: true } }),
    prisma.payment.findMany({
      include: { order: { include: { user: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.report.count(),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 6 }),
  ]);

  const lowStockProducts = products.filter((p) => p.status === "low_stock" || p.stock < 15).length;
  const totalRevenue = Number(orders.reduce((s, o) => s + o.totalAmount, 0).toFixed(2));
  const failed = payments.filter((p) => p.status === "failed");
  const succeeded = payments.filter((p) => p.status === "succeeded");
  const paymentSuccessRate =
    payments.length > 0 ? Number(((succeeded.length / payments.length) * 100).toFixed(1)) : 100;

  // Group orders by YYYY-MM over the 3 months
  const monthBuckets = new Map<string, { label: string; orders: number; revenue: number }>();
  for (const o of orders) {
    const key = `${o.createdAt.getFullYear()}-${String(o.createdAt.getMonth() + 1).padStart(2, "0")}`;
    const label = o.createdAt.toLocaleDateString("en-US", { month: "short", year: "numeric" });
    const prev = monthBuckets.get(key) ?? { label, orders: 0, revenue: 0 };
    monthBuckets.set(key, {
      label,
      orders: prev.orders + 1,
      revenue: Number((prev.revenue + o.totalAmount).toFixed(2)),
    });
  }

  const monthlyTrend = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, val]) => ({
      month: val.label,
      orders: val.orders,
      revenue: val.revenue,
    }));

  return {
    kpis: {
      totalProducts: products.length,
      lowStockProducts,
      totalOrders: orders.length,
      totalRevenue,
      totalPayments: payments.length,
      failedPayments: failed.length,
      paymentSuccessRate,
      savedReports,
    },
    monthlyTrend,
    recentFailedPayments: failed.slice(0, 6).map((p) => ({
      id: p.id,
      paymentCode: p.paymentCode,
      amount: p.amount,
      failureCode: p.failureCode,
      gateway: p.gateway,
      customerName: p.order.user.name,
      createdAt: p.createdAt.toISOString(),
    })),
    recentAuditLogs: recentAuditLogs.map((a) => ({
      id: a.id,
      action: a.action,
      actorRole: a.actorRole,
      source: a.source,
      status: a.status,
      resourceType: a.resourceType,
      resourceId: a.resourceId,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}
