import { NextResponse } from "next/server";
import { GET as legacyGenealogyGet } from "@/app/api/manufacturing/production/genealogy/route";
import { GET as legacyStatusHistoryGet } from "@/app/api/manufacturing/job-orders/[id]/status-history/route";
import {
    buildInternalRequest,
    cleanText,
    fetchConfiguredTimeZone,
    fetchProductsDescriptionMap,
    normalizeLegacyPhtToUtcIso,
    positiveInt,
    requireAuthenticatedUser,
} from "../_shared/server-helpers";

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

        const genQuery = new URLSearchParams({ joId: String(joId) });
        if (batchNo) genQuery.set("batchNo", batchNo);

        // Fetch genealogy/movements, status history, and configured timezone in parallel.
        const [genealogyRes, historyRes, timeZone] = await Promise.all([
            legacyGenealogyGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/production/genealogy?${genQuery.toString()}`,
                    { method: "GET" }
                )
            ),
            legacyStatusHistoryGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/job-orders/${joId}/status-history`,
                    { method: "GET" }
                ),
                { params: Promise.resolve({ id: String(joId) }) }
            ),
            fetchConfiguredTimeZone(),
        ]);

        const [genealogyPayload, historyPayload] = await Promise.all([
            genealogyRes.json().catch(() => null),
            historyRes.json().catch(() => null),
        ]);

        if (!genealogyRes.ok && !historyRes.ok) {
            return NextResponse.json(
                { error: genealogyPayload?.error || historyPayload?.error || "Failed to load traceability and history records." },
                { status: 502 }
            );
        }

        const rawGenealogy: Array<Record<string, unknown>> = Array.isArray(genealogyPayload?.genealogy)
            ? genealogyPayload.genealogy
            : [];
        const rawMovements: Array<Record<string, unknown>> = Array.isArray(genealogyPayload?.movements)
            ? genealogyPayload.movements
            : [];
        const rawHistory: Array<Record<string, unknown>> = Array.isArray(historyPayload?.data)
            ? historyPayload.data
            : [];

        const productIds = new Set<number>();
        for (const g of rawGenealogy) {
            const pid = positiveInt(g.raw_product_id ?? g.component_product_id);
            if (pid) productIds.add(pid);
        }
        for (const m of rawMovements) {
            const pid = positiveInt(m.product_id);
            if (pid) productIds.add(pid);
        }

        const descMap = await fetchProductsDescriptionMap([...productIds]);

        const genealogy = rawGenealogy.map((row) => {
            const pid = positiveInt(row.raw_product_id ?? row.component_product_id);
            const meta = pid ? descMap.get(pid) : undefined;
            return {
                ...row,
                raw_product_description: meta?.description ?? null,
                unit_shortcut: cleanText(row.unit_shortcut) || meta?.unitShortcut || null,
            };
        });

        const movements = rawMovements.map((row) => {
            const pid = positiveInt(row.product_id);
            const meta = pid ? descMap.get(pid) : undefined;
            return {
                ...row,
                product_description: meta?.description ?? null,
                unit_shortcut: cleanText(row.unit_shortcut) || meta?.unitShortcut || null,
            };
        });

        const statusHistory = rawHistory.map((rec) => {
            const files = Array.isArray(rec.evidence_files)
                ? (rec.evidence_files as Array<Record<string, unknown>>).map((ev) => ({
                    ...ev,
                    url: ev.directus_file_id
                        ? `/api/manufacturing/shop-floor-and-quality/shop-floor-execution/files?id=${encodeURIComponent(String(ev.directus_file_id))}`
                        : null,
                }))
                : [];
            return {
                ...rec,
                changed_at: normalizeLegacyPhtToUtcIso(rec.changed_at),
                evidence_files: files,
            };
        });

        return NextResponse.json({
            genealogy,
            movements,
            statusHistory,
            timeZone,
            warnings: {
                genealogyError: !genealogyRes.ok ? (genealogyPayload?.error || "Unable to load material traceability.") : null,
                historyError: !historyRes.ok ? (historyPayload?.error || "Unable to load activity history.") : null,
            },
        });
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load traceability and activity history." },
            { status: 500 }
        );
    }
}
