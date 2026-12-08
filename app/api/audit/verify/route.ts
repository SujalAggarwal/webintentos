import { NextResponse } from "next/server";
import { verifyAuditIntegrity } from "@/lib/services/audit";

export async function GET() {
  const result = await verifyAuditIntegrity();
  return NextResponse.json(result);
}

export async function POST() {
  const result = await verifyAuditIntegrity();
  return NextResponse.json(result);
}
