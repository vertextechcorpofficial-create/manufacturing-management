import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { quarantineService } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.service";
import { createQuarantineCaseSchema } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.schema";
import type {
  DefectSeverity,
  QuarantineItemType,
  QuarantineRegisterFilters,
  QuarantineSourceType,
  QuarantineStatus,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function resolveActorUserId(): Promise<number> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_mm_access_token")?.value;
    if (!token) return 1;
    const parts = token.split(".");
    if (parts.length < 2) return 1;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as Record<string, unknown>;
    const rawId = payload.user_id ?? payload.userId ?? payload.id ?? payload.sub;
    const num = Number(rawId);
    return Number.isFinite(num) && num > 0 ? num : 1;
  } catch {
    return 1;
  }
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const filters: QuarantineRegisterFilters = {
      search: sp.get("search") ?? undefined,
      source_type: (sp.get("source_type") as QuarantineSourceType | "ALL") ?? "ALL",
      item_type: (sp.get("item_type") as QuarantineItemType | "ALL") ?? "ALL",
      severity: (sp.get("severity") as DefectSeverity | "ALL") ?? "ALL",
      status: (sp.get("status") as QuarantineStatus | "ALL" | "OPEN") ?? "ALL",
      branch_id: sp.get("branch_id") ?? "ALL",
      aging_bucket:
        (sp.get("aging_bucket") as QuarantineRegisterFilters["aging_bucket"]) ?? "ALL",
      page: Number(sp.get("page") ?? 1),
      limit: Number(sp.get("limit") ?? 20),
    };

    const result = await quarantineService.listRegister(filters);
    return NextResponse.json({ data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load quarantine register.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createQuarantineCaseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid quarantine case payload.",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const actorId = await resolveActorUserId();
    const created = await quarantineService.createCase(parsed.data, actorId);
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create quarantine case.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
