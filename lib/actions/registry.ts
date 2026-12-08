import { z } from "zod";
import {
  ActionDefinition,
  ActionExecutionContext,
  ActionOutput,
  ActionRunReport,
  Check,
} from "@/lib/actions/types";
import { authorize } from "@/lib/security/authorize";
import { recordAuditLog } from "@/lib/services/audit";
import { OrderQuerySchema, queryOrders } from "@/lib/services/orders";
import { getPayment, listPayments, retryPayment } from "@/lib/services/payments";
import { compareProducts, listProducts } from "@/lib/services/products";
import { formatReportCsv, generateReport, getReport } from "@/lib/services/reports";
import { appStore } from "@/lib/store/store-core";
import {
  ActorContext,
  DEMO_USERS,
  GenerateReportSchema,
  PaymentFilterSchema,
  ProductFilterSchema,
} from "@/lib/types";

const ALLOWED_ROUTE_PREFIXES = ["/", "/products", "/compare", "/payments", "/reports", "/audit"];

function isAllowedRoute(route: string): boolean {
  if (route === "/") return true;
  return ALLOWED_ROUTE_PREFIXES.some(
    (prefix) => prefix !== "/" && (route === prefix || route.startsWith(`${prefix}/`))
  );
}

// ---------------------------------------------------------------------------
// 1. products.search
// ---------------------------------------------------------------------------
const ProductsSearchInputSchema = ProductFilterSchema.extend({
  applyToUi: z.boolean().default(true),
});

export const productsSearchAction: ActionDefinition<
  z.infer<typeof ProductsSearchInputSchema>,
  Awaited<ReturnType<typeof listProducts>>
> = {
  id: "products.search",
  description: "Search and filter the product catalog by keyword, category, tier, status, price range, and sort order.",
  inputSchema: ProductsSearchInputSchema,
  requiredPermission: "products:read",
  reversible: true,
  preconditions: (_state, input) => {
    const checks: Check[] = [];
    if (input.minPrice !== undefined && input.maxPrice !== undefined) {
      checks.push({
        name: "valid_price_range",
        passed: input.minPrice <= input.maxPrice,
        message:
          input.minPrice <= input.maxPrice
            ? "Price range is valid"
            : "minPrice cannot exceed maxPrice",
      });
    } else {
      checks.push({ name: "valid_price_range", passed: true, message: "Price range valid" });
    }
    return checks;
  },
  execute: async (ctx, input) => {
    const result = await listProducts(input);
    if (input.applyToUi) {
      ctx.ui.setProductFilters({
        ...(input.search !== undefined ? { search: input.search } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.tier !== undefined ? { tier: input.tier } : {}),
        ...(input.sortBy !== undefined ? { sortBy: input.sortBy } : {}),
      });
    }
    return { ok: true, data: result };
  },
  postcondition: (_before, stateAfter, input, result) => {
    if (!result.ok || !Array.isArray(result.data?.products)) return false;
    if (input.applyToUi && input.category !== undefined) {
      if (stateAfter.productFilters.category !== input.category) return false;
    }
    if (input.applyToUi && input.search !== undefined) {
      if (stateAfter.productFilters.search !== input.search) return false;
    }
    return true;
  },
};

// ---------------------------------------------------------------------------
// 2. products.select
// ---------------------------------------------------------------------------
const ProductsSelectInputSchema = z.object({
  productIds: z.array(z.string().min(1)).min(1),
  mode: z.enum(["replace", "add", "remove"]).default("replace"),
});

export const productsSelectAction: ActionDefinition<
  z.infer<typeof ProductsSelectInputSchema>,
  { selectedProductIds: string[]; matchedSkus: string[] }
