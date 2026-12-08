import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { AuditFilter, AuditFilterSchema, DEMO_USERS, Role } from "@/lib/types";

export interface RecordAuditInput {
  actorId?: string | null;
  actorRole: Role | string;
  source?: "manual_ui" | "intent_engine" | "system";
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status?: "success" | "denied" | "failed" | "unverified" | "rolled_back";
  details?: Record<string, unknown>;
  // Phase 7 structured workflow & tamper-evident fields
  rawInput?: string | null;
  intentJSON?: string | null;
  planJSON?: string | null;
  stepId?: string | null;
  actionId?: string | null;
  input?: unknown;
  permissionDecision?: unknown;
  stateBeforeHash?: string | null;
  stateAfterHash?: string | null;
  error?: string | null;
  durationMs?: number | null;
  workflowRunId?: string | null;
  createdAt?: Date;
}

export interface AuditLogDTO {
  id: string;
  sequence: number;
  actorId: string | null;
  actorName: string | null;
  actorRole: string;
  source: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: string;
  details: Record<string, unknown>;
  rawInput: string | null;
  intentJSON: string | null;
  planJSON: string | null;
  stepId: string | null;
  actionId: string | null;
  input: unknown;
  permissionDecision: unknown;
  stateBeforeHash: string | null;
  stateAfterHash: string | null;
  error: string | null;
  durationMs: number | null;
  workflowRunId: string | null;
  previousHash: string;
  entryHash: string;
  createdAt: string;
}

export interface AuditIntegrityResult {
  valid: boolean;
  totalEntries: number;
  checkedEntries: number;
  brokenAtSequence?: number;
  brokenId?: string;
  reason?: string;
  headHash: string | null;
  verifiedAt: string;
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

export function hashState(state: unknown): string | null {
  if (state === undefined || state === null) return null;
  return createHash("sha256").update(stableStringify(state)).digest("hex");
}

export function computeAuditEntryHash(payload: {
  sequence: number;
  createdAtIso: string;
  actorId: string | null;
  actorRole: string;
  source: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: string;
  detailsJson: string;
  rawInput: string | null;
  intentJSON: string | null;
  planJSON: string | null;
  stepId: string | null;
  actionId: string | null;
  inputJson: string | null;
  permissionDecisionJson: string | null;
  stateBeforeHash: string | null;
  stateAfterHash: string | null;
  error: string | null;
  durationMs: number | null;
  workflowRunId: string | null;
  previousHash: string;
}): string {
  return createHash("sha256").update(stableStringify(payload)).digest("hex");
}

// Serialize append-only writes in-process to keep sequence & hash chain unbroken
let appendQueue: Promise<unknown> = Promise.resolve();

function serializeAppend<T>(fn: () => Promise<T>): Promise<T> {
  const next = appendQueue.then(fn, fn);
  appendQueue = next.catch(() => {});
  return next;
}

export async function recordAuditLog(input: RecordAuditInput): Promise<AuditLogDTO> {
  return serializeAppend(async () => {
    const actorId =
      input.actorId !== undefined
        ? input.actorId
        : (DEMO_USERS[input.actorRole as Role]?.id ?? null);

    const latest = await prisma.auditLog.findFirst({
      orderBy: [{ sequence: "desc" }, { createdAt: "desc" }],
      select: { sequence: true, entryHash: true },
    });

    const sequence = (latest?.sequence ?? 0) + 1;
    const previousHash = latest?.entryHash && latest.entryHash.length > 0 ? latest.entryHash : "GENESIS";
    const createdAt = input.createdAt ?? new Date();
    const source = input.source ?? "manual_ui";
    const status = input.status ?? "success";
    const resourceId = input.resourceId ?? null;
    const detailsJson = JSON.stringify(input.details ?? {});
    const rawInput = input.rawInput ?? null;
    const intentJSON = input.intentJSON ?? null;
    const planJSON = input.planJSON ?? null;
    const stepId = input.stepId ?? null;
    const actionId = input.actionId ?? null;
    const inputJson = input.input !== undefined ? JSON.stringify(input.input) : null;
    const permissionDecisionJson =
      input.permissionDecision !== undefined
        ? JSON.stringify(input.permissionDecision)
        : null;
    const stateBeforeHash = input.stateBeforeHash ?? null;
    const stateAfterHash = input.stateAfterHash ?? null;
    const error = input.error ?? null;
    const durationMs = input.durationMs ?? null;
    const workflowRunId = input.workflowRunId ?? null;

    const entryHash = computeAuditEntryHash({
      sequence,
      createdAtIso: createdAt.toISOString(),
      actorId,
      actorRole: input.actorRole,
      source,
      action: input.action,
      resourceType: input.resourceType,
      resourceId,
      status,
      detailsJson,
      rawInput,
      intentJSON,
      planJSON,
      stepId,
      actionId,
      inputJson,
      permissionDecisionJson,
      stateBeforeHash,
      stateAfterHash,
      error,
      durationMs,
      workflowRunId,
      previousHash,
    });

    const created = await prisma.auditLog.create({
      data: {
        sequence,
        actorId,
        actorRole: input.actorRole,
        source,
        action: input.action,
        resourceType: input.resourceType,
        resourceId,
        status,
        detailsJson,
        rawInput,
        intentJSON,
        planJSON,
        stepId,
        actionId,
        inputJson,
        permissionDecisionJson,
        stateBeforeHash,
        stateAfterHash,
        error,
        durationMs,
        workflowRunId,
        previousHash,
        entryHash,
        createdAt,
      },
      include: {
        actor: {
          select: { name: true },
        },
      },
    });

    return mapAuditLog(created);
  });
}

export async function listAuditLogs(rawFilter: AuditFilter = {}): Promise<AuditLogDTO[]> {
  const filter = AuditFilterSchema.parse(rawFilter);
  const limit = filter.limit ?? 200;

  const logs = await prisma.auditLog.findMany({
    where: {
      ...(filter.userId && filter.userId !== "all" ? { actorId: filter.userId } : {}),
      ...(filter.workflowRunId && filter.workflowRunId !== "all"
        ? { workflowRunId: filter.workflowRunId }
        : {}),
      ...(filter.source && filter.source !== "all" ? { source: filter.source } : {}),
      ...(filter.status && filter.status !== "all" ? { status: filter.status } : {}),
      ...(filter.actorRole && filter.actorRole !== "all" ? { actorRole: filter.actorRole } : {}),
      ...(filter.search
        ? {
            OR: [
              { action: { contains: filter.search } },
              { actionId: { contains: filter.search } },
              { rawInput: { contains: filter.search } },
              { workflowRunId: { contains: filter.search } },
              { resourceType: { contains: filter.search } },
              { resourceId: { contains: filter.search } },
              { detailsJson: { contains: filter.search } },
              { error: { contains: filter.search } },
            ],
          }
        : {}),
    },
    include: {
      actor: {
        select: { name: true },
      },
    },
    orderBy: [{ sequence: "desc" }, { createdAt: "desc" }],
    take: limit,
  });

  return logs.map(mapAuditLog);
}

export async function verifyAuditIntegrity(): Promise<AuditIntegrityResult> {
  const rows = await prisma.auditLog.findMany({
    orderBy: [{ sequence: "asc" }, { createdAt: "asc" }],
  });

  let expectedPrevHash = "GENESIS";
  let checked = 0;

  for (const row of rows) {
    checked++;
    if (row.previousHash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        checkedEntries: checked,
        brokenAtSequence: row.sequence,
        brokenId: row.id,
        reason: `Hash chain link broken at sequence #${row.sequence}: expected previousHash '${expectedPrevHash.slice(0, 12)}...', got '${row.previousHash.slice(0, 12)}...'`,
        headHash: rows[rows.length - 1]?.entryHash ?? null,
        verifiedAt: new Date().toISOString(),
      };
    }

    const recomputed = computeAuditEntryHash({
      sequence: row.sequence,
      createdAtIso: row.createdAt.toISOString(),
      actorId: row.actorId,
      actorRole: row.actorRole,
      source: row.source,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      status: row.status,
      detailsJson: row.detailsJson,
      rawInput: row.rawInput,
      intentJSON: row.intentJSON,
      planJSON: row.planJSON,
      stepId: row.stepId,
      actionId: row.actionId,
      inputJson: row.inputJson,
      permissionDecisionJson: row.permissionDecisionJson,
      stateBeforeHash: row.stateBeforeHash,
      stateAfterHash: row.stateAfterHash,
      error: row.error,
      durationMs: row.durationMs,
      workflowRunId: row.workflowRunId,
      previousHash: row.previousHash,
    });

    if (row.entryHash !== recomputed) {
      return {
        valid: false,
        totalEntries: rows.length,
        checkedEntries: checked,
        brokenAtSequence: row.sequence,
        brokenId: row.id,
        reason: `Tampered content detected at sequence #${row.sequence} (entry '${row.id}'): stored entryHash does not match recomputed SHA-256 digest.`,
        headHash: rows[rows.length - 1]?.entryHash ?? null,
        verifiedAt: new Date().toISOString(),
      };
    }

    expectedPrevHash = row.entryHash;
  }

