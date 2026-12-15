import { ensureConfiguredTimeZone, normalizeDbTimestamp, toDbDateTime } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/timezone";
import {
    CUSTODY_PURPOSE_LABELS,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.constants";
import type {
    CreatePurchaseRequestPayload,
    CustodyActionPayload,
    PartPatchPayload,
    PurchaseRequestPatchPayload,
    ReceiveDeliveryPayload,
    RegisterPartPayload,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.schema";
import type {
    CustodyDocLine,
    PurchaseRequest,
    PurchaseRequestAdjustment,
    PurchaseRequestAttachment,
    PurchaseRequestLine,
    PurchaseRequestLog,
    PurchaseRequestSignatories,
    PurchaseRequestSource,
    PurchaseRequestStatus,
    PurchaseRequestUrgency,
    ReceiptLine,
    SparePart,
    SparePartCustody,
    SparePartCustodyDoc,
    SparePartMovement,
    SparePartMovementKind,
    SparePartMovementType,
    SparePartReceipt,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import type {
    AuthenticatedActor,
    BreakdownTicket,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import {
    isPrOpen,
    prLineOutstanding,
    prTotals,
    suggestItemCode,
    todayYmd,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import {
    COLLECTIONS,
    createItem,
    deleteItem,
    type DirectusRecord,
    DirectusRepoError,
    fetchCollectionRows,
    fetchItemById,
    fetchOptionalRows,
    updateItem,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.repo";
import { BreakdownServiceError } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.service";

function isRecord(v: unknown): v is DirectusRecord {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
    return typeof v === "string" ? v.trim() : "";
}

function num(v: unknown, fallback = 0): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function nullableInt(v: unknown, nestedKeys: string[] = ["id"]): number | null {
    const raw = isRecord(v)
        ? nestedKeys.map((k) => v[k]).find((x) => x !== undefined && x !== null)
        : v;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function boolVal(v: unknown, defaultVal = false): boolean {
    if (v === undefined || v === null) return defaultVal;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") return v === "1" || v.toLowerCase() === "true";
    return defaultVal;
}

function toMysqlDateTime(date = new Date()): string { return toDbDateTime(date); }

function normalizeIso(v: unknown): string | null { return normalizeDbTimestamp(v); }

function parseJsonField<T>(v: unknown, fallback: T): T {
    if (v === null || v === undefined) return fallback;
    if (typeof v === "string") {
        try {
            return JSON.parse(v) as T;
        } catch {
            return fallback;
        }
    }
    return v as T;
}

function wrapSparePartError(err: unknown): never {
    if (err instanceof BreakdownServiceError) throw err;
    if (err instanceof DirectusRepoError) {
        if (
            err.status === 403 ||
            err.status === 404 ||
            /doesn't exist|not found|forbidden/i.test(err.responseBody)
        ) {
            throw new BreakdownServiceError(
                `Collection "${err.collection}" is not accessible in Directus. Ensure the 7 Phase 2 tables are exposed with read/write permissions.`,
                503,
                "SPARE_PARTS_SCHEMA_REQUIRED"
            );
        }
        throw new BreakdownServiceError(
            `Directus request failed for ${err.collection}: ${err.message}`,
            502,
            "DIRECTUS_ERROR"
        );
    }
    throw new BreakdownServiceError(
        err instanceof Error ? err.message : "Unexpected spare parts error",
        500,
        "INTERNAL_ERROR"
    );
}

function mapSparePart(row: DirectusRecord): SparePart | null {
    const id = nullableInt(row.id);
    if (!id) return null;
    const rawMachines = parseJsonField<unknown[]>(row.machine_ids_json, []);
    const machineIds = Array.isArray(rawMachines)
        ? rawMachines.map((x) => Number(x)).filter((n) => Number.isSafeInteger(n) && n > 0)
        : [];
    return {
        id,
        itemCode: str(row.item_code) || `PRT-${id}`,
        mfrPartNo: str(row.mfr_part_no),
        name: str(row.name),
        category: str(row.category) || "Other",
        unit: str(row.unit) || "pc",
        unitCost: num(row.unit_cost, 0),
        storeroomQty: Math.max(0, Math.round(num(row.storeroom_qty, 0))),
        maintainingLevel: Math.max(0, Math.round(num(row.maintaining_level, 0))),
        storageLocation: str(row.storage_location),
        supplierName: str(row.supplier_name),
        isGeneralUse: boolVal(row.is_general_use, false),
        machineIds,
        notes: str(row.notes),
        createdById: nullableInt(row.created_by_id),
        createdByName: str(row.created_by_name),
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
        updatedAt: normalizeIso(row.updated_at) || new Date().toISOString(),
    };
}

function mapCustody(row: DirectusRecord): SparePartCustody | null {
    const id = nullableInt(row.id);
    const partId = nullableInt(row.part_id);
    if (!id || !partId) return null;
    return {
        id,
        partId,
        technicianId: nullableInt(row.technician_id),
        technicianName: str(row.technician_name),
        qty: Math.max(0, Math.round(num(row.qty, 0))),
        lastIssuedAt: normalizeIso(row.last_issued_at),
        updatedAt: normalizeIso(row.updated_at) || new Date().toISOString(),
    };
}

function mapMovement(row: DirectusRecord): SparePartMovement | null {
    const id = nullableInt(row.id);
    const partId = nullableInt(row.part_id);
    if (!id || !partId) return null;
    const rawType = str(row.movement_type).toLowerCase();
    const movementType: SparePartMovementType =
        rawType === "in" || rawType === "memo" ? rawType : "out";
    const rawKind = str(row.movement_kind).toLowerCase();
    const validKinds: SparePartMovementKind[] = [
        "opening",
        "received",
        "used",
        "returned",
        "adjust",
        "issued",
        "custret",
    ];
    const movementKind: SparePartMovementKind = validKinds.includes(
        rawKind as SparePartMovementKind
    )
        ? (rawKind as SparePartMovementKind)
        : "used";
    return {
        id,
        partId,
        movementType,
        movementKind,
        qty: Math.max(0, Math.round(num(row.qty, 0))),
        unitCost:
            row.unit_cost !== null && row.unit_cost !== undefined && row.unit_cost !== ""
                ? num(row.unit_cost, 0)
                : null,
        refCode: str(row.ref_code),
        ticketId: nullableInt(row.ticket_id),
        assetId: nullableInt(row.asset_id),
        fromCustody: boolVal(row.from_custody, false),
        actorName: str(row.actor_name) || "System",
        issuedByName: str(row.issued_by_name) || null,
        note: str(row.note),
        movedAt: normalizeIso(row.moved_at) || new Date().toISOString(),
    };
}

function mapPurchaseRequest(row: DirectusRecord): PurchaseRequest | null {
    const id = nullableInt(row.id);
    if (!id) return null;
    const rawStatus = str(row.status).toLowerCase();
    const status: PurchaseRequestStatus =
        rawStatus === "partial" || rawStatus === "received" || rawStatus === "cancelled"
            ? rawStatus
            : "open";
    const rawSrc = str(row.source_type);
    const sourceType: PurchaseRequestSource =
        rawSrc === "Imported" || rawSrc === "Online" ? rawSrc : "Local";
    const rawUrg = str(row.urgency);
    const urgency: PurchaseRequestUrgency =
        rawUrg === "Urgent" || rawUrg === "Critical" ? rawUrg : "Normal";

    const lines = parseJsonField<PurchaseRequestLine[]>(row.lines_json, []);
    const adjustments = parseJsonField<PurchaseRequestAdjustment[]>(row.adjustments_json, []);
    const signatories = parseJsonField<PurchaseRequestSignatories>(row.signatories_json, {
        req: { name: str(row.requested_by_name), pos: "" },
        ver: { name: "", pos: "" },
        note: { name: "", pos: "" },
    });
    const attachments = parseJsonField<PurchaseRequestAttachment[]>(row.attachments_json, []);
    const logs = parseJsonField<PurchaseRequestLog[]>(row.logs_json, []);

    return {
        id,
        requestNo: str(row.request_no) || `PR-${id}`,
        status,
        supplierName: str(row.supplier_name),
        subtitle: str(row.subtitle) || "MAINTENANCE SPARE PARTS",
        requestDate: str(row.request_date).slice(0, 10),
        requestingDept: str(row.requesting_dept),
        sourceType,
        poRefNo: str(row.po_ref_no) || str(row.request_no),
        plannedPurchaseDate: str(row.planned_purchase_date).slice(0, 10),
        targetDeliveryDate: str(row.target_delivery_date).slice(0, 10),
        neededByDate: str(row.needed_by_date).slice(0, 10),
        urgency,
        paymentTerms: str(row.payment_terms),
        justification: str(row.justification),
        lines: Array.isArray(lines) ? lines : [],
        adjustments: Array.isArray(adjustments) ? adjustments : [],
        signatories,
        attachments: Array.isArray(attachments) ? attachments : [],
        logs: Array.isArray(logs) ? logs : [],
        requestedById: nullableInt(row.requested_by_id),
        requestedByName: str(row.requested_by_name),
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
        updatedAt: normalizeIso(row.updated_at) || new Date().toISOString(),
    };
}

function mapReceipt(row: DirectusRecord): SparePartReceipt | null {
    const id = nullableInt(row.id);
    if (!id) return null;
    const lines = parseJsonField<ReceiptLine[]>(row.lines_json, []);
    return {
        id,
        receiptNo: str(row.receipt_no) || `RCV-${id}`,
        supplierName: str(row.supplier_name),
        drNo: str(row.dr_no),
        poNo: str(row.po_no),
        purchaseRequestId: nullableInt(row.purchase_request_id),
        receivedDate: str(row.received_date).slice(0, 10),
        receivedById: nullableInt(row.received_by_id),
        receivedByName: str(row.received_by_name),
        lines: Array.isArray(lines) ? lines : [],
        note: str(row.note),
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
    };
}

function mapCustodyDoc(row: DirectusRecord): SparePartCustodyDoc | null {
    const id = nullableInt(row.id);
    if (!id) return null;
    const rawType = str(row.doc_type).toLowerCase();
    const docType: "issue" | "return" = rawType === "return" ? "return" : "issue";
    const rawPurpose = str(row.purpose).toLowerCase();
    const purpose =
        rawPurpose === "ticket" || rawPurpose === "pm" || rawPurpose === "standby"
            ? rawPurpose
            : null;
    const lines = parseJsonField<CustodyDocLine[]>(row.lines_json, []);
    return {
        id,
        docNo: str(row.doc_no) || `DOC-${id}`,
        docType,
        technicianId: nullableInt(row.technician_id),
        technicianName: str(row.technician_name),
        purpose,
        refCode: str(row.ref_code),
        ticketId: nullableInt(row.ticket_id),
        lines: Array.isArray(lines) ? lines : [],
        note: str(row.note),
        actorId: nullableInt(row.actor_id),
        actorName: str(row.actor_name),
        createdAt: normalizeIso(row.created_at) || new Date().toISOString(),
    };
}

function docPrefixYYMM(prefix: string, date = new Date()): string {
    const yy = String(date.getFullYear()).slice(2);
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${prefix}-${yy}${mm}-`;
}

async function generateMonthlyDocNo(
    collection: string,
    field: string,
    prefix: string,
    date = new Date()
): Promise<string> {
    const base = docPrefixYYMM(prefix, date);
    const rows = await fetchOptionalRows(collection, { fields: field, sort: "-id", limit: "200" });
    let maxSeq = 0;
    for (const r of rows) {
        const val = str(r[field]);
        if (val.startsWith(base)) {
            const tail = Number(val.slice(base.length));
            if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
        }
    }
    return `${base}${String(maxSeq + 1).padStart(3, "0")}`;
}

export async function fetchSparePartsSnapshot(): Promise<SparePartsSnapshot> {
    try {
        await ensureConfiguredTimeZone();
        const [
            partRows,
            custodyRows,
            moveRows,
            prRows,
            rcvRows,
            docRows,
            supplierRows,
        ] = await Promise.all([
            fetchCollectionRows(COLLECTIONS.SPARE_PARTS, { sort: "item_code" }),
            fetchCollectionRows(COLLECTIONS.SPARE_PART_CUSTODY, { sort: "technician_name" }),
            fetchCollectionRows(COLLECTIONS.SPARE_PART_MOVEMENTS, { sort: "moved_at" }),
            fetchCollectionRows(COLLECTIONS.PURCHASE_REQUESTS, { sort: "-created_at" }),
            fetchCollectionRows(COLLECTIONS.RECEIPTS, { sort: "-created_at" }),
            fetchCollectionRows(COLLECTIONS.CUSTODY_DOCS, { sort: "-created_at" }),
            fetchOptionalRows(COLLECTIONS.SUPPLIERS, { fields: "supplier_name,name", limit: "500" }),
        ]);

        const parts = partRows.map(mapSparePart).filter((x): x is SparePart => x !== null);
        const custody = custodyRows
            .map(mapCustody)
            .filter((x): x is SparePartCustody => x !== null && x.qty > 0);
        const movements = moveRows
            .map(mapMovement)
            .filter((x): x is SparePartMovement => x !== null);
        const purchaseRequests = prRows
            .map(mapPurchaseRequest)
            .filter((x): x is PurchaseRequest => x !== null);
        const receipts = rcvRows
            .map(mapReceipt)
            .filter((x): x is SparePartReceipt => x !== null);
        const custodyDocs = docRows
            .map(mapCustodyDoc)
            .filter((x): x is SparePartCustodyDoc => x !== null);

        const supplierSet = new Set<string>();
        for (const p of parts) if (p.supplierName) supplierSet.add(p.supplierName);
        for (const r of receipts) if (r.supplierName) supplierSet.add(r.supplierName);
        for (const pr of purchaseRequests) if (pr.supplierName) supplierSet.add(pr.supplierName);
        for (const s of supplierRows) {
            const name = str(s.supplier_name) || str(s.name);
            if (name) supplierSet.add(name);
        }

        return {
            parts,
            custody,
            movements,
            purchaseRequests,
            receipts,
            custodyDocs,
            suppliers: [...supplierSet].sort((a, b) => a.localeCompare(b)),
        };
    } catch (err) {
        wrapSparePartError(err);
    }
}

export async function registerSparePart(
    input: RegisterPartPayload,
    actor: AuthenticatedActor
): Promise<SparePart> {
    try {
        await ensureConfiguredTimeZone();
        if (!input.isGeneralUse && input.machineIds.length === 0) {
            throw new BreakdownServiceError(
                'Pick at least one machine this part is used on, or tick "General use".',
                400
            );
        }

        const existingRows = await fetchCollectionRows(COLLECTIONS.SPARE_PARTS, {
            fields: "id,item_code,category",
        });
        const existingParts = existingRows
            .map(mapSparePart)
            .filter((x): x is SparePart => x !== null);

        const itemCode = (
            input.itemCode.trim() || suggestItemCode(input.category, existingParts)
        ).toUpperCase();

        if (existingParts.some((p) => p.itemCode.toUpperCase() === itemCode)) {
            throw new BreakdownServiceError(`Item code ${itemCode} is already registered.`, 409);
        }

        const nowSql = toMysqlDateTime();
        const created = await createItem(COLLECTIONS.SPARE_PARTS, {
            item_code: itemCode,
            mfr_part_no: input.mfrPartNo || null,
            name: input.name,
            category: input.category,
            unit: input.unit,
            unit_cost: input.unitCost,
            storeroom_qty: input.openingStock,
            maintaining_level: input.maintainingLevel,
            storage_location: input.storageLocation || null,
            supplier_name: input.supplierName || null,
            is_general_use: input.isGeneralUse ? 1 : 0,
            machine_ids_json: input.isGeneralUse ? [] : input.machineIds,
            notes: input.notes || null,
            created_by_id: actor.id,
            created_by_name: actor.name,
            created_at: nowSql,
            updated_at: nowSql,
        });

        const partId = nullableInt(created.id);
        if (!partId) {
            throw new BreakdownServiceError("Failed to confirm created spare part.", 502);
        }

        if (input.openingStock > 0) {
            await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                part_id: partId,
                movement_type: "in",
                movement_kind: "opening",
                qty: input.openingStock,
                unit_cost: input.unitCost,
                ref_code: "OPENING",
                from_custody: 0,
                actor_name: actor.name,
                note: "Opening stock at registration",
                moved_at: nowSql,
            });
        }

        const reloaded = await fetchItemById(COLLECTIONS.SPARE_PARTS, partId);
        const mapped = reloaded ? mapSparePart(reloaded) : null;
        if (!mapped) throw new BreakdownServiceError("Could not reload registered part.", 502);
        return mapped;
    } catch (err) {
        wrapSparePartError(err);
    }
}

export async function patchSparePart(
    partId: number,
    input: PartPatchPayload,
    actor: AuthenticatedActor
): Promise<SparePart> {
    try {
        await ensureConfiguredTimeZone();
        const existingRow = await fetchItemById(COLLECTIONS.SPARE_PARTS, partId);
        const existing = existingRow ? mapSparePart(existingRow) : null;
        if (!existing) {
            throw new BreakdownServiceError("Spare part not found.", 404);
        }

        const nowSql = toMysqlDateTime();

        if (input.action === "adjust") {
            const diff = input.countedQty - existing.storeroomQty;
            if (diff === 0) {
                throw new BreakdownServiceError(
                    "The count matches the storeroom — nothing to adjust.",
                    400
                );
            }
            await updateItem(COLLECTIONS.SPARE_PARTS, partId, {
                storeroom_qty: input.countedQty,
                updated_at: nowSql,
            });
            await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                part_id: partId,
                movement_type: diff > 0 ? "in" : "out",
                movement_kind: "adjust",
                qty: Math.abs(diff),
                unit_cost: existing.unitCost,
                ref_code: "COUNT",
                from_custody: 0,
                actor_name: actor.name,
                note: `${input.reason}${input.note ? `: ${input.note}` : ""}`,
                moved_at: nowSql,
            });
        } else {
            if (!input.isGeneralUse && input.machineIds.length === 0) {
                throw new BreakdownServiceError(
                    'Pick at least one machine this part is used on, or tick "General use".',
                    400
                );
            }
            await updateItem(COLLECTIONS.SPARE_PARTS, partId, {
                mfr_part_no: input.mfrPartNo || null,
                name: input.name,
                category: input.category,
                unit: input.unit,
                unit_cost: input.unitCost,
                maintaining_level: input.maintainingLevel,
                storage_location: input.storageLocation || null,
                supplier_name: input.supplierName || null,
                is_general_use: input.isGeneralUse ? 1 : 0,
                machine_ids_json: input.isGeneralUse ? [] : input.machineIds,
                notes: input.notes || null,
                updated_at: nowSql,
            });
        }

        const reloaded = await fetchItemById(COLLECTIONS.SPARE_PARTS, partId);
        const mapped = reloaded ? mapSparePart(reloaded) : null;
        if (!mapped) throw new BreakdownServiceError("Could not reload updated part.", 502);
        return mapped;
    } catch (err) {
        wrapSparePartError(err);
    }
}

export async function createPurchaseRequest(
    input: CreatePurchaseRequestPayload,
    actor: AuthenticatedActor
): Promise<PurchaseRequest> {
    try {
        await ensureConfiguredTimeZone();
        if (input.targetDeliveryDate < input.plannedPurchaseDate) {
            throw new BreakdownServiceError(
                "Target delivery date cannot be before planned purchase date.",
                400
            );
        }
        if (input.neededByDate < input.plannedPurchaseDate) {
            throw new BreakdownServiceError(
                "Required / need date cannot be before planned purchase date.",
                400
            );
        }
        const totals = prTotals(input.lines, input.adjustments);
        if (totals.total < 0) {
            throw new BreakdownServiceError(
                "Total request cannot be below zero — check deductions.",
                400
            );
        }

        const existingPrs = await fetchOptionalRows(COLLECTIONS.PURCHASE_REQUESTS, {
            fields: "id,request_no",
        });
        if (
            existingPrs.some(
                (r) => str(r.request_no).toLowerCase() === input.requestNo.toLowerCase()
            )
        ) {
            throw new BreakdownServiceError(
                `Request no. ${input.requestNo} is already used.`,
                409
            );
        }

        const partRows = await fetchCollectionRows(COLLECTIONS.SPARE_PARTS, {
            fields: "id,item_code,unit",
        });
        const partMap = new Map<number, { itemCode: string; unit: string }>();
        for (const r of partRows) {
            const id = nullableInt(r.id);
            if (id) partMap.set(id, { itemCode: str(r.item_code), unit: str(r.unit) || "pc" });
        }

        const seenParts = new Set<number>();
        const lines: PurchaseRequestLine[] = input.lines.map((l) => {
            if (seenParts.has(l.partId)) {
                throw new BreakdownServiceError("A spare part cannot be listed twice on a request.", 400);
            }
            seenParts.add(l.partId);
            const p = partMap.get(l.partId);
            if (!p) throw new BreakdownServiceError(`Spare part #${l.partId} not found.`, 404);
            return {
                partId: l.partId,
                itemCode: p.itemCode,
                particular: l.particular,
                unit: p.unit,
                qty: l.qty,
                unitCost: l.unitCost,
                receivedQty: 0,
            };
        });

        const nowIso = new Date().toISOString();
        const nowSql = toMysqlDateTime();
        const created = await createItem(COLLECTIONS.PURCHASE_REQUESTS, {
            request_no: input.requestNo,
            status: "open",
            supplier_name: input.supplierName,
            subtitle: input.subtitle || "MAINTENANCE SPARE PARTS",
            request_date: input.requestDate,
            requesting_dept: input.requestingDept,
            source_type: input.sourceType,
            po_ref_no: input.poRefNo || input.requestNo,
            planned_purchase_date: input.plannedPurchaseDate,
            target_delivery_date: input.targetDeliveryDate,
            needed_by_date: input.neededByDate,
            urgency: input.urgency,
            payment_terms: input.paymentTerms,
            justification: input.justification,
            lines_json: lines,
            adjustments_json: input.adjustments,
            signatories_json: {
                ...input.signatories,
                req: { name: actor.name, pos: input.signatories.req.pos },
            },
            attachments_json: input.attachments,
            logs_json: [{ at: nowIso, text: `Requested by ${actor.name}` }],
            requested_by_id: actor.id,
            requested_by_name: actor.name,
            created_at: nowSql,
            updated_at: nowSql,
        });

        const id = nullableInt(created.id);
        if (!id) throw new BreakdownServiceError("Failed to confirm created purchase request.", 502);
        const reloaded = await fetchItemById(COLLECTIONS.PURCHASE_REQUESTS, id);
        const mapped = reloaded ? mapPurchaseRequest(reloaded) : null;
        if (!mapped) throw new BreakdownServiceError("Could not reload purchase request.", 502);
        return mapped;
    } catch (err) {
        wrapSparePartError(err);
    }
}

export async function patchPurchaseRequest(
    prId: number,
    input: PurchaseRequestPatchPayload,
    actor: AuthenticatedActor
): Promise<PurchaseRequest> {
    try {
        await ensureConfiguredTimeZone();
        const existingRow = await fetchItemById(COLLECTIONS.PURCHASE_REQUESTS, prId);
        const existing = existingRow ? mapPurchaseRequest(existingRow) : null;
        if (!existing) {
            throw new BreakdownServiceError("Purchase request not found.", 404);
        }

        const nowIso = new Date().toISOString();
        const nowSql = toMysqlDateTime();

        if (input.action === "cancel") {
            if (!isPrOpen(existing)) {
                throw new BreakdownServiceError(
                    "Only open or partially received requests can be cancelled.",
                    409
                );
            }
            const hasReceived = existing.lines.some((l) => l.receivedQty > 0);
            const logs: PurchaseRequestLog[] = [
                ...existing.logs,
                {
                    at: nowIso,
                    text: `${hasReceived ? "Remaining balance cancelled" : "Cancelled"} by ${actor.name} — ${input.reason}`,
                },
            ];
            await updateItem(COLLECTIONS.PURCHASE_REQUESTS, prId, {
                status: "cancelled",
                logs_json: logs,
                updated_at: nowSql,
            });
        } else {
            if (existing.status !== "open" || existing.lines.some((l) => l.receivedQty > 0)) {
                throw new BreakdownServiceError(
                    "Only an open request with nothing received yet can be edited.",
                    409
                );
            }
            if (input.targetDeliveryDate < input.plannedPurchaseDate) {
                throw new BreakdownServiceError(
                    "Target delivery date cannot be before planned purchase date.",
                    400
                );
            }
            if (input.neededByDate < input.plannedPurchaseDate) {
                throw new BreakdownServiceError(
                    "Required / need date cannot be before planned purchase date.",
                    400
                );
            }
            if (prTotals(input.lines, input.adjustments).total < 0) {
                throw new BreakdownServiceError(
                    "Total request cannot be below zero — check deductions.",
                    400
                );
            }

            if (input.requestNo.toLowerCase() !== existing.requestNo.toLowerCase()) {
                const others = await fetchOptionalRows(COLLECTIONS.PURCHASE_REQUESTS, {
                    fields: "id,request_no",
                });
                if (
                    others.some(
                        (r) =>
                            nullableInt(r.id) !== prId &&
                            str(r.request_no).toLowerCase() === input.requestNo.toLowerCase()
                    )
                ) {
                    throw new BreakdownServiceError(
                        `Request no. ${input.requestNo} is already used.`,
                        409
                    );
                }
            }

            const partRows = await fetchCollectionRows(COLLECTIONS.SPARE_PARTS, {
                fields: "id,item_code,unit",
            });
            const partMap = new Map<number, { itemCode: string; unit: string }>();
            for (const r of partRows) {
                const id = nullableInt(r.id);
                if (id) partMap.set(id, { itemCode: str(r.item_code), unit: str(r.unit) || "pc" });
            }

            const lines: PurchaseRequestLine[] = input.lines.map((l) => {
                const p = partMap.get(l.partId);
                if (!p) throw new BreakdownServiceError(`Spare part #${l.partId} not found.`, 404);
                return {
                    partId: l.partId,
                    itemCode: p.itemCode,
                    particular: l.particular,
                    unit: p.unit,
                    qty: l.qty,
                    unitCost: l.unitCost,
                    receivedQty: 0,
                };
            });

            const logs: PurchaseRequestLog[] = [...existing.logs];
            if (input.requestNo !== existing.requestNo) {
                logs.push({
                    at: nowIso,
                    text: `Request no. changed from ${existing.requestNo} to ${input.requestNo} by ${actor.name}`,
                });
            }
            logs.push({ at: nowIso, text: `Edited by ${actor.name}` });

            await updateItem(COLLECTIONS.PURCHASE_REQUESTS, prId, {
                request_no: input.requestNo,
                supplier_name: input.supplierName,
                subtitle: input.subtitle || "MAINTENANCE SPARE PARTS",
                request_date: input.requestDate,
                requesting_dept: input.requestingDept,
                source_type: input.sourceType,
                po_ref_no: input.poRefNo || input.requestNo,
                planned_purchase_date: input.plannedPurchaseDate,
                target_delivery_date: input.targetDeliveryDate,
                needed_by_date: input.neededByDate,
                urgency: input.urgency,
                payment_terms: input.paymentTerms,
                justification: input.justification,
                lines_json: lines,
                adjustments_json: input.adjustments,
                signatories_json: input.signatories,
                attachments_json: input.attachments,
                logs_json: logs,
                updated_at: nowSql,
            });
        }

        const reloaded = await fetchItemById(COLLECTIONS.PURCHASE_REQUESTS, prId);
        const mapped = reloaded ? mapPurchaseRequest(reloaded) : null;
        if (!mapped) throw new BreakdownServiceError("Could not reload purchase request.", 502);
        return mapped;
    } catch (err) {
        wrapSparePartError(err);
    }
}

export async function receiveDelivery(
    input: ReceiveDeliveryPayload,
    actor: AuthenticatedActor
): Promise<SparePartReceipt> {
    try {
        await ensureConfiguredTimeZone();
        const today = todayYmd();
        if (input.receivedDate > today) {
            throw new BreakdownServiceError("The date received cannot be in the future.", 400);
        }

        // Duplicate DR per supplier check
        const existingReceipts = await fetchOptionalRows(COLLECTIONS.RECEIPTS, {
            fields: "id,receipt_no,supplier_name,dr_no",
        });
        const dup = existingReceipts.find(
            (r) =>
                str(r.supplier_name).toLowerCase() === input.supplierName.toLowerCase() &&
                str(r.dr_no).toLowerCase() === input.drNo.toLowerCase()
        );
        if (dup) {
            throw new BreakdownServiceError(
                `DR ${input.drNo} from ${input.supplierName} is already recorded as ${str(dup.receipt_no)}.`,
                409
            );
        }

        let linkedPr: PurchaseRequest | null = null;
        if (input.purchaseRequestId) {
            const prRow = await fetchItemById(
                COLLECTIONS.PURCHASE_REQUESTS,
                input.purchaseRequestId
            );
            linkedPr = prRow ? mapPurchaseRequest(prRow) : null;
            if (!linkedPr) {
                throw new BreakdownServiceError("Linked purchase request not found.", 404);
            }
            if (!isPrOpen(linkedPr)) {
                throw new BreakdownServiceError(
                    "Cannot receive against a completed or cancelled purchase request.",
                    409
                );
            }
        }

        const partRows = await fetchCollectionRows(COLLECTIONS.SPARE_PARTS);
        const partById = new Map<number, SparePart>();
        for (const row of partRows) {
            const p = mapSparePart(row);
            if (p) partById.set(p.id, p);
        }

        const seenParts = new Set<number>();
        const receiptLines: ReceiptLine[] = [];
        for (const l of input.lines) {
            if (seenParts.has(l.partId)) {
                throw new BreakdownServiceError("A part cannot be listed twice on one receipt.", 400);
            }
            seenParts.add(l.partId);
            const part = partById.get(l.partId);
            if (!part) throw new BreakdownServiceError(`Spare part #${l.partId} not found.`, 404);

            if (linkedPr) {
                const prLine = linkedPr.lines.find((pl) => pl.partId === l.partId);
                if (!prLine) {
                    throw new BreakdownServiceError(
                        `${part.itemCode} is not on ${linkedPr.requestNo}.`,
                        400
                    );
                }
                const out = prLineOutstanding(prLine);
                if (l.qty > out) {
                    throw new BreakdownServiceError(
                        `Only ${out} ${part.unit} of ${part.itemCode} is outstanding on ${linkedPr.requestNo}.`,
                        400
                    );
                }
            }

            receiptLines.push({
                partId: part.id,
                itemCode: part.itemCode,
                partName: part.name,
                unit: part.unit,
                qty: l.qty,
                unitCost: l.unitCost,
            });
        }

        const receiptNo = await generateMonthlyDocNo(COLLECTIONS.RECEIPTS, "receipt_no", "RCV");
        const nowSql = toMysqlDateTime();
        const movedAtSql =
            input.receivedDate === today ? nowSql : `${input.receivedDate} 09:00:00`;

        const created = await createItem(COLLECTIONS.RECEIPTS, {
            receipt_no: receiptNo,
            supplier_name: input.supplierName,
            dr_no: input.drNo,
            po_no: input.poNo || null,
            purchase_request_id: linkedPr?.id ?? null,
            received_date: input.receivedDate,
            received_by_id: actor.id,
            received_by_name: actor.name,
            lines_json: receiptLines,
            note: input.note || null,
            created_at: nowSql,
        });

        // Update storeroom stock + write movements
        for (const line of receiptLines) {
            const part = partById.get(line.partId) as SparePart;
            const partPatch: DirectusRecord = {
                storeroom_qty: part.storeroomQty + line.qty,
                updated_at: nowSql,
            };
            if (input.updateRegisterCost) partPatch.unit_cost = line.unitCost;
            if (!part.supplierName) partPatch.supplier_name = input.supplierName;
            await updateItem(COLLECTIONS.SPARE_PARTS, part.id, partPatch);

            await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                part_id: part.id,
                movement_type: "in",
                movement_kind: "received",
                qty: line.qty,
                unit_cost: line.unitCost,
                ref_code: receiptNo,
                from_custody: 0,
                actor_name: actor.name,
                note: `DR ${input.drNo} · ${input.supplierName}${input.poNo ? ` · PO ${input.poNo}` : ""}`,
                moved_at: movedAtSql,
            });
        }

        // Update linked PR received quantities & status
        if (linkedPr) {
            const updatedLines = linkedPr.lines.map((pl) => {
                const match = receiptLines.find((rl) => rl.partId === pl.partId);
                return match ? { ...pl, receivedQty: pl.receivedQty + match.qty } : pl;
            });
            const allDone = updatedLines.every((pl) => prLineOutstanding(pl) === 0);
            const nextStatus: PurchaseRequestStatus = allDone ? "received" : "partial";
            const summaryText = receiptLines.map((l) => `${l.itemCode} × ${l.qty}`).join(", ");
            const nextLogs: PurchaseRequestLog[] = [
                ...linkedPr.logs,
                {
                    at: new Date().toISOString(),
                    text: `${receiptNo} — DR ${input.drNo}: ${summaryText} received by ${actor.name}${allDone ? " · request complete" : ""}`,
                },
            ];
            await updateItem(COLLECTIONS.PURCHASE_REQUESTS, linkedPr.id, {
                status: nextStatus,
                lines_json: updatedLines,
                logs_json: nextLogs,
                updated_at: nowSql,
            });
        }

        const id = nullableInt(created.id);
        if (!id) throw new BreakdownServiceError("Failed to confirm created receipt.", 502);
        const reloaded = await fetchItemById(COLLECTIONS.RECEIPTS, id);
        const mapped = reloaded ? mapReceipt(reloaded) : null;
        if (!mapped) throw new BreakdownServiceError("Could not reload receipt.", 502);
        return mapped;
    } catch (err) {
        wrapSparePartError(err);
    }
}

export async function handleCustodyAction(
    input: CustodyActionPayload,
    actor: AuthenticatedActor
): Promise<SparePartCustodyDoc> {
    try {
        await ensureConfiguredTimeZone();
        const [partRows, custodyRows] = await Promise.all([
            fetchCollectionRows(COLLECTIONS.SPARE_PARTS),
            fetchCollectionRows(COLLECTIONS.SPARE_PART_CUSTODY, {
                "filter[technician_name][_eq]": input.technicianName,
            }),
        ]);

        const partById = new Map<number, SparePart>();
        for (const r of partRows) {
            const p = mapSparePart(r);
            if (p) partById.set(p.id, p);
        }
        const custodyByPart = new Map<number, SparePartCustody>();
        for (const r of custodyRows) {
            const c = mapCustody(r);
            if (c) custodyByPart.set(c.partId, c);
        }

        const seen = new Set<number>();
        const docLines: CustodyDocLine[] = [];
        for (const l of input.lines) {
            if (seen.has(l.partId)) {
                throw new BreakdownServiceError("A part cannot be listed twice.", 400);
            }
            seen.add(l.partId);
            const part = partById.get(l.partId);
            if (!part) throw new BreakdownServiceError(`Spare part #${l.partId} not found.`, 404);

            if (input.action === "issue") {
                if (l.qty > part.storeroomQty) {
                    throw new BreakdownServiceError(
                        `Only ${part.storeroomQty} ${part.unit} of ${part.itemCode} in the storeroom.`,
                        400
                    );
                }
            } else {
                const held = custodyByPart.get(l.partId)?.qty ?? 0;
                if (l.qty > held) {
                    throw new BreakdownServiceError(
                        `${input.technicianName} only holds ${held} ${part.unit} of ${part.itemCode}.`,
                        400
                    );
                }
            }

            docLines.push({
                partId: part.id,
                itemCode: part.itemCode,
                partName: part.name,
                unit: part.unit,
                qty: l.qty,
            });
        }

        const nowSql = toMysqlDateTime();

        if (input.action === "issue") {
            let ticketAssetId: number | null = null;
            let resolvedRef = input.refCode || "";
            if (input.purpose === "ticket") {
                if (!input.ticketId) {
                    throw new BreakdownServiceError("Pick the repair ticket.", 400);
                }
                const tRow = await fetchItemById(COLLECTIONS.TICKETS, input.ticketId, "id,ticket_no,asset_id");
                if (!tRow) throw new BreakdownServiceError("Selected repair ticket not found.", 404);
                resolvedRef = str(tRow.ticket_no) || resolvedRef;
                ticketAssetId = nullableInt(tRow.asset_id);
            }

            const docNo = await generateMonthlyDocNo(COLLECTIONS.CUSTODY_DOCS, "doc_no", "ISS");
            const created = await createItem(COLLECTIONS.CUSTODY_DOCS, {
                doc_no: docNo,
                doc_type: "issue",
                technician_id: input.technicianId,
                technician_name: input.technicianName,
                purpose: input.purpose,
                ref_code: resolvedRef || null,
                ticket_id: input.ticketId,
                lines_json: docLines,
                note: input.note || null,
                actor_id: actor.id,
                actor_name: actor.name,
                created_at: nowSql,
            });

            const purposeStr =
                CUSTODY_PURPOSE_LABELS[input.purpose] + (resolvedRef ? ` · ${resolvedRef}` : "");

            for (const l of docLines) {
                const part = partById.get(l.partId) as SparePart;
                await updateItem(COLLECTIONS.SPARE_PARTS, part.id, {
                    storeroom_qty: part.storeroomQty - l.qty,
                    updated_at: nowSql,
                });

                const existingCust = custodyByPart.get(l.partId);
                if (existingCust) {
                    await updateItem(COLLECTIONS.SPARE_PART_CUSTODY, existingCust.id, {
                        qty: existingCust.qty + l.qty,
                        last_issued_at: existingCust.qty === 0 ? nowSql : existingCust.lastIssuedAt ? toMysqlDateTime(new Date(existingCust.lastIssuedAt)) : nowSql,
                        updated_at: nowSql,
                    });
                } else {
                    await createItem(COLLECTIONS.SPARE_PART_CUSTODY, {
                        part_id: part.id,
                        technician_id: input.technicianId,
                        technician_name: input.technicianName,
                        qty: l.qty,
                        last_issued_at: nowSql,
                        updated_at: nowSql,
                    });
                }

                await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                    part_id: part.id,
                    movement_type: "out",
                    movement_kind: "issued",
                    qty: l.qty,
                    unit_cost: part.unitCost,
                    ref_code: docNo,
                    ticket_id: input.ticketId,
                    asset_id: ticketAssetId,
                    from_custody: 0,
                    actor_name: input.technicianName,
                    issued_by_name: actor.name,
                    note: `To ${input.technicianName} — ${purposeStr} · released by ${actor.name}`,
                    moved_at: nowSql,
                });
            }

            if (input.purpose === "ticket" && input.ticketId) {
                await createItem(COLLECTIONS.LOGS, {
                    ticket_id: input.ticketId,
                    actor_name: actor.name,
                    message: `${docNo}: parts issued to ${input.technicianName} — ${docLines.map((l) => `${l.itemCode} × ${l.qty}`).join(", ")}`,
                    created_at: nowSql,
                });
            }

            const id = nullableInt(created.id);
            const reloaded = id ? await fetchItemById(COLLECTIONS.CUSTODY_DOCS, id) : null;
            const mapped = reloaded ? mapCustodyDoc(reloaded) : null;
            if (!mapped) throw new BreakdownServiceError("Could not reload issue document.", 502);
            return mapped;
        }

        // Return unused parts from technician to storeroom
        const docNo = await generateMonthlyDocNo(COLLECTIONS.CUSTODY_DOCS, "doc_no", "RET");
        const created = await createItem(COLLECTIONS.CUSTODY_DOCS, {
            doc_no: docNo,
            doc_type: "return",
            technician_name: input.technicianName,
            lines_json: docLines,
            note: input.note || null,
            actor_id: actor.id,
            actor_name: actor.name,
            created_at: nowSql,
        });

        for (const l of docLines) {
            const part = partById.get(l.partId) as SparePart;
            const cust = custodyByPart.get(l.partId) as SparePartCustody;
            const remaining = cust.qty - l.qty;
            if (remaining <= 0) {
                await deleteItem(COLLECTIONS.SPARE_PART_CUSTODY, cust.id);
            } else {
                await updateItem(COLLECTIONS.SPARE_PART_CUSTODY, cust.id, {
                    qty: remaining,
                    updated_at: nowSql,
                });
            }

            await updateItem(COLLECTIONS.SPARE_PARTS, part.id, {
                storeroom_qty: part.storeroomQty + l.qty,
                updated_at: nowSql,
            });

            await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                part_id: part.id,
                movement_type: "in",
                movement_kind: "custret",
                qty: l.qty,
                unit_cost: part.unitCost,
                ref_code: docNo,
                from_custody: 0,
                actor_name: input.technicianName,
                issued_by_name: actor.name,
                note: `Returned unused by ${input.technicianName}`,
                moved_at: nowSql,
            });
        }

        const id = nullableInt(created.id);
        const reloaded = id ? await fetchItemById(COLLECTIONS.CUSTODY_DOCS, id) : null;
        const mapped = reloaded ? mapCustodyDoc(reloaded) : null;
        if (!mapped) throw new BreakdownServiceError("Could not reload return document.", 502);
        return mapped;
    } catch (err) {
        wrapSparePartError(err);
    }
}

