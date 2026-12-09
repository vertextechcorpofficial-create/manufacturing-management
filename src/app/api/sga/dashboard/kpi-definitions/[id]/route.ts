import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { GovernanceValidationError, updateKpiDefinition } from "../../_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const auth = await authorizeKpiAccess(["/sga/dashboard"], "configure", request.signal);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await context.params;
    const kpiId = Number(id);
    if (!Number.isSafeInteger(kpiId) || kpiId <= 0) {
        return NextResponse.json({ error: "Invalid KPI ID." }, { status: 400 });
    }

    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
        }
        const updated = await updateKpiDefinition(kpiId, body, auth.userId);
        return NextResponse.json({ data: updated });
    } catch (err) {
        if (err instanceof GovernanceValidationError) {
            return NextResponse.json({ error: err.message }, { status: err.status });
        }
        const message = err instanceof Error ? err.message : "Failed to update KPI definition.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
