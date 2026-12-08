import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST as undoPost } from "../app/api/intent/undo/route";
import { executeWorkflow } from "../lib/executor/executor";
import { interpretIntent } from "../lib/intent/interpreter";
import { planWorkflow } from "../lib/planner/planner";
import { prisma } from "../lib/prisma";
import { verifyAuditIntegrity } from "../lib/services/audit";
import { useAppStore } from "../lib/store/app-store";
import { DEMO_USERS, Role } from "../lib/types";

function actorFor(role: Role) {
  return {
    userId: DEMO_USERS[role].id,
    role,
    source: "intent_engine" as const,
  };
}

describe("Phase 8: Full Intent-Native UI State Sync, Highlights & Undo Pipeline", () => {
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

  it("runs all 3 core goals end-to-end, computes agentChangedKeys highlights, and supports Undo", async () => {
    // 1. Goal: "Compare these three products" with 3 selected items
    const allProducts = await prisma.product.findMany({ take: 3, orderBy: { sku: "asc" } });
    const ids = allProducts.map((p) => p.id);
    useAppStore.getState().setCurrentRoute("/products");
    useAppStore.getState().setSelectedProductIds(ids);

    const beforeCompare = useAppStore.getState().getSnapshot();
    const interp1 = await interpretIntent(
      "Compare these three products",
      {
        currentRoute: beforeCompare.currentRoute,
        selectedProductIds: beforeCompare.selectedProductIds,
        role: "analyst",
      },
      { mode: "rule_only" }
    );
    assert.equal(interp1.intent.goal, "compare_products");
    const plan1 = await planWorkflow(interp1.intent, beforeCompare);
    const exec1 = await executeWorkflow(plan1, actorFor("analyst"), {
      rawInput: "Compare these three products",
      intent: interp1.intent,
    });
    assert.equal(exec1.status, "completed");

    useAppStore.getState().applyAgentStateUpdate(beforeCompare, exec1.finalUiState);
    assert.equal(useAppStore.getState().currentRoute, "/compare");
    assert.ok(useAppStore.getState().agentChangedKeys.includes("navigation"));
    assert.ok(useAppStore.getState().lastWorkflowUndoSnapshot);

    // Undo restores /products
    const undoReq = new NextRequest("http://localhost:3000/api/intent/undo", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-actor-role": "analyst" },
      body: JSON.stringify({
        goal: exec1.goal,
        executionId: exec1.executionId,
        restoredSnapshot: beforeCompare,
      }),
    });
    const undoRes = await undoPost(undoReq);
    assert.equal(undoRes.status, 200);
    useAppStore.getState().restoreSnapshot(beforeCompare);
    assert.equal(useAppStore.getState().currentRoute, "/products");

    // 2. Goal: "Find why payment #P-1042 failed"
    const beforePay = useAppStore.getState().getSnapshot();
    const interp2 = await interpretIntent(
      "Find why payment #P-1042 failed",
      { currentRoute: beforePay.currentRoute, role: "analyst" },
      { mode: "rule_only" }
    );
    const plan2 = await planWorkflow(interp2.intent, beforePay);
    const exec2 = await executeWorkflow(plan2, actorFor("analyst"), {
      rawInput: "Find why payment #P-1042 failed",
      intent: interp2.intent,
    });
    assert.equal(exec2.status, "completed");
    useAppStore.getState().applyAgentStateUpdate(beforePay, exec2.finalUiState);
    assert.equal(useAppStore.getState().currentRoute, "/payments/P-1042");
    assert.equal(useAppStore.getState().inspectedPaymentCode, "P-1042");
    assert.ok(useAppStore.getState().agentChangedKeys.includes("inspectedPaymentCode"));

    // 3. Goal: "Prepare a report using last month's data"
    const beforeRep = useAppStore.getState().getSnapshot();
    const interp3 = await interpretIntent(
      "Prepare a report using last month's data",
      { currentRoute: beforeRep.currentRoute, role: "analyst" },
      { mode: "rule_only" }
    );
    const plan3 = await planWorkflow(interp3.intent, beforeRep);
    const exec3 = await executeWorkflow(plan3, actorFor("analyst"), {
      rawInput: "Prepare a report using last month's data",
      intent: interp3.intent,
    });
    assert.equal(exec3.status, "completed");
    useAppStore.getState().applyAgentStateUpdate(beforeRep, exec3.finalUiState);
    assert.equal(useAppStore.getState().currentRoute, "/reports");
    assert.ok(useAppStore.getState().activeReportId);
    assert.ok(useAppStore.getState().agentChangedKeys.includes("activeReportId"));
    createdReportIds.push(useAppStore.getState().activeReportId!);

    // Full audit chain remains cryptographically valid across all 3 runs + undo
    const integrity = await verifyAuditIntegrity();
    assert.equal(integrity.valid, true);
  });
});
