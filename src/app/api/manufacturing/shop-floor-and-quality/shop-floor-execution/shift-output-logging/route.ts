import { NextResponse } from "next/server";
import {
    cleanText,
    directusFileUuid,
    directusOptionalRows,
    errorToNextResponse,
    isRecord,
    localFileProxyUrl,
    positiveInt,
    requireAuthenticatedUser,
} from "../_shared/server-helpers";
import { loadShiftMaterialsForJobOrder, loadStatusHistory } from "../_shared/job-order-queries";
import { loadAssignableWorkstations } from "../_shared/workstation-service";
import {
    discardShiftDraft,
    handleSessionRecovery,
    loadRecoverableSessions,
    loadRejectionReasons,
    loadShiftDraft,
    saveShiftDraft,
    submitShiftOutput,
    topUpWipMaterial,
} from "../_shared/shift-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { searchParams } = new URL(request.url);
        const joId = positiveInt(searchParams.get("joId") ?? searchParams.get("jobOrderId"));
        if (!joId) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        const [
            materials,
            rejectionReasons,
            draft,
            recoverableSessions,
            statusHistory,
            workCentersResult,
            yieldLedgerRows,
        ] = await Promise.all([
            loadShiftMaterialsForJobOrder(joId, auth.user.token),
            loadRejectionReasons(),
            loadShiftDraft(joId, auth.user.userId),
            loadRecoverableSessions(joId),
            loadStatusHistory(joId),
            loadAssignableWorkstations(),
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
        ]);

        const ledgerIds = yieldLedgerRows.map((r) => positiveInt(r.ledger_id)).filter((id): id is number => id !== null);
        const loggedByIds = yieldLedgerRows.map((r) => positiveInt(r.logged_by)).filter((id): id is number => id !== null);

        const [yieldEvidenceRows, recorderUsers] = await Promise.all([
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
                    { "filter[user_id][_in]": [...new Set(loggedByIds)].join(","), fields: "user_id,user_fname,user_lname" },
                    "Fetch shift recorder names"
                )
                : Promise.resolve([]),
        ]);

        const userNameMap = new Map<number, string>();
        for (const u of recorderUsers) {
            const uid = positiveInt(u.user_id);
            const full = [cleanText(u.user_fname), cleanText(u.user_lname)].filter(Boolean).join(" ");
            if (uid && full) userNameMap.set(uid, full);
        }

        const evidenceByLedgerId = new Map<
            number,
            Array<{ fileId: string; fileName: string | null; mimeType: string | null; fileSize: number | null; url: string }>
        >();
        for (const ev of yieldEvidenceRows) {
            const lid = positiveInt(ev.ledger_id);
            const fileId = directusFileUuid(ev.directus_file_id);
            const url = localFileProxyUrl(fileId);
            if (!lid || !fileId || !url) continue;
            const fileObj = isRecord(ev.directus_file_id) ? ev.directus_file_id : null;
            const list = evidenceByLedgerId.get(lid) || [];
            list.push({
                fileId,
                fileName: cleanText(fileObj?.filename_download),
                mimeType: cleanText(fileObj?.type),
                fileSize: ev.file_size ? Number(ev.file_size) : null,
                url,
            });
            evidenceByLedgerId.set(lid, list);
        }

        const submittedShifts = yieldLedgerRows
            .filter((row) => String(row.commit_status || "COMMITTED").toUpperCase() === "COMMITTED")
            .map((row) => {
                const lid = positiveInt(row.ledger_id) || 0;
                const uid = positiveInt(row.logged_by);
                const evidenceFiles = [...(evidenceByLedgerId.get(lid) || [])];
                const legacyImageId = directusFileUuid(row.daily_qa_image_id);
                const legacyUrl = localFileProxyUrl(legacyImageId);
                if (evidenceFiles.length === 0 && legacyImageId && legacyUrl) {
                    evidenceFiles.push({
                        fileId: legacyImageId,
                        fileName: null,
                        mimeType: "image/jpeg",
                        fileSize: null,
                        url: legacyUrl,
                    });
                }
                return {
                    ledgerId: lid,
                    sessionKey: cleanText(row.session_key) || "-",
                    shiftName: cleanText(row.shift_name) || "-",
                    productionDate: cleanText(row.production_date),
                    loggedAt: cleanText(row.logged_at),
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

        return NextResponse.json({
            materials,
            rejectionReasons,
            draft,
            recoverableSessions,
            submittedShifts,
            statusHistory,
            workCenters: workCentersResult.data || [],
        });
    } catch (error) {
        return errorToNextResponse(error, "Failed to load shift logging workspace.");
    }
}

export async function POST(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const contentType = request.headers.get("content-type")?.toLowerCase() || "";
        if (contentType.includes("multipart/form-data")) {
            const formData = await request.formData();
            return NextResponse.json(await submitShiftOutput(formData, auth.user.userId));
        }

        const body = await request.json().catch(() => null);
        if (!isRecord(body)) {
            return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
        }

        const action = cleanText(body.action);
        if (action === "save-draft") {
            return NextResponse.json(await saveShiftDraft(body, auth.user.userId));
        }
        if (action === "discard-draft") {
            return NextResponse.json(await discardShiftDraft(body, auth.user.userId));
        }
        if (action === "resume-session" || action === "cancel-session") {
            return NextResponse.json(await handleSessionRecovery(body, auth.user.userId));
        }
        if (action === "top-up-material") {
            return NextResponse.json(await topUpWipMaterial(body, auth.user.userId));
        }

        return NextResponse.json({ error: "Unsupported shift output action." }, { status: 400 });
    } catch (error) {
        return errorToNextResponse(error, "Failed to process shift action.");
    }
}
