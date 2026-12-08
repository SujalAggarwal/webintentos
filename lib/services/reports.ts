import { prisma } from "@/lib/prisma";
import { recordAuditLog } from "@/lib/services/audit";
import {
  ActorContext,
  DEMO_USERS,
  GenerateReportInput,
  GenerateReportSchema,
  ReportPreset,
  ReportType,
  ServiceResult,
} from "@/lib/types";

export interface ReportSummary {
  metrics: Record<string, string | number>;
  columns: string[];
  rows: Array<Record<string, string | number>>;
}

export interface ReportDTO {
  id: string;
  title: string;
  type: ReportType;
  dateRangeStart: string;
  dateRangeEnd: string;
  filters: Record<string, unknown>;
  summary: ReportSummary;
  createdById: string;
  createdByName: string;
  createdAt: string;
}

export function resolveDateRange(
  preset: ReportPreset,
  startStr?: string,
  endStr?: string
): { start: Date; end: Date } {
  const now = new Date();
  if (preset === "custom" && startStr && endStr) {
    const start = new Date(startStr);
    const end = new Date(endStr);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }
  if (preset === "last_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { start, end };
  }
  if (preset === "this_month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    return { start, end: now };
  }
  if (preset === "last_90_days") {
    const start = new Date(now);
    start.setDate(start.getDate() - 90);
    start.setHours(0, 0, 0, 0);
    return { start, end: now };
  }
  // last_30_days default
  const start = new Date(now);
  start.setDate(start.getDate() - 30);
  start.setHours(0, 0, 0, 0);
  return { start, end: now };
}

function normalizeSummary(rawJson: string): ReportSummary {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (parsed.metrics && parsed.columns && parsed.rows) {
      return parsed as unknown as ReportSummary;
    }
    const rows = Array.isArray(parsed.rows)
      ? (parsed.rows as Array<Record<string, string | number>>)
      : [];
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
    const metrics: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== "rows" && (typeof v === "string" || typeof v === "number")) {
        metrics[k] = v;
      }
    }
    return { metrics, columns, rows };
  } catch {
    return { metrics: {}, columns: [], rows: [] };
  }
}

