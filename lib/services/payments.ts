import { prisma } from "@/lib/prisma";
import { recordAuditLog } from "@/lib/services/audit";
import {
  ActorContext,
  PaymentFilter,
  PaymentFilterSchema,
  ServiceResult,
} from "@/lib/types";

export interface PaymentDTO {
  id: string;
  paymentCode: string;
  orderId: string;
  orderNumber: string;
  amount: number;
  currency: string;
  method: string;
  status: string;
  failureCode: string | null;
  failureReason: string | null;
  gateway: string;
  processedAt: string | null;
  createdAt: string;
  customer: {
    id: string;
    name: string;
    email: string;
    department: string;
  };
  product: {
    id: string;
    sku: string;
    name: string;
    category: string;
  };
  order: {
    id: string;
    orderNumber: string;
    quantity: number;
    status: string;
    region: string;
    createdAt: string;
  };
  diagnosis?: {
    severity: "high" | "medium" | "low" | "none";
    retryable: boolean;
    recommendedActions: string[];
  };
}

function buildDiagnosis(status: string, failureCode: string | null) {
  if (status !== "failed") {
    return {
      severity: "none" as const,
      retryable: status === "pending",
      recommendedActions:
        status === "pending"
          ? ["Monitor gateway webhook settlement", "Retry capture if pending > 24h"]
          : ["No action required"],
    };
  }

  switch (failureCode) {
    case "INSUFFICIENT_FUNDS":
      return {
        severity: "medium" as const,
        retryable: true,
        recommendedActions: [
          "Request customer to top up corporate card or switch to backup card",
          "Offer ACH or wire transfer settlement invoice",
          "Schedule automatic dunning retry in 48 hours",
        ],
      };
    case "CARD_EXPIRED":
      return {
        severity: "medium" as const,
        retryable: false,
        recommendedActions: [
          "Send secure billing portal link to update card expiration",
          "Do not retry expired PAN until customer updates payment method",
        ],
      };
    case "FRAUD_SUSPECTED":
      return {
        severity: "high" as const,
        retryable: false,
        recommendedActions: [
          "Hold fulfillment and verify customer identity via out-of-band check",
          "Inspect IP ASN velocity logs in AdyenShield",
          "Only clear manual hold after compliance sign-off",
        ],
      };
    case "GATEWAY_TIMEOUT":
      return {
        severity: "low" as const,
        retryable: true,
        recommendedActions: [
          "Safe to retry immediately using existing idempotency key",
          "Verify AdyenShield processor health status",
        ],
      };
    case "3DS_AUTH_FAILED":
      return {
        severity: "medium" as const,
        retryable: true,
        recommendedActions: [
          "Send fresh 3D Secure 2.0 checkout link to cardholder",
          "Ensure browser session allows SCA challenge popup",
        ],
      };
    default:
      return {
        severity: "medium" as const,
        retryable: true,
        recommendedActions: [
          "Ask cardholder to contact issuing bank to whitelist merchant",
          "Retry with alternate payment rail (ACH / Wire)",
        ],
      };
  }
}

