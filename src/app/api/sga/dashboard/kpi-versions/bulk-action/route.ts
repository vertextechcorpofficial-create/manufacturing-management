import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { GovernanceValidationError, bulkTransitionTargetVersions } from "../../_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
    const auth = await authorizeKpiAccess(["/sga/dashboard"], "approve", request.signal);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const action = String(body?.action ?? "").trim().toLowerCase();
        if (action !== "approve" && action !== "reject") {
            return NextResponse.json(
                { error: "Invalid action. Must be approve or reject." },
                { status: 400 }
            );
        }

        const versionIds = Array.isArray(body?.versionIds)
            ? body.versionIds.map((v) => Number(v))
            : [];

        const result = await bulkTransitionTargetVersions({
            versionIds,
            action,
            userId: auth.userId,
            rejectionReason:
                typeof body?.rejectionReason === "string" ? body.rejectionReason : null,
            backdateJustification:
                typeof body?.backdateJustification === "string"
                    ? body.backdateJustification
                    : null,
        });
        return NextResponse.json({ data: result });
    } catch (err) {
        if (err instanceof GovernanceValidationError) {
            return NextResponse.json({ error: err.message }, { status: err.status });
        }
        const message =
            err instanceof Error ? err.message : "Failed to process batch approval action.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
