import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { loadKpiConfigBundle } from "@/modules/shared/kpi/engine/directus-client";
import {
    GovernanceValidationError,
    createTargetVersion,
    submitBatchTargetVersions,
    type BatchTargetVersionItemInput,
} from "../_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    const auth = await authorizeKpiAccess(["/sga/dashboard"], "view", request.signal);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const bundle = await loadKpiConfigBundle(request.signal);
    if (bundle.configError) {
        return NextResponse.json({ error: bundle.configError }, { status: 503 });
    }
    const kpiIdParam = Number(request.nextUrl.searchParams.get("kpiId") || 0);
    const versions =
        kpiIdParam > 0
            ? (bundle.versionsByKpiId.get(kpiIdParam) ?? [])
            : bundle.allVersions;
    return NextResponse.json({ versions });
}

export async function POST(request: NextRequest) {
    const auth = await authorizeKpiAccess(["/sga/dashboard"], "configure", request.signal);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
        }
        if (Array.isArray(body.items)) {
            const result = await submitBatchTargetVersions(
                {
                    effectiveFrom: String(body.effectiveFrom ?? ""),
                    changeReason: String(body.changeReason ?? ""),
                    backdateJustification:
                        typeof body.backdateJustification === "string"
                            ? body.backdateJustification
                            : null,
                    items: body.items as BatchTargetVersionItemInput[],
                },
                auth.userId
            );
            return NextResponse.json({ data: result }, { status: 201 });
        }
        const created = await createTargetVersion(body, auth.userId);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        if (err instanceof GovernanceValidationError) {
            return NextResponse.json({ error: err.message }, { status: err.status });
        }
        const message = err instanceof Error ? err.message : "Failed to create target version.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
