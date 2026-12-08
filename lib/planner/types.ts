import { Check, Permission } from "@/lib/actions/types";
import { IntentGoal } from "@/lib/intent/schema";
import { AuthorizationDecision } from "@/lib/security/authorize";

export type StepPlanStatus = "ready" | "blocked_permission" | "needs_input";

export interface RawPlanStep {
  stepId: string;
  actionId: string;
  input: Record<string, unknown>;
  dependsOn: string[];
}

export interface PlannedStep extends RawPlanStep {
  description: string;
  requiredPermission: Permission;
  reversible: boolean;
  status: StepPlanStatus;
  statusReason?: string;
  checks: Check[];
  authorization?: AuthorizationDecision;
}

export interface SkippedStepInfo {
  actionId: string;
  reason: string;
}

export interface WorkflowPlan {
  planId: string;
  goal: IntentGoal;
  steps: PlannedStep[];
  skippedSteps: SkippedStepInfo[];
  overallStatus: StepPlanStatus | "empty";
  plannerSource: "template" | "llm_param_refined";
  rejectedHallucinations: string[];
}
