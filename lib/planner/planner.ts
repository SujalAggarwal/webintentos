import { z } from "zod";
import { listActionsMetadata } from "@/lib/actions/registry";
import { Intent, IntentGoal } from "@/lib/intent/schema";
import { buildTemplatePlan } from "@/lib/planner/templates";
import { RawPlanStep, SkippedStepInfo, WorkflowPlan } from "@/lib/planner/types";
import { validateAndDryRunPlan } from "@/lib/planner/validator";
import { appStore, UiStateSnapshot } from "@/lib/store/store-core";

const RawPlanStepsArraySchema = z.array(
  z.object({
    stepId: z.string().min(1),
    actionId: z.string().min(1),
    input: z.record(z.string(), z.unknown()).default({}),
    dependsOn: z.array(z.string()).default([]),
  })
);

export interface PlanOptions {
  useLlm?: boolean;
  geminiApiKey?: string;
  fetchFn?: typeof fetch;
}

async function refineParametersWithGemini(
  intent: Intent,
  templateSteps: RawPlanStep[],
  appState: UiStateSnapshot,
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<RawPlanStep[] | null> {
  if (templateSteps.length === 0) return null;

  const allowedActions = listActionsMetadata().map((a) => ({
    id: a.id,
    description: a.description,
  }));

  const prompt = [
    "You are the parameter-filling planner for WebIntentOS.",
    "Given the structured Intent, current UI state, and draft template steps,",
    "return the refined JSON array of steps { stepId, actionId, input, dependsOn }.",
    "STRICT RULE: Every actionId MUST be chosen exclusively from the allowedActions list below. Do NOT invent or rename action IDs.",
    "",
    `allowedActions: ${JSON.stringify(allowedActions)}`,
    `intent: ${JSON.stringify(intent)}`,
    `currentState: ${JSON.stringify({
      currentRoute: appState.currentRoute,
      selectedProductIds: appState.selectedProductIds,
      paymentFilters: appState.paymentFilters,
      role: appState.role,
    })}`,
    `draftSteps: ${JSON.stringify(templateSteps)}`,
  ].join("\n");

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) return null;
  const payload = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) return null;

  const parsedJson = JSON.parse(rawText) as unknown;
  const validated = RawPlanStepsArraySchema.safeParse(parsedJson);
  return validated.success ? validated.data : null;
}

export function validateExternalPlanSteps(
  rawSteps: RawPlanStep[],
  goal: IntentGoal,
  appState: UiStateSnapshot,
  skippedSteps: SkippedStepInfo[] = []
): WorkflowPlan {
  const dryRun = validateAndDryRunPlan(rawSteps, appState);
  return {
    planId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    goal,
    steps: dryRun.steps,
    skippedSteps,
    overallStatus: dryRun.overallStatus,
    plannerSource: "llm_param_refined",
    rejectedHallucinations: dryRun.rejectedHallucinations,
  };
}

export async function planWorkflow(
  intent: Intent,
  appState?: UiStateSnapshot,
  options: PlanOptions = {}
): Promise<WorkflowPlan> {
  const state = appState ?? appStore.getState().getSnapshot();
  const { rawSteps, skippedSteps } = buildTemplatePlan(intent, state);

  const geminiKey = options.geminiApiKey ?? process.env.GEMINI_API_KEY;
  let rejectedHallucinations: string[] = [];

  if (options.useLlm && geminiKey && rawSteps.length > 0) {
    try {
      const llmSteps = await refineParametersWithGemini(
        intent,
        rawSteps,
        state,
        geminiKey,
        options.fetchFn
      );
      if (llmSteps) {
        const llmValidation = validateAndDryRunPlan(llmSteps, state);
        if (llmValidation.valid) {
          return {
            planId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            goal: intent.goal,
            steps: llmValidation.steps,
            skippedSteps,
            overallStatus: llmValidation.overallStatus,
            plannerSource: "llm_param_refined",
            rejectedHallucinations: [],
          };
        }
        // Reject hallucinated actions from LLM and fall back to verified template plan
        rejectedHallucinations = llmValidation.rejectedHallucinations;
      }
    } catch {
      // Network/LLM failure falls back cleanly to verified deterministic template plan
    }
  }

  const templateValidation = validateAndDryRunPlan(rawSteps, state);
  return {
    planId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    goal: intent.goal,
    steps: templateValidation.steps,
    skippedSteps,
    overallStatus: templateValidation.overallStatus,
    plannerSource: "template",
    rejectedHallucinations,
  };
}