  return {
    valid: true,
    totalEntries: rows.length,
    checkedEntries: checked,
    headHash: rows[rows.length - 1]?.entryHash ?? null,
    verifiedAt: new Date().toISOString(),
  };
}

function mapAuditLog(log: {
  id: string;
  sequence: number;
  actorId: string | null;
  actor?: { name: string } | null;
  actorRole: string;
  source: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: string;
  detailsJson: string;
  rawInput: string | null;
  intentJSON: string | null;
  planJSON: string | null;
  stepId: string | null;
  actionId: string | null;
  inputJson: string | null;
  permissionDecisionJson: string | null;
  stateBeforeHash: string | null;
  stateAfterHash: string | null;
  error: string | null;
  durationMs: number | null;
  workflowRunId: string | null;
  previousHash: string;
  entryHash: string;
  createdAt: Date;
}): AuditLogDTO {
  return {
    id: log.id,
    sequence: log.sequence,
    actorId: log.actorId,
    actorName: log.actor?.name ?? null,
    actorRole: log.actorRole,
    source: log.source,
    action: log.action,
    resourceType: log.resourceType,
    resourceId: log.resourceId,
    status: log.status,
    details: safeJsonParse(log.detailsJson),
    rawInput: log.rawInput,
    intentJSON: log.intentJSON,
    planJSON: log.planJSON,
    stepId: log.stepId,
    actionId: log.actionId,
    input: log.inputJson ? safeJsonParseAny(log.inputJson) : null,
    permissionDecision: log.permissionDecisionJson
      ? safeJsonParseAny(log.permissionDecisionJson)
      : null,
    stateBeforeHash: log.stateBeforeHash,
    stateAfterHash: log.stateAfterHash,
    error: log.error,
    durationMs: log.durationMs,
    workflowRunId: log.workflowRunId,
    previousHash: log.previousHash,
    entryHash: log.entryHash,
    createdAt: log.createdAt.toISOString(),
  };
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function safeJsonParseAny(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