export async function listReports(): Promise<ReportDTO[]> {
  const rows = await prisma.report.findMany({
    include: {
      createdBy: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    type: r.type as ReportType,
    dateRangeStart: r.dateRangeStart.toISOString(),
    dateRangeEnd: r.dateRangeEnd.toISOString(),
    filters: safeParse(r.filtersJson),
    summary: normalizeSummary(r.summaryJson),
    createdById: r.createdById,
    createdByName: r.createdBy.name,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function getReport(id: string): Promise<ReportDTO | null> {
  const r = await prisma.report.findUnique({
    where: { id },
    include: {
      createdBy: { select: { name: true } },
    },
  });
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    type: r.type as ReportType,
    dateRangeStart: r.dateRangeStart.toISOString(),
    dateRangeEnd: r.dateRangeEnd.toISOString(),
    filters: safeParse(r.filtersJson),
    summary: normalizeSummary(r.summaryJson),
    createdById: r.createdById,
    createdByName: r.createdBy.name,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function generateReport(
  rawInput: GenerateReportInput,
  actor: ActorContext
): Promise<ServiceResult<ReportDTO>> {
  const parsed = GenerateReportSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Invalid report parameters",
    };
  }

  if (actor.role === "viewer") {
    await recordAuditLog({
      actorId: actor.userId,
      actorRole: actor.role,
      source: actor.source,
      action: "report.generate",
      resourceType: "Report",
      resourceId: parsed.data.type,
      status: "denied",
      details: { reason: "Viewer role cannot generate reports (analyst or admin required)" },
    });
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Permission denied: Viewer role cannot generate reports. Switch to Analyst or Admin.",
    };
  }

  const { type, preset, dateRangeStart, dateRangeEnd, region, category } = parsed.data;
  const { start, end } = resolveDateRange(preset, dateRangeStart, dateRangeEnd);

  const orders = await prisma.order.findMany({
    where: {
      createdAt: { gte: start, lte: end },
      ...(region && region !== "ALL" ? { region } : {}),
      ...(category && category !== "ALL" ? { product: { category } } : {}),
    },
    include: {
      product: true,
      payments: true,
      user: true,
    },
    orderBy: { createdAt: "desc" },
  });

  let summary: ReportSummary;

  if (type === "revenue_summary") {
    const byCategory = new Map<string, { orders: number; revenue: number; units: number }>();
    let totalRevenue = 0;
    let completedCount = 0;

    for (const o of orders) {
      totalRevenue += o.totalAmount;
      if (o.status === "completed") completedCount++;
      const cat = o.product.category;
      const prev = byCategory.get(cat) ?? { orders: 0, revenue: 0, units: 0 };
      byCategory.set(cat, {
        orders: prev.orders + 1,
        revenue: Number((prev.revenue + o.totalAmount).toFixed(2)),
        units: prev.units + o.quantity,
      });
    }

    const rows = Array.from(byCategory.entries()).map(([cat, stats]) => ({
      Category: cat,
      Orders: stats.orders,
      Units: stats.units,
      Revenue: Number(stats.revenue.toFixed(2)),
    }));

    summary = {
      metrics: {
        totalOrders: orders.length,
        completedOrders: completedCount,
        totalRevenue: Number(totalRevenue.toFixed(2)),
        avgOrderValue: orders.length > 0 ? Number((totalRevenue / orders.length).toFixed(2)) : 0,
      },
      columns: ["Category", "Orders", "Units", "Revenue"],
      rows,
    };
  } else if (type === "payment_failures") {
    const payments = await prisma.payment.findMany({
      where: {
        createdAt: { gte: start, lte: end },
        status: "failed",
      },
      include: {
        order: { include: { user: true, product: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const atRisk = payments.reduce((sum, p) => sum + p.amount, 0);
    const rows = payments.map((p) => ({
      Payment: p.paymentCode,
      Customer: p.order.user.name,
      Amount: Number(p.amount.toFixed(2)),
      Gateway: p.gateway,
      FailureCode: p.failureCode ?? "UNKNOWN",
    }));

    summary = {
      metrics: {
        failedPayments: payments.length,
        atRiskVolume: Number(atRisk.toFixed(2)),
        gatewaysImpacted: new Set(payments.map((p) => p.gateway)).size,
      },
      columns: ["Payment", "Customer", "Amount", "Gateway", "FailureCode"],
      rows,
    };
  } else if (type === "product_performance") {
    const byProduct = new Map<
      string,
      { sku: string; name: string; category: string; orders: number; units: number; revenue: number }
    >();

    for (const o of orders) {
      const existing = byProduct.get(o.product.id) ?? {
        sku: o.product.sku,
        name: o.product.name,
        category: o.product.category,
        orders: 0,
        units: 0,
        revenue: 0,
      };
      existing.orders += 1;
      existing.units += o.quantity;
      existing.revenue = Number((existing.revenue + o.totalAmount).toFixed(2));
      byProduct.set(o.product.id, existing);
    }

    const sorted = Array.from(byProduct.values()).sort((a, b) => b.revenue - a.revenue);
    const rows = sorted.map((p) => ({
      SKU: p.sku,
      Product: p.name,
      Category: p.category,
      Orders: p.orders,
      Units: p.units,
      Revenue: p.revenue,
    }));

    summary = {
      metrics: {
        activeSkusSold: sorted.length,
        totalUnitsSold: rows.reduce((s, r) => s + r.Units, 0),
        topProduct: sorted[0]?.name ?? "N/A",
      },
      columns: ["SKU", "Product", "Category", "Orders", "Units", "Revenue"],
      rows,
    };
  } else {
    // order_volume
    const byRegion = new Map<string, { orders: number; completed: number; pending: number; revenue: number }>();
    for (const o of orders) {
      const prev = byRegion.get(o.region) ?? { orders: 0, completed: 0, pending: 0, revenue: 0 };
      byRegion.set(o.region, {
        orders: prev.orders + 1,
        completed: prev.completed + (o.status === "completed" ? 1 : 0),
        pending: prev.pending + (o.status === "pending" ? 1 : 0),
        revenue: Number((prev.revenue + o.totalAmount).toFixed(2)),
      });
    }
    const rows = Array.from(byRegion.entries()).map(([reg, stats]) => ({
      Region: reg,
      Orders: stats.orders,
      Completed: stats.completed,
      Pending: stats.pending,
      Revenue: stats.revenue,
    }));

    summary = {
      metrics: {
        totalOrders: orders.length,
        regionsCovered: byRegion.size,
        totalRevenue: Number(orders.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)),
      },
      columns: ["Region", "Orders", "Completed", "Pending", "Revenue"],
      rows,
    };
  }

  const labelByType: Record<ReportType, string> = {
    revenue_summary: "Revenue Summary",
    payment_failures: "Payment Failure Analysis",
    product_performance: "Product Performance",
    order_volume: "Order Volume by Region",
  };
  const presetLabel = preset.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const title = parsed.data.title?.trim() || `${labelByType[type]} (${presetLabel})`;
  const createdById = actor.userId ?? DEMO_USERS[actor.role].id;

  const created = await prisma.report.create({
    data: {
      title,
      type,
      dateRangeStart: start,
      dateRangeEnd: end,
      filtersJson: JSON.stringify({
        preset,
        region: region ?? "ALL",
        category: category ?? "ALL",
      }),
      summaryJson: JSON.stringify(summary),
      createdById,
    },
    include: {
      createdBy: { select: { name: true } },
    },
  });

  await recordAuditLog({
    actorId: createdById,
    actorRole: actor.role,
    source: actor.source,
    action: "report.generate",
    resourceType: "Report",
    resourceId: created.id,
    status: "success",
    details: { title, type, preset, rows: summary.rows.length },
  });

  return {
    ok: true,
    data: {
      id: created.id,
      title: created.title,
      type: created.type as ReportType,
      dateRangeStart: created.dateRangeStart.toISOString(),
      dateRangeEnd: created.dateRangeEnd.toISOString(),
      filters: safeParse(created.filtersJson),
      summary,
      createdById: created.createdById,
      createdByName: created.createdBy.name,
      createdAt: created.createdAt.toISOString(),
    },
  };
}

export function formatReportCsv(report: ReportDTO): string {
  const escape = (val: string | number) => {
    const str = String(val ?? "");
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const lines: string[] = [];
  lines.push(`Report,${escape(report.title)}`);
  lines.push(`Type,${escape(report.type)}`);
  lines.push(`Date Range,${escape(report.dateRangeStart.slice(0, 10))} to ${escape(report.dateRangeEnd.slice(0, 10))}`);
  lines.push(`Generated By,${escape(report.createdByName)}`);
  lines.push("");

  lines.push("Metric,Value");
  for (const [k, v] of Object.entries(report.summary.metrics)) {
    lines.push(`${escape(k)},${escape(v)}`);
  }
  lines.push("");

  if (report.summary.columns.length > 0) {
    lines.push(report.summary.columns.map(escape).join(","));
    for (const row of report.summary.rows) {
      lines.push(report.summary.columns.map((col) => escape(row[col] ?? "")).join(","));
    }
  }

  return lines.join("\n");
}

function safeParse(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}
