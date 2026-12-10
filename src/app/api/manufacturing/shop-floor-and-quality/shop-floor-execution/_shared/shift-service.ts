import { createHash } from "node:crypto";
import { nowUtcSql } from "@/lib/datetime";
import {
    isJobOrderStatus,
    JOB_ORDER_STATUS,
} from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/shared/job-order-status";
import {
    cleanText,
    directusDeleteFile,
    directusGetOne,
    directusOptionalRows,
    directusPatch,
    directusPost,
    directusRows,
    directusUploadFile,
    isActiveFlag,
    isRecord,
    positiveInt,
    round6,
    TerminalApiError,
} from "./server-helpers";

const DRAFT_COLLECTION = "manufacturing_shift_draft_revisions";

export async function loadRejectionReasons() {
    const rows = await directusRows(
        "qa_rejection_reasons",
        {
            "filter[is_active][_neq]": "0",
            fields: "id,reason_name,reason_code,is_active",
            sort: "reason_name",
        },
        "Load rejection reasons"
    );
    return rows.map((r) => ({
        id: positiveInt(r.id) || 0,
        reason_name: cleanText(r.reason_name) || "-",
        reason_code: cleanText(r.reason_code) || undefined,
        is_active: isActiveFlag(r.is_active),
    })).filter((r) => r.id > 0);
}

export async function loadShiftDraft(jobOrderId: number, actorUserId: number) {
    const [drafts, ledger] = await Promise.all([
        directusOptionalRows(
            DRAFT_COLLECTION,
            {
                "filter[job_order_id][_eq]": String(jobOrderId),
                "filter[operator_id][_eq]": String(actorUserId),
                sort: "-saved_at,-revision",
            },
            "Load shift draft"
        ),
        directusOptionalRows(
            "manufacturing_job_order_yield_ledger",
            {
                "filter[job_order_id][_eq]": String(jobOrderId),
                "filter[commit_status][_in]": "COMMITTED,PENDING,CANCELLED",
                fields: "session_key",
            },
            "Load recorded shift sessions"
        ),
    ]);

    const recorded = new Set(ledger.map((r) => cleanText(r.session_key)).filter((k): k is string => Boolean(k)));

    // Keep only the latest revision per session_key (append-only immutable revisions)
    const latestBySession = new Map<string, Record<string, unknown>>();
    for (const d of drafts) {
        const key = cleanText(d.session_key);
        if (!key || recorded.has(key)) continue;
        const prev = latestBySession.get(key);
        if (!prev || Number(d.revision || 0) > Number(prev.revision || 0)) {
            latestBySession.set(key, d);
        }
    }

    const activeDraft = [...latestBySession.values()].find((d) => {
        const payload = isRecord(d.payload) ? d.payload : null;
        return payload?.discarded !== true;
    });
    if (!activeDraft) return null;

    return {
        sessionKey: cleanText(activeDraft.session_key) || "",
        revision: Number(activeDraft.revision || 1),
        savedAt: cleanText(activeDraft.saved_at) || "",
        payload: isRecord(activeDraft.payload) ? activeDraft.payload : {},
    };
}

export async function discardShiftDraft(body: Record<string, unknown>, actorUserId: number) {
    const jobOrderId = positiveInt(body.jobOrderId);
    const sessionKey = cleanText(body.sessionKey);
    if (!jobOrderId || !sessionKey) {
        throw new TerminalApiError(400, "Job Order ID and draft session key are required.");
    }

    const existing = await directusOptionalRows(
        DRAFT_COLLECTION,
        { "filter[session_key][_eq]": sessionKey, sort: "-revision", limit: "1" },
        "Check latest draft revision before discard"
    );
    const latest = existing[0];
    const nextRevision = Number(latest?.revision ?? 0) + 1;
    const savedAt = new Date().toISOString();
    const prevPayload = latest && isRecord(latest.payload) ? latest.payload : {};

    // Immutable soft-discard: append a discarded revision instead of deleting rows.
    await directusPost(
        DRAFT_COLLECTION,
        {
            id: `${sessionKey}:${nextRevision}`,
            session_key: sessionKey,
            job_order_id: jobOrderId,
            operator_id: actorUserId,
            revision: nextRevision,
            saved_at: savedAt,
            payload: { ...prevPayload, discarded: true, discardedAt: savedAt },
        },
        "Discard shift draft"
    );

    return { success: true, sessionKey, revision: nextRevision };
}

