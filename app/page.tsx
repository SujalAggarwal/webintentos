"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  FileBarChart2,
  Package,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import type { DashboardSummary } from "@/lib/services/dashboard";

export default function OverviewPage() {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/dashboard")
      .then((res) => res.json())
      .then((json: DashboardSummary) => {
        if (active) setData(json);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const maxRevenue =
    data && data.monthlyTrend.length > 0
      ? Math.max(...data.monthlyTrend.map((m) => m.revenue), 1)
      : 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Operations Overview
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Real-time snapshot of products, 90-day orders, payment health, and audit activity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/products">
            <Button variant="outline" size="sm">
              <Package className="h-4 w-4" />
              Browse Products
            </Button>
          </Link>
          <Link href="/reports">
            <Button size="sm">
              <FileBarChart2 className="h-4 w-4" />
              Report Builder
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>90-Day Revenue</span>
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {loading || !data ? "—" : formatCurrency(data.kpis.totalRevenue)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Across {data?.kpis.totalOrders ?? "—"} orders over 3 months
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Product Catalog</span>
              <Package className="h-4 w-4 text-slate-500" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {loading || !data ? "—" : data.kpis.totalProducts}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            {data?.kpis.lowStockProducts ?? 0} low stock alerts
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Payment Health</span>
              <CreditCard className="h-4 w-4 text-blue-600" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {loading || !data ? "—" : `${data.kpis.paymentSuccessRate}%`}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-rose-600 font-medium">
            {data?.kpis.failedPayments ?? 0} failed payments need attention
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Saved Reports</span>
              <FileBarChart2 className="h-4 w-4 text-indigo-600" />
            </CardDescription>
            <CardTitle className="text-2xl">
              {loading || !data ? "—" : data.kpis.savedReports}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            CSV & PDF exports available
          </CardContent>
        </Card>
      </div>

      {/* Middle Section: 3-Month Trend & Failed Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>3-Month Revenue Trend</CardTitle>
            <CardDescription>Monthly order volume and gross revenue</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {loading || !data ? (
              <div className="text-sm text-slate-400 py-8 text-center">Loading metrics...</div>
            ) : (
              data.monthlyTrend.map((m) => {
                const pct = Math.max(8, Math.round((m.revenue / maxRevenue) * 100));
                return (
                  <div key={m.month} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-700">{m.month}</span>
                      <span className="text-slate-600">
                        {formatCurrency(m.revenue)} · {m.orders} orders
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-900 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
                Failed Payments Queue
              </CardTitle>
              <CardDescription>Click any failed payment to inspect failure codes & remediate</CardDescription>
            </div>
            <Link href="/payments">
              <Button variant="ghost" size="sm">
                View All <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {loading || !data ? (
              <div className="text-sm text-slate-400 py-8 text-center">Loading payments...</div>
            ) : data.recentFailedPayments.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-emerald-700 py-6">
                <CheckCircle2 className="h-4 w-4" />
                All payments settled cleanly!
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentFailedPayments.map((p) => (
                  <div
                    key={p.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/payments/${p.paymentCode}`}
                          className="font-mono font-semibold text-slate-900 hover:underline"
                        >
                          #{p.paymentCode}
                        </Link>
                        <Badge variant="destructive">{p.failureCode ?? "FAILED"}</Badge>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 truncate">
                        {p.customerName} · {p.gateway}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-medium text-slate-900">
                        {formatCurrency(p.amount)}
                      </span>
                      <Link href={`/payments/${p.paymentCode}`}>
                        <Button variant="outline" size="sm">
                          Inspect
                        </Button>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Audit Activity */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-700" />
              Recent Audit Activity
            </CardTitle>
            <CardDescription>Immutable action trail across manual UI and system operations</CardDescription>
          </div>
          <Link href="/audit">
            <Button variant="ghost" size="sm">
              Full Audit Log <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </CardHeader>
        <CardContent>
          {loading || !data ? (
            <div className="text-sm text-slate-400 py-4">Loading audit logs...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Resource</th>
                    <th className="py-2 pr-4">Role</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs font-medium text-slate-900">
                        {log.action}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">
                        {log.resourceType}
                        {log.resourceId ? ` (${log.resourceId})` : ""}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge variant="outline" className="uppercase text-[10px]">
                          {log.actorRole}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge
                          variant={
                            log.status === "success"
                              ? "success"
                              : log.status === "denied"
                                ? "warning"
                                : "destructive"
                          }
                        >
                          {log.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-xs text-slate-500">
                        {formatDateTime(log.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
