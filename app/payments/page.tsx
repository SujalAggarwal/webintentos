"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RotateCcw, Search } from "lucide-react";
import { useAppStore } from "@/lib/store/app-store";
import type { PaymentDTO } from "@/lib/services/payments";
import { formatCurrency, formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "succeeded", label: "Succeeded" },
  { key: "failed", label: "Failed" },
  { key: "pending", label: "Pending" },
  { key: "refunded", label: "Refunded" },
];

export default function PaymentsPage() {
  const paymentFilters = useAppStore((s) => s.paymentFilters);
  const setPaymentFilters = useAppStore((s) => s.setPaymentFilters);
  const resetPaymentFilters = useAppStore((s) => s.resetPaymentFilters);
  const inspectedPaymentCode = useAppStore((s) => s.inspectedPaymentCode);
  const agentChangedKeys = useAppStore((s) => s.agentChangedKeys);
  const lastWorkflowCompletedAt = useAppStore((s) => s.lastWorkflowCompletedAt);
  const filtersHighlighted = agentChangedKeys.includes("paymentFilters");

  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (paymentFilters.status !== "all") queryParams.set("status", paymentFilters.status);
  if (paymentFilters.method !== "all") queryParams.set("method", paymentFilters.method);
  if (paymentFilters.gateway !== "all") queryParams.set("gateway", paymentFilters.gateway);
  if (paymentFilters.search) queryParams.set("search", paymentFilters.search);
  const queryString = queryParams.toString();
  const queryKey = `${queryString}:${lastWorkflowCompletedAt}`;
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    let active = true;
    fetch(`/api/payments?${queryString}`)
      .then((res) => res.json())
      .then((data: { payments: PaymentDTO[]; counts: Record<string, number> }) => {
        if (active) {
          setPayments(data.payments ?? []);
          setCounts(data.counts ?? {});
          setLoadedKey(queryKey);
        }
      })
      .catch(() => {
        if (active) setLoadedKey(queryKey);
      });

    return () => {
      active = false;
    };
  }, [queryKey, queryString]);

  const statusBadge = (status: string) => {
    if (status === "succeeded") return <Badge variant="success">Succeeded</Badge>;
    if (status === "failed") return <Badge variant="destructive">Failed</Badge>;
    if (status === "pending") return <Badge variant="warning">Pending</Badge>;
    return <Badge variant="secondary">Refunded</Badge>;
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Payments & Settlements</h1>
        <p className="text-sm text-slate-500 mt-1">
          Inspect gateway transactions, diagnose failed charges, and retry or refund settlements.
        </p>
      </div>

      {/* Status Tabs */}
      <div
        className={`flex flex-wrap items-center gap-2 rounded-xl p-1.5 transition-all ${
          filtersHighlighted ? "ring-2 ring-indigo-500 bg-indigo-50/40" : ""
        }`}
      >
        {STATUS_TABS.map((tab) => {
          const active = paymentFilters.status === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setPaymentFilters({ status: tab.key })}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors border cursor-pointer ${
                active
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {tab.label}
              {counts[tab.key] !== undefined ? ` (${counts[tab.key]})` : ""}
            </button>
          );
        })}
      </div>

      {/* Search and secondary filters */}
      <Card>
        <CardContent className="pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2 relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <Input
                placeholder="Search #P-1042, failure code, order #, customer..."
                value={paymentFilters.search}
                onChange={(e) => setPaymentFilters({ search: e.target.value })}
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter by method"
              value={paymentFilters.method}
              onChange={(e) => setPaymentFilters({ method: e.target.value })}
            >
              <option value="all">All Methods</option>
              <option value="card">Card</option>
              <option value="wire">Wire</option>
              <option value="ach">ACH</option>
              <option value="wallet">Wallet</option>
            </Select>

            <div className="flex gap-2">
              <Select
                aria-label="Filter by gateway"
                value={paymentFilters.gateway}
                onChange={(e) => setPaymentFilters({ gateway: e.target.value })}
              >
                <option value="all">All Gateways</option>
                <option value="StripeCore">StripeCore</option>
                <option value="AdyenShield">AdyenShield</option>
                <option value="BraintreeEnterprise">BraintreeEnterprise</option>
              </Select>
              <Button variant="outline" size="icon" title="Reset filters" onClick={resetPaymentFilters}>
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Payments Table */}
      <Card className="overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 pl-4 pr-2 whitespace-nowrap">Payment</th>
                <th className="py-3 px-2.5">Order / Product</th>
                <th className="py-3 px-2.5">Customer</th>
                <th className="py-3 px-2.5 whitespace-nowrap">Amount</th>
                <th className="py-3 px-2.5">Gateway</th>
                <th className="py-3 px-2.5">Status</th>
                <th className="py-3 px-2.5">Failure Code</th>
                <th className="py-3 px-2.5 whitespace-nowrap">Date</th>
                <th className="py-3 pl-2 pr-4 text-right whitespace-nowrap">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    Loading payments...
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No payments match the current filters.
                  </td>
                </tr>
              ) : (
                payments.map((p) => {
                  const isHighlighted = inspectedPaymentCode === p.paymentCode;
                  return (
                    <tr
                      key={p.id}
                      className={
                        isHighlighted
                          ? "bg-indigo-50/70 ring-1 ring-inset ring-indigo-300"
                          : "hover:bg-slate-50"
                      }
                    >
                    <td className="py-3 pl-4 pr-2 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      <Link href={`/payments/${p.paymentCode}`} className="hover:underline">
                        #{p.paymentCode}
                      </Link>
                    </td>
                    <td className="py-3 px-2.5">
                      <div className="font-medium text-slate-800 whitespace-nowrap">{p.orderNumber}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[150px]">
                        {p.product.name}
                      </div>
                    </td>
                    <td className="py-3 px-2.5">
                      <div className="text-slate-900 whitespace-nowrap">{p.customer.name}</div>
                      <div className="text-xs text-slate-500">{p.order.region}</div>
                    </td>
                    <td className="py-3 px-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrency(p.amount, p.currency)}
                    </td>
                    <td className="py-3 px-2.5">
                      <div className="uppercase text-xs font-medium text-slate-700">{p.method}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[120px]">{p.gateway}</div>
                    </td>
                    <td className="py-3 px-2.5 whitespace-nowrap">{statusBadge(p.status)}</td>
                    <td className="py-3 px-2.5 font-mono text-xs text-rose-700 break-all max-w-[140px]">
                      {p.failureCode ?? "—"}
                    </td>
                    <td className="py-3 px-2.5 text-xs text-slate-500 whitespace-nowrap">
                      {formatDate(p.createdAt)}
                    </td>
                    <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                      <Link href={`/payments/${p.paymentCode}`}>
                        <Button variant="outline" size="sm">
                          Inspect <ArrowUpRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
