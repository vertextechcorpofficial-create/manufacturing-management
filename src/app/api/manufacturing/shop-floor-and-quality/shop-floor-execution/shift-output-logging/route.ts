import { NextResponse } from "next/server";
import { handleGET as legacyPlanningGet } from "@/app/api/manufacturing/planning-engineering/handlers/get";
import {
    GET as legacyShiftLogGet,
    POST as legacyShiftLogPost,
} from "@/app/api/manufacturing/production/shift-run-log/route";
import {
    GET as legacyShiftDraftGet,
    POST as legacyShiftDraftPost,
} from "@/app/api/manufacturing/production/shift-run-log/draft/route";
import {
    GET as legacyShiftRecoveryGet,
    POST as legacyShiftRecoveryPost,
} from "@/app/api/manufacturing/production/shift-run-log/recovery/route";
import { POST as legacyWipTopUpPost } from "@/app/api/manufacturing/production/wip-top-up/route";
import { GET as legacyStatusHistoryGet } from "@/app/api/manufacturing/job-orders/[id]/status-history/route";
import { GET as legacyWorkCentersGet } from "@/app/api/manufacturing/production/work-centers/route";
import {
    buildInternalRequest,
    cleanText,
    directusOptionalRows,
    fetchConfiguredTimeZone,
    fetchProductsDescriptionMap,
    normalizeLegacyPhtToUtcIso,
    positiveInt,
    requireAuthenticatedUser,
} from "../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sortCandidateLotsByPolicy(
    lots: Array<Record<string, unknown>>,
    policy: "FEFO" | "FIFO"
): Array<Record<string, unknown>> {
    return [...lots].sort((a, b) => {
        if (policy === "FIFO") {
            const aDate = cleanText(a.manufacturing_date ?? a.received_at ?? a.created_at) || "9999-12-31";
            const bDate = cleanText(b.manufacturing_date ?? b.received_at ?? b.created_at) || "9999-12-31";
            if (aDate !== bDate) return aDate.localeCompare(bDate);
            return (positiveInt(a.receipt_id) || 0) - (positiveInt(b.receipt_id) || 0);
        }
        // FEFO: earliest expiry first
        const aExp = cleanText(a.expiry_date) || "9999-12-31";
        const bExp = cleanText(b.expiry_date) || "9999-12-31";
        if (aExp !== bExp) return aExp.localeCompare(bExp);
        return (positiveInt(a.receipt_id) || 0) - (positiveInt(b.receipt_id) || 0);
    });
}

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { searchParams } = new URL(request.url);
        const joId = positiveInt(searchParams.get("joId") ?? searchParams.get("jobOrderId"));
        if (!joId) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        // Run all shift-logging reads + Submitted Shift History in parallel!
        const [
            materialsRes,
            reasonsRes,
            draftRes,
            recoveryRes,
            statusHistoryRes,
            workCentersRes,
            yieldLedgerRows,
            timeZone,
        ] = await Promise.all([
            legacyPlanningGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/planning-engineering?action=job-materials&joId=${joId}`,
                    { method: "GET" }
                )
            ),
            legacyShiftLogGet(
                buildInternalRequest(
                    request,
                    "/api/manufacturing/production/shift-run-log?action=rejection-reasons",
                    { method: "GET" }
                )
            ),
            legacyShiftDraftGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/production/shift-run-log/draft?jobOrderId=${joId}`,
                    { method: "GET" }
                )
            ),
            legacyShiftRecoveryGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/production/shift-run-log/recovery?jobOrderId=${joId}`,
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
            legacyWorkCentersGet(
                buildInternalRequest(request, "/api/manufacturing/production/work-centers", { method: "GET" })
            ),
            directusOptionalRows(
                "manufacturing_job_order_yield_ledger",
                {
                    "filter[job_order_id][_eq]": String(joId),
                    fields: [
                        "ledger_id",
                        "job_order_id",
                        "session_key",
                        "shift_name",
                        "production_date",
                        "yield_quantity",
                        "rejected_quantity",
                        "scrap_quantity",
                        "qa_status",
                        "commit_status",
                        "logged_at",
                        "logged_by",
                        "lot_number",
                        "remarks",
                        "daily_qa_image_id",
                    ].join(","),
                    sort: "-logged_at",
                },
                "Fetch submitted shift run history"
            ),
            fetchConfiguredTimeZone(),
        ]);

        const [
            rawMaterialsPayload,
            reasonsPayload,
            draftPayload,
            recoveryPayload,
            statusHistoryPayload,
            workCentersPayload,
        ] = await Promise.all([
            materialsRes.ok ? materialsRes.json().catch(() => []) : Promise.resolve([]),
            reasonsRes.ok ? reasonsRes.json().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
            draftRes.ok ? draftRes.json().catch(() => ({ draft: null })) : Promise.resolve({ draft: null }),
            recoveryRes.ok ? recoveryRes.json().catch(() => ({ sessions: [] })) : Promise.resolve({ sessions: [] }),
            statusHistoryRes.ok ? statusHistoryRes.json().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
            workCentersRes.ok ? workCentersRes.json().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        ]);

        const rawMaterials = Array.isArray(rawMaterialsPayload)
            ? (rawMaterialsPayload as Array<Record<string, unknown>>)
            : [];
        const productIds = rawMaterials
            .map((line) => positiveInt(line.product_id))
            .filter((id): id is number => id !== null);

        const ledgerIds = yieldLedgerRows
            .map((r) => positiveInt(r.ledger_id))
            .filter((id): id is number => id !== null);
        const loggedByIds = yieldLedgerRows
            .map((r) => positiveInt(r.logged_by))
            .filter((id): id is number => id !== null);

        // Enrich products.description + submitted shift evidence & recorder names in parallel.
        const [productDescMap, yieldEvidenceRows, recorderUsers] = await Promise.all([
            fetchProductsDescriptionMap(productIds),
            ledgerIds.length > 0
                ? directusOptionalRows(
                    "manufacturing_job_order_yield_evidence",
                    {
                        "filter[ledger_id][_in]": ledgerIds.join(","),
                        fields: "evidence_id,ledger_id,directus_file_id,evidence_type,sort_order,file_size,directus_file_id.filename_download,directus_file_id.type",
                        sort: "sort_order,evidence_id",
                    },
                    "Fetch shift evidence files"
                )
                : Promise.resolve([]),
            loggedByIds.length > 0
                ? directusOptionalRows(
                    "user",
                    {
                        "filter[user_id][_in]": [...new Set(loggedByIds)].join(","),
                        fields: "user_id,user_fname,user_lname",
                    },
                    "Fetch shift recorder user names"
                )
                : Promise.resolve([]),
        ]);

        const userNameMap = new Map<number, string>();
        for (const u of recorderUsers) {
            const uid = positiveInt(u.user_id);
            if (!uid) continue;
            const full = [cleanText(u.user_fname), cleanText(u.user_lname)].filter(Boolean).join(" ");
            if (full) userNameMap.set(uid, full);
        }

        const evidenceByLedgerId = new Map<
            number,
            Array<{ fileId: string; fileName: string | null; mimeType: string | null; fileSize: number | null; url: string }>
        >();
        for (const ev of yieldEvidenceRows) {
            const lid = positiveInt(ev.ledger_id);
            const fileVal = ev.directus_file_id;
            const fileId =
                typeof fileVal === "string"
                    ? cleanText(fileVal)
                    : fileVal && typeof fileVal === "object"
                        ? cleanText((fileVal as Record<string, unknown>).id)
                        : null;
            if (!lid || !fileId) continue;
            const fileObj = fileVal && typeof fileVal === "object" ? (fileVal as Record<string, unknown>) : null;
            const list = evidenceByLedgerId.get(lid) || [];
            list.push({
                fileId,
                fileName: cleanText(fileObj?.filename_download),
                mimeType: cleanText(fileObj?.type),
                fileSize: ev.file_size ? Number(ev.file_size) : null,
                url: `/api/manufacturing/shop-floor-and-quality/shop-floor-execution/files?id=${encodeURIComponent(fileId)}`,
            });
            evidenceByLedgerId.set(lid, list);
        }

        const enrichedMaterials = rawMaterials.map((line) => {
            const pid = positiveInt(line.product_id);
            const meta = pid ? productDescMap.get(pid) : undefined;
            const policy = meta?.policy ?? "FEFO";
            const candidateLots = Array.isArray(line.candidate_lots)
                ? sortCandidateLotsByPolicy(line.candidate_lots as Array<Record<string, unknown>>, policy)
                : [];
            return {
                ...line,
                product_description: meta?.description ?? null,
                product_code: meta?.productCode ?? null,
                product_type_name: meta?.productTypeName ?? null,
                inventory_policy: policy,
                candidate_lots: candidateLots,
            };
        });

        const submittedShifts = yieldLedgerRows
            .filter((row) => String(row.commit_status || "COMMITTED").toUpperCase() === "COMMITTED")
            .map((row) => {
                const lid = positiveInt(row.ledger_id) || 0;
                const uid = positiveInt(row.logged_by);
                const evidenceFiles = evidenceByLedgerId.get(lid) || [];
                const legacyImageId = cleanText(row.daily_qa_image_id);
                if (evidenceFiles.length === 0 && legacyImageId) {
                    evidenceFiles.push({
                        fileId: legacyImageId,
                        fileName: null,
                        mimeType: "image/jpeg",
                        fileSize: null,
                        url: `/api/manufacturing/shop-floor-and-quality/shop-floor-execution/files?id=${encodeURIComponent(legacyImageId)}`,
                    });
                }
                return {
                    ledgerId: lid,
                    sessionKey: cleanText(row.session_key) || "-",
                    shiftName: cleanText(row.shift_name) || "-",
                    productionDate: cleanText(row.production_date),
                    loggedAt: normalizeLegacyPhtToUtcIso(row.logged_at),
                    recordedBy: uid ? userNameMap.get(uid) || null : null,
                    goodQuantity: Number(row.yield_quantity || 0),
                    rejectedQuantity: Number(row.rejected_quantity || 0),
                    scrapQuantity: Number(row.scrap_quantity || 0),
                    lotNumber: cleanText(row.lot_number),
                    qaStatus: cleanText(row.qa_status) || "Pending",
                    remarks: cleanText(row.remarks),
                    evidenceCount: evidenceFiles.length,
                    evidenceFiles,
                };
            });

        const normalizedStatusHistory = Array.isArray(statusHistoryPayload?.data)
            ? statusHistoryPayload.data.map((rec: Record<string, unknown>) => ({
                ...rec,
                changed_at: normalizeLegacyPhtToUtcIso(rec.changed_at),
            }))
            : [];

        return NextResponse.json({
            materials: enrichedMaterials,
            rejectionReasons: Array.isArray(reasonsPayload?.data) ? reasonsPayload.data : [],
            draft: draftPayload?.draft ?? null,
            recoverableSessions: Array.isArray(recoveryPayload?.sessions) ? recoveryPayload.sessions : [],
            submittedShifts,
            statusHistory: normalizedStatusHistory,
            workCenters: Array.isArray(workCentersPayload?.data) ? workCentersPayload.data : [],
            timeZone,
        });
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load shift logging workspace." },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const contentType = request.headers.get("content-type")?.toLowerCase() || "";

        // Multipart FormData -> submit shift run log
        if (contentType.includes("multipart/form-data")) {
            return await legacyShiftLogPost(request);
        }

        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
        }

        const action = cleanText(body.action);

        if (action === "save-draft") {
            return await legacyShiftDraftPost(
                buildInternalRequest(request, "/api/manufacturing/production/shift-run-log/draft", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(body),
                })
            );
        }

        if (action === "resume-session") {
            return await legacyShiftRecoveryPost(
                buildInternalRequest(request, "/api/manufacturing/production/shift-run-log/recovery", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        jobOrderId: body.jobOrderId,
                        sessionKey: body.sessionKey,
                    }),
                })
            );
        }

        if (action === "cancel-session") {
            return await legacyShiftRecoveryPost(
                buildInternalRequest(request, "/api/manufacturing/production/shift-run-log/recovery", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        action: "cancel",
                        jobOrderId: body.jobOrderId,
                        sessionKey: body.sessionKey,
                        reason: body.reason,
                    }),
                })
            );
        }

        if (action === "top-up-material") {
            const { action: _ignored, ...topUpPayload } = body;
            void _ignored;
            return await legacyWipTopUpPost(
                buildInternalRequest(request, "/api/manufacturing/production/wip-top-up", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(topUpPayload),
                })
            );
        }

        return NextResponse.json({ error: "Unsupported shift output action." }, { status: 400 });
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to process shift action." },
            { status: 500 }
        );
    }
}