> = {
  id: "products.select",
  description: "Select products by ID, SKU, or name in UI state for side-by-side comparison (up to 5 products).",
  inputSchema: ProductsSelectInputSchema,
  requiredPermission: "products:read",
  reversible: true,
  preconditions: (state, input) => {
    const checks: Check[] = [
      {
        name: "non_empty_selection",
        passed: input.productIds.length > 0,
        message: "At least one product identifier must be provided",
      },
    ];
    if (input.mode === "replace") {
      checks.push({
        name: "max_five_products",
        passed: input.productIds.length <= 5,
        message:
          input.productIds.length <= 5
            ? "Selection within 5-product comparison limit"
            : "Cannot select more than 5 products",
      });
    } else if (input.mode === "add") {
      const projected = new Set([...state.selectedProductIds, ...input.productIds]);
      checks.push({
        name: "max_five_products",
        passed: projected.size <= 5,
        message:
          projected.size <= 5
            ? "Combined selection within 5-product comparison limit"
            : "Combined selection would exceed 5 products",
      });
    }
    return checks;
  },
  execute: async (ctx, input) => {
    const { products } = await listProducts();
    const resolvedIds: string[] = [];
    const matchedSkus: string[] = [];

    for (const token of input.productIds) {
      const norm = token.trim().toLowerCase();
      const found = products.find(
        (p) =>
          p.id === token ||
          p.sku.toLowerCase() === norm ||
          p.name.toLowerCase() === norm ||
          p.name.toLowerCase().includes(norm)
      );
      if (found && !resolvedIds.includes(found.id)) {
        resolvedIds.push(found.id);
        matchedSkus.push(found.sku);
      }
    }

    if (resolvedIds.length === 0) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: `No matching products found for: ${input.productIds.join(", ")}`,
      };
    }

    const current = ctx.ui.selectedProductIds;
    let next: string[];
    if (input.mode === "replace") {
      next = resolvedIds.slice(0, 5);
    } else if (input.mode === "add") {
      next = Array.from(new Set([...current, ...resolvedIds])).slice(0, 5);
    } else {
      next = current.filter((id) => !resolvedIds.includes(id));
    }

    ctx.ui.setSelectedProductIds(next, matchedSkus);
    return {
      ok: true,
      data: { selectedProductIds: next, matchedSkus },
    };
  },
  postcondition: (_before, stateAfter, input, result) => {
    if (!result.ok || !result.data) return false;
    if (input.mode === "remove") {
      return result.data.selectedProductIds.length === stateAfter.selectedProductIds.length;
    }
    return (
      stateAfter.selectedProductIds.length > 0 &&
      result.data.selectedProductIds.every((id) => stateAfter.selectedProductIds.includes(id))
    );
  },
};

// ---------------------------------------------------------------------------
// 3. products.compare
// ---------------------------------------------------------------------------
const ProductsCompareInputSchema = z.object({
  productIds: z.array(z.string().min(1)).optional(),
});

export const productsCompareAction: ActionDefinition<
  z.infer<typeof ProductsCompareInputSchema>,
  NonNullable<Awaited<ReturnType<typeof compareProducts>>["data"]>
> = {
  id: "products.compare",
  description: "Compare 2 to 5 products side-by-side by price, rating, warranty, stock, and technical specifications.",
  inputSchema: ProductsCompareInputSchema,
  requiredPermission: "products:read",
  reversible: true,
  preconditions: (state, input) => {
    const ids = input.productIds && input.productIds.length > 0 ? input.productIds : state.selectedProductIds;
    return [
      {
        name: "minimum_two_products",
        passed: ids.length >= 2,
        message:
          ids.length >= 2
            ? `${ids.length} products ready for comparison`
            : "At least 2 products must be provided or selected in UI state",
      },
      {
        name: "maximum_five_products",
        passed: ids.length <= 5,
        message: ids.length <= 5 ? "Within max 5 comparison limit" : "Cannot compare more than 5 products",
      },
    ];
  },
  execute: async (ctx, input) => {
    const ids =
      input.productIds && input.productIds.length > 0
        ? input.productIds
        : ctx.ui.selectedProductIds;

    const res = await compareProducts(ids, ctx.actor);
    if (!res.ok || !res.data) {
      return { ok: false, code: res.code ?? "NOT_FOUND", error: res.error };
    }

    ctx.ui.setSelectedProductIds(
      res.data.products.map((p) => p.id),
      res.data.products.map((p) => p.sku)
    );
    return { ok: true, data: res.data };
  },
  postcondition: (_before, stateAfter, _input, result) => {
    if (!result.ok || !result.data) return false;
    return result.data.products.length >= 2 && stateAfter.selectedProductIds.length >= 2;
  },
};

