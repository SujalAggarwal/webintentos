import { NextResponse } from "next/server";
import { getDashboardSummary } from "@/lib/services/dashboard";

export async function GET() {
  const data = await getDashboardSummary();
  return NextResponse.json(data);
}
