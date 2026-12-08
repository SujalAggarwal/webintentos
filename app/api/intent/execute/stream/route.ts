import { NextRequest } from "next/server";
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
    return new Response(JSON.stringify({ error: "Valid WorkflowPlan is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const actor = getActorFromRequest(req, "intent_engine");
  hydrateServerStore(actor.role, body.appState);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        await executeWorkflow(body.plan!, actor, {
          rawInput: body.rawInput,
          intent: body.intent,
          faultInjection: body.faultInjection,
          backoffBaseMs: 250,
          onEvent: (event) => {
            const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
            controller.enqueue(encoder.encode(payload));
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Workflow stream error";
        const errPayload = `event: FAILED\ndata: ${JSON.stringify({ type: "FAILED", message: msg })}\n\n`;
        controller.enqueue(encoder.encode(errPayload));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
