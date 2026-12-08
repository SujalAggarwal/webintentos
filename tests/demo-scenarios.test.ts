import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { executeWorkflow, requestAdminApproval, WorkflowStreamEvent } from "../lib/executor/executor";
import { interpretIntent } from "../lib/intent/interpreter";
import { planWorkflow } from "../lib/planner/planner";
import { prisma } from "../lib/prisma";
import { listAuditLogs, verifyAuditIntegrity } from "../lib/services/audit";
import { useAppStore } from "../lib/store/app-store";
import { DEMO_USERS, Role } from "../lib/types";

function actorFor(role: Role) {
  return {
    userId: DEMO_USERS[role].id,
    role,
    source: "intent_engine" as const,
  };
}

describe("Phase 9: 6 Rehearsed End-to-End Demo Scenarios", () => {
  const createdReportIds: string[] = [];

  beforeEach(() => {
    useAppStore.getState().resetAllUiState();
  });

  after(async () => {
    if (createdReportIds.length > 0) {
      await prisma.report.deleteMany({ where: { id: { in: createdReportIds } } });
    }
    await prisma.payment.updateMany({
      where: { paymentCode: "P-1029" },
      data: {
        status: "failed",
        failureCode: "GATEWAY_TIMEOUT",
        failureReason:
          "Upstream acquirer processor timed out after 30,000ms during authorization handshake. Safe to retry idempotently.",
      },
    });
    await prisma.$disconnect();
  });

  it("Scenario 1: Select 3 products, then 'Compare these three' -> context-aware intent, selection skipped, compare view opens", async () => {
    const prods = await prisma.product.findMany({ take: 3, orderBy: { sku: "asc" } });
    useAppStore.getState().setCurrentRoute("/products");
    useAppStore.getState().setSelectedProductIds(
      prods.map((p) => p.id),
      prods.map((p) => p.sku)
    );

    const snapshot = useAppStore.getState().getSnapshot();
    const interp = await interpretIntent(
      "Compare these three",
      {
        currentRoute: snapshot.currentRoute,
        selectedProductIds: snapshot.selectedProductIds,
        role: snapshot.role,
      },
      { mode: "rule_only" }
    );
    assert.equal(interp.intent.goal, "compare_products");
    assert.equal(interp.needsClarification, false);
    assert.equal(interp.intent.entities.productIds?.length, 3);

    const plan = await planWorkflow(interp.intent, snapshot);
    assert.ok(plan.skippedSteps.some((s) => s.actionId === "products.select"));
    assert.deepEqual(
      plan.steps.map((s) => s.actionId),
      ["products.compare", "ui.navigate"]
    );

    const exec = await executeWorkflow(plan, actorFor("analyst"), {
      rawInput: "Compare these three",
      intent: interp.intent,
    });
    assert.equal(exec.status, "completed");
    assert.equal(exec.finalUiState.currentRoute, "/compare");
  });

  it("Scenario 2: 'Find why payment P-1042 failed' -> search -> details -> failure reason -> summary card", async () => {
    const snapshot = useAppStore.getState().getSnapshot();
    const interp = await interpretIntent(
      "Find why payment P-1042 failed",
      { currentRoute: snapshot.currentRoute, role: snapshot.role },
      { mode: "rule_only" }
    );
    assert.equal(interp.intent.goal, "diagnose_payment");
    assert.equal(interp.intent.entities.paymentId, "P-1042");

    const plan = await planWorkflow(interp.intent, snapshot);
    assert.deepEqual(
      plan.steps.map((s) => s.actionId),
      [
        "ui.navigate",
        "payments.search",
        "payments.getDetails",
        "payments.getFailureReason",
        "ui.navigate",
      ]
    );

    const exec = await executeWorkflow(plan, actorFor("analyst"), {
      rawInput: "Find why payment P-1042 failed",
      intent: interp.intent,
    });
    assert.equal(exec.status, "completed");
    assert.equal(exec.finalUiState.currentRoute, "/payments/P-1042");
    assert.equal(exec.finalUiState.inspectedPaymentCode, "P-1042");

    const diagStep = exec.stepResults.find((s) => s.actionId === "payments.getFailureReason");
    const diagOutput = diagStep?.output as { failureCode: string; failureReason: string };
    assert.equal(diagOutput.failureCode, "INSUFFICIENT_FUNDS");
    assert.ok(diagOutput.failureReason.includes("4821"));
  });

  it("Scenario 3: 'Prepare a report using last month's data' -> date resolution, report build, export", async () => {
    const snapshot = useAppStore.getState().getSnapshot();
    const interp = await interpretIntent(
      "Prepare a report using last month's data",
      { currentRoute: snapshot.currentRoute, role: "analyst" },
      { mode: "rule_only" }
    );
    assert.equal(interp.intent.goal, "build_report");
    assert.equal(interp.intent.entities.dateRange, "last_month");

    const plan = await planWorkflow(interp.intent, snapshot);
    assert.deepEqual(
      plan.steps.map((s) => s.actionId),
      ["ui.navigate", "reports.build", "reports.export"]
    );

    const exec = await executeWorkflow(plan, actorFor("analyst"), {
      rawInput: "Prepare a report using last month's data",
      intent: interp.intent,
    });
    assert.equal(exec.status, "completed");
    assert.equal(exec.completedCount, 3);
    assert.equal(exec.finalUiState.currentRoute, "/reports");
    assert.ok(exec.finalUiState.activeReportId);
    createdReportIds.push(exec.finalUiState.activeReportId!);

    const exportStep = exec.stepResults.find((s) => s.actionId === "reports.export");
    const exportOutput = exportStep?.output as { filename: string; content: string };
    assert.ok(exportOutput.filename.endsWith(".csv"));
    assert.ok(exportOutput.content.includes("Revenue Summary"));
  });

  it("Scenario 4: Scenario 3 as viewer -> permission block, partial execution, escalation", async () => {
    useAppStore.getState().setRole("viewer");
    const snapshot = useAppStore.getState().getSnapshot();
    const interp = await interpretIntent(
      "Prepare a report using last month's data",
      { currentRoute: snapshot.currentRoute, role: "viewer" },
      { mode: "rule_only" }
    );
    const plan = await planWorkflow(interp.intent, snapshot);
    assert.equal(plan.overallStatus, "blocked_permission");

    const exec = await executeWorkflow(plan, actorFor("viewer"), {
      rawInput: "Prepare a report using last month's data",
      intent: interp.intent,
    });
    assert.equal(exec.status, "partial_success");
    assert.equal(exec.completedCount, 1); // ui.navigate succeeded
    assert.equal(exec.blockedCount, 2); // reports.build + reports.export blocked
    assert.equal(exec.hasPendingAdminApproval, true);
    assert.equal(
      exec.blockedSteps[0].authorization?.alternative?.ctaLabel,
      "Request admin approval"
    );

    const escalation = await requestAdminApproval(exec.blockedSteps[0], actorFor("viewer"));
    assert.equal(escalation.action, "approval.requested");
  });

  it("Scenario 5: 'Retry the failed payments' -> ambiguity -> clarification -> admin-only permission check", async () => {
    // 1. Ambiguous input triggers clarification preserving retryRequested
    useAppStore.getState().setRole("analyst");
    const interp = await interpretIntent(
      "Retry the failed payments",
      { currentRoute: "/payments", role: "analyst" },
      { mode: "rule_only" }
    );
    assert.equal(interp.needsClarification, true);
    const p1029Option = interp.clarification?.options.find(
      (o) => o.patchEntities?.paymentId === "P-1029"
    );
    assert.ok(p1029Option);
    assert.equal(p1029Option.patchEntities?.retryRequested, true);

    // 2. Follow-up after selecting quick-reply as analyst -> diagnosis runs, payments.retry blocked (admin-only!)
    const resolved = await interpretIntent(
      p1029Option.patchedPrompt,
      { currentRoute: "/payments", role: "analyst" },
      { mode: "rule_only" }
    );
    assert.equal(resolved.needsClarification, false);
    assert.equal(resolved.intent.entities.paymentId, "P-1029");
    assert.equal(resolved.intent.entities.retryRequested, true);

    const analystPlan = await planWorkflow(resolved.intent, useAppStore.getState().getSnapshot());
    const analystExec = await executeWorkflow(analystPlan, actorFor("analyst"), {
      rawInput: p1029Option.patchedPrompt,
      intent: resolved.intent,
    });
    assert.equal(analystExec.status, "partial_success");
    assert.equal(
      analystExec.blockedSteps.some((b) => b.actionId === "payments.retry"),
      true
    );

    // 3. Re-run as admin -> payments.retry succeeds cleanly!
    useAppStore.getState().resetAllUiState();
    useAppStore.getState().setRole("admin");
    const adminPlan = await planWorkflow(resolved.intent, useAppStore.getState().getSnapshot());
    const adminExec = await executeWorkflow(adminPlan, actorFor("admin"), {
      rawInput: p1029Option.patchedPrompt,
      intent: resolved.intent,
    });
    assert.equal(adminExec.status, "completed");
    const retryStep = adminExec.stepResults.find((s) => s.actionId === "payments.retry");
    assert.equal(retryStep?.status, "succeeded");
  });

  it("Scenario 6: Scenario 2 with fault injection on -> retry, recovery, audit trail evidence", async () => {
    const snapshot = useAppStore.getState().getSnapshot();
    const interp = await interpretIntent(
      "Find why payment P-1042 failed",
      { currentRoute: snapshot.currentRoute, role: snapshot.role },
      { mode: "rule_only" }
    );
    const plan = await planWorkflow(interp.intent, snapshot);
    const events: WorkflowStreamEvent[] = [];

    const exec = await executeWorkflow(plan, actorFor("analyst"), {
      rawInput: "Find why payment P-1042 failed",
      intent: interp.intent,
      backoffBaseMs: 10,
      faultInjection: { enabled: true, targetStepIndex: 2, faultType: "transient_once" },
      onEvent: (ev) => events.push(ev),
    });

    assert.equal(exec.status, "completed");
    assert.equal(events.filter((e) => e.type === "RETRYING").length, 1);
    assert.equal(exec.stepResults[1].actionId, "payments.search");
    assert.equal(exec.stepResults[1].attempts, 2);

    const runLogs = await listAuditLogs({ workflowRunId: exec.executionId });
    assert.ok(runLogs.length >= 5);
    const integrity = await verifyAuditIntegrity();
    assert.equal(integrity.valid, true);
  });
});
