import { z } from "zod";
import { AuthorizationDecision } from "@/lib/security/authorize";
import { AppState, UiStateSnapshot } from "@/lib/store/store-core";
import { ActorContext } from "@/lib/types";

export type Permission =
  | "products:read"
  | "payments:read"
  | "payments:retry"
  | "payments:refund"
  | "orders:read"
  | "reports:read"
  | "reports:write"
  | "reports:export"
  | "audit:read"
  | "ui:navigate"
  | "ui:filter";

export interface Check {
  name: string;
  passed: boolean;
  message: string;
}

export interface ActionOutput<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR" | "PRECONDITION_FAILED" | "POSTCONDITION_FAILED" | "INTERNAL_ERROR";
}

export interface ActionExecutionContext {
  actor: ActorContext;
  ui: AppState;
}

export interface ActionDefinition<TInput = unknown, TOutput = unknown> {
  id: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  requiredPermission: Permission;
  preconditions: (state: UiStateSnapshot, input: TInput) => Check[];
  execute: (ctx: ActionExecutionContext, input: TInput) => Promise<ActionOutput<TOutput>>;
  postcondition: (
    stateBefore: UiStateSnapshot,
    stateAfter: UiStateSnapshot,
    input: TInput,
    result: ActionOutput<TOutput>
  ) => boolean;
  reversible?: boolean;
}

export interface ActionRunReport<TOutput = unknown> {
  ok: boolean;
  actionId: string;
  stage: "lookup" | "validation" | "permission" | "precondition" | "execute" | "postcondition" | "completed";
  checks: Check[];
  postconditionPassed: boolean;
  authorization?: AuthorizationDecision;
  result?: ActionOutput<TOutput>;
  error?: string;
  stateBefore?: UiStateSnapshot;
  stateAfter?: UiStateSnapshot;
}
