import { getAction, runAction } from "@/lib/actions/registry";
import { ActionRunReport } from "@/lib/actions/types";
import { buildClarification } from "@/lib/intent/clarification";
import { ClarificationRequest, Intent, IntentGoal } from "@/lib/intent/schema";
import { planWorkflow } from "@/lib/planner/planner";
import { PlannedStep, WorkflowPlan } from "@/lib/planner/types";
import { AuthorizationDecision, authorize } from "@/lib/security/authorize";
import { hashState, recordAuditLog } from "@/lib/services/audit";
import {
  appStore,
  FaultInjectionConfig,
  UiStateSnapshot,
} from "@/lib/store/store-core";
import { ActorContext, DEMO_USERS, Role } from "@/lib/types";

export type StepExecutionStatus =
  | "succeeded"
  | "verified"
  | "blocked_permission"
  | "needs_input"
  | "unverified"
  | "rolled_back"
  | "failed"
  | "skipped_dependency";

export type FailureTaxonomy =
  | "transient"
  | "invalid_param"
  | "precondition_failed"
  | "permission_denied"
  | "postcondition_failed";

export type WorkflowStreamEventType =
  | "WORKFLOW_STARTED"
  | "STARTED"
  | "RETRYING"
  | "VERIFIED"
  | "UNVERIFIED"
  | "ROLLED_BACK"
  | "BLOCKED_PERMISSION"
  | "PAUSED_CLARIFICATION"
  | "REPLANNED"
  | "FAILED"
  | "DONE";

export interface WorkflowStreamEvent {
  type: WorkflowStreamEventType;
  timestamp: string;
  executionId: string;
  stepId?: string;
  actionId?: string;
  attempt?: number;
  maxRetries?: number;
  backoffMs?: number;
  failureType?: FailureTaxonomy;
  message: string;
  clarification?: ClarificationRequest;
  replannedPlan?: WorkflowPlan;
  authorization?: AuthorizationDecision;
  stateBefore?: UiStateSnapshot;
  stateAfter?: UiStateSnapshot;
  report?: ExecutionReport;
}

export interface ExecutedStepResult {
  stepId: string;
  actionId: string;
  description: string;
  input: Record<string, unknown>;
  dependsOn: string[];
  status: StepExecutionStatus;
  failureType?: FailureTaxonomy;
  attempts: number;
  rolledBack?: boolean;
  output?: unknown;
  error?: string;
  authorization?: AuthorizationDecision;
  durationMs: number;
  stateBefore?: UiStateSnapshot;
  stateAfter?: UiStateSnapshot;
  runReport?: ActionRunReport;
}

export type WorkflowExecutionStatus =
  | "completed"
  | "partial_success"
  | "paused_clarification"
  | "blocked"
  | "unverified"
  | "failed";

export interface ExecutionReport {
  executionId: string;
  planId: string;
  goal: IntentGoal;
  actorRole: Role;
  status: WorkflowExecutionStatus;
  stepResults: ExecutedStepResult[];
  completedCount: number;
  blockedCount: number;
  failedCount: number;
  unverifiedCount: number;
  rolledBackCount: number;
  replannedCount: number;
  clarification: ClarificationRequest | null;
  replannedPlan?: WorkflowPlan;
  blockedSteps: ExecutedStepResult[];
  hasPendingAdminApproval: boolean;
  summaryMessage: string;
  finalUiState: UiStateSnapshot;
  events: WorkflowStreamEvent[];
}

