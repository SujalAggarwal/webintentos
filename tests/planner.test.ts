import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Intent } from "../lib/intent/schema";
import { planWorkflow, validateExternalPlanSteps } from "../lib/planner/planner";
import {
  defaultPaymentFilters,
  defaultProductFilters,
  defaultReportDraft,
  UiStateSnapshot,
} from "../lib/store/app-store";

function makeState(overrides: Partial<UiStateSnapshot> = {}): UiStateSnapshot {
  return {
    role: "analyst",
    currentRoute: "/",
    productFilters: { ...defaultProductFilters },
    selectedProductIds: [],
    paymentFilters: { ...defaultPaymentFilters },
    inspectedPaymentCode: null,
    activeReportId: null,
    reportDraft: { ...defaultReportDraft },
    ...overrides,
  };
}

describe("Phase 4: Workflow Planner (Templates, Shortest Path, Dry-Run & Hallucination Rejection)", () => {
  it("produces shorter compare_products plans when products are already selected or user is already on /compare", async () => {
    const intent: Intent = {
      goal: "compare_products",
      entities: { productIds: ["PRD-101", "PRD-102", "PRD-103"] },
      confidence: 0.95,
      missingInfo: [],
    };

    // Cold state: needs select -> compare -> navigate (3 steps)
    const coldPlan = await planWorkflow(intent, makeState({ currentRoute: "/" }));
    assert.equal(coldPlan.overallStatus, "ready");
    assert.deepEqual(
      coldPlan.steps.map((s) => s.actionId),
      ["products.select", "products.compare", "ui.navigate"]
    );

    // Already selected: skips products.select (2 steps)
    const preselectedPlan = await planWorkflow(
      intent,
      makeState({
        currentRoute: "/products",
        selectedProductIds: ["PRD-101", "PRD-102", "PRD-103"],
      })
    );
    assert.deepEqual(
      preselectedPlan.steps.map((s) => s.actionId),
      ["products.compare", "ui.navigate"]
    );
    assert.ok(preselectedPlan.skippedSteps.some((s) => s.actionId === "products.select"));

    // Already on /compare AND selected: 1 step only!
    const onComparePlan = await planWorkflow(
      intent,
      makeState({
        currentRoute: "/compare",
        selectedProductIds: ["PRD-101", "PRD-102", "PRD-103"],
      })
    );
    assert.deepEqual(
      onComparePlan.steps.map((s) => s.actionId),
      ["products.compare"]
    );
    assert.equal(onComparePlan.skippedSteps.length, 2);
  });

  it("produces shorter diagnose_payment plans when already on /payments or /payments/[id]", async () => {
    const intent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042" },
      confidence: 0.95,
      missingInfo: [],
    };

    // From /: navigate(/payments) -> search -> getDetails -> getFailureReason -> navigate(/payments/P-1042)
    const coldPlan = await planWorkflow(intent, makeState({ currentRoute: "/" }));
    assert.equal(coldPlan.steps.length, 5);
    assert.equal(coldPlan.overallStatus, "ready");

    // Already on /payments: skips navigation to /payments -> 4 steps
    const onPaymentsPlan = await planWorkflow(intent, makeState({ currentRoute: "/payments" }));
    assert.equal(onPaymentsPlan.steps.length, 4);
    assert.ok(onPaymentsPlan.skippedSteps.some((s) => s.actionId === "ui.navigate"));

    // Already on /payments/P-1042: skips both navigations & search -> 2 steps
    const onDetailPlan = await planWorkflow(
      intent,
      makeState({ currentRoute: "/payments/P-1042", inspectedPaymentCode: "P-1042" })
    );
    assert.deepEqual(
      onDetailPlan.steps.map((s) => s.actionId),
      ["payments.getDetails", "payments.getFailureReason"]
    );
  });

  it("produces shorter build_report plans when already on /reports and projects activeReportId for export", async () => {
    const intent: Intent = {
      goal: "build_report",
      entities: { reportType: "revenue_summary", dateRange: "last_month", exportFormat: "csv" },
      confidence: 0.92,
      missingInfo: [],
    };

    const fromHome = await planWorkflow(intent, makeState({ currentRoute: "/", role: "analyst" }));
    assert.deepEqual(
      fromHome.steps.map((s) => s.actionId),
      ["ui.navigate", "reports.build", "reports.export"]
    );
    assert.equal(fromHome.overallStatus, "ready");
    assert.ok(fromHome.steps.every((s) => s.status === "ready"));

    const fromReports = await planWorkflow(
      intent,
      makeState({ currentRoute: "/reports", role: "analyst" })
    );
    assert.deepEqual(
      fromReports.steps.map((s) => s.actionId),
      ["reports.build", "reports.export"]
    );
    assert.equal(fromReports.overallStatus, "ready");
  });

  it("dry-runs permissions and marks blocked_permission vs needs_input accurately", async () => {
    // 1. Viewer cannot build or export reports
    const reportIntent: Intent = {
      goal: "build_report",
      entities: { reportType: "revenue_summary", dateRange: "last_month", exportFormat: "csv" },
      confidence: 0.9,
      missingInfo: [],
    };
    const viewerPlan = await planWorkflow(reportIntent, makeState({ role: "viewer" }));
    assert.equal(viewerPlan.overallStatus, "blocked_permission");
    assert.equal(viewerPlan.steps[0].status, "ready"); // ui.navigate
    assert.equal(viewerPlan.steps[1].status, "blocked_permission"); // reports.build
    assert.equal(viewerPlan.steps[2].status, "blocked_permission"); // reports.export

    // 2. Analyst blocked from payments.retry (admin only), Admin allowed
    const retryIntent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042", retryRequested: true },
      confidence: 0.95,
      missingInfo: [],
    };
    const analystRetry = await planWorkflow(
      retryIntent,
      makeState({ currentRoute: "/payments/P-1042", role: "analyst" })
    );
    assert.equal(analystRetry.overallStatus, "blocked_permission");
    assert.equal(analystRetry.steps[0].status, "ready"); // payments.getDetails
    assert.equal(analystRetry.steps[1].status, "ready"); // payments.getFailureReason
    assert.equal(analystRetry.steps[2].status, "blocked_permission"); // payments.retry

    const adminRetry = await planWorkflow(
      retryIntent,
      makeState({ currentRoute: "/payments/P-1042", role: "admin" })
    );
    assert.equal(adminRetry.overallStatus, "ready");
    assert.ok(adminRetry.steps.every((s) => s.status === "ready"));

    // 3. Missing productIds -> needs_input
    const incompleteCompare: Intent = {
      goal: "compare_products",
      entities: {},
      confidence: 0.54,
      missingInfo: ["productIds"],
    };
    const needsInputPlan = await planWorkflow(incompleteCompare, makeState());
    assert.equal(needsInputPlan.overallStatus, "needs_input");
    assert.equal(needsInputPlan.steps[0].status, "needs_input");
    assert.equal(needsInputPlan.steps[1].status, "needs_input");
  });

  it("rejects hallucinated action IDs from external or LLM plans and falls back cleanly", async () => {
    const external = validateExternalPlanSteps(
      [
        { stepId: "s1", actionId: "payments.getFailureReason", input: { paymentId: "P-1042" }, dependsOn: [] },
        { stepId: "s2", actionId: "payments.hackBypass", input: {}, dependsOn: ["s1"] },
      ],
      "diagnose_payment",
      makeState()
    );
    assert.deepEqual(external.rejectedHallucinations, ["payments.hackBypass"]);
    assert.equal(external.steps.length, 1);

    // Mock LLM returning a hallucinated action ID -> rejected & falls back to verified template
    const hallucinatingFetch = (async () => {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify([
                      { stepId: "step_1", actionId: "payments.magicAutoFix", input: { paymentId: "P-1042" }, dependsOn: [] },
                    ]),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const intent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042" },
      confidence: 0.95,
      missingInfo: [],
    };
    const safePlan = await planWorkflow(
      intent,
      makeState({ currentRoute: "/payments/P-1042" }),
      { useLlm: true, geminiApiKey: "test-key", fetchFn: hallucinatingFetch }
    );
    assert.deepEqual(safePlan.rejectedHallucinations, ["payments.magicAutoFix"]);
    assert.equal(safePlan.plannerSource, "template");
    assert.deepEqual(
      safePlan.steps.map((s) => s.actionId),
      ["payments.getDetails", "payments.getFailureReason"]
    );
  });
});
