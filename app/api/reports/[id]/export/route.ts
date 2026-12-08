import { NextRequest, NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/api-helpers";
import { recordAuditLog } from "@/lib/services/audit";
import { formatReportCsv, getReport } from "@/lib/services/reports";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const format = req.nextUrl.searchParams.get("format") ?? "csv";
  const report = await getReport(id);
  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const actor = getActorFromRequest(req);
  await recordAuditLog({
    actorId: actor.userId,
    actorRole: actor.role,
    source: actor.source,
    action: `report.export.${format}`,
    resourceType: "Report",
    resourceId: report.id,
    status: "success",
    details: { title: report.title, format },
  });

  if (format === "csv") {
    const csv = formatReportCsv(report);
    const filename = `${report.type}-${report.id.slice(0, 8)}.csv`;
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  return NextResponse.json(report);
}