export async function listPayments(rawFilter: PaymentFilter = {}): Promise<{
  payments: PaymentDTO[];
  counts: Record<string, number>;
}> {
  const filter = PaymentFilterSchema.parse(rawFilter);

  const allStatuses = await prisma.payment.groupBy({
    by: ["status"],
    _count: { _all: true },
  });

  const counts: Record<string, number> = {
    all: 0,
    succeeded: 0,
    failed: 0,
    pending: 0,
    refunded: 0,
  };
  for (const row of allStatuses) {
    counts[row.status] = row._count._all;
    counts.all += row._count._all;
  }

  const rows = await prisma.payment.findMany({
    where: {
      ...(filter.status && filter.status !== "all" ? { status: filter.status } : {}),
      ...(filter.method && filter.method !== "all" ? { method: filter.method } : {}),
      ...(filter.gateway && filter.gateway !== "all" ? { gateway: filter.gateway } : {}),
      ...(filter.search
        ? {
            OR: [
              { paymentCode: { contains: filter.search.replace(/^#/, "") } },
              { failureCode: { contains: filter.search } },
              { failureReason: { contains: filter.search } },
              { order: { orderNumber: { contains: filter.search } } },
              { order: { user: { name: { contains: filter.search } } } },
            ],
          }
        : {}),
    },
    include: {
      order: {
        include: {
          user: true,
          product: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const payments: PaymentDTO[] = rows.map((p) => ({
    id: p.id,
    paymentCode: p.paymentCode,
    orderId: p.orderId,
    orderNumber: p.order.orderNumber,
    amount: p.amount,
    currency: p.currency,
    method: p.method,
    status: p.status,
    failureCode: p.failureCode,
    failureReason: p.failureReason,
    gateway: p.gateway,
    processedAt: p.processedAt ? p.processedAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
    customer: {
      id: p.order.user.id,
      name: p.order.user.name,
      email: p.order.user.email,
      department: p.order.user.department,
    },
    product: {
      id: p.order.product.id,
      sku: p.order.product.sku,
      name: p.order.product.name,
      category: p.order.product.category,
    },
    order: {
      id: p.order.id,
      orderNumber: p.order.orderNumber,
      quantity: p.order.quantity,
      status: p.order.status,
      region: p.order.region,
      createdAt: p.order.createdAt.toISOString(),
    },
    diagnosis: buildDiagnosis(p.status, p.failureCode),
  }));

  return { payments, counts };
}

export async function getPayment(
  idOrCode: string,
  actor?: ActorContext
): Promise<PaymentDTO | null> {
  const normalized = idOrCode.trim().replace(/^#/, "");
  const p = await prisma.payment.findFirst({
    where: {
      OR: [{ id: normalized }, { paymentCode: normalized.toUpperCase() }],
    },
    include: {
      order: {
        include: {
          user: true,
          product: true,
        },
      },
    },
  });

  if (!p) return null;

  if (actor) {
    await recordAuditLog({
      actorId: actor.userId,
      actorRole: actor.role,
      source: actor.source,
      action: "payment.inspect",
      resourceType: "Payment",
      resourceId: p.paymentCode,
      status: "success",
      details: {
        paymentStatus: p.status,
        failureCode: p.failureCode,
      },
    });
  }

  return {
    id: p.id,
    paymentCode: p.paymentCode,
    orderId: p.orderId,
    orderNumber: p.order.orderNumber,
    amount: p.amount,
    currency: p.currency,
    method: p.method,
    status: p.status,
    failureCode: p.failureCode,
    failureReason: p.failureReason,
    gateway: p.gateway,
    processedAt: p.processedAt ? p.processedAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
    customer: {
      id: p.order.user.id,
      name: p.order.user.name,
      email: p.order.user.email,
      department: p.order.user.department,
    },
    product: {
      id: p.order.product.id,
      sku: p.order.product.sku,
      name: p.order.product.name,
      category: p.order.product.category,
    },
    order: {
      id: p.order.id,
      orderNumber: p.order.orderNumber,
      quantity: p.order.quantity,
      status: p.order.status,
      region: p.order.region,
      createdAt: p.order.createdAt.toISOString(),
    },
    diagnosis: buildDiagnosis(p.status, p.failureCode),
  };
}

export async function retryPayment(
  idOrCode: string,
  actor: ActorContext
): Promise<ServiceResult<PaymentDTO>> {
  const normalized = idOrCode.trim().replace(/^#/, "");

  if (actor.role !== "admin") {
    await recordAuditLog({
      actorId: actor.userId,
      actorRole: actor.role,
      source: actor.source,
      action: "payment.retry",
      resourceType: "Payment",
      resourceId: normalized,
      status: "denied",
      details: { reason: `Insufficient role: '${actor.role}' cannot retry payments (admin required)` },
    });
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Permission denied: Only Admin role can retry payments.",
    };
  }

  const existing = await prisma.payment.findFirst({
    where: {
      OR: [{ id: normalized }, { paymentCode: normalized.toUpperCase() }],
    },
  });

  if (!existing) {
    return { ok: false, code: "NOT_FOUND", error: `Payment ${idOrCode} not found.` };
  }

  if (existing.status === "succeeded" || existing.status === "refunded") {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: `Payment ${existing.paymentCode} is already ${existing.status}.`,
    };
  }

  await prisma.payment.update({
    where: { id: existing.id },
    data: {
      status: "succeeded",
      failureCode: null,
      failureReason: null,
      processedAt: new Date(),
    },
  });

  await prisma.order.update({
    where: { id: existing.orderId },
    data: { status: "completed" },
  });

  await recordAuditLog({
    actorId: actor.userId,
    actorRole: actor.role,
    source: actor.source,
    action: "payment.retry",
    resourceType: "Payment",
    resourceId: existing.paymentCode,
    status: "success",
    details: { previousStatus: existing.status, previousFailureCode: existing.failureCode },
  });

  const updated = await getPayment(existing.id);
  return { ok: true, data: updated! };
}

export async function refundPayment(
  idOrCode: string,
  actor: ActorContext
): Promise<ServiceResult<PaymentDTO>> {
  const normalized = idOrCode.trim().replace(/^#/, "");

  if (actor.role !== "admin") {
    await recordAuditLog({
      actorId: actor.userId,
      actorRole: actor.role,
      source: actor.source,
      action: "payment.refund",
      resourceType: "Payment",
      resourceId: normalized,
      status: "denied",
      details: { reason: `Role '${actor.role}' cannot issue refunds (admin required)` },
    });
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Permission denied: Only Admin role can issue payment refunds.",
    };
  }

  const existing = await prisma.payment.findFirst({
    where: {
      OR: [{ id: normalized }, { paymentCode: normalized.toUpperCase() }],
    },
  });

  if (!existing) {
    return { ok: false, code: "NOT_FOUND", error: `Payment ${idOrCode} not found.` };
  }

  if (existing.status !== "succeeded") {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: `Only succeeded payments can be refunded (current status: ${existing.status}).`,
    };
  }

  await prisma.payment.update({
    where: { id: existing.id },
    data: { status: "refunded" },
  });

  await prisma.order.update({
    where: { id: existing.orderId },
    data: { status: "refunded" },
  });

  await recordAuditLog({
    actorId: actor.userId,
    actorRole: actor.role,
    source: actor.source,
    action: "payment.refund",
    resourceType: "Payment",
    resourceId: existing.paymentCode,
    status: "success",
    details: { amount: existing.amount },
  });

  const updated = await getPayment(existing.id);
  return { ok: true, data: updated! };
}
