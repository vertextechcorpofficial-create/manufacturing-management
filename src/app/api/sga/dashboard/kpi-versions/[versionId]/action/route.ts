import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { GovernanceValidationError, transitionTargetVersion } from "../../../_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ versionId: string }> }
) {
    const { versionId: rawId } = await context.params;
    const versionId = Number(rawId);
    if (!Number.isSafeInteger(versionId) || versionId <= 0) {
        return NextResponse.json({ error: "Invalid target version ID." }, { status: 400 });
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = String(body?.action ?? "").trim().toLowerCase();
    if (action !== "submit" && action !== "approve" && action !== "reject") {
        return NextResponse.json(
            { error: "Invalid action. Must be submit, approve, or reject." },
            { status: 400 }
        );
    }

    const requiredPermission = action === "submit" ? "submit" : "approve";
    const auth = await authorizeKpiAccess(["/sga/dashboard"], requiredPermission, request.signal);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    try {
        const updated = await transitionTargetVersion({
            versionId,
            action,
            userId: auth.userId,
            rejectionReason:
                typeof body?.rejectionReason === "string" ? body.rejectionReason : null,
            isBackdatedOverride: Boolean(body?.isBackdatedOverride),
            backdateJustification:
                typeof body?.backdateJustification === "string"
                    ? body.backdateJustification
                    : null,
        });
        return NextResponse.json({ data: updated });
    } catch (err) {
        if (err instanceof GovernanceValidationError) {
            return NextResponse.json({ error: err.message }, { status: err.status });
        }
        const message = err instanceof Error ? err.message : "Failed to update target version.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
