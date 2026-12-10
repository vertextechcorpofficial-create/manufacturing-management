import { NextResponse } from "next/server";
import { cleanText, errorToNextResponse, positiveInt, requireAuthenticatedUser } from "../_shared/server-helpers";
import { loadGenealogyAndMovements, loadStatusHistory } from "../_shared/job-order-queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { searchParams } = new URL(request.url);
        const joId = positiveInt(searchParams.get("joId") ?? searchParams.get("jobOrderId"));
        const batchNo = cleanText(searchParams.get("batchNo"));
        if (!joId) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        const [genSettled, historySettled] = await Promise.allSettled([
            loadGenealogyAndMovements(joId, batchNo, auth.user.token),
            loadStatusHistory(joId),
        ]);

        if (genSettled.status === "rejected" && historySettled.status === "rejected") {
            return NextResponse.json(
                { error: "Failed to load traceability and activity history records." },
                { status: 502 }
            );
        }

        const genealogy = genSettled.status === "fulfilled" ? genSettled.value.genealogy : [];
        const movements = genSettled.status === "fulfilled" ? genSettled.value.movements : [];
        const statusHistory = historySettled.status === "fulfilled" ? historySettled.value : [];

        return NextResponse.json({
            genealogy,
            movements,
            statusHistory,
            warnings: {
                genealogyError:
                    genSettled.status === "rejected"
                        ? (genSettled.reason instanceof Error ? genSettled.reason.message : "Unable to load material traceability.")
                        : null,
                historyError:
                    historySettled.status === "rejected"
                        ? (historySettled.reason instanceof Error ? historySettled.reason.message : "Unable to load activity history.")
                        : null,
            },
        });
    } catch (error) {
        return errorToNextResponse(error, "Failed to load traceability and activity history.");
    }
}