export interface ExecuteWorkflowOptions {
  rawInput?: string;
  intent?: Intent;
  faultInjection?: FaultInjectionConfig;
  backoffBaseMs?: number;
  maxTransientRetries?: number;
  onEvent?: (event: WorkflowStreamEvent) => void;
  actionInvoker?: (
    actionId: string,
    rawInput: unknown,
    opts?: { actor?: ActorContext }
  ) => Promise<ActionRunReport>;
  _replanDepth?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(msg?: string): boolean {
  if (!msg) return false;
  return /(timeout|timed\s*out|network|etimedout|econnreset|eai_again|503|502|504|transient)/i.test(
    msg
  );
}

function inferClarificationForStep(
  goal: IntentGoal,
  step: PlannedStep,
  intent: Intent | undefined,
  state: UiStateSnapshot,
  reason: string
): ClarificationRequest {
  const synthIntent: Intent = intent ?? {
    goal,
    entities: {},
    confidence: 0.5,
    missingInfo: ["parameter"],
  };
  const built = buildClarification(
    {
      ...synthIntent,
      confidence: 0.5,
      missingInfo:
        synthIntent.missingInfo.length > 0 ? synthIntent.missingInfo : [step.actionId],
    },
    {
      currentRoute: state.currentRoute,
      selectedProductIds: state.selectedProductIds,
      inspectedPaymentCode: state.inspectedPaymentCode,
      activeReportId: state.activeReportId,
      role: state.role,
    }
  );
  if (built) {
    return {
      ...built,
      prompt: `${reason} — ${built.prompt}`,
    };
  }
  return {
    needed: true,
    prompt: reason,
    missingFields: ["input"],
    options: [],
  };
}

export async function executeWorkflow(
  plan: WorkflowPlan,
  actor?: ActorContext,
  options: ExecuteWorkflowOptions = {}
): Promise<ExecutionReport> {
  const ui = appStore.getState();
  const effectiveActor: ActorContext = actor ?? {
    userId: DEMO_USERS[ui.role].id,
    role: ui.role,
    source: "intent_engine",
  };
  const user = DEMO_USERS[effectiveActor.role] ?? { role: effectiveActor.role };
  const workflowStart = Date.now();
  const workflowInitialState = ui.getSnapshot();
  const executionId = `exec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const rawInputStr = options.rawInput ?? null;
  const intentJSON = options.intent ? JSON.stringify(options.intent) : null;
  const planJSON = JSON.stringify(plan.steps);
  const maxRetries = options.maxTransientRetries ?? 2;
  const backoffBaseMs = options.backoffBaseMs ?? 40;
  const faultCfg = options.faultInjection ?? ui.faultInjection;
  const invoker = options.actionInvoker ?? runAction;
  const replanDepth = options._replanDepth ?? 0;

  const logStepAudit = async (params: {
    step: PlannedStep;
    status: "success" | "denied" | "failed" | "unverified" | "rolled_back";
    permissionDecision: unknown;
    stateBefore?: UiStateSnapshot;
    stateAfter?: UiStateSnapshot;
    error?: string | null;
    durationMs: number;
    details?: Record<string, unknown>;
  }) => {
    await recordAuditLog({
      actorId: effectiveActor.userId,
      actorRole: effectiveActor.role,
      source: effectiveActor.source,
      action: `workflow.step.${params.status}`,
      resourceType: "WorkflowStep",
      resourceId: params.step.stepId,
      status: params.status,
      details: params.details ?? { actionId: params.step.actionId },
      rawInput: rawInputStr,
      intentJSON,
      planJSON,
      stepId: params.step.stepId,
      actionId: params.step.actionId,
      input: params.step.input,
      permissionDecision: params.permissionDecision,
      stateBeforeHash: hashState(params.stateBefore),
      stateAfterHash: hashState(params.stateAfter),
      error: params.error ?? null,
      durationMs: params.durationMs,
      workflowRunId: executionId,
    });
  };

  const events: WorkflowStreamEvent[] = [];
  const emit = (ev: Omit<WorkflowStreamEvent, "timestamp" | "executionId">) => {
    const full: WorkflowStreamEvent = {
      ...ev,
      executionId,
      timestamp: new Date().toISOString(),
    };
    events.push(full);
    options.onEvent?.(full);
  };

  emit({
    type: "WORKFLOW_STARTED",
    message: `Starting workflow for goal '${plan.goal}' (${plan.steps.length} step(s))`,
  });

  const stepResults: ExecutedStepResult[] = [];
  const outcomeByStepId = new Map<string, StepExecutionStatus>();
  let pausedClarification: ClarificationRequest | null = null;
  let replannedPlan: WorkflowPlan | undefined;
  let replannedCount = 0;

  for (let idx = 0; idx < plan.steps.length; idx++) {
    const step = plan.steps[idx];
    const stepNumber = idx + 1;
    const stepStart = Date.now();
    const action = getAction(step.actionId);

    const faultActive =
      Boolean(faultCfg?.enabled) &&
      faultCfg.faultType !== "none" &&
      faultCfg.targetStepIndex === stepNumber;

    emit({
      type: "STARTED",
      stepId: step.stepId,
      actionId: step.actionId,
      attempt: 1,
      message: `Starting step ${stepNumber}: ${step.actionId}`,
    });

    // Check upstream non-permission blockers first
    const blockedDep = step.dependsOn.find((depId) => {
      const st = outcomeByStepId.get(depId);
      return st !== undefined && st !== "succeeded" && st !== "verified";
    });

    // 1. Permission validation (central authorize() enforced again at runtime!)
    const injectedPermissionFault =
      faultActive && faultCfg.faultType === "permission_denied";
    const authDecision = injectedPermissionFault
      ? {
          allowed: false,
          role: effectiveActor.role,
          userName: user.role,
          actionId: step.actionId,
          requiredPermission: step.requiredPermission,
          reason: `Simulated permission denial on step ${stepNumber} (${step.actionId}).`,
          ruleViolated: "ROLE_PERMISSION" as const,
          requiresAdminApproval: true,
          alternative: {
            strategy: "partial_execution" as const,
            description: "Permitted steps executed; request Admin approval for this step.",
            ctaLabel: "Request admin approval",
          },
        }
      : authorize(user, action, step.input);

    if (!authDecision.allowed) {
      const durationMs = Date.now() - stepStart;
      await logStepAudit({
        step,
        status: "denied",
        permissionDecision: authDecision,
        stateBefore: appStore.getState().getSnapshot(),
        stateAfter: appStore.getState().getSnapshot(),
        error: authDecision.reason,
        durationMs,
        details: {
          planId: plan.planId,
          ruleViolated: authDecision.ruleViolated,
          reason: authDecision.reason,
        },
      });

      emit({
        type: "BLOCKED_PERMISSION",
        stepId: step.stepId,
        actionId: step.actionId,
        failureType: "permission_denied",
        authorization: authDecision,
        message: authDecision.reason ?? `Permission denied for ${step.actionId}`,
      });

      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: "blocked_permission",
        failureType: "permission_denied",
        attempts: 1,
        error: authDecision.reason,
        authorization: authDecision,
        durationMs: Date.now() - stepStart,
      });
      outcomeByStepId.set(step.stepId, "blocked_permission");
      continue;
    }

    if (blockedDep) {
      const depStatus = outcomeByStepId.get(blockedDep)!;
      const isPermBlocked = depStatus === "blocked_permission";
      const skippedStatus: StepExecutionStatus = isPermBlocked
        ? "blocked_permission"
        : "skipped_dependency";

      const depAuth: AuthorizationDecision | undefined = isPermBlocked
        ? {
            allowed: false,
            role: effectiveActor.role,
            userName: user.role,
            actionId: step.actionId,
            requiredPermission: step.requiredPermission,
            reason: `Skipped '${step.actionId}' because upstream step '${blockedDep}' was denied by permissions.`,
            ruleViolated: "ROLE_PERMISSION",
            requiresAdminApproval: true,
            alternative: {
              strategy: "partial_execution",
              description: "Approve upstream step as Admin to resume.",
              ctaLabel: "Request admin approval",
            },
          }
        : undefined;

      if (isPermBlocked) {
        emit({
          type: "BLOCKED_PERMISSION",
          stepId: step.stepId,
          actionId: step.actionId,
          failureType: "permission_denied",
          authorization: depAuth,
          message: depAuth!.reason!,
        });
      }

      const depDurationMs = Date.now() - stepStart;
      const curSnapshot = appStore.getState().getSnapshot();
      await logStepAudit({
        step,
        status: isPermBlocked ? "denied" : "failed",
        permissionDecision: depAuth ?? authDecision,
        stateBefore: curSnapshot,
        stateAfter: curSnapshot,
        error: `Skipped due to upstream step '${blockedDep}' (${depStatus}).`,
        durationMs: depDurationMs,
        details: { skippedBecause: blockedDep, depStatus },
      });

      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: skippedStatus,
        ...(isPermBlocked ? { failureType: "permission_denied" as const } : {}),
        attempts: 0,
        error: `Skipped due to upstream step '${blockedDep}' (${depStatus}).`,
        authorization: depAuth,
        durationMs: depDurationMs,
      });
      outcomeByStepId.set(step.stepId, skippedStatus);
      continue;
    }

    // 2. Invalid/missing parameter fault or dry-run needs_input
    if (
      (faultActive && faultCfg.faultType === "invalid_param") ||
      (step.status === "needs_input" && !faultActive)
    ) {
      const reason =
        faultActive && faultCfg.faultType === "invalid_param"
          ? `Simulated missing/invalid parameter on step ${stepNumber} (${step.actionId})`
          : step.statusReason ?? `Step '${step.actionId}' requires valid parameters`;

      const curSnapshot = appStore.getState().getSnapshot();
      const clar = inferClarificationForStep(
        plan.goal,
        step,
        options.intent,
        curSnapshot,
        reason
      );
      pausedClarification = clar;

      const invalidDurationMs = Date.now() - stepStart;
      await logStepAudit({
        step,
        status: "failed",
        permissionDecision: authDecision,
        stateBefore: curSnapshot,
        stateAfter: curSnapshot,
        error: reason,
        durationMs: invalidDurationMs,
        details: { failureType: "invalid_param" },
      });

      emit({
        type: "PAUSED_CLARIFICATION",
        stepId: step.stepId,
        actionId: step.actionId,
        failureType: "invalid_param",
        clarification: clar,
        message: reason,
      });

      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: "needs_input",
        failureType: "invalid_param",
        attempts: 1,
        error: reason,
        durationMs: invalidDurationMs,
      });
      outcomeByStepId.set(step.stepId, "needs_input");
      break; // Pause workflow to ask for clarification
    }

    // 3. Execute step with transient retry (max 2 retries) & postcondition check
    let attempt = 0;
    let finalRun: ActionRunReport | null = null;
    let stateBefore = appStore.getState().getSnapshot();
    let stateAfter = stateBefore;

    while (attempt <= maxRetries) {
      attempt++;
      stateBefore = appStore.getState().getSnapshot();

      // Check injected faults
      if (faultActive) {
        if (
          faultCfg.faultType === "transient_always" ||
          (faultCfg.faultType === "transient_once" && attempt === 1)
        ) {
          const transientMsg = `Simulated gateway network timeout (ETIMEDOUT) on ${step.actionId} (attempt ${attempt})`;
          if (attempt <= maxRetries) {
            const delay = backoffBaseMs * attempt;
            emit({
              type: "RETRYING",
              stepId: step.stepId,
              actionId: step.actionId,
              attempt,
              maxRetries,
              backoffMs: delay,
              failureType: "transient",
              message: `${transientMsg} — retrying in ${delay}ms (${attempt}/${maxRetries})`,
            });
            await sleep(delay);
            continue;
          }
          finalRun = {
            ok: false,
            actionId: step.actionId,
            stage: "execute",
            checks: [],
            postconditionPassed: false,
            error: transientMsg,
          };
          break;
        }

        if (faultCfg.faultType === "precondition_failed") {
          finalRun = {
            ok: false,
            actionId: step.actionId,
            stage: "precondition",
            checks: [
              {
                name: "simulated_precondition",
                passed: false,
                message: `Simulated precondition failure on step ${stepNumber} (${step.actionId})`,
              },
            ],
            postconditionPassed: false,
            error: `Simulated precondition failure on step ${stepNumber} (${step.actionId})`,
            stateBefore,
          };
          break;
        }
      }

      try {
        finalRun = await invoker(step.actionId, step.input, { actor: effectiveActor });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unexpected execution error";
        finalRun = {
          ok: false,
          actionId: step.actionId,
          stage: "execute",
          checks: [],
          postconditionPassed: false,
          error: msg,
          stateBefore,
        };
      }

      stateAfter = appStore.getState().getSnapshot();

      // Transient runtime error -> retry up to maxRetries
      if (!finalRun.ok && finalRun.stage === "execute" && isTransientError(finalRun.error)) {
        if (attempt <= maxRetries) {
          const delay = backoffBaseMs * attempt;
          emit({
            type: "RETRYING",
            stepId: step.stepId,
            actionId: step.actionId,
            attempt,
            maxRetries,
            backoffMs: delay,
            failureType: "transient",
            message: `${finalRun.error} — retrying in ${delay}ms (${attempt}/${maxRetries})`,
          });
          await sleep(delay);
          continue;
        }
      }

      // Injected postcondition failure: action "succeeded", but state is corrupted/wrong!
      if (faultActive && faultCfg.faultType === "postcondition_failed" && finalRun.ok) {
        // Simulate silent state mismatch right before postcondition verification
        finalRun = {
          ...finalRun,
          ok: false,
          stage: "postcondition",
          postconditionPassed: false,
          error: `Postcondition verification failed for '${step.actionId}' (simulated state mismatch)`,
        };
      }

      break;
    }

    // Evaluate outcome of step
    if (finalRun?.ok && finalRun.postconditionPassed) {
      const durationMs = Date.now() - stepStart;
      await logStepAudit({
        step,
        status: "success",
        permissionDecision: authDecision,
        stateBefore,
        stateAfter,
        durationMs,
        details: { actionId: step.actionId, attempts: attempt },
      });

      emit({
        type: "VERIFIED",
        stepId: step.stepId,
        actionId: step.actionId,
        attempt,
        stateBefore,
        stateAfter,
        message: `Verified ${step.actionId} (attempt ${attempt})`,
      });

      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: "succeeded",
        attempts: attempt,
        output: finalRun.result?.data,
        durationMs,
        stateBefore,
        stateAfter,
        runReport: finalRun,
      });
      outcomeByStepId.set(step.stepId, "succeeded");
      continue;
    }

    // Handle Permission denial surfaced from action execution
    if (finalRun?.stage === "permission") {
      const runtimeAuth =
        finalRun.authorization ??
        authorize(user, action, { ...step.input, containsPii: true });
      const durationMs = Date.now() - stepStart;
      await logStepAudit({
        step,
        status: "denied",
        permissionDecision: runtimeAuth,
        stateBefore,
        stateAfter,
        error: finalRun.error ?? runtimeAuth.reason,
        durationMs,
        details: { actionId: step.actionId, ruleViolated: runtimeAuth.ruleViolated },
      });
      emit({
        type: "BLOCKED_PERMISSION",
        stepId: step.stepId,
        actionId: step.actionId,
        failureType: "permission_denied",
        authorization: runtimeAuth,
        message: finalRun.error ?? runtimeAuth.reason ?? "Permission denied",
      });
      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: "blocked_permission",
        failureType: "permission_denied",
        attempts: attempt,
        error: finalRun.error ?? runtimeAuth.reason,
        authorization: runtimeAuth,
        durationMs: Date.now() - stepStart,
        stateBefore,
        stateAfter,
        runReport: finalRun,
      });
      outcomeByStepId.set(step.stepId, "blocked_permission");
      continue;
    }

    // Handle Invalid parameter surfaced from validation stage
    if (finalRun?.stage === "validation") {
      const reason = finalRun.error ?? `Invalid parameters for ${step.actionId}`;
      const clar = inferClarificationForStep(
        plan.goal,
        step,
        options.intent,
        stateAfter,
        reason
      );
      pausedClarification = clar;
      emit({
        type: "PAUSED_CLARIFICATION",
        stepId: step.stepId,
        actionId: step.actionId,
        failureType: "invalid_param",
        clarification: clar,
        message: reason,
      });
      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: "needs_input",
        failureType: "invalid_param",
        attempts: attempt,
        error: reason,
        durationMs: Date.now() - stepStart,
        stateBefore,
        stateAfter,
        runReport: finalRun,
      });
      outcomeByStepId.set(step.stepId, "needs_input");
      break;
    }

    // Handle Precondition failed -> re-plan from current state!
    if (finalRun?.stage === "precondition") {
      const preErr = finalRun.error ?? `Precondition failed for ${step.actionId}`;
      const preDurationMs = Date.now() - stepStart;
      await logStepAudit({
        step,
        status: "failed",
        permissionDecision: authDecision,
        stateBefore,
        stateAfter,
        error: preErr,
        durationMs: preDurationMs,
        details: { failureType: "precondition_failed", replanned: replanDepth < 1 },
      });

      if (replanDepth < 1 && options.intent) {
        const currentSnapshot = appStore.getState().getSnapshot();
        const nextPlan = await planWorkflow(options.intent, currentSnapshot);
        replannedPlan = nextPlan;
        replannedCount = 1;

        emit({
          type: "REPLANNED",
          stepId: step.stepId,
          actionId: step.actionId,
          failureType: "precondition_failed",
          replannedPlan: nextPlan,
          message: `${preErr} — re-planned ${nextPlan.steps.length} step(s) from current UI state`,
        });

        // Execute the re-planned workflow without fault injection so recovery completes cleanly
        const recovered = await executeWorkflow(nextPlan, effectiveActor, {
          ...options,
          faultInjection: { enabled: false, targetStepIndex: 0, faultType: "none" },
          _replanDepth: replanDepth + 1,
        });

        // Merge recovered steps and events
        stepResults.push(...recovered.stepResults);
        events.push(...recovered.events.filter((e) => e.type !== "WORKFLOW_STARTED"));

        return {
          ...recovered,
          executionId,
          replannedCount: 1,
          replannedPlan: nextPlan,
          events,
        };
      }

      const clar = inferClarificationForStep(
        plan.goal,
        step,
        options.intent,
        stateAfter,
        preErr
      );
      pausedClarification = clar;
      emit({
        type: "PAUSED_CLARIFICATION",
        stepId: step.stepId,
        actionId: step.actionId,
        failureType: "precondition_failed",
        clarification: clar,
        message: preErr,
      });
      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: "needs_input",
        failureType: "precondition_failed",
        attempts: attempt,
        error: preErr,
        durationMs: Date.now() - stepStart,
        stateBefore,
        stateAfter,
        runReport: finalRun,
      });
      outcomeByStepId.set(step.stepId, "needs_input");
      break;
    }

    // Handle Postcondition failed -> mark UNVERIFIED, roll back if reversible!
    if (finalRun?.stage === "postcondition") {
      const postErr =
        finalRun.error ?? `Postcondition verification failed for '${step.actionId}'`;

      emit({
        type: "UNVERIFIED",
        stepId: step.stepId,
        actionId: step.actionId,
        failureType: "postcondition_failed",
        stateBefore,
        stateAfter,
        message: `UNVERIFIED: ${postErr}`,
      });

      let rolledBack = false;
      if (action?.reversible) {
        appStore.getState().restoreSnapshot(stateBefore);
        rolledBack = true;
        emit({
          type: "ROLLED_BACK",
          stepId: step.stepId,
          actionId: step.actionId,
          failureType: "postcondition_failed",
          stateBefore,
          stateAfter: appStore.getState().getSnapshot(),
          message: `Rolled back reversible action '${step.actionId}' to stateBefore`,
        });
      }

      const finalRollbackState = appStore.getState().getSnapshot();
      const durationMs = Date.now() - stepStart;
      await logStepAudit({
        step,
        status: rolledBack ? "rolled_back" : "unverified",
        permissionDecision: authDecision,
        stateBefore,
        stateAfter: finalRollbackState,
        error: postErr,
        durationMs,
        details: { rolledBack, error: postErr },
      });

      stepResults.push({
        stepId: step.stepId,
        actionId: step.actionId,
        description: step.description,
        input: step.input,
        dependsOn: step.dependsOn,
        status: rolledBack ? "rolled_back" : "unverified",
        failureType: "postcondition_failed",
        attempts: attempt,
        rolledBack,
        error: postErr,
        durationMs,
        stateBefore,
        stateAfter: finalRollbackState,
        runReport: finalRun,
      });
      outcomeByStepId.set(step.stepId, rolledBack ? "rolled_back" : "unverified");
      break; // Halt workflow on unverified state
    }

    // Generic / exhausted transient failure
    const failErr = finalRun?.error ?? `Step '${step.actionId}' failed`;
    const failureType: FailureTaxonomy = isTransientError(failErr)
      ? "transient"
      : "precondition_failed";
    const failDurationMs = Date.now() - stepStart;

    await logStepAudit({
      step,
      status: "failed",
      permissionDecision: authDecision,
      stateBefore,
      stateAfter,
      error: failErr,
      durationMs: failDurationMs,
      details: { failureType, attempts: attempt },
    });

    emit({
      type: "FAILED",
      stepId: step.stepId,
      actionId: step.actionId,
      attempt,
      failureType,
      message: failErr,
    });

    stepResults.push({
      stepId: step.stepId,
      actionId: step.actionId,
      description: step.description,
      input: step.input,
      dependsOn: step.dependsOn,
      status: "failed",
      failureType,
      attempts: attempt,
      error: failErr,
      durationMs: Date.now() - stepStart,
      stateBefore,
      stateAfter,
      runReport: finalRun ?? undefined,
    });
    outcomeByStepId.set(step.stepId, "failed");
    break;
  }

  const completedCount = stepResults.filter(
    (s) => s.status === "succeeded" || s.status === "verified"
  ).length;
  const blockedSteps = stepResults.filter((s) => s.status === "blocked_permission");
  const blockedCount = blockedSteps.length;
  const unverifiedCount = stepResults.filter(
    (s) => s.status === "unverified" || s.status === "rolled_back"
  ).length;
  const rolledBackCount = stepResults.filter((s) => s.rolledBack).length;
  const failedCount = stepResults.filter(
    (s) => s.status === "failed" || s.status === "needs_input"
  ).length;

  let status: WorkflowExecutionStatus = "completed";
  if (pausedClarification) {
    status = "paused_clarification";
  } else if (unverifiedCount > 0) {
    status = "unverified";
  } else if (failedCount > 0 && blockedCount === 0) {
    status = "failed";
  } else if (completedCount > 0 && (blockedCount > 0 || failedCount > 0)) {
    status = "partial_success";
  } else if (completedCount === 0 && blockedCount > 0) {
    status = "blocked";
  } else if (failedCount > 0) {
    status = "failed";
  }

  const summaryMessage =
    status === "completed"
      ? `Verified all ${completedCount} step(s) cleanly.`
      : status === "paused_clarification"
        ? `Paused for clarification: ${pausedClarification?.prompt}`
        : status === "unverified"
          ? `Halted: postcondition verification failed (${rolledBackCount > 0 ? "rolled back to safe state" : "marked UNVERIFIED"}).`
          : status === "partial_success"
            ? `Partial execution: ${completedCount} step(s) completed, ${blockedCount} blocked by permissions${failedCount > 0 ? `, ${failedCount} failed` : ""}.`
            : status === "blocked"
              ? `Execution blocked: ${blockedCount} step(s) denied by permission policy.`
              : `Execution halted with ${failedCount} failed step(s).`;

  await recordAuditLog({
    actorId: effectiveActor.userId,
    actorRole: effectiveActor.role,
    source: effectiveActor.source,
    action: `workflow.${status}`,
    resourceType: "WorkflowPlan",
    resourceId: plan.planId,
    status: status === "completed" ? "success" : status === "blocked" ? "denied" : "failed",
    rawInput: rawInputStr,
    intentJSON,
    planJSON,
    stateBeforeHash: hashState(workflowInitialState),
    stateAfterHash: hashState(appStore.getState().getSnapshot()),
    durationMs: Date.now() - workflowStart,
    workflowRunId: executionId,
    error: status === "completed" ? null : summaryMessage,
    details: {
      goal: plan.goal,
      completedCount,
      blockedCount,
      failedCount,
      unverifiedCount,
      rolledBackCount,
      steps: stepResults.map((s) => ({
        stepId: s.stepId,
        actionId: s.actionId,
        status: s.status,
        durationMs: s.durationMs,
        error: s.error ?? null,
      })),
    },
  });

  const report: ExecutionReport = {
    executionId,
    planId: plan.planId,
    goal: plan.goal,
    actorRole: effectiveActor.role,
    status,
    stepResults,
    completedCount,
    blockedCount,
    failedCount,
    unverifiedCount,
    rolledBackCount,
    replannedCount,
    clarification: pausedClarification,
    replannedPlan,
    blockedSteps,
    hasPendingAdminApproval: blockedSteps.some(
      (b) => b.authorization?.requiresAdminApproval
    ),
    summaryMessage,
    finalUiState: appStore.getState().getSnapshot(),
    events: [...events],
  };

  emit({
    type: "DONE",
    message: summaryMessage,
    report,
  });

  return report;
}

/**
 * Backward-compatible alias retained from Phase 5.
 */
export const executePlan = executeWorkflow;

export async function requestAdminApproval(
  step: Pick<PlannedStep | ExecutedStepResult, "stepId" | "actionId" | "input"> & {
    reason?: string;
  },
  actor: ActorContext
) {
  return recordAuditLog({
    actorId: actor.userId,
    actorRole: actor.role,
    source: actor.source,
    action: "approval.requested",
    resourceType: "WorkflowStep",
    resourceId: `${step.actionId}:${step.stepId}`,
    status: "success",
    details: {
      requestedByRole: actor.role,
      targetAction: step.actionId,
      input: step.input,
      reason: step.reason ?? "Admin approval requested for blocked workflow step",
    },
  });
}