// ---------------------------------------------------------------------------
// 4. ui.navigate
// ---------------------------------------------------------------------------
const UiNavigateInputSchema = z.object({
  route: z.string().min(1),
});

export const uiNavigateAction: ActionDefinition<
  z.infer<typeof UiNavigateInputSchema>,
  { route: string }
> = {
  id: "ui.navigate",
  description: "Navigate the visible WebIntentOS application to a target page route (e.g. /products, /compare, /payments/P-1042, /reports, /audit).",
  inputSchema: UiNavigateInputSchema,
  requiredPermission: "ui:navigate",
  reversible: true,
  preconditions: (_state, input) => {
    const normalized = input.route.trim().startsWith("/")
      ? input.route.trim()
      : `/${input.route.trim()}`;
    const valid = isAllowedRoute(normalized);
    return [
      {
        name: "valid_app_route",
        passed: valid,
        message: valid
          ? `Route '${normalized}' is valid`
          : `Route '${normalized}' is not a recognized WebIntentOS route`,
      },
    ];
  },
  execute: async (ctx, input) => {
    const normalized = input.route.trim().startsWith("/")
      ? input.route.trim()
      : `/${input.route.trim()}`;
    ctx.ui.requestNavigation(normalized);
    return { ok: true, data: { route: normalized } };
  },
  postcondition: (_before, stateAfter, input, result) => {
    const normalized = input.route.trim().startsWith("/")
      ? input.route.trim()
      : `/${input.route.trim()}`;
    return Boolean(result.ok && stateAfter.currentRoute === normalized);
  },
};

// ---------------------------------------------------------------------------
// 5. ui.applyFilter
// ---------------------------------------------------------------------------
const UiApplyFilterInputSchema = z.object({
  target: z.enum(["products", "payments"]),
  reset: z.boolean().default(false),
  filters: z
    .object({
      search: z.string().optional(),
      category: z.string().optional(),
      status: z.string().optional(),
      tier: z.string().optional(),
      sortBy: z.enum(["name", "price_asc", "price_desc", "rating", "stock"]).optional(),
      method: z.string().optional(),
      gateway: z.string().optional(),
    })
    .optional(),
});

export const uiApplyFilterAction: ActionDefinition<
  z.infer<typeof UiApplyFilterInputSchema>,
  { target: "products" | "payments"; applied: Record<string, string | undefined> }
> = {
  id: "ui.applyFilter",
  description: "Apply or reset visible UI table filters for products or payments.",
  inputSchema: UiApplyFilterInputSchema,
  requiredPermission: "ui:filter",
  reversible: true,
  preconditions: (_state, input) => {
    const hasFilterKeys =
      input.filters !== undefined &&
      Object.values(input.filters).some((v) => v !== undefined);
    return [
      {
        name: "filter_or_reset_specified",
        passed: input.reset || hasFilterKeys,
        message:
          input.reset || hasFilterKeys
            ? "Filter criteria valid"
            : "Provide at least one filter field or set reset=true",
      },
    ];
  },
  execute: async (ctx, input) => {
    if (input.target === "products") {
      if (input.reset) {
        ctx.ui.resetProductFilters();
        return { ok: true, data: { target: "products", applied: { reset: "true" } } };
      }
      const patch = {
        ...(input.filters?.search !== undefined ? { search: input.filters.search } : {}),
        ...(input.filters?.category !== undefined ? { category: input.filters.category } : {}),
        ...(input.filters?.status !== undefined ? { status: input.filters.status } : {}),
        ...(input.filters?.tier !== undefined ? { tier: input.filters.tier } : {}),
        ...(input.filters?.sortBy !== undefined ? { sortBy: input.filters.sortBy } : {}),
      };
      ctx.ui.setProductFilters(patch);
      return { ok: true, data: { target: "products", applied: patch } };
    }

    if (input.reset) {
      ctx.ui.resetPaymentFilters();
      return { ok: true, data: { target: "payments", applied: { reset: "true" } } };
    }
    const patch = {
      ...(input.filters?.search !== undefined ? { search: input.filters.search } : {}),
      ...(input.filters?.status !== undefined ? { status: input.filters.status } : {}),
      ...(input.filters?.method !== undefined ? { method: input.filters.method } : {}),
      ...(input.filters?.gateway !== undefined ? { gateway: input.filters.gateway } : {}),
    };
    ctx.ui.setPaymentFilters(patch);
    return { ok: true, data: { target: "payments", applied: patch } };
  },
  postcondition: (_before, stateAfter, input, result) => {
    if (!result.ok) return false;
    if (input.reset) return true;
    if (input.target === "products") {
      if (
        input.filters?.category !== undefined &&
        stateAfter.productFilters.category !== input.filters.category
      ) {
        return false;
      }
      if (
        input.filters?.status !== undefined &&
        stateAfter.productFilters.status !== input.filters.status
      ) {
        return false;
      }
      return true;
    }
    if (
      input.filters?.status !== undefined &&
      stateAfter.paymentFilters.status !== input.filters.status
    ) {
      return false;
    }
    return true;
  },
};

