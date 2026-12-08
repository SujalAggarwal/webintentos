import { NextRequest, NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/api-helpers";
import { hashState, recordAuditLog } from "@/lib/services/audit";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    goal?: string;
    executionId?: string;
    restoredSnapshot?: unknown;
  };
  const actor = getActorFromRequest(req, "intent_engine");

  const entry = await recordAuditLog({
    actorId: actor.userId,
    actorRole: actor.role,
    source: actor.source,
    action: "workflow.undo",
    resourceType: "WorkflowPlan",
    resourceId: body.executionId ?? null,
    status: "rolled_back",
    workflowRunId: body.executionId ?? null,
    stateAfterHash: hashState(body.restoredSnapshot),
    details: {
      goal: body.goal ?? "unknown",
      reason: "User triggered Undo last workflow",
    },
  });

  return NextResponse.json({ ok: true, audit: entry });
}