/**
 * Syncs spare parts used on a breakdown ticket when the ticket is saved.
 * Consumes the technician's own custody first (memo movement), then storeroom (out movement).
 * Returns removed quantities to the storeroom (in / returned movement).
 */
export async function syncTicketPartsUsage(
    ticket: BreakdownTicket,
    nextPartsInput: Array<{ partId: number; qty: number }>,
    techName: string | null,
    actorName: string
): Promise<string[]> {
    const [partRows, existingTpRows, custodyRows] = await Promise.all([
        fetchCollectionRows(COLLECTIONS.SPARE_PARTS),
        fetchCollectionRows(COLLECTIONS.TICKET_PARTS, {
            "filter[ticket_id][_eq]": String(ticket.id),
        }),
        techName
            ? fetchCollectionRows(COLLECTIONS.SPARE_PART_CUSTODY, {
                  "filter[technician_name][_eq]": techName,
              })
            : Promise.resolve([]),
    ]);

    const partById = new Map<number, SparePart>();
    for (const r of partRows) {
        const p = mapSparePart(r);
        if (p) partById.set(p.id, p);
    }

    const existingByPart = new Map<number, { rowId: number; qty: number }>();
    for (const r of existingTpRows) {
        const rowId = nullableInt(r.id);
        const partId = nullableInt(r.part_id);
        if (rowId && partId) {
            existingByPart.set(partId, { rowId, qty: Math.max(0, Math.round(num(r.qty, 0))) });
        }
    }

    const custodyByPart = new Map<number, SparePartCustody>();
    for (const r of custodyRows) {
        const c = mapCustody(r);
        if (c) custodyByPart.set(c.partId, c);
    }

    // Merge duplicate partIds from input
    const nextByPart = new Map<number, number>();
    for (const item of nextPartsInput) {
        if (item.qty > 0) {
            nextByPart.set(item.partId, (nextByPart.get(item.partId) ?? 0) + item.qty);
        }
    }

    const allPartIds = new Set<number>([...existingByPart.keys(), ...nextByPart.keys()]);

    // Pre-validate stock before mutating anything
    for (const partId of allPartIds) {
        const before = existingByPart.get(partId)?.qty ?? 0;
        const after = nextByPart.get(partId) ?? 0;
        const delta = after - before;
        if (delta > 0) {
            const part = partById.get(partId);
            if (!part) throw new BreakdownServiceError(`Spare part #${partId} not found.`, 404);
            const custQty = custodyByPart.get(partId)?.qty ?? 0;
            const avail = part.storeroomQty + custQty;
            if (delta > avail) {
                throw new BreakdownServiceError(
                    `Not enough ${part.itemCode} in stock (only ${avail} ${part.unit} available).`,
                    400
                );
            }
        }
    }

    const nowSql = toMysqlDateTime();
    const who = techName || actorName;
    const logs: string[] = [];

    for (const partId of allPartIds) {
        const prev = existingByPart.get(partId);
        const before = prev?.qty ?? 0;
        const after = nextByPart.get(partId) ?? 0;
        const delta = after - before;
        if (delta === 0) continue;

        const part = partById.get(partId);
        if (!part) continue;

        if (delta > 0) {
            const cust = custodyByPart.get(partId);
            const fromCustody = Math.min(cust?.qty ?? 0, delta);
            const fromStoreroom = delta - fromCustody;

            if (fromCustody > 0 && cust) {
                const remCust = cust.qty - fromCustody;
                if (remCust <= 0) {
                    await deleteItem(COLLECTIONS.SPARE_PART_CUSTODY, cust.id);
                } else {
                    await updateItem(COLLECTIONS.SPARE_PART_CUSTODY, cust.id, {
                        qty: remCust,
                        updated_at: nowSql,
                    });
                }
                await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                    part_id: part.id,
                    movement_type: "memo",
                    movement_kind: "used",
                    qty: fromCustody,
                    unit_cost: part.unitCost,
                    ref_code: ticket.ticketNo,
                    ticket_id: ticket.id,
                    asset_id: ticket.assetId,
                    from_custody: 1,
                    actor_name: who,
                    note: `Used on ${ticket.ticketNo}`,
                    moved_at: nowSql,
                });
            }

            if (fromStoreroom > 0) {
                await updateItem(COLLECTIONS.SPARE_PARTS, part.id, {
                    storeroom_qty: part.storeroomQty - fromStoreroom,
                    updated_at: nowSql,
                });
                await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                    part_id: part.id,
                    movement_type: "out",
                    movement_kind: "used",
                    qty: fromStoreroom,
                    unit_cost: part.unitCost,
                    ref_code: ticket.ticketNo,
                    ticket_id: ticket.id,
                    asset_id: ticket.assetId,
                    from_custody: 0,
                    actor_name: who,
                    note: `Used on ${ticket.ticketNo}`,
                    moved_at: nowSql,
                });
            }

            logs.push(
                `Used ${delta} ${part.unit} ${part.itemCode} ${part.name}${
                    fromCustody > 0 ? ` (${fromCustody} from ${who}'s issued parts)` : ""
                }`
            );
        } else {
            const retQty = -delta;
            await updateItem(COLLECTIONS.SPARE_PARTS, part.id, {
                storeroom_qty: part.storeroomQty + retQty,
                updated_at: nowSql,
            });
            await createItem(COLLECTIONS.SPARE_PART_MOVEMENTS, {
                part_id: part.id,
                movement_type: "in",
                movement_kind: "returned",
                qty: retQty,
                unit_cost: part.unitCost,
                ref_code: ticket.ticketNo,
                ticket_id: ticket.id,
                asset_id: ticket.assetId,
                from_custody: 0,
                actor_name: who,
                note: "Returned to storeroom — removed from ticket",
                moved_at: nowSql,
            });
            logs.push(`Returned ${retQty} ${part.unit} ${part.itemCode} to the storeroom`);
        }

        // Persist mm_breakdown_ticket_parts row
        if (after <= 0 && prev) {
            await deleteItem(COLLECTIONS.TICKET_PARTS, prev.rowId);
        } else if (after > 0 && prev) {
            await updateItem(COLLECTIONS.TICKET_PARTS, prev.rowId, {
                qty: after,
                updated_at: nowSql,
            });
        } else if (after > 0 && !prev) {
            await createItem(COLLECTIONS.TICKET_PARTS, {
                ticket_id: ticket.id,
                part_id: part.id,
                qty: after,
                unit_cost: part.unitCost,
                created_at: nowSql,
                updated_at: nowSql,
            });
        }
    }

    return logs;
}
