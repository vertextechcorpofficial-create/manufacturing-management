import { NextResponse } from "next/server";
import { quarantineRepo } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await quarantineRepo.fetchLookups();
    return NextResponse.json({ data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load quarantine lookups.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
