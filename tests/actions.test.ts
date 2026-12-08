import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ACTION_REGISTRY,
  getAction,
  listActionsMetadata,
  runAction,
} from "../lib/actions/registry";
import { hasPermission } from "../lib/actions/permissions";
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

describe("Phase 2: Action Registry, Permissions, Preconditions & Postconditions", () => {
  beforeEach(() => {
    useAppStore.getState().resetAllUiState();
  });

  after(async () => {
    // Restore P-1029 if retried during tests so dev DB remains clean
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

  it("registers all 12 core declarative actions", () => {
    const expectedIds = [
      "products.search",
      "products.select",
      "products.compare",
      "ui.navigate",
      "ui.applyFilter",
      "payments.search",
      "payments.getDetails",
      "payments.getFailureReason",
      "payments.retry",
      "orders.query",
      "reports.build",
      "reports.export",
    ];
    const meta = listActionsMetadata();
    assert.equal(meta.length, 12);
    for (const id of expectedIds) {
      const action = getAction(id);
      assert.ok(action, `Missing action ${id}`);
      assert.ok(action.inputSchema);
      assert.equal(typeof action.preconditions, "function");
      assert.equal(typeof action.execute, "function");
      assert.equal(typeof action.postcondition, "function");
    }
  });

  it("enforces role -> permission mapping (viewer, analyst, admin)", () => {
    assert.equal(hasPermission("viewer", "products:read"), true);
    assert.equal(hasPermission("viewer", "payments:read"), true);
    assert.equal(hasPermission("viewer", "reports:write"), false);
    assert.equal(hasPermission("viewer", "payments:retry"), false);

    assert.equal(hasPermission("analyst", "reports:write"), true);
    assert.equal(hasPermission("analyst", "reports:export"), true);
    assert.equal(hasPermission("analyst", "payments:retry"), false);

    assert.equal(hasPermission("admin", "payments:retry"), true);
    assert.equal(hasPermission("admin", "reports:write"), true);
  });

  it("denies viewer from reports.build and analyst from payments.retry", async () => {
    const viewerReport = await runAction(
      "reports.build",
      { type: "revenue_summary", preset: "last_month" },
      { actor: actorFor("viewer") }
    );
    assert.equal(viewerReport.ok, false);
    assert.equal(viewerReport.stage, "permission");

    const analystRetry = await runAction(
      "payments.retry",
      { paymentId: "P-1029", currentStatus: "failed" },
      { actor: actorFor("analyst") }
    );
    assert.equal(analystRetry.ok, false);
    assert.equal(analystRetry.stage, "permission");
  });

  it("rejects failed preconditions across actions before execute runs", async () => {
    // 1. products.compare with < 2 selected products
    const cmpEmpty = await runAction("products.compare", {}, { actor: actorFor("viewer") });
    assert.equal(cmpEmpty.ok, false);
    assert.equal(cmpEmpty.stage, "precondition");
    assert.equal(cmpEmpty.checks[0]?.passed, false);

    // 2. products.select with > 5 products
    const tooMany = await runAction(
      "products.select",
      { productIds: ["PRD-101", "PRD-102", "PRD-103", "PRD-104", "PRD-105", "PRD-106"] },
      { actor: actorFor("viewer") }
    );
    assert.equal(tooMany.ok, false);
    assert.equal(tooMany.stage, "precondition");

    // 3. ui.navigate to unknown route
    const badNav = await runAction(
      "ui.navigate",
      { route: "/non-existent-admin" },
      { actor: actorFor("viewer") }
    );
    assert.equal(badNav.ok, false);
    assert.equal(badNav.stage, "precondition");

    // 4. ui.applyFilter with no filter and reset=false
    const emptyFilter = await runAction(
      "ui.applyFilter",
      { target: "products", reset: false },
      { actor: actorFor("viewer") }
    );
    assert.equal(emptyFilter.ok, false);
    assert.equal(emptyFilter.stage, "precondition");

    // 5. reports.build custom preset without dates
    const badReport = await runAction(
      "reports.build",
      { type: "revenue_summary", preset: "custom" },
      { actor: actorFor("analyst") }
    );
    assert.equal(badReport.ok, false);
    assert.equal(badReport.stage, "precondition");

    // 6. reports.export without activeReportId
    const noActiveReport = await runAction(
      "reports.export",
      { format: "csv" },
      { actor: actorFor("analyst") }
    );
    assert.equal(noActiveReport.ok, false);
    assert.equal(noActiveReport.stage, "precondition");

    // 7. payments.retry on already succeeded payment precondition
    const retrySucceeded = await runAction(
      "payments.retry",
      { paymentId: "P-1001", currentStatus: "succeeded" },
      { actor: actorFor("admin") }
    );
    assert.equal(retrySucceeded.ok, false);
    assert.equal(retrySucceeded.stage, "precondition");
  });

  it("executes products.search, products.select, products.compare & ui.navigate and verifies Zustand postconditions", async () => {
    const searchRes = await runAction<{ total: number }>(
      "products.search",
      { category: "Hardware" },
      { actor: actorFor("viewer") }
    );
    assert.equal(searchRes.ok, true);
    assert.equal(searchRes.postconditionPassed, true);
    assert.equal(useAppStore.getState().productFilters.category, "Hardware");

    const selectRes = await runAction<{ selectedProductIds: string[]; matchedSkus: string[] }>(
      "products.select",
      { productIds: ["PRD-101", "PRD-102", "PRD-103"], mode: "replace" },
      { actor: actorFor("viewer") }
    );
    assert.equal(selectRes.ok, true);
    assert.equal(selectRes.postconditionPassed, true);
    assert.equal(useAppStore.getState().selectedProductIds.length, 3);

    // Compare uses selectedProductIds from Zustand when productIds omitted
    const compareRes = await runAction<{ products: unknown[] }>(
      "products.compare",
      {},
      { actor: actorFor("viewer") }
    );
    assert.equal(compareRes.ok, true);
    assert.equal(compareRes.postconditionPassed, true);
    assert.equal(compareRes.result?.data?.products.length, 3);

    const navRes = await runAction(
      "ui.navigate",
      { route: "/compare" },
      { actor: actorFor("viewer") }
    );
    assert.equal(navRes.ok, true);
    assert.equal(navRes.postconditionPassed, true);
    assert.equal(useAppStore.getState().currentRoute, "/compare");
    assert.equal(useAppStore.getState().pendingNavigation, "/compare");
  });

  it("executes ui.applyFilter, payments.search, payments.getDetails, payments.getFailureReason, and admin-only payments.retry", async () => {
    const filterRes = await runAction(
      "ui.applyFilter",
      { target: "payments", filters: { status: "failed" } },
      { actor: actorFor("viewer") }
    );
    assert.equal(filterRes.ok, true);
    assert.equal(filterRes.postconditionPassed, true);
    assert.equal(useAppStore.getState().paymentFilters.status, "failed");

    const searchPayRes = await runAction<{ payments: Array<{ paymentCode: string }> }>(
      "payments.search",
      { status: "failed" },
      { actor: actorFor("viewer") }
    );
    assert.equal(searchPayRes.ok, true);
    assert.ok(searchPayRes.result?.data?.payments.some((p) => p.paymentCode === "P-1042"));

    const detailsRes = await runAction<{ paymentCode: string }>(
      "payments.getDetails",
      { paymentId: "#P-1042" },
      { actor: actorFor("viewer") }
    );
    assert.equal(detailsRes.ok, true);
    assert.equal(detailsRes.result?.data?.paymentCode, "P-1042");
    assert.equal(useAppStore.getState().inspectedPaymentCode, "P-1042");

    const reasonRes = await runAction<{ failureCode: string; failureReason: string }>(
      "payments.getFailureReason",
      { paymentId: "P-1042" },
      { actor: actorFor("viewer") }
    );
    assert.equal(reasonRes.ok, true);
    assert.equal(reasonRes.postconditionPassed, true);
    assert.equal(reasonRes.result?.data?.failureCode, "INSUFFICIENT_FUNDS");
    assert.ok(reasonRes.result?.data?.failureReason?.includes("4821"));

    // Admin retries P-1029 (GATEWAY_TIMEOUT)
    const retryRes = await runAction<{ status: string }>(
      "payments.retry",
      { paymentId: "P-1029", currentStatus: "failed" },
      { actor: actorFor("admin") }
    );
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.postconditionPassed, true);
    assert.equal(retryRes.result?.data?.status, "succeeded");
  });

  it("executes orders.query, reports.build, and reports.export sequentially using shared UI state", async () => {
    const ordersRes = await runAction<{ totalCount: number; totalRevenue: number }>(
      "orders.query",
      { preset: "last_90_days", limit: 50 },
      { actor: actorFor("analyst") }
    );
    assert.equal(ordersRes.ok, true);
    assert.equal(ordersRes.postconditionPassed, true);
    assert.ok((ordersRes.result?.data?.totalCount ?? 0) > 0);

    const buildRes = await runAction<{ id: string }>(
      "reports.build",
      { type: "revenue_summary", preset: "last_month" },
      { actor: actorFor("analyst") }
    );
    assert.equal(buildRes.ok, true);
    assert.equal(buildRes.postconditionPassed, true);
    const createdId = buildRes.result?.data?.id;
    assert.ok(createdId);
    assert.equal(useAppStore.getState().activeReportId, createdId);

    // Export picks up activeReportId from Zustand state
    const exportRes = await runAction<{ filename: string; content: string }>(
      "reports.export",
      { format: "csv" },
      { actor: actorFor("analyst") }
    );
    assert.equal(exportRes.ok, true);
    assert.equal(exportRes.postconditionPassed, true);
    assert.ok(exportRes.result?.data?.content.includes("Revenue Summary"));

    // Clean up test report row so seed stays clean
    await prisma.report.delete({ where: { id: createdId } });
  });

  it("supports direct action invocation (preconditions -> execute -> postcondition) and detects postcondition failure", async () => {
    const action = ACTION_REGISTRY["ui.navigate"];
    const stateBefore = useAppStore.getState().getSnapshot();
    const checks = action.preconditions(stateBefore, { route: "/audit" });
    assert.equal(checks.every((c) => c.passed), true);

    const result = await action.execute(
      { actor: actorFor("viewer"), ui: useAppStore.getState() },
      { route: "/audit" }
    );
    const stateAfter = useAppStore.getState().getSnapshot();
    assert.equal(action.postcondition(stateBefore, stateAfter, { route: "/audit" }, result), true);

    // Verify postcondition detects mismatch when stateAfter doesn't match expected route
    assert.equal(
      action.postcondition(stateBefore, stateBefore, { route: "/audit" }, result),
      false
    );
  });
});
