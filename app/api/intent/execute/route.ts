import { NextRequest, NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/api-helpers";
import { executeWorkflow } from "@/lib/executor/executor";
import { hydrateServerStore } from "@/lib/executor/hydrate";
import { Intent } from "@/lib/intent/schema";
import { WorkflowPlan } from "@/lib/planner/types";
import { FaultInjectionConfig, UiStateSnapshot } from "@/lib/store/store-core";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    rawInput?: string;
    plan?: WorkflowPlan;
    appState?: Partial<UiStateSnapshot>;
    intent?: Intent;
    faultInjection?: FaultInjectionConfig;
  };

  if (!body.plan || !Array.isArray(body.plan.steps)) {
    return NextResponse.json({ error: "Valid WorkflowPlan is required" }, { status: 400 });
  }

  const actor = getActorFromRequest(req, "intent_engine");
  hydrateServerStore(actor.role, body.appState);

  const report = await executeWorkflow(body.plan, actor, {
    rawInput: body.rawInput,
    intent: body.intent,
    faultInjection: body.faultInjection,
  });
  return NextResponse.json(report);
}
