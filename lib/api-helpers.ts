import { NextRequest, NextResponse } from "next/server";
import { ActorContext, DEMO_USERS, Role, RoleSchema, ServiceResult } from "@/lib/types";

export function getActorFromRequest(
  req: NextRequest,
  fallbackSource: "manual_ui" | "intent_engine" | "system" = "manual_ui"
): ActorContext {
  const rawRole = req.headers.get("x-actor-role") ?? "viewer";
  const parsedRole = RoleSchema.safeParse(rawRole);
  const role: Role = parsedRole.success ? parsedRole.data : "viewer";

  const rawSource = req.headers.get("x-actor-source");
  const source =
    rawSource === "intent_engine" || rawSource === "system" || rawSource === "manual_ui"
      ? rawSource
      : fallbackSource;

  return {
    userId: DEMO_USERS[role].id,
    role,
    source,
  };
}

export function serviceResultToResponse<T>(result: ServiceResult<T>, successStatus = 200) {
  if (result.ok) {
    return NextResponse.json(result.data, { status: successStatus });
  }
  const status =
    result.code === "FORBIDDEN"
      ? 403
      : result.code === "NOT_FOUND"
        ? 404
        : result.code === "VALIDATION_ERROR"
          ? 400
          : 500;
  return NextResponse.json({ error: result.error, code: result.code }, { status });
}