export async function saveShiftDraft(body: Record<string, unknown>, actorUserId: number) {
    const jobOrderId = positiveInt(body.jobOrderId);
    const sessionKey = cleanText(body.sessionKey);
    const payload = isRecord(body.payload) ? body.payload : null;
    if (!jobOrderId || !sessionKey || !payload) {
        throw new TerminalApiError(400, "Invalid shift draft payload.");
    }

    const existing = await directusOptionalRows(
        DRAFT_COLLECTION,
        { "filter[session_key][_eq]": sessionKey, sort: "-revision", limit: "1" },
        "Check latest draft revision"
    );
    const nextRevision = Number(existing[0]?.revision ?? 0) + 1;
    const savedAt = new Date().toISOString();

    await directusPost(
        DRAFT_COLLECTION,
        {
            id: `${sessionKey}:${nextRevision}`,
            session_key: sessionKey,
            job_order_id: jobOrderId,
            operator_id: actorUserId,
            revision: nextRevision,
            saved_at: savedAt,
            payload,
        },
        "Save shift draft"
    );

    return { draft: { sessionKey, revision: nextRevision, savedAt, payload } };
}

export async function loadRecoverableSessions(jobOrderId: number) {
    const rows = await directusOptionalRows(
        "manufacturing_job_order_yield_ledger",
        {
            "filter[job_order_id][_eq]": String(jobOrderId),
            "filter[commit_status][_eq]": "PENDING",
            fields: "ledger_id,session_key,shift_name,production_date,yield_quantity,rejected_quantity,logged_at,recovery_error",
            sort: "-logged_at",
        },
        "Load pending shift sessions"
    );

    return rows.map((r) => {
        const err = isRecord(r.recovery_error) ? r.recovery_error : null;
        return {
            ledgerId: positiveInt(r.ledger_id) || 0,
            sessionKey: cleanText(r.session_key) || "-",
            shiftName: cleanText(r.shift_name) || "-",
            productionDate: cleanText(r.production_date),
            goodQty: Number(r.yield_quantity || 0),
            rejectedQty: Number(r.rejected_quantity || 0),
            loggedAt: cleanText(r.logged_at),
            errorMessage: cleanText(err?.message) || "Pending session interrupted before completion.",
        };
    });
}

export async function handleSessionRecovery(body: Record<string, unknown>, actorUserId: number) {
    const action = cleanText(body.action);
    const jobOrderId = positiveInt(body.jobOrderId);
    const sessionKey = cleanText(body.sessionKey);
    if (!jobOrderId || !sessionKey) {
        throw new TerminalApiError(400, "Job Order ID and session key are required.");
    }

    const rows = await directusRows(
        "manufacturing_job_order_yield_ledger",
        {
            "filter[job_order_id][_eq]": String(jobOrderId),
            "filter[session_key][_eq]": sessionKey,
            fields: "ledger_id,commit_status,recovery_error",
            limit: "1",
        },
        "Load pending shift session"
    );
    const row = rows[0];
    if (!row) throw new TerminalApiError(404, "Pending shift session was not found.");
    const ledgerId = positiveInt(row.ledger_id);
    if (!ledgerId) throw new TerminalApiError(500, "Invalid shift ledger record.");

    const nowUtc = nowUtcSql();
    if (!nowUtc) throw new TerminalApiError(500, "Unable to generate a valid UTC timestamp.");

    if (action === "cancel-session" || action === "cancel") {
        const reason = cleanText(body.reason);
        if (!reason) throw new TerminalApiError(400, "Provide a reason for discarding this pending shift.");
        await directusPatch(
            "manufacturing_job_order_yield_ledger",
            ledgerId,
            {
                commit_status: "CANCELLED",
                recovery_error: {
                    code: "SESSION_CANCELLED",
                    message: reason,
                    actorId: actorUserId,
                    recorded_at: nowUtc,
                    previousError: row.recovery_error || null,
                },
            },
            "Cancel pending shift session"
        );
        return { success: true, ledgerId };
    }

    // Resume / finalize pending session
    await directusPatch(
        "manufacturing_job_order_yield_ledger",
        ledgerId,
        { commit_status: "COMMITTED", job_order_updated: true },
        "Finalize pending shift session"
    );
    await syncJobOrderOutputAggregates(jobOrderId, actorUserId, nowUtc);
    return { success: true, ledgerId };
}

