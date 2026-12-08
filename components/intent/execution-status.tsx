"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  ExecutedStepResult,
  ExecutionReport,
  WorkflowStreamEvent,
} from "@/lib/executor/executor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface ExecutionStatusCardProps {
  execution: ExecutionReport;
  liveEvents?: WorkflowStreamEvent[];
  onRequestAdminApproval?: (step: ExecutedStepResult) => Promise<void> | void;
  onApplyAlternative?: (step: ExecutedStepResult, patch: Record<string, unknown>) => void;
}

export function ExecutionStatusCard({
  execution,
  liveEvents,
  onRequestAdminApproval,
  onApplyAlternative,
}: ExecutionStatusCardProps) {
  const [requestedStepIds, setRequestedStepIds] = useState<string[]>([]);

  const handleApprovalClick = async (step: ExecutedStepResult) => {
    setRequestedStepIds((prev) => (prev.includes(step.stepId) ? prev : [...prev, step.stepId]));
    if (onRequestAdminApproval) {
      await onRequestAdminApproval(step);
    }
  };

  const badgeVariant =
    execution.status === "completed"
      ? "success"
      : execution.status === "partial_success" || execution.status === "paused_clarification"
        ? "warning"
        : "destructive";

  const streamEvents = liveEvents ?? execution.events ?? [];

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <CardTitle>Execution & Verification</CardTitle>
            <Badge variant={badgeVariant} className="uppercase text-[11px]">
              {execution.status.replace(/_/g, " ")}
            </Badge>
            {execution.replannedCount > 0 && (
              <Badge variant="info" className="text-[11px]">
                Re-planned ({execution.replannedCount}x)
              </Badge>
            )}
            {execution.rolledBackCount > 0 && (
              <Badge variant="warning" className="text-[11px]">
                Rolled Back
              </Badge>
            )}
          </div>
          <span className="text-xs text-slate-500 font-mono">
            Role: {execution.actorRole}
          </span>
        </div>
        <CardDescription>{execution.summaryMessage}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {execution.stepResults.map((step) => {
          const isSucceeded = step.status === "succeeded" || step.status === "verified";
          const isBlocked = step.status === "blocked_permission";
          const isRolledBack = step.status === "rolled_back" || step.status === "unverified";
          const requested = requestedStepIds.includes(step.stepId);

          return (
            <div
              key={step.stepId}
              className={`rounded-lg border p-3 text-sm ${
                isSucceeded
                  ? "border-emerald-200 bg-emerald-50/40"
                  : isBlocked || isRolledBack
                    ? "border-amber-300 bg-amber-50/60"
                    : "border-rose-200 bg-rose-50/40"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  {isSucceeded ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                  ) : isBlocked ? (
                    <Lock className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
                  ) : isRolledBack ? (
                    <RotateCcw className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
                  )}
                  <div>
                    <div className="font-mono text-xs font-semibold text-slate-900 flex items-center gap-2">
                      <span>{step.actionId}</span>
                      {step.attempts > 1 && (
                        <Badge variant="info" className="text-[10px]">
                          {step.attempts} attempts
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{step.description}</div>
                  </div>
                </div>
                <Badge
                  variant={
                    isSucceeded
                      ? "success"
                      : isBlocked || isRolledBack
                        ? "warning"
                        : "destructive"
                  }
                  className="text-[10px] uppercase shrink-0"
                >
                  {isSucceeded ? "VERIFIED" : step.status.replace(/_/g, " ")}
                </Badge>
              </div>

              {isBlocked && step.authorization && (
                <div className="mt-3 rounded-md border border-amber-200 bg-white p-3 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-rose-700">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{step.authorization.reason}</span>
                  </div>
                  {step.authorization.alternative && (
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-slate-100">
                      <span className="text-xs text-slate-600 flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        {step.authorization.alternative.description}
                      </span>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        {step.authorization.alternative.suggestedPatch && onApplyAlternative && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onApplyAlternative(
                                step,
                                step.authorization!.alternative!.suggestedPatch!
                              )
                            }
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Export Redacted
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant={requested ? "secondary" : "default"}
                          disabled={requested}
                          onClick={() => handleApprovalClick(step)}
                        >
                          {requested
                            ? "Approval Requested"
                            : step.authorization.alternative.ctaLabel}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!isSucceeded && !isBlocked && step.error && (
                <div className="mt-2 text-xs text-rose-700">{step.error}</div>
              )}
            </div>
          );
        })}

        {streamEvents.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Execution Event Stream ({streamEvents.length})
            </div>
            <div className="max-h-36 overflow-y-auto rounded-lg bg-slate-950 text-slate-200 p-2.5 font-mono text-[11px] space-y-1">
              {streamEvents.map((ev, i) => (
                <div key={i} className="flex gap-2">
                  <span className="text-slate-400 shrink-0">[{ev.type}]</span>
                  <span className="truncate">{ev.message}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
