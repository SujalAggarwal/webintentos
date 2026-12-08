import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { listAuditLogs } from "@/lib/services/audit";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const limitRaw = sp.get("limit");
  const [logs, users] = await Promise.all([
    listAuditLogs({
      userId: sp.get("userId") ?? undefined,
      workflowRunId: sp.get("workflowRunId") ?? undefined,
      source: sp.get("source") ?? undefined,
      status: sp.get("status") ?? undefined,
      actorRole: sp.get("actorRole") ?? undefined,
      search: sp.get("search") ?? undefined,
      limit: limitRaw ? Number(limitRaw) : 200,
    }),
    prisma.user.findMany({
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
  ]);

  // Distinct workflowRunIds present in logs (newest first)
  const runMap = new Map<
    string,
    { workflowRunId: string; rawInput: string | null; actorRole: string; createdAt: string }
  >();
  for (const log of logs) {
    if (log.workflowRunId && !runMap.has(log.workflowRunId)) {
      runMap.set(log.workflowRunId, {
        workflowRunId: log.workflowRunId,
        rawInput: log.rawInput,
        actorRole: log.actorRole,
        createdAt: log.createdAt,
      });
    }
  }

  return NextResponse.json({
    logs,
    users,
    runs: Array.from(runMap.values()),
  });
}