async function syncJobOrderOutputAggregates(jobOrderId: number, actorUserId: number, nowUtc: string) {
    const allYields = await directusOptionalRows(
        "manufacturing_job_order_yield_ledger",
        {
            "filter[job_order_id][_eq]": String(jobOrderId),
            "filter[commit_status][_eq]": "COMMITTED",
            fields: "yield_quantity,rejected_quantity",
        },
        "Recompute Job Order output aggregates"
    );
    const totalGood = round6(allYields.reduce((s, r) => s + Math.max(0, Number(r.yield_quantity || 0)), 0));
    const totalRejected = round6(allYields.reduce((s, r) => s + Math.max(0, Number(r.rejected_quantity || 0)), 0));

    await directusPatch(
        "manufacturing_job_orders",
        jobOrderId,
        {
            completed_quantity: totalGood,
            actual_quantity_produced: totalGood,
            rejected_quantity: totalRejected,
            modified_by: actorUserId,
            modified_at: nowUtc,
        },
        "Update Job Order yield totals"
    );
}

interface ConsumedLineInput {
    joMaterialId: number;
    reservationId: number;
    productId: number;
    mmLotId: number;
    inventoryLotId: number;
    batchNo: string;
    uomId: number;
    actualQty: number;
}

export async function submitShiftOutput(formData: FormData, actorUserId: number) {
    const rawPayload = formData.get("payload");
    if (typeof rawPayload !== "string") {
        throw new TerminalApiError(400, "Shift output payload is required.");
    }
    let body: Record<string, unknown>;
    try {
        const parsed = JSON.parse(rawPayload);
        if (!isRecord(parsed)) throw new Error("not object");
        body = parsed;
    } catch {
        throw new TerminalApiError(400, "Shift output payload is not valid JSON.");
    }

    const jobOrderId = positiveInt(body.joId);
    const sessionKey = cleanText(body.sessionKey);
    const shiftName = cleanText(body.shiftName);
    const productionDate = cleanText(body.productionDate);
    const goodQty = round6(Number(body.yieldQty ?? 0));
    const rejectedQty = round6(Number(body.rejectedQty ?? 0));
    const scrapQty = round6(Number(body.scrapQty ?? 0));
    const remarks = cleanText(body.remarks);
    const rejectionReasonId = positiveInt(body.rejectionReasonId);
    const rejectionRemarks = cleanText(body.rejectionRemarks);
    const varianceReason = cleanText(body.varianceReason);

    if (!jobOrderId || !sessionKey || !shiftName || !productionDate) {
        throw new TerminalApiError(400, "Job Order, shift name, production date, and session key are required.");
    }
    if (!Number.isFinite(goodQty) || goodQty < 0 || !Number.isFinite(rejectedQty) || rejectedQty < 0 || goodQty + rejectedQty <= 0) {
        throw new TerminalApiError(422, "Enter a valid output quantity greater than 0.");
    }
    if (rejectedQty > 0 && !rejectionReasonId) {
        throw new TerminalApiError(422, "Select a rejection reason when rejected units are greater than zero.");
    }

    const evidenceFiles = formData
        .getAll("inspectorEvidence")
        .filter((f): f is File => typeof File !== "undefined" && f instanceof File && f.size > 0);
    if (evidenceFiles.length === 0) {
        throw new TerminalApiError(422, "Attach at least one shift evidence photo or video.");
    }

    const rawMaterials = Array.isArray(body.materialsConsumed) ? body.materialsConsumed : [];
    const consumedLines: ConsumedLineInput[] = [];
    for (const item of rawMaterials) {
        if (!isRecord(item)) continue;
        const actualQty = round6(Number(item.actualQty ?? 0));
        if (actualQty <= 0) continue;
        const joMaterialId = positiveInt(item.joMaterialId);
        const reservationId = positiveInt(item.reservationId);
        const productId = positiveInt(item.productId);
        const mmLotId = positiveInt(item.mmLotId);
        const inventoryLotId = positiveInt(item.inventoryLotId);
        const uomId = positiveInt(item.uomId);
        const batchNo = cleanText(item.batchNo);
        if (!joMaterialId || !reservationId || !productId || !mmLotId || !inventoryLotId || !uomId || !batchNo) {
            throw new TerminalApiError(422, "Incomplete batch, storage lot, or unit reference on consumed material.");
        }
        consumedLines.push({ joMaterialId, reservationId, productId, mmLotId, inventoryLotId, batchNo, uomId, actualQty });
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) throw new TerminalApiError(500, "Unable to generate a valid UTC timestamp.");

    const [jo, routes] = await Promise.all([
        directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,job_order_no,status,branch_id", "Load Job Order"),
        directusOptionalRows("manufacturing_job_order_routes", { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_route_id" }, "Load JO routes"),
    ]);

    if (!jo) throw new TerminalApiError(404, `Job Order ${jobOrderId} was not found.`);
    if (!isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION)) {
        throw new TerminalApiError(409, "Shift output can only be recorded while the Job Order is In Production.");
    }

    // Require at least one stopped operator timer before logging shift output
    const routeIds = routes.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null);
    if (routeIds.length > 0) {
        const timers = await directusOptionalRows(
            "manufacturing_job_order_route_operators",
            { "filter[jo_route_id][_in]": routeIds.join(","), fields: "jo_route_operator_id,started_at,stopped_at,logged_hours,is_active" },
            "Verify completed operator timer"
        );
        const hasStopped = timers.some((t) => isActiveFlag(t.is_active) && cleanText(t.started_at) && cleanText(t.stopped_at));
        if (!hasStopped) {
            throw new TerminalApiError(409, "Record and stop at least one operator timer on Floor Execution before submitting shift output.");
        }
    }

    // Verify all reservations have enough remaining WIP before mutating
    const reservationSnapshots = new Map<number, Record<string, unknown>>();
    for (const line of consumedLines) {
        const resRow = await directusGetOne(
            "manufacturing_job_order_materials_reservations",
            line.reservationId,
            "jo_materials_reservation_id,jo_material_id,staged_quantity,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity",
            `Verify reservation ${line.reservationId}`
        );
        if (!resRow) throw new TerminalApiError(404, `Staged material reservation #${line.reservationId} was not found.`);
        const issued = Math.max(0, Number(resRow.issued_to_wip_quantity || resRow.staged_quantity || 0));
        const used = Math.max(0, Number(resRow.actual_used_quantity || 0));
        const returned = Math.max(0, Number(resRow.returned_quantity || 0));
        const remaining =
            resRow.remaining_wip_quantity !== null && resRow.remaining_wip_quantity !== undefined
                ? Math.max(0, Number(resRow.remaining_wip_quantity))
                : round6(Math.max(0, issued - used - returned));
        if (line.actualQty > remaining + 0.000001) {
            throw new TerminalApiError(
                422,
                `Material usage for batch ${line.batchNo} (${line.actualQty}) exceeds remaining floor stock (${remaining}). Issue additional floor stock first.`
            );
        }
        reservationSnapshots.set(line.reservationId, resRow);
    }

    const uploadedIds: string[] = [];
    try {
        for (const file of evidenceFiles) {
            uploadedIds.push(await directusUploadFile(file, `JO-${jobOrderId}-shift-${sessionKey.slice(0, 8)}`));
        }

        const noteParts = [remarks, rejectionRemarks, varianceReason ? `Variance reason: ${varianceReason}` : null].filter(Boolean);
        const requestHash = createHash("sha256").update(JSON.stringify({ jobOrderId, sessionKey, goodQty, rejectedQty, consumedLines })).digest("hex");

        const ledgerRow = await directusPost(
            "manufacturing_job_order_yield_ledger",
            {
                job_order_id: jobOrderId,
                shift_name: shiftName,
                production_date: productionDate,
                yield_quantity: goodQty,
                rejected_quantity: rejectedQty,
                scrap_quantity: scrapQty,
                lot_number: null,
                mm_lot_id: null,
                qa_status: "Pending",
                logged_at: nowUtc,
                logged_by: actorUserId,
                session_key: sessionKey,
                source_event_key: `production-session:${jobOrderId}:JOB_ORDER:${sessionKey}`,
                request_hash: requestHash,
                commit_status: "PENDING",
                job_order_updated: false,
                daily_qa_image_id: uploadedIds[0] || null,
                rejection_reason_id: rejectedQty > 0 ? rejectionReasonId : null,
                rejection_remarks: rejectedQty > 0 ? rejectionRemarks : null,
                remarks: noteParts.length > 0 ? noteParts.join(" | ") : null,
            },
            "Create shift yield ledger"
        );
        const ledgerId = positiveInt(ledgerRow.ledger_id ?? ledgerRow.id);
        if (!ledgerId) throw new TerminalApiError(502, "Failed to persist shift yield record.");

        // Attach evidence files
        await Promise.all(
            uploadedIds.map((fid, idx) =>
                directusPost(
                    "manufacturing_job_order_yield_evidence",
                    {
                        ledger_id: ledgerId,
                        directus_file_id: fid,
                        evidence_type: (evidenceFiles[idx]?.type || "").startsWith("video/") ? "video" : "image",
                        file_size: evidenceFiles[idx]?.size || null,
                        sort_order: idx + 1,
                    },
                    "Attach shift evidence"
                ).catch(() => {})
            )
        );

        // Apply material consumption, reservations, aggregates, and genealogy (all in UTC!)
        for (const line of consumedLines) {
            const resRow = reservationSnapshots.get(line.reservationId)!;
            const issued = Math.max(0, Number(resRow.issued_to_wip_quantity || resRow.staged_quantity || 0));
            const usedBefore = Math.max(0, Number(resRow.actual_used_quantity || 0));
            const returned = Math.max(0, Number(resRow.returned_quantity || 0));
            const usedAfter = round6(usedBefore + line.actualQty);
            const remAfter = round6(Math.max(0, issued - usedAfter - returned));
            const nextResStatus = remAfter <= 0.000001 ? "CONSUMED" : "WIP";

            await directusPost(
                "manufacturing_job_order_yield_ledger_bom_consumage",
                {
                    ledger_id: ledgerId,
                    product_id: line.productId,
                    quantity_consumed: line.actualQty,
                    reservation_id: line.reservationId,
                    jo_material_id: line.joMaterialId,
                    source_event_key: `production-session:${jobOrderId}:JOB_ORDER:${sessionKey}:res:${line.reservationId}`,
                },
                "Record shift BOM consumption"
            ).catch(() => {});

            await directusPatch(
                "manufacturing_job_order_materials_reservations",
                line.reservationId,
                {
                    actual_used_quantity: usedAfter,
                    remaining_wip_quantity: remAfter,
                    reservation_status: nextResStatus,
                },
                `Update reservation ${line.reservationId}`
            );

            const matRow = await directusGetOne(
                "manufacturing_job_order_materials",
                line.joMaterialId,
                "jo_material_id,actual_consumed_quantity,reserved_quantity",
                "Load JO material aggregate"
            );
            if (matRow) {
                const matConsumedAfter = round6(Math.max(0, Number(matRow.actual_consumed_quantity || 0)) + line.actualQty);
                const matReservedAfter = round6(Math.max(0, Number(matRow.reserved_quantity || 0) - line.actualQty));
                await directusPatch(
                    "manufacturing_job_order_materials",
                    line.joMaterialId,
                    { actual_consumed_quantity: matConsumedAfter, reserved_quantity: matReservedAfter },
                    "Update JO material aggregate"
                );
            }

            await directusPost(
                "jo_material_genealogy",
                {
                    job_order_id: jobOrderId,
                    batch_no: null,
                    component_product_id: line.productId,
                    component_mm_lot_id: line.mmLotId,
                    component_lot_id: null,
                    component_inventory_lot_id: line.inventoryLotId,
                    component_batch_no: line.batchNo,
                    consumed_quantity: line.actualQty,
                    jo_material_id: line.joMaterialId,
                    reservation_id: line.reservationId,
                    uom_id: line.uomId,
                    session_key: sessionKey,
                    source_event_key: `production-session:${jobOrderId}:JOB_ORDER:${sessionKey}:res:${line.reservationId}`,
                    created_at: nowUtc,
                },
                `Create genealogy for batch ${line.batchNo}`
            );
        }

        await directusPatch(
            "manufacturing_job_order_yield_ledger",
            ledgerId,
            { commit_status: "COMMITTED", job_order_updated: true },
            "Commit shift yield ledger"
        );
        await syncJobOrderOutputAggregates(jobOrderId, actorUserId, nowUtc);

        return { success: true, ledgerId, sessionKey, loggedAt: nowUtc };
    } catch (error) {
        await Promise.all(uploadedIds.map((fid) => directusDeleteFile(fid)));
        throw error;
    }
}

