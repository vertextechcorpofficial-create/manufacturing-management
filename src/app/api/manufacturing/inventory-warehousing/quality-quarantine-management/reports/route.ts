import { NextResponse } from "next/server";
import { quarantineService } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await quarantineService.getReports();
    return NextResponse.json({ data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load quarantine reports.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
