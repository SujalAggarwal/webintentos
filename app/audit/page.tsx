"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { AuditIntegrityResult, AuditLogDTO } from "@/lib/services/audit";
import { useAppStore } from "@/lib/store/app-store";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";

interface AuditUserOption {
  id: string;
  name: string;
  role: string;
}

interface AuditRunOption {
  workflowRunId: string;
  rawInput: string | null;
  actorRole: string;
  createdAt: string;
}

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);
  const [users, setUsers] = useState<AuditUserOption[]>([]);
  const [runs, setRuns] = useState<AuditRunOption[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [userId, setUserId] = useState("all");
  const [status, setStatus] = useState("all");
  const [workflowRunId, setWorkflowRunId] = useState("all");

  const [expandedRunIds, setExpandedRunIds] = useState<string[]>([]);
  const [integrity, setIntegrity] = useState<AuditIntegrityResult | null>(null);
  const [verifying, setVerifying] = useState(false);

  const lastWorkflowCompletedAt = useAppStore((s) => s.lastWorkflowCompletedAt);
  const queryParams = new URLSearchParams();
  if (search) queryParams.set("search", search);
  if (userId !== "all") queryParams.set("userId", userId);
  if (status !== "all") queryParams.set("status", status);
  if (workflowRunId !== "all") queryParams.set("workflowRunId", workflowRunId);
  const queryString = queryParams.toString();
  const queryKey = `${queryString}:${lastWorkflowCompletedAt}`;
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    let active = true;
    fetch(`/api/audit?${queryString}`)
      .then((res) => res.json())
      .then(
        (data: {
          logs: AuditLogDTO[];
          users?: AuditUserOption[];
          runs?: AuditRunOption[];
        }) => {
          if (active) {
            setLogs(data.logs ?? []);
            if (data.users) setUsers(data.users);
            if (data.runs) setRuns(data.runs);
            setLoadedKey(queryKey);
          }
        }
      )
      .catch(() => {
        if (active) setLoadedKey(queryKey);
      });

    return () => {
      active = false;
    };
  }, [queryKey, queryString]);

  const groupedRuns = useMemo(() => {
    const byRun = new Map<string, AuditLogDTO[]>();
    for (const log of logs) {
      if (!log.workflowRunId) continue;
      const arr = byRun.get(log.workflowRunId) ?? [];
      arr.push(log);
      byRun.set(log.workflowRunId, arr);
    }
    return Array.from(byRun.entries()).map(([runId, entries]) => {
      const chronological = [...entries].sort((a, b) => a.sequence - b.sequence);
      const summaryEntry =
        [...chronological].reverse().find((e) => e.resourceType === "WorkflowPlan") ??
        chronological[chronological.length - 1];
      return {
        runId,
        entries: chronological,
        summaryEntry,
        rawInput: summaryEntry?.rawInput ?? chronological[0]?.rawInput ?? null,
        actorName: summaryEntry?.actorName ?? summaryEntry?.actorRole ?? "Unknown",
        actorRole: summaryEntry?.actorRole ?? "viewer",
        status: summaryEntry?.status ?? "success",
        createdAt: summaryEntry?.createdAt ?? chronological[0]?.createdAt,
        durationMs: summaryEntry?.durationMs ?? null,
      };
    });
  }, [logs]);

  const toggleRunExpand = (runId: string) => {
    setExpandedRunIds((prev) =>
      prev.includes(runId) ? prev.filter((id) => id !== runId) : [...prev, runId]
    );
  };

  const resetFilters = () => {
    setSearch("");
    setUserId("all");
    setStatus("all");
    setWorkflowRunId("all");
  };

  const handleVerifyIntegrity = async () => {
    setVerifying(true);
    try {
      const res = await fetch("/api/audit/verify", { method: "POST" });
      const data = (await res.json()) as AuditIntegrityResult;
      setIntegrity(data);
    } finally {
      setVerifying(false);
    }
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        totalEntries: logs.length,
        integrity,
        entries: logs,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `webintentos-audit-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const statusBadge = (s: string) => {
    if (s === "success") return <Badge variant="success">{s}</Badge>;
    if (s === "denied" || s === "rolled_back") return <Badge variant="warning">{s}</Badge>;
    return <Badge variant="destructive">{s}</Badge>;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-slate-800" />
            Append-Only Audit Trail
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            SHA-256 hash-chained log of every workflow run, step verification, permission decision, and state hash.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleVerifyIntegrity}
            disabled={verifying}
          >
            <Lock className="h-4 w-4" />
            {verifying ? "Verifying Chain..." : "Verify integrity"}
          </Button>
          <Button size="sm" onClick={handleExportJson} disabled={logs.length === 0}>
            <Download className="h-4 w-4" />
            Export JSON
          </Button>
        </div>
      </div>

      {/* Integrity Verification Banner */}
      {integrity && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm flex items-start gap-3 ${
            integrity.valid
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {integrity.valid ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
          ) : (
            <ShieldAlert className="h-5 w-5 text-rose-600 mt-0.5 shrink-0" />
          )}
          <div className="space-y-1 min-w-0">
            <div className="font-semibold">
              {integrity.valid
                ? `Integrity Verified: ${integrity.checkedEntries}/${integrity.totalEntries} hash-chained entries intact`
                : `Tamper Alert at sequence #${integrity.brokenAtSequence}`}
            </div>
            <div className="text-xs font-mono break-all opacity-90">
              {integrity.valid
                ? `Head Digest: ${integrity.headHash ?? "GENESIS"} · Verified at ${formatDateTime(integrity.verifiedAt)}`
                : integrity.reason}
            </div>
          </div>
        </div>
      )}

      {/* Filters: User, Status, Run, Search */}
      <Card>
        <CardContent className="pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div className="sm:col-span-2 relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <Input
                placeholder="Search action, rawInput, step, run ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            <Select aria-label="Filter by user" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="all">All Users</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role})
                </option>
              ))}
            </Select>

            <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="success">Success</option>
              <option value="denied">Denied</option>
              <option value="failed">Failed</option>
              <option value="unverified">Unverified</option>
              <option value="rolled_back">Rolled Back</option>
            </Select>

            <div className="flex gap-2">
              <Select
                aria-label="Filter by workflow run"
                value={workflowRunId}
                onChange={(e) => setWorkflowRunId(e.target.value)}
              >
                <option value="all">All Workflow Runs</option>
                {runs.map((r) => (
                  <option key={r.workflowRunId} value={r.workflowRunId}>
                    {r.workflowRunId.slice(0, 14)} ({r.actorRole})
                  </option>
                ))}
              </Select>
              <Button variant="outline" size="icon" onClick={resetFilters} title="Reset filters">
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Expandable Workflow Run Timelines */}
      {groupedRuns.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Workflow Runs ({groupedRuns.length})</CardTitle>
            <CardDescription>
              Expand any run to inspect its full timeline, intent JSON, plan JSON, state hashes, and permission decisions.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {groupedRuns.map((run) => {
              const expanded = expandedRunIds.includes(run.runId);
              return (
                <div key={run.runId} className="rounded-lg border border-slate-200 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleRunExpand(run.runId)}
                    className="w-full px-4 py-3 bg-slate-50/70 hover:bg-slate-100/70 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {expanded ? (
                        <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {run.runId}
                          </span>
                          <Badge variant="outline" className="uppercase text-[10px]">
                            {run.actorRole}
                          </Badge>
                          {statusBadge(run.status)}
                        </div>
                        <div className="text-xs text-slate-600 truncate mt-0.5">
                          {run.rawInput ? `Goal: "${run.rawInput}"` : run.summaryEntry?.action} ·{" "}
                          {run.entries.length} timeline event(s)
                          {run.durationMs !== null ? ` · ${run.durationMs}ms` : ""}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-slate-500 shrink-0">
                      {formatDateTime(run.createdAt)}
                    </span>
                  </button>

                  {expanded && (
                    <div className="p-4 bg-white border-t border-slate-200 space-y-4">
                      {run.summaryEntry?.intentJSON && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                              Intent JSON
                            </div>
                            <pre className="text-[11px] font-mono text-slate-800 overflow-x-auto whitespace-pre-wrap">
                              {run.summaryEntry.intentJSON}
                            </pre>
                          </div>
                          {run.summaryEntry.planJSON && (
                            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                                Plan JSON
                              </div>
                              <pre className="text-[11px] font-mono text-slate-800 overflow-x-auto max-h-36 whitespace-pre-wrap">
                                {run.summaryEntry.planJSON}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Step & Run Timeline
                        </div>
                        {run.entries.map((entry) => (
                          <div
                            key={entry.id}
                            className="rounded-lg border border-slate-200 p-3 text-xs space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-slate-400">#{entry.sequence}</span>
                                <span className="font-mono font-semibold text-slate-900">
                                  {entry.actionId ?? entry.action}
                                </span>
                                {entry.stepId && (
                                  <Badge variant="secondary" className="font-mono text-[10px]">
                                    {entry.stepId}
                                  </Badge>
                                )}
                                {statusBadge(entry.status)}
                              </div>
                              <span className="text-slate-500">
                                {entry.durationMs !== null ? `${entry.durationMs}ms · ` : ""}
                                {formatDateTime(entry.createdAt)}
                              </span>
                            </div>

                            {entry.input !== null && (
                              <div className="font-mono text-[11px] text-slate-600">
                                Input: {JSON.stringify(entry.input)}
                              </div>
                            )}
                            {entry.permissionDecision !== null && (
                              <div className="font-mono text-[11px] text-slate-600">
                                Permission: {JSON.stringify(entry.permissionDecision)}
                              </div>
                            )}
                            {(entry.stateBeforeHash || entry.stateAfterHash) && (
                              <div className="font-mono text-[10px] text-slate-500">
                                State Hash: {entry.stateBeforeHash?.slice(0, 12) ?? "—"} →{" "}
                                {entry.stateAfterHash?.slice(0, 12) ?? "—"}
                              </div>
                            )}
                            {entry.error && (
                              <div className="text-rose-700 font-medium">Error: {entry.error}</div>
                            )}
                            <div className="font-mono text-[10px] text-slate-400 break-all">
                              Chain: {entry.previousHash.slice(0, 12)} → {entry.entryHash.slice(0, 12)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Chronological Ledger Table */}
      <Card>
        <CardHeader>
          <CardTitle>Append-Only Ledger ({logs.length} entries)</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 pl-5 pr-3">Seq</th>
                <th className="py-3 px-3">Timestamp</th>
                <th className="py-3 px-3">Actor / Role</th>
                <th className="py-3 px-3">Action / Step</th>
                <th className="py-3 px-3">Run ID</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">State Hashes</th>
                <th className="py-3 pl-3 pr-5">Entry Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Loading audit trail...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No audit records match the current filters.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3.5 pl-5 pr-3 font-mono text-xs text-slate-500">
                      #{log.sequence}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="font-medium text-slate-900">
                        {log.actorName ?? "System"}
                      </div>
                      <Badge variant="outline" className="uppercase text-[10px] mt-0.5">
                        {log.actorRole}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {log.actionId ?? log.action}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {log.resourceType}
                        {log.resourceId ? ` (${log.resourceId})` : ""}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[11px] text-slate-600">
                      {log.workflowRunId ? log.workflowRunId.slice(0, 14) : "—"}
                    </td>
                    <td className="py-3.5 px-3">{statusBadge(log.status)}</td>
                    <td className="py-3.5 px-3 font-mono text-[10px] text-slate-500">
                      {log.stateBeforeHash ? `${log.stateBeforeHash.slice(0, 8)}…` : "—"} →{" "}
                      {log.stateAfterHash ? `${log.stateAfterHash.slice(0, 8)}…` : "—"}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 font-mono text-[10px] text-slate-500">
                      {log.entryHash ? `${log.entryHash.slice(0, 14)}…` : "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
