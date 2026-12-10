import { NextResponse } from "next/server";
import type { QueueStatusView } from "@/modules/manufacturing-management/shop-floor-and-quality/production-inspection/constants";
import {
    loadProductionInspectionQueue,
    ProductionInspectionApiError,
    requireProductionInspectionAccess,
} from "./_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    try {
        await requireProductionInspectionAccess();

        const { searchParams } = new URL(request.url);
        const viewParam = (searchParams.get("statusView") || "active").trim();
        const statusView: QueueStatusView =
            viewParam === "for_closing" || viewParam === "closed" ? viewParam : "active";

        const pageRaw = Number(searchParams.get("page"));
        const pageSizeRaw = Number(searchParams.get("pageSize"));
        const page = Number.isSafeInteger(pageRaw) && pageRaw > 0 ? pageRaw : undefined;
        const pageSize = Number.isSafeInteger(pageSizeRaw) && pageSizeRaw > 0 ? pageSizeRaw : undefined;
        const dateFrom = searchParams.get("dateFrom")?.trim() || null;
        const dateTo = searchParams.get("dateTo")?.trim() || null;

        const data = await loadProductionInspectionQueue({
            statusView,
            page,
            pageSize,
            dateFrom,
            dateTo,
        });
        return NextResponse.json(data);
    } catch (error) {
        if (error instanceof ProductionInspectionApiError) {
            return NextResponse.json(
                { error: error.message, code: error.code },
                { status: error.status }
            );
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load Production Inspection queue." },
            { status: 500 }
        );
    }
}