// ---------------------------------------------------------------------------
// 6. payments.search
// ---------------------------------------------------------------------------
const PaymentsSearchInputSchema = PaymentFilterSchema.extend({
  applyToUi: z.boolean().default(true),
});

export const paymentsSearchAction: ActionDefinition<
  z.infer<typeof PaymentsSearchInputSchema>,
  Awaited<ReturnType<typeof listPayments>>
> = {
  id: "payments.search",
  description: "Search payments by status, payment method, gateway, payment code, or customer name.",
  inputSchema: PaymentsSearchInputSchema,
  requiredPermission: "payments:read",
  reversible: true,
  preconditions: (_state, input) => {
    const allowed = new Set(["all", "succeeded", "failed", "pending", "refunded"]);
    const validStatus = !input.status || allowed.has(input.status);
    return [
      {
        name: "valid_payment_status",
        passed: validStatus,
        message: validStatus
          ? "Payment status filter is valid"
          : `Unsupported status '${input.status}'`,
      },
    ];
  },
  execute: async (ctx, input) => {
    const result = await listPayments(input);
    if (input.applyToUi) {
      ctx.ui.setPaymentFilters({
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.method !== undefined ? { method: input.method } : {}),
        ...(input.gateway !== undefined ? { gateway: input.gateway } : {}),
        ...(input.search !== undefined ? { search: input.search } : {}),
      });
    }
    return { ok: true, data: result };
  },
  postcondition: (_before, stateAfter, input, result) => {
    if (!result.ok || !Array.isArray(result.data?.payments)) return false;
    if (input.applyToUi && input.status !== undefined) {
      return stateAfter.paymentFilters.status === input.status;
    }
    return true;
  },
};

// ---------------------------------------------------------------------------
// 7. payments.getDetails
// ---------------------------------------------------------------------------
const PaymentIdInputSchema = z.object({
  paymentId: z.string().min(1),
});

export const paymentsGetDetailsAction: ActionDefinition<
  z.infer<typeof PaymentIdInputSchema>,
  NonNullable<Awaited<ReturnType<typeof getPayment>>>
> = {
  id: "payments.getDetails",
  description: "Fetch full transaction, linked order, product, and customer details for a payment ID or code (e.g. P-1042).",
  inputSchema: PaymentIdInputSchema,
  requiredPermission: "payments:read",
  reversible: true,
  preconditions: (_state, input) => [
    {
      name: "non_empty_payment_id",
      passed: input.paymentId.trim().length > 0,
      message: "Payment ID or code is required",
    },
  ],
  execute: async (ctx, input) => {
    const payment = await getPayment(input.paymentId, ctx.actor);
    if (!payment) {
      return { ok: false, code: "NOT_FOUND", error: `Payment '${input.paymentId}' not found.` };
    }
    ctx.ui.setInspectedPaymentCode(payment.paymentCode);
    return { ok: true, data: payment };
  },
  postcondition: (_before, stateAfter, _input, result) => {
    return Boolean(
      result.ok &&
        result.data &&
        stateAfter.inspectedPaymentCode === result.data.paymentCode
    );
  },
};

