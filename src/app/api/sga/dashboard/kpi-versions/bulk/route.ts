import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import {
    GovernanceValidationError,
    submitBatchTargetVersions,
    type BatchTargetVersionItemInput,
} from "../../_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
    const auth = await authorizeKpiAccess(["/sga/dashboard"], "submit", request.signal);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
        }

        const result = await submitBatchTargetVersions(
            {
                effectiveFrom: String(body.effectiveFrom ?? ""),
                changeReason: String(body.changeReason ?? ""),
                backdateJustification:
                    typeof body.backdateJustification === "string"
                        ? body.backdateJustification
                        : null,
                items: Array.isArray(body.items)
                    ? (body.items as BatchTargetVersionItemInput[])
                    : [],
            },
            auth.userId
        );
        return NextResponse.json({ data: result }, { status: 201 });
    } catch (err) {
        if (err instanceof GovernanceValidationError) {
            return NextResponse.json({ error: err.message }, { status: err.status });
        }
        const message =
            err instanceof Error ? err.message : "Failed to submit KPI target version batch.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
