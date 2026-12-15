import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { DIRECTUS_URL, headers } from "../_directus";
import { nowUtcSql } from "@/lib/datetime";
import { MaterialStagingAccessError, requireMaterialStagingAccess } from "../_module-access";
import {
    isJobOrderStatus,
    JOB_ORDER_STATUS,
    normalizeJobOrderStatus
} from "@/modules/manufacturing-management/overview-and-planning/material-staging-and-floor-holds/utils/job-order-status";
import {
    ALLOCATION_QUANTITY_EPSILON,
    getMaterialRequiredQuantity
} from "@/modules/manufacturing-management/overview-and-planning/material-staging-and-floor-holds/utils/allocation-quantity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QUANTITY_EPSILON = ALLOCATION_QUANTITY_EPSILON;

type DirectusRecord = Record<string, unknown>;

const pickSchema = z.object({
    job_order_id: z.number().int().positive(),
    idempotencyKey: z.string().trim().min(1).optional(),
    remarks: z.string().optional()
});

class MaterialStagingPickError extends Error {
    constructor(
        message: string,
        readonly status = 409,
        readonly code = "MATERIAL_STAGING_PICK_INVALID",
        readonly details?: Record<string, unknown>
    ) {
        super(message);
        this.name = "MaterialStagingPickError";
    }
}