// ---------------------------------------------------------------------------
// 8. payments.getFailureReason
// ---------------------------------------------------------------------------
export interface PaymentFailureDiagnosis {
  paymentCode: string;
  status: string;
  amount: number;
  currency: string;
  gateway: string;
  failureCode: string | null;
  failureReason: string | null;
  diagnosis: NonNullable<Awaited<ReturnType<typeof getPayment>>>["diagnosis"];
}

export const paymentsGetFailureReasonAction: ActionDefinition<
  z.infer<typeof PaymentIdInputSchema>,
  PaymentFailureDiagnosis
> = {
  id: "payments.getFailureReason",
  description: "Diagnose why a payment failed, returning the gateway failureCode, failureReason, retryability, and remediation steps.",
  inputSchema: PaymentIdInputSchema,
  requiredPermission: "payments:read",
  reversible: true,
  preconditions: (_state, input) => [
    {
      name: "non_empty_payment_id",
      passed: input.paymentId.trim().length > 0,
      message: "Payment ID or code is required",
    },
  ],
  execute: async (ctx, input) => {
    const payment = await getPayment(input.paymentId, ctx.actor);
    if (!payment) {
      return { ok: false, code: "NOT_FOUND", error: `Payment '${input.paymentId}' not found.` };
    }
    ctx.ui.setInspectedPaymentCode(payment.paymentCode);
    return {
      ok: true,
      data: {
        paymentCode: payment.paymentCode,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        gateway: payment.gateway,
        failureCode: payment.failureCode,
        failureReason: payment.failureReason,
        diagnosis: payment.diagnosis,
      },
    };
  },
  postcondition: (_before, stateAfter, _input, result) => {
    if (!result.ok || !result.data) return false;
    if (stateAfter.inspectedPaymentCode !== result.data.paymentCode) return false;
    if (result.data.status === "failed") {
      return Boolean(result.data.failureCode && result.data.failureReason);
    }
    return true;
  },
};

// ---------------------------------------------------------------------------
// 9. payments.retry (admin only)
// ---------------------------------------------------------------------------
const PaymentsRetryInputSchema = z.object({
  paymentId: z.string().min(1),
  currentStatus: z.string().optional(),
});

export const paymentsRetryAction: ActionDefinition<
  z.infer<typeof PaymentsRetryInputSchema>,
  NonNullable<Awaited<ReturnType<typeof getPayment>>>
> = {
  id: "payments.retry",
  description: "Retry settlement for a failed or pending payment (Admin only).",
  inputSchema: PaymentsRetryInputSchema,
  requiredPermission: "payments:retry",
  reversible: false,
  preconditions: (_state, input) => {
    const checks: Check[] = [
      {
        name: "non_empty_payment_id",
        passed: input.paymentId.trim().length > 0,
        message: "Payment ID or code is required",
      },
    ];
    if (input.currentStatus !== undefined) {
      const retryable = input.currentStatus === "failed" || input.currentStatus === "pending";
      checks.push({
        name: "payment_is_retryable_status",
        passed: retryable,
        message: retryable
          ? `Payment status '${input.currentStatus}' is eligible for retry`
          : `Payment status '${input.currentStatus}' cannot be retried`,
      });
    }
    return checks;
  },
  execute: async (ctx, input) => {
    const res = await retryPayment(input.paymentId, ctx.actor);
    if (!res.ok || !res.data) {
      return { ok: false, code: res.code ?? "INTERNAL_ERROR", error: res.error };
    }
    ctx.ui.setInspectedPaymentCode(res.data.paymentCode);
    return { ok: true, data: res.data };
  },
  postcondition: (_before, _stateAfter, _input, result) => {
    return Boolean(result.ok && result.data?.status === "succeeded");
  },
};

// ---------------------------------------------------------------------------
// 10. orders.query
// ---------------------------------------------------------------------------
export const ordersQueryAction: ActionDefinition<
  z.input<typeof OrderQuerySchema>,
  Awaited<ReturnType<typeof queryOrders>>
