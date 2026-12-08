import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { executeWorkflow } from "../lib/executor/executor";
import { Intent } from "../lib/intent/schema";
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

describe("Phase 7: Append-Only Audit Trail, Run Timelines & Hash-Chain Integrity", () => {
  beforeEach(() => {
    useAppStore.getState().resetAllUiState();
  });

  after(async () => {
    await prisma.$disconnect();
  });

  it("logs full step and workflow metadata, state hashes, and contiguous hash chain for a run", async () => {
    const rawInput = "Find why payment #P-1042 failed";
    const intent: Intent = {
      goal: "diagnose_payment",
      entities: { paymentId: "P-1042" },
      confidence: 0.95,
      missingInfo: [],
    };
    const plan = await planWorkflow(intent, useAppStore.getState().getSnapshot());
    const report = await executeWorkflow(plan, actorFor("analyst"), { rawInput, intent });

    assert.equal(report.status, "completed");

    // Filter by workflowRunId, userId, status
    const runLogs = await listAuditLogs({
      workflowRunId: report.executionId,
      userId: DEMO_USERS.analyst.id,
    });

    assert.ok(runLogs.length >= 2);
    const chronological = [...runLogs].sort((a, b) => a.sequence - b.sequence);

    for (let i = 0; i < chronological.length; i++) {
      const entry = chronological[i];
      assert.equal(entry.workflowRunId, report.executionId);
      assert.equal(entry.rawInput, rawInput);
      assert.ok(entry.intentJSON?.includes("diagnose_payment"));
      assert.ok(entry.planJSON?.includes("payments.getFailureReason"));
      assert.ok(entry.stateBeforeHash && entry.stateBeforeHash.length === 64);
      assert.ok(entry.stateAfterHash && entry.stateAfterHash.length === 64);
      assert.ok(entry.entryHash.length === 64);
      if (i > 0) {
        assert.ok(entry.sequence > chronological[i - 1].sequence);
      }
    }

    // Verify full database hash chain is intact across all global & run entries
    const integrity = await verifyAuditIntegrity();
    assert.equal(integrity.valid, true);
    assert.ok(integrity.totalEntries >= runLogs.length);
  });

  it("detects tampering via verifyAuditIntegrity() and isolates broken sequence", async () => {
    const beforeIntegrity = await verifyAuditIntegrity();
    assert.equal(beforeIntegrity.valid, true);

    const latest = await prisma.auditLog.findFirst({
      orderBy: { sequence: "desc" },
    });
    assert.ok(latest);

    const originalStatus = latest.status;
    // Simulate direct SQLite tampering (changing status without updating hash)
    await prisma.auditLog.update({
      where: { id: latest.id },
      data: { status: originalStatus === "success" ? "denied" : "success" },
    });

    const tamperedCheck = await verifyAuditIntegrity();
    assert.equal(tamperedCheck.valid, false);
    assert.equal(tamperedCheck.brokenId, latest.id);
    assert.equal(tamperedCheck.brokenAtSequence, latest.sequence);

    // Restore original value so chain returns to valid state
    await prisma.auditLog.update({
      where: { id: latest.id },
      data: { status: originalStatus },
    });

    const restoredCheck = await verifyAuditIntegrity();
    assert.equal(restoredCheck.valid, true);
  });
});
