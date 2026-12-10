import { nowUtcSql } from "@/lib/datetime";
import {
    isCancellableJobOrderStatus,
    isJobOrderStatus,
    JOB_ORDER_STATUS,
    normalizeJobOrderStatus,
} from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/shared/job-order-status";
import {
    cleanText,
    directusDeleteFile,
    directusFileUuid,
    directusGetOne,
    directusOptionalRows,
    directusPatch,
    directusPost,
    directusUploadFile,
    fetchProductsDescriptionMap,
    localFileProxyUrl,
    positiveInt,
    round6,
    TerminalApiError,
} from "./server-helpers";

export async function loadCancellationPreview(jobOrderId: number) {
    const jo = await directusGetOne(
        "manufacturing_job_orders",
        jobOrderId,
        "job_order_id,job_order_no,product_id,status,branch_id,cancellation_reason,cancellation_image_id",
        "Load Job Order for cancellation preview"
    );
    if (!jo) throw new TerminalApiError(404, `Job Order ${jobOrderId} was not found.`);

    const status = normalizeJobOrderStatus(jo.status) || cleanText(jo.status) || JOB_ORDER_STATUS.DRAFT;
    const matRows = await directusOptionalRows(
        "manufacturing_job_order_materials",
        { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_material_id,product_id,uom_id" },
        "Load JO materials for return preview"
    );
    const joMatIds = matRows.map((m) => positiveInt(m.jo_material_id)).filter((id): id is number => id !== null);
    const reservations = joMatIds.length > 0
        ? await directusOptionalRows(
            "manufacturing_job_order_materials_reservations",
            {
                "filter[jo_material_id][_in]": joMatIds.join(","),
                fields: "jo_materials_reservation_id,jo_material_id,product_id,branch_id,mm_lot_id,inventory_lot_id,batch_no,uom_id,reservation_status,staged_quantity,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity,staging_bin",
            },
            "Load reservations for material return preview"
        )
        : [];

    const productIds = new Set<number>();
    const mainProdId = positiveInt(jo.product_id);
    if (mainProdId) productIds.add(mainProdId);
    for (const m of matRows) {
        const pid = positiveInt(m.product_id);
        if (pid) productIds.add(pid);
    }

    const mmLotIds = [...new Set(reservations.map((r) => positiveInt(r.mm_lot_id)).filter((id): id is number => id !== null))];
    const [descMap, lotRows] = await Promise.all([
        fetchProductsDescriptionMap([...productIds]),
        mmLotIds.length > 0
            ? directusOptionalRows("mm_lots", { "filter[lot_id][_in]": mmLotIds.join(","), fields: "lot_id,lot_name" }, "Load lot names")
            : Promise.resolve([]),
    ]);

    const lotNameMap = new Map<number, string>();
    for (const l of lotRows) {
        const id = positiveInt(l.lot_id);
        const name = cleanText(l.lot_name);
        if (id && name) lotNameMap.set(id, name);
    }

    const matById = new Map<number, Record<string, unknown>>();
    for (const m of matRows) {
        const id = positiveInt(m.jo_material_id);
        if (id) matById.set(id, m);
    }

    const lines = reservations
        .map((r) => {
            const joMaterialId = positiveInt(r.jo_material_id) || 0;
            const mat = matById.get(joMaterialId);
            const productId = positiveInt(r.product_id) || positiveInt(mat?.product_id) || 0;
            const meta = descMap.get(productId);
            const mmLotId = positiveInt(r.mm_lot_id) || 0;
            const inventoryLotId = positiveInt(r.inventory_lot_id) || 0;
            const staged = Math.max(0, Number(r.staged_quantity || 0));
            const issued = Math.max(0, Number(r.issued_to_wip_quantity || 0));
            const used = Math.max(0, Number(r.actual_used_quantity || 0));
            const returned = Math.max(0, Number(r.returned_quantity || 0));
            const base = issued > 0 ? issued : staged;
            const remaining = round6(Math.max(0, base - used - returned));

            return {
                reservationId: positiveInt(r.jo_materials_reservation_id) || 0,
                joMaterialId,
                productId,
                productDescription: meta?.description ?? null,
                uomId: positiveInt(r.uom_id) || positiveInt(mat?.uom_id) || 0,
                uomShortcut: meta?.unitShortcut || "",
                branchId: positiveInt(r.branch_id) || positiveInt(jo.branch_id) || 1,
                mmLotId,
                lotName: mmLotId ? lotNameMap.get(mmLotId) || null : null,
                inventoryLotId,
                batchNo: cleanText(r.batch_no) || "-",
                sourceBin: cleanText(r.staging_bin) || "FLOOR-WIP",
                stagedQuantity: base,
                usedQuantity: used,
                alreadyReturnedQuantity: returned,
                returnQuantity: remaining,
            };
        })
        .filter((l) => l.returnQuantity > 0);

    const totalReturnQuantity = round6(lines.reduce((s, l) => s + l.returnQuantity, 0));
    const canCancel = isCancellableJobOrderStatus(status);
    const canReturnLeftovers = isJobOrderStatus(
        status,
        JOB_ORDER_STATUS.ON_HOLD,
        JOB_ORDER_STATUS.QA_HOLD,
        JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
        JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
        JOB_ORDER_STATUS.FOR_CLOSING,
        JOB_ORDER_STATUS.CLOSED,
        JOB_ORDER_STATUS.CANCELLED
    );

    return {
        success: true,
        data: {
            jobOrderId,
            jobOrderNo: cleanText(jo.job_order_no) || `JO-${jobOrderId}`,
            productId: mainProdId,
            productDescription: mainProdId ? descMap.get(mainProdId)?.description ?? null : null,
            status,
            canCancel,
            canReturnLeftovers,
            cancellationReason: cleanText(jo.cancellation_reason),
            cancellationImageUrl: localFileProxyUrl(directusFileUuid(jo.cancellation_image_id)),
            totalReturnQuantity,
            lines,
        },
    };
}

export async function executeCancelOrReturn(
    jobOrderId: number,
    body: Record<string, unknown>,
    evidenceFile: File | null,
    actorUserId: number
) {
    const action = cleanText(body.action);
    const reason = cleanText(body.reason) || "";
    if (!action || !["cancel-and-return", "return-materials"].includes(action)) {
        throw new TerminalApiError(400, "Specify cancel-and-return or return-materials.");
    }

    const preview = await loadCancellationPreview(jobOrderId);
    const data = preview.data;

    if (action === "cancel-and-return") {
        if (!data.canCancel) {
            throw new TerminalApiError(409, `Job Order ${data.jobOrderNo} cannot be cancelled in status "${data.status}".`);
        }
        if (!reason) throw new TerminalApiError(400, "Provide a cancellation reason.");
        if (!evidenceFile) throw new TerminalApiError(422, "Attach photo or video evidence to cancel this order.");
    } else if (!data.canReturnLeftovers) {
        throw new TerminalApiError(409, `Unused materials cannot be returned while the order is "${data.status}".`);
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) throw new TerminalApiError(500, "Unable to generate a valid UTC timestamp.");

    const txTypes = await directusOptionalRows(
        "inventory_transaction_types",
        { fields: "transaction_type_id,type_name" },
        "Load inventory transaction types for return"
    );
    const returnTx = txTypes.find((t) => /return/i.test(String(t.type_name || "")));
    const transactionTypeId = positiveInt(returnTx?.transaction_type_id) || 2;

    let uploadedImageId: string | null = null;
    try {
        if (evidenceFile) {
            uploadedImageId = await directusUploadFile(evidenceFile, `JO-${jobOrderId}-cancel`);
        }

        // Return each unused staged/WIP reservation line back to warehouse stock
        for (const line of data.lines) {
            if (line.returnQuantity <= 0 || !line.reservationId) continue;

            const nextReturned = round6(line.alreadyReturnedQuantity + line.returnQuantity);
            await directusPatch(
                "manufacturing_job_order_materials_reservations",
                line.reservationId,
                {
                    returned_quantity: nextReturned,
                    remaining_wip_quantity: 0,
                    reservation_status: "RETURNED",
                },
                `Return reservation ${line.reservationId}`
            );

            await directusPost(
                "inventory_movements",
                {
                    product_id: line.productId,
                    mm_lot_id: line.mmLotId || null,
                    inventory_lot_id: line.inventoryLotId || null,
                    branch_id: line.branchId,
                    transaction_type_id: transactionTypeId,
                    source_document_id: jobOrderId,
                    source_document_no: data.jobOrderNo,
                    batch_no: line.batchNo,
                    quantity: line.returnQuantity,
                    created_by: actorUserId,
                    created_at: nowUtc,
                    source_event_key: `jo-return:${jobOrderId}:${line.reservationId}:${Date.now()}`,
                    remarks: `[MM-MATERIAL-RETURN] JO #${data.jobOrderNo} (${action}). ${reason || "Unused floor material returned to warehouse."}`,
                },
                `Record return movement for batch ${line.batchNo}`
            );
        }

        const nextStatus = action === "cancel-and-return" ? JOB_ORDER_STATUS.CANCELLED : data.status;

        if (action === "cancel-and-return") {
            await directusPatch(
                "manufacturing_job_orders",
                jobOrderId,
                {
                    status: JOB_ORDER_STATUS.CANCELLED,
                    cancelled_at: nowUtc,
                    cancelled_by: actorUserId,
                    cancellation_reason: reason,
                    cancellation_image_id: uploadedImageId,
                    modified_by: actorUserId,
                    modified_at: nowUtc,
                },
                "Cancel Job Order"
            );
        }

        const historyRow = await directusPost(
            "manufacturing_job_order_status_history",
            {
                job_order_id: jobOrderId,
                old_status: data.status,
                new_status: nextStatus,
                changed_by: actorUserId,
                changed_at: nowUtc,
                workflow_action: action,
                remarks: reason || `Returned ${data.totalReturnQuantity} unused material unit(s) to warehouse.`,
                evidence_image_id: uploadedImageId,
            },
            "Record cancellation/return history"
        );
        const historyId = positiveInt(historyRow.history_id ?? historyRow.id);
        if (historyId && uploadedImageId) {
            await directusPost(
                "manufacturing_job_order_status_history_evidence",
                { status_history_id: historyId, directus_file_id: uploadedImageId, sort_order: 1 },
                "Attach cancellation evidence"
            ).catch(() => {});
        }

        return {
            success: true,
            data: {
                jobOrderId,
                jobOrderNo: data.jobOrderNo,
                status: nextStatus,
                returnedLines: data.lines.length,
                totalReturnQuantity: data.totalReturnQuantity,
            },
        };
    } catch (error) {
        if (uploadedImageId) await directusDeleteFile(uploadedImageId);
        throw error;
    }
}
