"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Command,
  Eye,
  HelpCircle,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import type {
  ExecutedStepResult,
  ExecutionReport,
  WorkflowStreamEvent,
} from "@/lib/executor/executor";
import type { InterpretResult, QuickReplyOption } from "@/lib/intent/schema";
import type { WorkflowPlan } from "@/lib/planner/types";
import { useAppStore } from "@/lib/store/app-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ClarificationQuickReplies } from "@/components/intent/clarification-buttons";

const DEMO_GOAL_CHIPS = [
  { label: "1. Compare these three", text: "Compare these three products" },
  { label: "2. Why #P-1042 failed", text: "Find why payment #P-1042 failed" },
  { label: "3. Last month report", text: "Prepare a report using last month's data" },
  {
    label: "4. PII Report CSV (Policy)",
    text: "Build a payment failures report for the last 90 days and export as CSV",
  },
  { label: "5. Retry failed payments", text: "Retry the failed payments" },
  {
    label: "6. #P-1042 + Fault Sim",
    text: "Find why payment #P-1042 failed",
    enableFaultSim: true,
  },
];

type PhaseStatus = "idle" | "interpreting" | "planning" | "awaiting_confirm" | "executing" | "done";

export function IntentWorkspace() {
  const role = useAppStore((s) => s.role);
  const setRole = useAppStore((s) => s.setRole);
  const commandBarOpen = useAppStore((s) => s.commandBarOpen);
  const setCommandBarOpen = useAppStore((s) => s.setCommandBarOpen);
  const workflowDrawerOpen = useAppStore((s) => s.workflowDrawerOpen);
  const setWorkflowDrawerOpen = useAppStore((s) => s.setWorkflowDrawerOpen);
  const confirmMode = useAppStore((s) => s.confirmMode);
  const setConfirmMode = useAppStore((s) => s.setConfirmMode);
  const intentQuery = useAppStore((s) => s.intentQuery);
  const setIntentQuery = useAppStore((s) => s.setIntentQuery);
  const faultInjection = useAppStore((s) => s.faultInjection);
  const setFaultInjection = useAppStore((s) => s.setFaultInjection);
  const lastWorkflowUndoSnapshot = useAppStore((s) => s.lastWorkflowUndoSnapshot);
  const setLastWorkflowUndoSnapshot = useAppStore((s) => s.setLastWorkflowUndoSnapshot);
  const restoreSnapshot = useAppStore((s) => s.restoreSnapshot);
  const applyAgentStateUpdate = useAppStore((s) => s.applyAgentStateUpdate);
  const clearAgentChangedKeys = useAppStore((s) => s.clearAgentChangedKeys);

  const [phase, setPhase] = useState<PhaseStatus>("idle");
  const [activeGoalText, setActiveGoalText] = useState("");
  const [interpretResult, setInterpretResult] = useState<InterpretResult | null>(null);
  const [plan, setPlan] = useState<WorkflowPlan | null>(null);
  const [liveEvents, setLiveEvents] = useState<WorkflowStreamEvent[]>([]);
  const [stepLiveStatus, setStepLiveStatus] = useState<Record<string, string>>({});
  const [execution, setExecution] = useState<ExecutionReport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requestedApprovals, setRequestedApprovals] = useState<string[]>([]);
  const [whyBlockedOpenId, setWhyBlockedOpenId] = useState<string | null>(null);

  // Global Ctrl+K / Cmd+K listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandBarOpen(!useAppStore.getState().commandBarOpen);
      } else if (e.key === "Escape" && useAppStore.getState().commandBarOpen) {
        setCommandBarOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setCommandBarOpen]);

  const executePlanStream = useCallback(
    async (
      targetPlan: WorkflowPlan,
      targetInterpret: InterpretResult | null,
      rawGoalText: string,
      roleOverride?: typeof role
    ) => {
      const store = useAppStore.getState();
      const snapshotBefore = store.getSnapshot();
      const effectiveRole = roleOverride ?? snapshotBefore.role;

      setPhase("executing");
      setLiveEvents([]);
      setStepLiveStatus({});
      setExecution(null);
      setErrorMsg(null);
      setRequestedApprovals([]);

      try {
        const res = await fetch("/api/intent/execute/stream", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-actor-role": effectiveRole,
            "x-actor-source": "intent_engine",
          },
          body: JSON.stringify({
            rawInput: rawGoalText,
            plan: targetPlan,
            intent: targetInterpret?.intent,
            appState: snapshotBefore,
            faultInjection: store.faultInjection,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error(`Execution stream failed (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";

          for (const block of blocks) {
            const dataLines = block
              .split("\n")
              .filter((line) => line.startsWith("data: "))
              .map((line) => line.slice(6));
            if (dataLines.length === 0) continue;

            const ev = JSON.parse(dataLines.join("\n")) as WorkflowStreamEvent;
            setLiveEvents((prev) => [...prev, ev]);

            if (ev.stepId) {
              setStepLiveStatus((prev) => ({
                ...prev,
                [ev.stepId!]: ev.type,
              }));
            }

            if (ev.type === "REPLANNED" && ev.replannedPlan) {
              setPlan(ev.replannedPlan);
            }

            if (ev.type === "DONE" && ev.report) {
              setExecution(ev.report);
              setPhase("done");
              applyAgentStateUpdate(snapshotBefore, ev.report.finalUiState);
              setTimeout(() => {
                clearAgentChangedKeys();
              }, 10000);
            }
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to execute workflow");
        setPhase("done");
      }
    },
    [applyAgentStateUpdate, clearAgentChangedKeys]
  );

  const runGoalPipeline = useCallback(
    async (goalText: string, overrideConfirm?: boolean) => {
      const trimmed = goalText.trim();
      if (!trimmed) return;

      const store = useAppStore.getState();
      const snapshot = store.getSnapshot();

      setCommandBarOpen(false);
      setWorkflowDrawerOpen(true);
      setActiveGoalText(trimmed);
      setPhase("interpreting");
      setInterpretResult(null);
      setPlan(null);
      setExecution(null);
      setLiveEvents([]);
      setStepLiveStatus({});
      setErrorMsg(null);
      setWhyBlockedOpenId(null);

      try {
        // 1. Interpret intent
        const interpRes = await fetch("/api/intent/interpret", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: trimmed,
            appContext: {
              currentRoute: snapshot.currentRoute,
              selectedProductIds: snapshot.selectedProductIds,
              inspectedPaymentCode: snapshot.inspectedPaymentCode,
              activeReportId: snapshot.activeReportId,
              role: snapshot.role,
            },
          }),
        });
        const interpJson = (await interpRes.json()) as InterpretResult;
        if (!interpRes.ok) {
          throw new Error("Failed to interpret intent");
        }
        setInterpretResult(interpJson);

        if (interpJson.needsClarification) {
          setPhase("done");
          return;
        }

        // 2. Plan workflow
        setPhase("planning");
        const planRes = await fetch("/api/intent/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            intent: interpJson.intent,
            appState: snapshot,
          }),
        });
        const planJson = (await planRes.json()) as WorkflowPlan;
        if (!planRes.ok) {
          throw new Error("Failed to build workflow plan");
        }
        setPlan(planJson);

        const shouldPreview = overrideConfirm ?? store.confirmMode;
        if (shouldPreview) {
          setPhase("awaiting_confirm");
          return;
        }

        // 3. Execute workflow via SSE
        await executePlanStream(planJson, interpJson, trimmed);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Pipeline failed");
        setPhase("done");
      }
    },
    [executePlanStream, setCommandBarOpen, setWorkflowDrawerOpen]
  );

  const handleClarificationSelect = async (option: QuickReplyOption) => {
    setIntentQuery(option.patchedPrompt);
    await runGoalPipeline(option.patchedPrompt);
  };

  const handleRequestAdminApproval = async (step: ExecutedStepResult) => {
    setRequestedApprovals((prev) => (prev.includes(step.stepId) ? prev : [...prev, step.stepId]));
    await fetch("/api/intent/approval", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-actor-role": role,
        "x-actor-source": "intent_engine",
      },
      body: JSON.stringify({
        stepId: step.stepId,
        actionId: step.actionId,
        input: step.input,
        reason: step.authorization?.reason,
      }),
    });
  };

  const handleSwitchAdminAndRerun = async () => {
    if (!plan) return;
    setRole("admin");
    const store = useAppStore.getState();
    const rePlanRes = await fetch("/api/intent/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        intent: interpretResult?.intent,
        appState: { ...store.getSnapshot(), role: "admin" },
      }),
    });
    const nextPlan = (await rePlanRes.json()) as WorkflowPlan;
    setPlan(nextPlan);
    await executePlanStream(nextPlan, interpretResult, activeGoalText, "admin");
  };

  const handleApplyAlternative = async (
    step: ExecutedStepResult,
    patch: Record<string, unknown>
  ) => {
    if (!plan) return;
    const patchedPlan: WorkflowPlan = {
      ...plan,
      steps: plan.steps.map((s) =>
        s.stepId === step.stepId
          ? { ...s, input: { ...s.input, ...patch }, status: "ready" }
          : s
      ),
    };
    setPlan(patchedPlan);
    await executePlanStream(patchedPlan, interpretResult, activeGoalText);
  };

  const handleUndoLastWorkflow = async () => {
    if (!lastWorkflowUndoSnapshot) return;
    const targetSnapshot = lastWorkflowUndoSnapshot;
    restoreSnapshot(targetSnapshot);
    setLastWorkflowUndoSnapshot(null);

    await fetch("/api/intent/undo", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-actor-role": role,
        "x-actor-source": "intent_engine",
      },
      body: JSON.stringify({
        goal: execution?.goal ?? interpretResult?.intent.goal,
        executionId: execution?.executionId,
        restoredSnapshot: targetSnapshot,
      }),
    });
  };

  const renderStepIcon = (stepId: string, planStatus: string) => {
    const live = stepLiveStatus[stepId];
    const doneStep = execution?.stepResults.find((s) => s.stepId === stepId);

    if (doneStep) {
      if (doneStep.status === "succeeded" || doneStep.status === "verified") {
        return <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />;
      }
      if (doneStep.status === "blocked_permission") {
        return <Lock className="h-4 w-4 text-amber-700 shrink-0" />;
      }
      if (doneStep.status === "rolled_back" || doneStep.status === "unverified") {
        return <RotateCcw className="h-4 w-4 text-amber-700 shrink-0" />;
      }
      return <XCircle className="h-4 w-4 text-rose-600 shrink-0" />;
    }

    if (live === "VERIFIED") return <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />;
    if (live === "BLOCKED_PERMISSION") return <Lock className="h-4 w-4 text-amber-700 shrink-0" />;
    if (live === "FAILED") return <XCircle className="h-4 w-4 text-rose-600 shrink-0" />;
    if (live === "STARTED" || live === "RETRYING") {
      return <Loader2 className="h-4 w-4 text-indigo-600 animate-spin shrink-0" />;
    }
    if (planStatus === "blocked_permission") {
      return <Lock className="h-4 w-4 text-amber-600 shrink-0" />;
    }
    return <Clock className="h-4 w-4 text-slate-400 shrink-0" />;
  };

  return (
    <>
      {/* Global Ctrl+K Command Bar Modal */}
      {commandBarOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] flex items-start justify-center pt-20 px-4"
          onClick={() => setCommandBarOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Intent Command Bar"
            className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runGoalPipeline(intentQuery);
              }}
              className="p-4 border-b border-slate-200 flex items-center gap-3"
            >
              <Command className="h-5 w-5 text-indigo-600 shrink-0" />
              <Input
                autoFocus
                placeholder="Type a goal (e.g. 'Compare these three products', 'Find why payment #P-1042 failed')..."
                value={intentQuery}
                onChange={(e) => setIntentQuery(e.target.value)}
                className="border-0 shadow-none focus-visible:ring-0 text-base px-0"
              />
              <Button type="submit" size="sm" disabled={!intentQuery.trim()}>
                <Sparkles className="h-4 w-4" />
                {confirmMode ? "Preview" : "Run"}
              </Button>
            </form>

            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={confirmMode}
                  onChange={(e) => setConfirmMode(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <Eye className="h-3.5 w-3.5 text-slate-500" />
                Preview plan, then Run (confirm mode)
              </label>

              <div className="flex items-center gap-2 text-slate-500">
                <span>Role:</span>
                <Badge variant="outline" className="uppercase text-[10px]">
                  {role}
                </Badge>
                {faultInjection.enabled && (
                  <Badge variant="destructive" className="text-[10px]">
                    Fault Sim: Step {faultInjection.targetStepIndex}
                  </Badge>
                )}
              </div>
            </div>

            <div className="p-4 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Quick Demo Goals
              </div>
              <div className="flex flex-wrap gap-2">
                {DEMO_GOAL_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      if ("enableFaultSim" in chip && chip.enableFaultSim) {
                        setFaultInjection({
                          enabled: true,
                          targetStepIndex: 2,
                          faultType: "transient_once",
                        });
                      }
                      setIntentQuery(chip.text);
                      runGoalPipeline(chip.text);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Workflow Panel Side Drawer */}
      {workflowDrawerOpen && (
        <aside className="fixed inset-y-0 right-0 w-full max-w-lg bg-white border-l border-slate-200 shadow-2xl z-40 flex flex-col">
          <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-slate-50/80">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="h-4 w-4 text-indigo-600 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  Intent Workflow Engine
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {activeGoalText || "Submit a goal with Ctrl+K"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {lastWorkflowUndoSnapshot && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleUndoLastWorkflow}
                  className="h-8 text-xs"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo last workflow
                </Button>
              )}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Close Workflow Panel"
                onClick={() => setWorkflowDrawerOpen(false)}
                className="h-8 w-8"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Inline quick goal bar inside drawer */}
          <div className="px-5 py-3 border-b border-slate-200 space-y-2 bg-white shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runGoalPipeline(intentQuery);
              }}
              className="flex gap-2"
            >
              <Input
                placeholder="Type a goal..."
                value={intentQuery}
                onChange={(e) => setIntentQuery(e.target.value)}
                className="h-8 text-xs"
              />
              <Button type="submit" size="sm" className="h-8 text-xs shrink-0">
                {confirmMode ? "Preview" : "Run"}
              </Button>
            </form>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmMode}
                  onChange={(e) => setConfirmMode(e.target.checked)}
                />
                Preview plan, then Run
              </label>
              <span>Active Role: {role.toUpperCase()}</span>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {(phase === "interpreting" || phase === "planning") && (
              <div className="flex items-center gap-2 text-sm text-slate-600 py-4">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                <span>
                  {phase === "interpreting"
                    ? "Interpreting natural language goal..."
                    : "Building shortest valid workflow plan..."}
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {errorMsg}
              </div>
            )}

            {/* 1. Interpreted Intent */}
            {interpretResult && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Interpreted Intent
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="info" className="font-mono text-[10px]">
                      {interpretResult.intent.goal}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {Math.round(interpretResult.intent.confidence * 100)}% ·{" "}
                      {interpretResult.parserUsed}
                    </Badge>
                  </div>
                </div>
                <pre className="text-[11px] font-mono text-slate-700 bg-white rounded border border-slate-200 p-2 overflow-x-auto">
                  {JSON.stringify(interpretResult.intent.entities, null, 2)}
                </pre>
              </div>
            )}

            {/* 2. Inline Clarification Prompt */}
            {interpretResult?.needsClarification && interpretResult.clarification && (
              <ClarificationQuickReplies
                clarification={interpretResult.clarification}
                onSelect={handleClarificationSelect}
                disabled={phase === "executing"}
              />
            )}
            {execution?.status === "paused_clarification" && execution.clarification && (
              <ClarificationQuickReplies
                clarification={execution.clarification}
                onSelect={handleClarificationSelect}
              />
            )}

            {/* 3. Planned Steps + Permission Badges + Live Execution */}
            {plan && (
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Workflow Steps ({plan.steps.length})
                  </span>
                  <Badge
                    variant={
                      execution
                        ? execution.status === "completed"
                          ? "success"
                          : execution.status === "partial_success"
                            ? "warning"
                            : "destructive"
                        : plan.overallStatus === "ready"
                          ? "success"
                          : "warning"
                    }
                    className="uppercase text-[10px]"
                  >
                    {execution ? execution.status.replace(/_/g, " ") : plan.overallStatus}
                  </Badge>
                </div>

                {plan.skippedSteps.length > 0 && (
                  <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-800">
                    <strong>Shortest path:</strong> skipped{" "}
                    {plan.skippedSteps.map((s) => `${s.actionId} (${s.reason})`).join("; ")}
                  </div>
                )}

                <div className="space-y-2.5">
                  {plan.steps.map((step, index) => {
                    const doneStep = execution?.stepResults.find(
                      (s) => s.stepId === step.stepId
                    );
                    const isBlocked =
                      doneStep?.status === "blocked_permission" ||
                      (!execution && step.status === "blocked_permission");
                    const auth = doneStep?.authorization ?? step.authorization;
                    const whyOpen = whyBlockedOpenId === step.stepId;
                    const approvalSent = requestedApprovals.includes(step.stepId);

                    return (
                      <div
                        key={step.stepId}
                        className={`rounded-lg border p-3 text-xs space-y-2 ${
                          doneStep?.status === "succeeded"
                            ? "border-emerald-200 bg-emerald-50/40"
                            : isBlocked
                              ? "border-amber-300 bg-amber-50/50"
                              : doneStep?.status === "failed" ||
                                  doneStep?.status === "rolled_back" ||
                                  doneStep?.status === "unverified"
                                ? "border-rose-200 bg-rose-50/40"
                                : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            {renderStepIcon(step.stepId, step.status)}
                            <div className="min-w-0">
                              <div className="font-mono font-semibold text-slate-900">
                                {index + 1}. {step.actionId}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {step.description}
                              </div>
                            </div>
                          </div>
                          <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                            {step.requiredPermission}
                          </Badge>
                        </div>

                        <div className="font-mono text-[10px] text-slate-500 bg-slate-50 rounded px-2 py-1 overflow-x-auto">
                          {JSON.stringify(step.input)}
                        </div>

                        {/* Why was this blocked? + Inline Approval */}
                        {isBlocked && auth && !auth.allowed && (
                          <div className="space-y-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setWhyBlockedOpenId(whyOpen ? null : step.stepId)
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:underline cursor-pointer"
                            >
                              <HelpCircle className="h-3.5 w-3.5" />
                              Why was this blocked?
                            </button>

                            {(whyOpen || execution) && (
                              <div className="rounded-md border border-amber-200 bg-white p-2.5 space-y-2">
                                <div className="flex items-start gap-1.5 text-rose-700">
                                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                  <span>{auth.reason}</span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  Policy: <code>{auth.ruleViolated}</code> · Required:{" "}
                                  <code>{auth.requiredPermission}</code> · Current Role:{" "}
                                  <code>{role}</code>
                                </div>

                                {execution && auth.alternative && (
                                  <div className="flex flex-wrap gap-2 pt-1">
                                    {auth.alternative.suggestedPatch && doneStep && (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className="h-7 text-[11px]"
                                        onClick={() =>
                                          handleApplyAlternative(
                                            doneStep,
                                            auth.alternative!.suggestedPatch!
                                          )
                                        }
                                      >
                                        Export PII-Redacted
                                      </Button>
                                    )}
                                    {doneStep && (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant={approvalSent ? "secondary" : "default"}
                                        disabled={approvalSent}
                                        className="h-7 text-[11px]"
                                        onClick={() => handleRequestAdminApproval(doneStep)}
                                      >
                                        {approvalSent
                                          ? "Approval Logged"
                                          : auth.alternative.ctaLabel}
                                      </Button>
                                    )}
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-[11px]"
                                      onClick={handleSwitchAdminAndRerun}
                                    >
                                      Approve as Admin & Re-run
                                    </Button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {doneStep?.error && !isBlocked && (
                          <div className="text-[11px] text-rose-700 font-medium">
                            {doneStep.error}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Confirm mode: Preview plan, then Run */}
                {phase === "awaiting_confirm" && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPhase("idle")}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => executePlanStream(plan, interpretResult, activeGoalText)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Run Workflow
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* 4. Result Summary Card (Scenario Outputs) */}
            {execution && (() => {
              const diagStep = execution.stepResults.find(
                (s) => s.actionId === "payments.getFailureReason" && s.status === "succeeded"
              );
              const exportStep = execution.stepResults.find(
                (s) => s.actionId === "reports.export" && s.status === "succeeded"
              );
              const buildStep = execution.stepResults.find(
                (s) => s.actionId === "reports.build" && s.status === "succeeded"
              );

              if (diagStep?.output) {
                const d = diagStep.output as {
                  paymentCode: string;
                  status: string;
                  amount: number;
                  currency: string;
                  gateway: string;
                  failureCode: string | null;
                  failureReason: string | null;
                  diagnosis?: { recommendedActions?: string[] };
                };
                return (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-rose-900">
                        Diagnosis Summary: #{d.paymentCode}
                      </span>
                      <Badge variant="destructive" className="font-mono text-[10px]">
                        {d.failureCode ?? d.status}
                      </Badge>
                    </div>
                    <div className="text-slate-700">
                      ${d.amount} {d.currency} · Gateway: <strong>{d.gateway}</strong>
                    </div>
                    {d.failureReason && (
                      <div className="rounded-md bg-white border border-rose-200 p-2 text-slate-800">
                        {d.failureReason}
                      </div>
                    )}
                    {d.diagnosis?.recommendedActions && d.diagnosis.recommendedActions.length > 0 && (
                      <ul className="list-disc pl-4 text-[11px] text-slate-700 space-y-0.5">
                        {d.diagnosis.recommendedActions.map((act, idx) => (
                          <li key={idx}>{act}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              }

              if (exportStep?.output || buildStep?.output) {
                const exp = exportStep?.output as
                  | { filename: string; content: string; report: { title: string } }
                  | undefined;
                const bld = buildStep?.output as { title: string; id: string } | undefined;
                return (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-950">
                        {exp?.report.title ?? bld?.title ?? "Report Ready"}
                      </span>
                      <Badge variant="success" className="text-[10px]">
                        {exp ? "Export Ready" : "Built"}
                      </Badge>
                    </div>
                    {exp && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px] bg-white"
                        onClick={() => {
                          const blob = new Blob([exp.content], { type: "text/csv;charset=utf-8" });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = exp.filename;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                        }}
                      >
                        Download {exp.filename}
                      </Button>
                    )}
                  </div>
                );
              }

              return null;
            })()}

            {/* 5. Verification Results & Live Event Stream */}
            {(execution || liveEvents.length > 0) && (
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Verification & State Diff
                  </span>
                  <Link
                    href="/audit"
                    className="text-[11px] font-medium text-indigo-600 hover:underline inline-flex items-center gap-1"
                  >
                    View Audit Trail <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>

                {execution && (
                  <div className="space-y-2 text-xs">
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-slate-700">
                      {execution.summaryMessage}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded border border-slate-200 p-2">
                        <div className="text-slate-400">Visible Route</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {execution.finalUiState.currentRoute}
                        </div>
                      </div>
                      <div className="rounded border border-slate-200 p-2">
                        <div className="text-slate-400">Selected / Active</div>
                        <div className="font-mono font-semibold text-slate-900 truncate">
                          {execution.finalUiState.selectedProductIds.length > 0
                            ? `${execution.finalUiState.selectedProductIds.length} products`
                            : execution.finalUiState.inspectedPaymentCode
                              ? `#${execution.finalUiState.inspectedPaymentCode}`
                              : execution.finalUiState.activeReportId
                                ? `Report ${execution.finalUiState.activeReportId.slice(0, 8)}`
                                : "Updated"}
                        </div>
                      </div>
                    </div>
                    {execution.rolledBackCount > 0 && (
                      <div className="flex items-center gap-1.5 text-amber-800 text-[11px]">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Postcondition failed: reversible changes were rolled back automatically.
                      </div>
                    )}
                  </div>
                )}

                {liveEvents.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded-lg bg-slate-950 text-slate-200 p-2.5 font-mono text-[10px] space-y-1">
                    {liveEvents.map((ev, i) => (
                      <div key={i} className="flex gap-2">
                        <span className="text-indigo-300 shrink-0">[{ev.type}]</span>
                        <span className="truncate">{ev.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
