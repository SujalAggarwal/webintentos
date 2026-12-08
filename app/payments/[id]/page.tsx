"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { useAppStore } from "@/lib/store/app-store";
import type { PaymentDTO } from "@/lib/services/payments";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function PaymentDetailContent() {
  const params = useParams<{ id: string }>();
  const role = useAppStore((s) => s.role);
  const lastWorkflowCompletedAt = useAppStore((s) => s.lastWorkflowCompletedAt);
  const agentChangedKeys = useAppStore((s) => s.agentChangedKeys);
  const paymentHighlighted =
    agentChangedKeys.includes("inspectedPaymentCode") || agentChangedKeys.includes("navigation");
  const paymentId = params?.id ?? "";

  const [payment, setPayment] = useState<PaymentDTO | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(
    null
  );

  const requestKey = `${paymentId}:${role}:${lastWorkflowCompletedAt}`;
  const loading = Boolean(paymentId) && loadedKey !== requestKey;

  useEffect(() => {
    if (!paymentId) return;
    let active = true;
    fetch(`/api/payments/${encodeURIComponent(paymentId)}?audit=1`, {
      headers: {
        "x-actor-role": role,
        "x-actor-source": "manual_ui",
      },
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as PaymentDTO;
      })
      .then((data) => {
        if (active) {
          setPayment(data);
          setLoadedKey(requestKey);
        }
      })
      .catch(() => {
        if (active) setLoadedKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [paymentId, role, requestKey]);

  const handleAction = async (action: "retry" | "refund") => {
    if (!payment) return;
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/payments/${encodeURIComponent(payment.paymentCode)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-actor-role": role,
          "x-actor-source": "manual_ui",
        },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", message: json.error ?? `Failed to ${action} payment` });
      } else {
        setPayment(json as PaymentDTO);
        setFeedback({
          type: "success",
          message:
            action === "retry"
              ? `Payment #${payment.paymentCode} retried and marked as succeeded.`
              : `Payment #${payment.paymentCode} refunded cleanly.`,
        });
      }
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading payment details...</div>;
  }

  if (!payment) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Payment not found</CardTitle>
          <CardDescription>
            Could not locate payment record &ldquo;{params?.id}&rdquo;.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/payments">
            <Button variant="outline">Back to Payments</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <Link
            href="/payments"
            className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Payments
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight font-mono text-slate-900">
              #{payment.paymentCode}
            </h1>
            <Badge
              variant={
                payment.status === "succeeded"
                  ? "success"
                  : payment.status === "failed"
                    ? "destructive"
                    : payment.status === "pending"
                      ? "warning"
                      : "secondary"
              }
              className="uppercase"
            >
              {payment.status}
            </Badge>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Order {payment.orderNumber} · {formatCurrency(payment.amount, payment.currency)} via{" "}
            {payment.gateway}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(payment.status === "failed" || payment.status === "pending") && (
            <Button
              size="sm"
              disabled={actionLoading}
              onClick={() => handleAction("retry")}
            >
              <RefreshCw className="h-4 w-4" />
              Retry Payment
            </Button>
          )}
          {payment.status === "succeeded" && (
            <Button
              variant="destructive"
              size="sm"
              disabled={actionLoading}
              onClick={() => handleAction("refund")}
            >
              <RotateCcw className="h-4 w-4" />
              Issue Refund
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm flex items-center gap-2.5 ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Failure Diagnostic Banner */}
      {payment.status === "failed" && (
        <Card
          className={`border-rose-200 bg-rose-50/40 ${
            paymentHighlighted ? "ring-2 ring-indigo-500 transition-all" : ""
          }`}
        >
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-rose-800">
              <AlertOctagon className="h-5 w-5" />
              Failure Diagnostic: {payment.failureCode ?? "UNKNOWN_ERROR"}
            </CardTitle>
            <CardDescription className="text-rose-700">
              Severity: <strong className="uppercase">{payment.diagnosis?.severity}</strong> ·{" "}
              Retryable:{" "}
              <strong>{payment.diagnosis?.retryable ? "Yes" : "No (Customer/Admin action needed)"}</strong>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg bg-white border border-rose-200 p-4 text-sm text-slate-800">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Gateway Failure Reason
              </div>
              {payment.failureReason}
            </div>

            {payment.diagnosis && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 mb-2">
                  Recommended Remediation Steps
                </div>
                <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                  {payment.diagnosis.recommendedActions.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Transaction Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Payment Code</span>
              <span className="font-mono font-medium">#{payment.paymentCode}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Amount</span>
              <span className="font-semibold">{formatCurrency(payment.amount, payment.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Method</span>
              <span className="uppercase">{payment.method}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Gateway</span>
              <span>{payment.gateway}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Created</span>
              <span className="text-xs">{formatDateTime(payment.createdAt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Processed</span>
              <span className="text-xs">
                {payment.processedAt ? formatDateTime(payment.processedAt) : "Not settled"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Linked Order</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Order Number</span>
              <span className="font-mono font-medium">{payment.orderNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Product</span>
              <span className="font-medium text-right">{payment.product.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">SKU / Category</span>
              <span>
                {payment.product.sku} · {payment.product.category}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Quantity</span>
              <span>{payment.order.quantity}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Region</span>
              <span>{payment.order.region}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Order Status</span>
              <Badge variant="outline" className="capitalize">
                {payment.order.status}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Customer Account</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Name</span>
              <span className="font-medium">{payment.customer.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Email</span>
              <span className="text-xs">{payment.customer.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Department</span>
              <span>{payment.customer.department}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function PaymentDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-slate-500">
          Loading payment details...
        </div>
      }
    >
      <PaymentDetailContent />
    </Suspense>
  );
}
