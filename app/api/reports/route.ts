import { NextRequest, NextResponse } from "next/server";
import { getActorFromRequest, serviceResultToResponse } from "@/lib/api-helpers";
import { generateReport, listReports } from "@/lib/services/reports";
import { GenerateReportInput } from "@/lib/types";

export async function GET() {
  const reports = await listReports();
  return NextResponse.json({ reports });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as GenerateReportInput;
  const actor = getActorFromRequest(req);
  const result = await generateReport(body, actor);
  return serviceResultToResponse(result, 201);
}