> = {
  id: "orders.query",
  description: "Query historical orders by timeframe preset (e.g. last_month, last_90_days), status, region, or category.",
  inputSchema: OrderQuerySchema,
  requiredPermission: "orders:read",
  reversible: true,
  preconditions: (_state, input) => {
    const limit = input.limit ?? 50;
    return [
      {
        name: "valid_query_limit",
        passed: limit >= 1 && limit <= 100,
        message: limit >= 1 && limit <= 100 ? "Query limit within bounds" : "Limit must be 1..100",
      },
    ];
  },
  execute: async (ctx, input) => {
    const data = await queryOrders(input);
    await recordAuditLog({
      actorId: ctx.actor.userId,
      actorRole: ctx.actor.role,
      source: ctx.actor.source,
      action: "orders.query",
      resourceType: "Order",
      status: "success",
      details: {
        preset: input.preset ?? "all",
        region: input.region ?? "ALL",
        matched: data.totalCount,
      },
    });
    return { ok: true, data };
  },
  postcondition: (_before, _stateAfter, _input, result) => {
    return Boolean(result.ok && Array.isArray(result.data?.orders));
  },
};

// ---------------------------------------------------------------------------
// 11. reports.build
// ---------------------------------------------------------------------------
export const reportsBuildAction: ActionDefinition<
  z.input<typeof GenerateReportSchema>,
  NonNullable<Awaited<ReturnType<typeof generateReport>>["data"]>
> = {
  id: "reports.build",
  description: "Generate and persist a new analytical report (revenue_summary, payment_failures, product_performance, order_volume) and select it in the Report Builder UI.",
  inputSchema: GenerateReportSchema,
  requiredPermission: "reports:write",
  reversible: false,
  preconditions: (_state, input) => {
    if (input.preset === "custom") {
      const hasDates = Boolean(input.dateRangeStart && input.dateRangeEnd);
      const validOrder =
        hasDates &&
        new Date(input.dateRangeStart!).getTime() <= new Date(input.dateRangeEnd!).getTime();
      return [
        {
          name: "valid_custom_date_range",
          passed: validOrder,
          message: validOrder
            ? "Custom date range is valid"
            : "Custom preset requires valid dateRangeStart <= dateRangeEnd",
        },
      ];
    }
    return [{ name: "valid_preset_range", passed: true, message: "Date preset valid" }];
  },
  execute: async (ctx, input) => {
    const parsed = GenerateReportSchema.parse(input);
    const res = await generateReport(parsed, ctx.actor);
    if (!res.ok || !res.data) {
      return { ok: false, code: res.code ?? "INTERNAL_ERROR", error: res.error };
    }
    ctx.ui.setReportDraft({
      title: parsed.title ?? res.data.title,
      type: parsed.type,
      preset: parsed.preset,
      dateRangeStart: parsed.dateRangeStart ?? "",
      dateRangeEnd: parsed.dateRangeEnd ?? "",
      region: parsed.region ?? "ALL",
      category: parsed.category ?? "ALL",
    });
    ctx.ui.setActiveReportId(res.data.id);
    return { ok: true, data: res.data };
  },
  postcondition: (_before, stateAfter, _input, result) => {
    return Boolean(
      result.ok &&
        result.data?.id &&
        stateAfter.activeReportId === result.data.id
    );
  },
};

// ---------------------------------------------------------------------------
// 12. reports.export
// ---------------------------------------------------------------------------
const ReportsExportInputSchema = z.object({
  reportId: z.string().optional(),
  format: z.enum(["csv", "json", "pdf"]).default("csv"),
  reportType: z.string().optional(),
  containsPii: z.boolean().optional(),
  includePii: z.boolean().optional(),
  redactPii: z.boolean().optional(),
  fields: z.array(z.string()).optional(),
});

export interface ExportedReportPayload {
  report: NonNullable<Awaited<ReturnType<typeof getReport>>>;
  format: "csv" | "json" | "pdf";
  filename: string;
  content: string;
  piiRedacted?: boolean;
}

const PII_COLUMN_NAMES = new Set(["customer", "customername", "email", "customeremail"]);