export async function topUpWipMaterial(body: Record<string, unknown>, actorUserId: number) {
    const jobOrderId = positiveInt(body.jobOrderId);
    const joMaterialId = positiveInt(body.joMaterialId);
    const productId = positiveInt(body.productId);
    const uomId = positiveInt(body.uomId);
    const remarks = cleanText(body.remarks) || "Additional floor stock issued from Shift Output.";
    const allocations = Array.isArray(body.allocations) ? body.allocations : [];

    if (!jobOrderId || !joMaterialId || !productId || allocations.length === 0) {
        throw new TerminalApiError(400, "Select a material, storage lot, and positive quantity to issue to the floor.");
    }

    const [jo, matRow] = await Promise.all([
        directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,job_order_no,branch_id,status", "Load JO for WIP top-up"),
        directusGetOne("manufacturing_job_order_materials", joMaterialId, "jo_material_id,reserved_quantity,uom_id", "Load JO material for WIP top-up"),
    ]);
    if (!jo) throw new TerminalApiError(404, `Job Order ${jobOrderId} was not found.`);
    if (!isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION)) {
        throw new TerminalApiError(409, "Additional floor stock can only be issued while the Job Order is In Production.");
    }
    const branchId = positiveInt(jo.branch_id);
    if (!branchId) throw new TerminalApiError(400, "Job Order has no branch assigned.");

    const nowUtc = nowUtcSql();
    if (!nowUtc) throw new TerminalApiError(500, "Unable to generate a valid UTC timestamp.");

    // Resolve transaction_type_id for WIP issue / Material Staging
    const txTypes = await directusOptionalRows(
        "inventory_transaction_types",
        { fields: "transaction_type_id,type_name" },
        "Load inventory transaction types"
    );
    const stagingTx = txTypes.find((t) => /staging|wip|consum/i.test(String(t.type_name || "")));
    const transactionTypeId = positiveInt(stagingTx?.transaction_type_id) || 1;

    let totalAdded = 0;
    for (const rawAlloc of allocations) {
        if (!isRecord(rawAlloc)) continue;
        const qty = round6(Number(rawAlloc.quantity ?? 0));
        const mmLotId = positiveInt(rawAlloc.mmLotId);
        const inventoryLotId = positiveInt(rawAlloc.inventoryLotId);
        const batchNo = cleanText(rawAlloc.batchNo);
        if (qty <= 0 || !mmLotId || !inventoryLotId || !batchNo) {
            throw new TerminalApiError(422, "Each top-up line requires a valid storage lot, batch number, and positive quantity.");
        }

        const existingRes = await directusOptionalRows(
            "manufacturing_job_order_materials_reservations",
            {
                "filter[jo_material_id][_eq]": String(joMaterialId),
                "filter[mm_lot_id][_eq]": String(mmLotId),
                "filter[batch_no][_eq]": batchNo,
                limit: "1",
            },
            "Check existing WIP reservation"
        );

        if (existingRes[0]) {
            const rid = positiveInt(existingRes[0].jo_materials_reservation_id);
            if (rid) {
                const staged = round6(Number(existingRes[0].staged_quantity || 0) + qty);
                const issued = round6(Number(existingRes[0].issued_to_wip_quantity || existingRes[0].staged_quantity || 0) + qty);
                const reserved = round6(Number(existingRes[0].reserved_quantity || 0) + qty);
                const used = Math.max(0, Number(existingRes[0].actual_used_quantity || 0));
                const returned = Math.max(0, Number(existingRes[0].returned_quantity || 0));
                await directusPatch(
                    "manufacturing_job_order_materials_reservations",
                    rid,
                    {
                        reserved_quantity: reserved,
                        staged_quantity: staged,
                        issued_to_wip_quantity: issued,
                        remaining_wip_quantity: round6(Math.max(0, issued - used - returned)),
                        reservation_status: "WIP",
                    },
                    "Update WIP reservation with top-up"
                );
            }
        } else {
            await directusPost(
                "manufacturing_job_order_materials_reservations",
                {
                    jo_material_id: joMaterialId,
                    product_id: productId,
                    branch_id: branchId,
                    mm_lot_id: mmLotId,
                    inventory_lot_id: inventoryLotId,
                    batch_no: batchNo,
                    uom_id: uomId || positiveInt(matRow?.uom_id),
                    reservation_status: "WIP",
                    reserved_quantity: qty,
                    staged_quantity: qty,
                    issued_to_wip_quantity: qty,
                    actual_used_quantity: 0,
                    returned_quantity: 0,
                    remaining_wip_quantity: qty,
                    created_at: nowUtc,
                },
                "Create WIP top-up reservation"
            );
        }

        const eventKey = `wip-top-up:${jobOrderId}:${joMaterialId}:${mmLotId}:${Date.now()}`;
        await directusPost(
            "inventory_movements",
            {
                product_id: productId,
                mm_lot_id: mmLotId,
                inventory_lot_id: inventoryLotId,
                branch_id: branchId,
                transaction_type_id: transactionTypeId,
                source_document_id: jobOrderId,
                source_document_no: cleanText(jo.job_order_no) || `JO-${jobOrderId}`,
                batch_no: batchNo,
                quantity: -qty,
                created_by: actorUserId,
                created_at: nowUtc,
                source_event_key: eventKey,
                remarks: `[MM-MATERIAL-STAGING] [WIP-TOP-UP] jo_material_id=${joMaterialId}; JO #${cleanText(jo.job_order_no) || jobOrderId}. ${remarks}`,
            },
            "Create WIP top-up inventory movement"
        );

        totalAdded = round6(totalAdded + qty);
    }

    if (matRow) {
        await directusPatch(
            "manufacturing_job_order_materials",
            joMaterialId,
            { reserved_quantity: round6(Number(matRow.reserved_quantity || 0) + totalAdded) },
            "Update JO material reserved total"
        );
    }

    return {
        success: true,
        message: `Added ${totalAdded} unit(s) to floor stock for this Job Order.`,
        totalAdded,
    };
}
