import { NextRequest, NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/api-helpers";
import { requestAdminApproval } from "@/lib/executor/executor";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    stepId?: string;
    actionId?: string;
    input?: Record<string, unknown>;
    reason?: string;
  };

  if (!body.stepId || !body.actionId) {
    return NextResponse.json({ error: "stepId and actionId are required" }, { status: 400 });
  }

  const actor = getActorFromRequest(req, "intent_engine");
  const audit = await requestAdminApproval(
    {
      stepId: body.stepId,
      actionId: body.actionId,
      input: body.input ?? {},
      reason: body.reason,
    },
    actor
  );

  return NextResponse.json({ ok: true, audit }, { status: 201 });
}
