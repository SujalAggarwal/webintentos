import { NextRequest, NextResponse } from "next/server";
import { listPayments } from "@/lib/services/payments";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const data = await listPayments({
    status: sp.get("status") ?? undefined,
    method: sp.get("method") ?? undefined,
    gateway: sp.get("gateway") ?? undefined,
    search: sp.get("search") ?? undefined,
  });
  return NextResponse.json(data);
}