function redactReportPii(
  report: NonNullable<Awaited<ReturnType<typeof getReport>>>
): NonNullable<Awaited<ReturnType<typeof getReport>>> {
  const piiCols = report.summary.columns.filter((c) => PII_COLUMN_NAMES.has(c.toLowerCase()));
  if (piiCols.length === 0) return report;

  return {
    ...report,
    summary: {
      ...report.summary,
      rows: report.summary.rows.map((row) => {
        const nextRow = { ...row };
        for (const col of piiCols) {
          if (col in nextRow) nextRow[col] = "[REDACTED]";
        }
        return nextRow;
      }),
    },
  };
}

export const reportsExportAction: ActionDefinition<
  z.input<typeof ReportsExportInputSchema>,
  ExportedReportPayload
> = {
  id: "reports.export",
  description: "Export a saved or currently active report as CSV, JSON, or PDF payload.",
  inputSchema: ReportsExportInputSchema,
  requiredPermission: "reports:export",
  reversible: true,
  preconditions: (state, input) => {
    const effectiveId = input.reportId ?? state.activeReportId;
    return [
      {
        name: "report_id_available",
        passed: Boolean(effectiveId),
        message: effectiveId
          ? `Report ID '${effectiveId}' resolved`
          : "No reportId provided and no activeReportId is selected in UI state",
      },
    ];
  },
  execute: async (ctx, input) => {
    const effectiveId = input.reportId ?? ctx.ui.activeReportId;
    if (!effectiveId) {
      return { ok: false, code: "VALIDATION_ERROR", error: "No report ID available to export." };
    }
    const rawReport = await getReport(effectiveId);
    if (!rawReport) {
      return { ok: false, code: "NOT_FOUND", error: `Report '${effectiveId}' not found.` };
    }

    const reportHasPiiColumns = rawReport.summary.columns.some((c) =>
      PII_COLUMN_NAMES.has(c.toLowerCase())
    );
    const actorUser = DEMO_USERS[ctx.actor.role] ?? { role: ctx.actor.role };
    const resourceAuth = authorize(actorUser, reportsExportAction, {
      ...input,
      reportType: rawReport.type,
      containsPii: input.containsPii ?? reportHasPiiColumns,
    });

    if (!resourceAuth.allowed) {
      await recordAuditLog({
        actorId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        source: ctx.actor.source,
        action: "report.export",
        resourceType: "Report",
        resourceId: rawReport.id,
        status: "denied",
        details: {
          ruleViolated: resourceAuth.ruleViolated,
          reason: resourceAuth.reason,
        },
      });
      return { ok: false, code: "FORBIDDEN", error: resourceAuth.reason };
    }

    const report = input.redactPii ? redactReportPii(rawReport) : rawReport;
    const format = input.format ?? "csv";
    const content =
      format === "csv" ? formatReportCsv(report) : JSON.stringify(report, null, 2);
    const filename = `${report.type}-${report.id.slice(0, 8)}.${format}`;

    await recordAuditLog({
      actorId: ctx.actor.userId,
      actorRole: ctx.actor.role,
      source: ctx.actor.source,
      action: `report.export.${format}`,
      resourceType: "Report",
      resourceId: report.id,
      status: "success",
      details: { title: report.title, format, piiRedacted: Boolean(input.redactPii) },
    });

    return {
      ok: true,
      data: { report, format, filename, content, piiRedacted: Boolean(input.redactPii) },
    };
  },
  postcondition: (_before, _stateAfter, _input, result) => {
    return Boolean(result.ok && result.data?.filename && result.data?.content.length > 0);
  },
};

// ---------------------------------------------------------------------------
// Registry & Runner
// ---------------------------------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ACTION_REGISTRY: Record<string, ActionDefinition<any, any>> = {
  [productsSearchAction.id]: productsSearchAction,
  [productsSelectAction.id]: productsSelectAction,
  [productsCompareAction.id]: productsCompareAction,
  [uiNavigateAction.id]: uiNavigateAction,
  [uiApplyFilterAction.id]: uiApplyFilterAction,
  [paymentsSearchAction.id]: paymentsSearchAction,
  [paymentsGetDetailsAction.id]: paymentsGetDetailsAction,
  [paymentsGetFailureReasonAction.id]: paymentsGetFailureReasonAction,
  [paymentsRetryAction.id]: paymentsRetryAction,
  [ordersQueryAction.id]: ordersQueryAction,
  [reportsBuildAction.id]: reportsBuildAction,
  [reportsExportAction.id]: reportsExportAction,
};