function numericId(value: unknown, keys: string[] = []): number {
    if (value && typeof value === "object") {
        const record = value as DirectusRecord;
        for (const key of keys) {
            const nested = numericId(record[key], keys);
            if (nested > 0) return nested;
        }
        return numericId(record.id, []);
    }
    const parsed = Number(value ?? 0);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function quantity(value: unknown): number {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

function text(value: unknown): string {
    return String(value ?? "").trim();
}

function directusMessage(payload: unknown, fallback: string): string {
    if (!payload || typeof payload !== "object") return fallback;
    const record = payload as DirectusRecord;
    const errors = record.errors;
    if (Array.isArray(errors) && errors[0] && typeof errors[0] === "object") {
        const message = text((errors[0] as DirectusRecord).message);
        if (message) return message;
    }
    return text(record.message) || fallback;
}

async function directusRequest<T>(
    path: string,
    init: RequestInit,
    action: string,
    requireData = false
): Promise<T> {
    let response: Response;
    try {
        response = await fetch(`${DIRECTUS_URL}${path}`, {
            ...init,
            headers: { ...headers, ...(init.headers || {}) },
            cache: "no-store"
        });
    } catch {
        throw new MaterialStagingPickError(`${action} could not reach Directus.`, 503, "DIRECTUS_UNAVAILABLE");
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        throw new MaterialStagingPickError(
            `${action} failed: ${directusMessage(payload, `Directus returned HTTP ${response.status}`)}`,
            response.status === 409 ? 409 : response.status >= 400 && response.status < 500 ? response.status : 503,
            "DIRECTUS_REQUEST_FAILED"
        );
    }
    if (requireData && (!payload || typeof payload !== "object" || !("data" in payload))) {
        throw new MaterialStagingPickError(`${action} returned no data from Directus.`, 503, "DIRECTUS_INVALID_RESPONSE");
    }
    return (payload as DirectusRecord)?.data as T;
}

async function directusRows(path: string, action: string): Promise<DirectusRecord[]> {
    const data = await directusRequest<unknown>(path, { method: "GET" }, action, true);
    return Array.isArray(data) ? data as DirectusRecord[] : [];
}

function isLiveReservation(reservation: DirectusRecord): boolean {
    const status = text(reservation.reservation_status).toUpperCase();
    return status !== "RELEASED" && status !== "RETURNED" && status !== "CANCELLED";
}

function requestHash(jobOrderId: number, remarks: string): string {
    return createHash("sha256")
        .update(JSON.stringify({ action: "pick", jobOrderId, remarks }))
        .digest("hex");
}

async function assertFullStaging(jobOrder: DirectusRecord, jobOrderId: number): Promise<void> {
    const branchId = numericId(jobOrder.branch_id, ["branch_id", "id"]);
    if (!branchId) {
        throw new MaterialStagingPickError(
            "The Job Order cannot be marked as Picked without a branch assigned.",
            422,
            "JOB_ORDER_BRANCH_REQUIRED"
        );
    }

    const materials = await directusRows(
        `/items/manufacturing_job_order_materials?filter[job_order_id][_eq]=${jobOrderId}&fields=*&limit=-1`,
        "Load Job Order materials"
    );
    if (materials.length === 0) {
        throw new MaterialStagingPickError("Job Order has no material requirements to stage.", 422, "MATERIAL_REQUIREMENTS_MISSING");
    }

    const materialIds = materials.map(m => numericId(m.jo_material_id ?? m.id)).filter(id => id > 0);
    const reservations = materialIds.length > 0
        ? await directusRows(
            `/items/manufacturing_job_order_materials_reservations?filter[jo_material_id][_in]=${materialIds.join(",")}&fields=*&limit=-1`,
            "Load Job Order material reservations"
        )
        : [];

    const materialById = new Map(materials.map(m => [numericId(m.jo_material_id ?? m.id), m]));
    const stagedByMaterial = new Map<number, number>();
    const invalidReservations: Array<Record<string, unknown>> = [];

    for (const reservation of reservations) {
        if (!isLiveReservation(reservation)) continue;
        const matId = numericId(reservation.jo_material_id, ["jo_material_id", "id"]);
        const material = materialById.get(matId);
        const stagedQty = Math.max(0, quantity(reservation.staged_quantity));
        stagedByMaterial.set(matId, (stagedByMaterial.get(matId) || 0) + stagedQty);
        if (stagedQty <= QUANTITY_EPSILON) continue;

        const expectedProductId = material ? numericId(material.product_id, ["product_id", "id"]) : 0;
        const expectedUomId = material ? numericId(material.uom_id, ["unit_id", "id"]) : 0;
        const reservationProductId = numericId(reservation.product_id, ["product_id", "id"]);
        const reservationBranchId = numericId(reservation.branch_id, ["branch_id", "id"]);
        const reservationUomId = numericId(reservation.uom_id, ["unit_id", "id"]);
        const reservationMmLotId = numericId(reservation.mm_lot_id, ["lot_id", "id"]);
        const reservationInventoryLotId = numericId(reservation.inventory_lot_id, ["inventory_lot_id", "id"]);
        const reservationBatchNo = text(reservation.batch_no);

        const identityErrors = [
            !material ? "material" : "",
            !expectedProductId || reservationProductId !== expectedProductId ? "product" : "",
            reservationBranchId !== branchId ? "branch" : "",
            !expectedUomId || !reservationUomId || reservationUomId !== expectedUomId ? "uom" : "",
            !reservationMmLotId ? "mm_lot" : "",
            !reservationInventoryLotId ? "inventory_lot" : "",
            !reservationBatchNo ? "batch" : ""
        ].filter(Boolean);

        if (identityErrors.length > 0) {
            invalidReservations.push({
                reservationId: numericId(reservation.jo_materials_reservation_id ?? reservation.id),
                joMaterialId: matId,
                errors: identityErrors,
                stagedQuantity: stagedQty
            });
        }
    }

    if (invalidReservations.length > 0) {
        throw new MaterialStagingPickError(
            "The Job Order has staged material reservations with incomplete or mismatched branch, product, UOM, lot, inventory-lot, or batch identity.",
            422,
            "MATERIAL_STAGING_IDENTITY_MISMATCH",
            { reservations: invalidReservations }
        );
    }

    const incomplete = materials.map(material => {
        const matId = numericId(material.jo_material_id ?? material.id);
        const required = getMaterialRequiredQuantity(material);
        const staged = stagedByMaterial.get(matId) || 0;
        return {
            materialId: matId,
            productId: numericId(material.product_id, ["product_id", "id"]),
            required,
            staged
        };
    }).filter(item => item.required > 0 && item.staged + QUANTITY_EPSILON < item.required);

    if (incomplete.length > 0) {
        throw new MaterialStagingPickError(
            "The Job Order is only partially staged. Stage every required material before marking as Picked.",
            422,
            "MATERIAL_STAGING_INCOMPLETE",
            { incomplete }
        );
    }
}

export async function POST(request: Request) {
    try {
        const { userId: actorUserId } = await requireMaterialStagingAccess();
        const parsed = pickSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) {
            return NextResponse.json(
                { success: false, error: "Invalid pick request parameters.", details: parsed.error.flatten().fieldErrors },
                { status: 400 }
            );
        }

        const { job_order_id: jobOrderId, remarks: rawRemarks } = parsed.data;
        const remarks = text(rawRemarks);
        const idempotencyKey = parsed.data.idempotencyKey || `workflow:pick:${jobOrderId}:${Date.now()}`;
        const hash = requestHash(jobOrderId, remarks);

        // Idempotency check against status history
        const existingHistory = await directusRows(
            `/items/manufacturing_job_order_status_history?filter[event_key][_eq]=${encodeURIComponent(idempotencyKey)}&fields=history_id,job_order_id,old_status,new_status,workflow_action,workflow_request_hash&limit=1`,
            "Check pick idempotency"
        );
        if (existingHistory.length > 0) {
            const historyRow = existingHistory[0];
            const historyJoId = numericId(historyRow.job_order_id, ["job_order_id", "id"]);
            const historyHash = text(historyRow.workflow_request_hash);
            if (historyJoId !== jobOrderId || (historyHash && historyHash !== hash)) {
                throw new MaterialStagingPickError(
                    "This idempotency key was already used for a different workflow request.",
                    409,
                    "WORKFLOW_IDEMPOTENCY_CONFLICT"
                );
            }
            return NextResponse.json({
                success: true,
                idempotent: true,
                message: "Job Order was already marked as Picked.",
                data: {
                    jobOrderId,
                    status: JOB_ORDER_STATUS.PICKED,
                    historyId: numericId(historyRow.history_id ?? historyRow.id) || null
                }
            });
        }

        const jobOrder = await directusRequest<DirectusRecord>(
            `/items/manufacturing_job_orders/${jobOrderId}?fields=*`,
            { method: "GET" },
            "Load Job Order",
            true
        );
        const jobOrderNo = text(jobOrder.job_order_no) || `JO-${jobOrderId}`;
        const previousStatus = normalizeJobOrderStatus(jobOrder.status);
        if (!previousStatus || !isJobOrderStatus(previousStatus, JOB_ORDER_STATUS.FOR_PICKING)) {
            throw new MaterialStagingPickError(
                `Job Order ${jobOrderNo} cannot be marked as Picked from status "${text(jobOrder.status) || "Unknown"}".`,
                409,
                "WORKFLOW_INVALID_TRANSITION"
            );
        }

        await assertFullStaging(jobOrder, jobOrderId);

        const now = nowUtcSql();
        await directusRequest(
            `/items/manufacturing_job_orders/${jobOrderId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    status: JOB_ORDER_STATUS.PICKED,
                    modified_at: jobOrder.modified_at ?? null,
                    picked_at: now,
                    picked_by: actorUserId
                })
            },
            `Update Job Order ${jobOrderNo} status`
        );

        try {
            const transitionRemarks = ["Workflow action: pick", remarks].filter(Boolean).join(" | ");
            const history = await directusRequest<DirectusRecord>(
                "/items/manufacturing_job_order_status_history?fields=history_id",
                {
                    method: "POST",
                    body: JSON.stringify({
                        job_order_id: jobOrderId,
                        old_status: previousStatus,
                        new_status: JOB_ORDER_STATUS.PICKED,
                        event_key: idempotencyKey,
                        workflow_action: "pick",
                        workflow_request_hash: hash,
                        changed_by: actorUserId,
                        changed_at: now,
                        remarks: transitionRemarks
                    })
                },
                "Record Job Order pick history",
                true
            );
            return NextResponse.json({
                success: true,
                idempotent: false,
                message: `Job Order ${jobOrderNo} marked as Picked.`,
                data: {
                    jobOrderId,
                    jobOrderNo,
                    previousStatus,
                    status: JOB_ORDER_STATUS.PICKED,
                    historyId: numericId(history?.history_id ?? history?.id) || null
                }
            });
        } catch (historyError) {
            await directusRequest(
                `/items/manufacturing_job_orders/${jobOrderId}`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        status: previousStatus,
                        modified_at: jobOrder.modified_at ?? null,
                        picked_at: jobOrder.picked_at ?? null,
                        picked_by: jobOrder.picked_by ?? null
                    })
                },
                `Rollback Job Order ${jobOrderNo} status`
            ).catch(() => undefined);
            throw historyError;
        }
    } catch (error) {
        if (error instanceof MaterialStagingAccessError) {
            return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
        }
        if (error instanceof MaterialStagingPickError) {
            return NextResponse.json({ success: false, error: error.message, code: error.code, ...(error.details || {}) }, { status: error.status });
        }
        console.error("[Material Staging Pick API] Failed:", error);
        return NextResponse.json({ success: false, error: "Unable to mark Job Order as Picked." }, { status: 500 });
    }
}
