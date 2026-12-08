import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST as streamPost } from "../app/api/intent/execute/stream/route";
import { runAction } from "../lib/actions/registry";
import { executeWorkflow, WorkflowStreamEvent } from "../lib/executor/executor";
import { Intent } from "../lib/intent/schema";
import { planWorkflow } from "../lib/planner/planner";
import { prisma } from "../lib/prisma";
import { useAppStore } from "../lib/store/app-store";
import { DEMO_USERS, Role } from "../lib/types";

function actorFor(role: Role) {
  return {
    userId: DEMO_USERS[role].id,
    role,
    source: "intent_engine" as const,
  };
}

describe("Phase 6: Executor, State Verification, SSE & Failure Taxonomy", () => {
  const createdReportIds: string[] = [];

  beforeEach(() => {
    useAppStore.getState().resetAllUiState();
  });

  after(async () => {
    if (createdReportIds.length > 0) {
      await prisma.report.deleteMany({ where: { id: { in: createdReportIds } } });
    }
    await prisma.$disconnect();
  });

  it("emits STARTED -> VERIFIED -> DONE events and verifies stateBefore/stateAfter", async () => {
    const intent: Intent = {
      goal: "compare_products",
      entities: { productIds: ["PRD-101", "PRD-102", "PRD-103"] },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());
    const events: WorkflowStreamEvent[] = [];

    const report = await executeWorkflow(plan, actorFor("analyst"), {
      intent,
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(report.status, "completed");
    assert.equal(report.completedCount, 3);
    assert.equal(events[0].type, "WORKFLOW_STARTED");
    assert.equal(events.filter((e) => e.type === "STARTED").length, 3);
    assert.equal(events.filter((e) => e.type === "VERIFIED").length, 3);
    assert.equal(events[events.length - 1].type, "DONE");
    assert.equal(report.finalUiState.currentRoute, "/compare");
    assert.equal(report.finalUiState.selectedProductIds.length, 3);
  });

  it("retries transient timeout with backoff (max 2) and recovers cleanly on transient_once", async () => {
    const intent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042" },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());
    const events: WorkflowStreamEvent[] = [];

    // Inject transient_once on step 2 (ui.applyFilter) -> fails attempt 1, retries, succeeds!
    const recovered = await executeWorkflow(plan, actorFor("analyst"), {
      intent,
      backoffBaseMs: 10,
      faultInjection: { enabled: true, targetStepIndex: 2, faultType: "transient_once" },
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(recovered.status, "completed");
    assert.equal(recovered.stepResults[1].attempts, 2);
    assert.equal(events.filter((e) => e.type === "RETRYING").length, 1);

    // Also test real thrown transient error from actionInvoker recovering on attempt 2
    useAppStore.getState().resetAllUiState();
    let calls = 0;
    const planShort = await planWorkflow(intent, {
      ...useAppStore.getState().getSnapshot(),
      currentRoute: "/payments/P-1042",
    });
    const invokerRecovered = await executeWorkflow(planShort, actorFor("analyst"), {
      backoffBaseMs: 5,
      actionInvoker: async (id, input, opts) => {
        calls++;
        if (calls === 1) throw new Error("ETIMEDOUT upstream network timeout");
        return runAction(id, input, opts);
      },
    });
    assert.equal(invokerRecovered.status, "completed");
    assert.equal(calls, 3);
  });

  it("halts transient_always after max 2 retries (3 total attempts) and emits FAILED", async () => {
    const intent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042" },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());
    const events: WorkflowStreamEvent[] = [];

    const failed = await executeWorkflow(plan, actorFor("analyst"), {
      intent,
      backoffBaseMs: 5,
      maxTransientRetries: 2,
      faultInjection: { enabled: true, targetStepIndex: 2, faultType: "transient_always" },
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(failed.status, "failed");
    assert.equal(failed.stepResults[1].failureType, "transient");
    assert.equal(failed.stepResults[1].attempts, 3);
    assert.equal(events.filter((e) => e.type === "RETRYING").length, 2);
    assert.equal(events.filter((e) => e.type === "FAILED").length, 1);
  });

  it("pauses and returns ClarificationRequest on invalid_param failure", async () => {
    const intent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042" },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());
    const events: WorkflowStreamEvent[] = [];

    const paused = await executeWorkflow(plan, actorFor("analyst"), {
      intent,
      faultInjection: { enabled: true, targetStepIndex: 2, faultType: "invalid_param" },
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(paused.status, "paused_clarification");
    assert.ok(paused.clarification?.needed);
    assert.ok((paused.clarification?.options.length ?? 0) > 0);
    assert.equal(events.filter((e) => e.type === "PAUSED_CLARIFICATION").length, 1);
  });

  it("re-plans from current state when precondition_failed occurs and recovers", async () => {
    const intent: Intent = {
      goal: "compare_products",
      entities: { productIds: ["PRD-101", "PRD-102", "PRD-103"] },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());
    const events: WorkflowStreamEvent[] = [];

    // Step 1 (products.select) succeeds & mutates selectedProductIds; Step 2 triggers precondition_failed -> re-plans from current state!
    const replanned = await executeWorkflow(plan, actorFor("analyst"), {
      intent,
      faultInjection: { enabled: true, targetStepIndex: 2, faultType: "precondition_failed" },
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(replanned.status, "completed");
    assert.equal(replanned.replannedCount, 1);
    assert.ok(events.some((e) => e.type === "REPLANNED"));
    // Because products.select already succeeded on step 1, the re-planned workflow skips products.select!
    assert.ok(replanned.replannedPlan?.skippedSteps.some((s) => s.actionId === "products.select"));
    assert.equal(replanned.finalUiState.currentRoute, "/compare");
  });

  it("marks permission_denied steps, offers escalation, and completes permitted steps", async () => {
    const intent: Intent = {
      goal: "compare_products",
      entities: { productIds: ["PRD-101", "PRD-102", "PRD-103"] },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());
    const events: WorkflowStreamEvent[] = [];

    const partial = await executeWorkflow(plan, actorFor("analyst"), {
      intent,
      faultInjection: { enabled: true, targetStepIndex: 3, faultType: "permission_denied" },
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(partial.status, "partial_success");
    assert.equal(partial.completedCount, 2);
    assert.equal(partial.blockedCount, 1);
    assert.equal(partial.blockedSteps[0].authorization?.alternative?.ctaLabel, "Request admin approval");
    assert.equal(events.filter((e) => e.type === "BLOCKED_PERMISSION").length, 1);
  });

  it("marks UNVERIFIED and rolls back reversible actions on postcondition_failed", async () => {
    // 1. Reversible step (step 1: products.select) -> marks UNVERIFIED & rolls back selectedProductIds!
    const compareIntent: Intent = {
      goal: "compare_products",
      entities: { productIds: ["PRD-101", "PRD-102", "PRD-103"] },
      confidence: 0.95,
      missingInfo: [],
    };
    const comparePlan = await planWorkflow(compareIntent, useAppStore.getState().getSnapshot());
    const events: WorkflowStreamEvent[] = [];

    const rolledBack = await executeWorkflow(comparePlan, actorFor("analyst"), {
      intent: compareIntent,
      faultInjection: { enabled: true, targetStepIndex: 1, faultType: "postcondition_failed" },
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(rolledBack.status, "unverified");
    assert.equal(rolledBack.unverifiedCount, 1);
    assert.equal(rolledBack.rolledBackCount, 1);
    assert.equal(rolledBack.stepResults[0].status, "rolled_back");
    assert.equal(rolledBack.stepResults[0].rolledBack, true);
    // Zustand selection was rolled back to empty!
    assert.deepEqual(useAppStore.getState().selectedProductIds, []);
    assert.ok(events.some((e) => e.type === "UNVERIFIED"));
    assert.ok(events.some((e) => e.type === "ROLLED_BACK"));

    // 2. Non-reversible step (reports.build on /reports) -> marks UNVERIFIED without rollback
    useAppStore.getState().resetAllUiState();
    useAppStore.getState().setCurrentRoute("/reports");
    const reportIntent: Intent = {
      goal: "build_report",
      entities: { reportType: "revenue_summary", dateRange: "last_month" },
      confidence: 0.9,
      missingInfo: [],
    };
    const reportPlan = await planWorkflow(reportIntent, useAppStore.getState().getSnapshot());
    const unverifiedNonRev = await executeWorkflow(reportPlan, actorFor("analyst"), {
      intent: reportIntent,
      faultInjection: { enabled: true, targetStepIndex: 1, faultType: "postcondition_failed" },
    });
    assert.equal(unverifiedNonRev.status, "unverified");
    assert.equal(unverifiedNonRev.rolledBackCount, 0);
    assert.equal(unverifiedNonRev.stepResults[0].status, "unverified");
    assert.equal(unverifiedNonRev.stepResults[0].rolledBack, false);
    if (unverifiedNonRev.finalUiState.activeReportId) {
      createdReportIds.push(unverifiedNonRev.finalUiState.activeReportId);
    }
  });

  it("streams SSE workflow events from /api/intent/execute/stream", async () => {
    const intent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042" },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());

    const req = new NextRequest("http://localhost:3000/api/intent/execute/stream", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-actor-role": "analyst",
        "x-actor-source": "intent_engine",
      },
      body: JSON.stringify({ plan, intent, appState: { currentRoute: "/" } }),
    });

    const res = await streamPost(req);
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("Content-Type")?.includes("text/event-stream"));

    const bodyText = await res.text();
    assert.ok(bodyText.includes("event: WORKFLOW_STARTED"));
    assert.ok(bodyText.includes("event: STARTED"));
    assert.ok(bodyText.includes("event: VERIFIED"));
    assert.ok(bodyText.includes("event: DONE"));
  });
});