export function getAction(id: string) {
  return ACTION_REGISTRY[id] ?? null;
}

export function listActionsMetadata() {
  return Object.values(ACTION_REGISTRY).map((action) => ({
    id: action.id,
    description: action.description,
    requiredPermission: action.requiredPermission,
    reversible: Boolean(action.reversible),
  }));
}

export async function runAction<TOutput = unknown>(
  actionId: string,
  rawInput: unknown,
  options?: { actor?: ActorContext }
): Promise<ActionRunReport<TOutput>> {
  const action = getAction(actionId);
  if (!action) {
    return {
      ok: false,
      actionId,
      stage: "lookup",
      checks: [],
      postconditionPassed: false,
      error: `Unknown action '${actionId}'`,
    };
  }

  const ui = appStore.getState();
  const actor: ActorContext = options?.actor ?? {
    userId: DEMO_USERS[ui.role].id,
    role: ui.role,
    source: "intent_engine",
  };

  // 1. Validate input schema
  const parsed = action.inputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      actionId,
      stage: "validation",
      checks: [],
      postconditionPassed: false,
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }

  // 2. Central authorization check (role + resource-level rules)
  const actorUser = DEMO_USERS[actor.role] ?? { role: actor.role };
  const authDecision = authorize(actorUser, action, parsed.data);
  if (!authDecision.allowed) {
    await recordAuditLog({
      actorId: actor.userId,
      actorRole: actor.role,
      source: actor.source,
      action: action.id,
      resourceType: "ActionRegistry",
      status: "denied",
      details: {
        requiredPermission: action.requiredPermission,
        actorRole: actor.role,
        ruleViolated: authDecision.ruleViolated,
        reason: authDecision.reason,
      },
    });
    return {
      ok: false,
      actionId,
      stage: "permission",
      checks: [],
      postconditionPassed: false,
      authorization: authDecision,
      error: authDecision.reason,
    };
  }

  // 3. Preconditions
  const stateBefore = ui.getSnapshot();
  const checks = action.preconditions(stateBefore, parsed.data);
  const failedChecks = checks.filter((c) => !c.passed);
  if (failedChecks.length > 0) {
    return {
      ok: false,
      actionId,
      stage: "precondition",
      checks,
      postconditionPassed: false,
      error: failedChecks.map((c) => c.message).join("; "),
      stateBefore,
    };
  }

  // 4. Execute
  const ctx: ActionExecutionContext = { actor, ui };
  const result = (await action.execute(ctx, parsed.data)) as ActionOutput<TOutput>;
  const stateAfter = appStore.getState().getSnapshot();

  if (!result.ok) {
    const isForbidden = result.code === "FORBIDDEN";
    const runtimeAuth = isForbidden
      ? authorize(actorUser, action, { ...parsed.data, containsPii: true })
      : undefined;
    return {
      ok: false,
      actionId,
      stage: isForbidden ? "permission" : "execute",
      checks,
      postconditionPassed: false,
      ...(runtimeAuth ? { authorization: runtimeAuth } : {}),
      result,
      error: result.error ?? `Action '${actionId}' failed during execution`,
      stateBefore,
      stateAfter,
    };
  }

  // 5. Postcondition
  const postconditionPassed = action.postcondition(stateBefore, stateAfter, parsed.data, result);
  if (!postconditionPassed) {
    return {
      ok: false,
      actionId,
      stage: "postcondition",
      checks,
      postconditionPassed: false,
      result,
      error: `Postcondition verification failed for '${actionId}'`,
      stateBefore,
      stateAfter,
    };
  }

  return {
    ok: true,
    actionId,
    stage: "completed",
    checks,
    postconditionPassed: true,
    result,
    stateBefore,
    stateAfter,
  };
}
