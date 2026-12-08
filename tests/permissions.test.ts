import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { getAction, runAction } from "../lib/actions/registry";
import { executePlan, requestAdminApproval } from "../lib/executor/executor";
import { interpretIntent } from "../lib/intent/interpreter";
import { planWorkflow } from "../lib/planner/planner";
import { prisma } from "../lib/prisma";
import { authorize } from "../lib/security/authorize";
import { useAppStore } from "../lib/store/app-store";
import { DEMO_USERS, Role } from "../lib/types";

function actorFor(role: Role) {
  return {
    userId: DEMO_USERS[role].id,
    role,
    source: "intent_engine" as const,
  };
}

describe("Phase 5: Central Permission Validation, Resource Rules & Partial Execution", () => {
  const createdReportIds: string[] = [];

  beforeEach(() => {
    useAppStore.getState().resetAllUiState();
  });

  after(async () => {
    if (createdReportIds.length > 0) {
      await prisma.report.deleteMany({
        where: { id: { in: createdReportIds } },
      });
    }
    await prisma.$disconnect();
  });

  it("enforces role and resource-level PII rules in central authorize()", () => {
    const exportAction = getAction("reports.export")!;
    const buildAction = getAction("reports.build")!;
    const retryAction = getAction("payments.retry")!;

    // Viewer denied reports.build & payments.retry
    const viewerBuild = authorize(DEMO_USERS.viewer, buildAction, { type: "revenue_summary" });
    assert.equal(viewerBuild.allowed, false);
    assert.equal(viewerBuild.ruleViolated, "ROLE_PERMISSION");
    assert.equal(viewerBuild.requiresAdminApproval, true);
    assert.equal(viewerBuild.alternative?.ctaLabel, "Request admin approval");

    const viewerRetry = authorize(DEMO_USERS.viewer, retryAction, { paymentId: "P-1042" });
    assert.equal(viewerRetry.allowed, false);

    // Analyst allowed non-PII revenue_summary export, but DENIED PII payment_failures export
    const analystRevExport = authorize(DEMO_USERS.analyst, exportAction, {
      format: "csv",
      reportType: "revenue_summary",
      containsPii: false,
    });
    assert.equal(analystRevExport.allowed, true);

    const analystPiiExport = authorize(DEMO_USERS.analyst, exportAction, {
      format: "csv",
      reportType: "payment_failures",
      containsPii: true,
    });
    assert.equal(analystPiiExport.allowed, false);
    assert.equal(analystPiiExport.ruleViolated, "RESOURCE_PII_POLICY");
    assert.equal(analystPiiExport.requiresAdminApproval, true);
    assert.deepEqual(analystPiiExport.alternative?.suggestedPatch, { redactPii: true });

    // Analyst allowed when PII redaction is enabled
    const analystRedacted = authorize(DEMO_USERS.analyst, exportAction, {
      format: "csv",
      reportType: "payment_failures",
      containsPii: true,
      redactPii: true,
    });
    assert.equal(analystRedacted.allowed, true);

    // Admin allowed full PII export and payment retry
    const adminPiiExport = authorize(DEMO_USERS.admin, exportAction, {
      format: "csv",
      reportType: "payment_failures",
      containsPii: true,
    });
    assert.equal(adminPiiExport.allowed, true);
    assert.equal(authorize(DEMO_USERS.admin, retryAction, { paymentId: "P-1042" }).allowed, true);
  });

  it("yields different outcomes for the same intent run as viewer (partial_success) vs admin (completed)", async () => {
    const interpreted = await interpretIntent(
      "Prepare a report using last month's data",
      { currentRoute: "/" },
      { mode: "rule_only" }
    );
    assert.equal(interpreted.intent.goal, "build_report");

    // 1. Run as viewer -> partial_success (ui.navigate runs, reports.build blocked)
    useAppStore.getState().setRole("viewer");
    const viewerPlan = await planWorkflow(interpreted.intent, useAppStore.getState().getSnapshot());
    const viewerExec = await executePlan(viewerPlan, actorFor("viewer"));

    assert.equal(viewerExec.status, "partial_success");
    assert.equal(viewerExec.completedCount, 1);
    assert.equal(viewerExec.blockedCount, 2);
    assert.equal(viewerExec.stepResults[0].actionId, "ui.navigate");
    assert.equal(viewerExec.stepResults[0].status, "succeeded");
    assert.equal(viewerExec.finalUiState.currentRoute, "/reports");
    assert.equal(viewerExec.stepResults[1].actionId, "reports.build");
    assert.equal(viewerExec.stepResults[1].status, "blocked_permission");
    assert.equal(viewerExec.stepResults[2].actionId, "reports.export");
    assert.equal(viewerExec.stepResults[2].status, "blocked_permission");
    assert.equal(viewerExec.hasPendingAdminApproval, true);
    assert.equal(
      viewerExec.blockedSteps[0].authorization?.alternative?.ctaLabel,
      "Request admin approval"
    );

    // 2. Run the SAME intent as admin -> completed (all steps execute)
    useAppStore.getState().resetAllUiState();
    useAppStore.getState().setRole("admin");
    const adminPlan = await planWorkflow(interpreted.intent, useAppStore.getState().getSnapshot());
    const adminExec = await executePlan(adminPlan, actorFor("admin"));

    assert.equal(adminExec.status, "completed");
    assert.equal(adminExec.completedCount, 3);
    assert.equal(adminExec.blockedCount, 0);
    assert.ok(adminExec.finalUiState.activeReportId);
    createdReportIds.push(adminExec.finalUiState.activeReportId!);
  });

  it("partially executes analyst PII report workflow: builds report, blocks PII export, allows redacted export, and records admin approval request", async () => {
    const interpreted = await interpretIntent(
      "Build a payment failures report for the last 90 days and export as CSV",
      { currentRoute: "/" },
      { mode: "rule_only" }
    );

    // Run as analyst: ui.navigate + reports.build succeed, reports.export blocked by RESOURCE_PII_POLICY
    useAppStore.getState().setRole("analyst");
    const plan = await planWorkflow(interpreted.intent, useAppStore.getState().getSnapshot());
    const exec = await executePlan(plan, actorFor("analyst"));

    assert.equal(exec.status, "partial_success");
    assert.equal(exec.completedCount, 2);
    assert.equal(exec.blockedCount, 1);
    assert.equal(exec.stepResults[0].status, "succeeded"); // ui.navigate
    assert.equal(exec.stepResults[1].status, "succeeded"); // reports.build
    assert.equal(exec.stepResults[2].status, "blocked_permission"); // reports.export
    assert.equal(exec.stepResults[2].authorization?.ruleViolated, "RESOURCE_PII_POLICY");

    const reportId = exec.finalUiState.activeReportId!;
    assert.ok(reportId);
    createdReportIds.push(reportId);

    // Apply suggested PII-redaction patch as analyst -> succeeds cleanly
    const redactedExport = await runAction<{ content: string; piiRedacted?: boolean }>(
      "reports.export",
      { reportId, format: "csv", redactPii: true },
      { actor: actorFor("analyst") }
    );
    assert.equal(redactedExport.ok, true);
    assert.equal(redactedExport.result?.data?.piiRedacted, true);
    assert.ok(redactedExport.result?.data?.content.includes("[REDACTED]"));

    // Request admin approval -> writes AuditLog entry
    const approvalAudit = await requestAdminApproval(exec.blockedSteps[0], actorFor("analyst"));
    assert.equal(approvalAudit.action, "approval.requested");

    // Run as admin -> full unredacted workflow completes all 3 steps
    useAppStore.getState().resetAllUiState();
    useAppStore.getState().setRole("admin");
    const adminPlan = await planWorkflow(interpreted.intent, useAppStore.getState().getSnapshot());
    const adminExec = await executePlan(adminPlan, actorFor("admin"));
    assert.equal(adminExec.status, "completed");
    assert.equal(adminExec.completedCount, 3);
    assert.equal(adminExec.blockedCount, 0);
    if (adminExec.finalUiState.activeReportId) {
      createdReportIds.push(adminExec.finalUiState.activeReportId);
    }
  });

  it("re-enforces authorize() at execution time even if a plan step is forged as 'ready'", async () => {
    const forgedPlan = await planWorkflow(
      {
        goal: "diagnose_payment",
        entities: { paymentId: "P-1042", retryRequested: true },
        confidence: 0.95,
        missingInfo: [],
      },
      { ...useAppStore.getState().getSnapshot(), currentRoute: "/payments/P-1042", role: "admin" }
    );

    // Every step in forgedPlan claims status='ready', now execute as 'analyst'
    assert.ok(forgedPlan.steps.every((s) => s.status === "ready"));
    const exec = await executePlan(forgedPlan, actorFor("analyst"));

    assert.equal(exec.status, "partial_success");
    assert.equal(exec.stepResults[0].actionId, "payments.getDetails");
    assert.equal(exec.stepResults[0].status, "succeeded");
    assert.equal(exec.stepResults[1].actionId, "payments.getFailureReason");
    assert.equal(exec.stepResults[1].status, "succeeded");
    assert.equal(exec.stepResults[2].actionId, "payments.retry");
    assert.equal(exec.stepResults[2].status, "blocked_permission");
  });
});
