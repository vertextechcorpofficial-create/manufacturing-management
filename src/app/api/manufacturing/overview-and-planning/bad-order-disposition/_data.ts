import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import { computeDispositionProgress, makeSourceKey } from "./_logic";
import type {
    BadOrderDetailResponse,
    BadOrderQueueItem,
    BadOrderSourceType,
    BomVersionOption,
    BranchOption,
    DispositionAction,
    DispositionHistoryItem,
    LotOption,
    ProductFilterOption,
    ProductRouteOption,
    QueueFilterMeta,
    RejectionReasonOption,
    ReworkRouteSnapshot,
} from "./_types";

type Row = Record<string, unknown>;

function num(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function posId(value: unknown): number | null {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function str(value: unknown, fallback = ""): string {
    return typeof value === "string" ? value : value == null ? fallback : String(value);
}

function nullableStr(value: unknown): string | null {
    if (value == null) return null;
    const s = String(value).trim();
    return s.length > 0 ? s : null;
}

function formatUserName(userRow: Row | undefined): string {
    if (!userRow) return "Unknown User";
    const full = [str(userRow.user_fname).trim(), str(userRow.user_lname).trim()]
        .filter(Boolean)
        .join(" ");
    return full || str(userRow.user_email) || `User #${str(userRow.user_id)}`;
}

async function fetchDirectus<T = Row>(
    collection: string,
    params: Record<string, string>
): Promise<T[]> {
    const qs = new URLSearchParams(params);
    const res = await fetch(`${DIRECTUS_URL}/items/${collection}?${qs.toString()}`, {
        headers,
        cache: "no-store",
    });
    if (!res.ok) {
        throw new Error(`Directus ${collection} failed with HTTP ${res.status}`);
    }
    const json = (await res.json().catch(() => ({}))) as { data?: T[] };
    return Array.isArray(json.data) ? json.data : [];
}

async function fetchByIds<T = Row>(
    collection: string,
    idField: string,
    ids: number[],
    fields: string
): Promise<T[]> {
    const unique = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (unique.length === 0) return [];
    return fetchDirectus<T>(collection, {
        limit: "-1",
        fields,
        [`filter[${idField}][_in]`]: unique.join(","),
    });
}

export async function createDirectusItem<T = Row>(
    collection: string,
    payload: Record<string, unknown>
): Promise<T> {
    const res = await fetch(`${DIRECTUS_URL}/items/${collection}`, {
        method: "POST",
        headers: {
            ...headers,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        cache: "no-store",
    });
    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Directus POST ${collection} failed (${res.status}): ${text}`);
    }
    const json = (await res.json().catch(() => ({}))) as { data?: T };
    return (json.data ?? {}) as T;
}

export async function findDispositionByIdempotencyKey(
    idempotencyKey: string
): Promise<Row | null> {
    const rows = await fetchDirectus("mm_rejection_dispositions", {
        limit: "1",
        "filter[idempotency_key][_eq]": idempotencyKey,
        fields: "disposition_id,disposition_no,disposition_action,quantity,status",
    }).catch(() => []);
    return rows[0] ?? null;
}

export async function resolveOrCreateTargetInventoryLot(input: {
    targetBranchId: number;
    requestedMmLotId: number | null;
    productId: number;
    batchNo: string;
    manufacturingDate: string | null;
    expiryDate: string | null;
    unitCost: number;
    action: "APPROVE" | "REJECT";
    dispositionNo: string;
    remarks: string | null;
    actorId: number;
    createdAt?: string;
}): Promise<{ targetMmLotId: number | null; targetInventoryLotId: number | null }> {
    let resolvedLotId: number | null = null;

    if (input.requestedMmLotId) {
        const matched = await fetchDirectus("mm_lots", {
            limit: "1",
            "filter[lot_id][_eq]": String(input.requestedMmLotId),
            "filter[branch_id][_eq]": String(input.targetBranchId),
            fields: "lot_id",
        }).catch(() => []);
        if (matched[0]) {
            resolvedLotId = posId(matched[0].lot_id);
        }
    }

    if (!resolvedLotId) {
        const branchLots = await fetchDirectus("mm_lots", {
            limit: "1",
            sort: "lot_id",
            "filter[branch_id][_eq]": String(input.targetBranchId),
            "filter[status][_eq]": "ACTIVE",
            fields: "lot_id",
        }).catch(() => []);
        if (branchLots[0]) {
            resolvedLotId = posId(branchLots[0].lot_id);
        }
    }

    if (!resolvedLotId) {
        return { targetMmLotId: null, targetInventoryLotId: null };
    }

    const findExistingInventoryLot = async (): Promise<number | null> => {
        const existing = await fetchDirectus("mm_inventory_lots", {
            limit: "1",
            "filter[lot_id][_eq]": String(resolvedLotId),
            "filter[product_id][_eq]": String(input.productId),
            "filter[batch_no][_eq]": input.batchNo,
            fields: "inventory_lot_id",
        }).catch(() => []);
        return existing[0] ? posId(existing[0].inventory_lot_id) : null;
    };

    const existingId = await findExistingInventoryLot();
    if (existingId) {
        return { targetMmLotId: resolvedLotId, targetInventoryLotId: existingId };
    }

    try {
        const created = await createDirectusItem<Row>("mm_inventory_lots", {
            lot_id: resolvedLotId,
            branch_id: input.targetBranchId,
            product_id: input.productId,
            batch_no: input.batchNo,
            manufacturing_date: input.manufacturingDate,
            expiry_date: input.expiryDate,
            unit_cost: input.unitCost,
            qa_status: input.action === "APPROVE" ? "GOOD" : "DAMAGED",
            status: "ACTIVE",
            source_type: "BAD_ORDER_DISPOSITION",
            source_reference: input.dispositionNo,
            remarks: input.remarks || `Created via Bad Order Disposition (${input.dispositionNo})`,
            created_by: input.actorId,
            ...(input.createdAt ? { created_at: input.createdAt } : {}),
        });
        return {
            targetMmLotId: resolvedLotId,
            targetInventoryLotId: posId(created.inventory_lot_id),
        };
    } catch {
        // Handle concurrent duplicate-key creation gracefully by re-querying
        const retryId = await findExistingInventoryLot();
        return { targetMmLotId: resolvedLotId, targetInventoryLotId: retryId };
    }
}

export async function createReworkJobOrder(input: {
    sourceType: BadOrderSourceType;
    sourceReferenceId: number;
    sourceReferenceNo: string;
    dispositionNo: string;
    branchId: number;
    productId: number;
    versionId: number;
    quantity: number;
    unitId: number | null;
    routes: Array<{
        route_id: number;
        work_center_id: number | null;
        operation_id: number;
        sequence_order: number;
    }>;
    remarks: string | null;
    actorId: number;
    createdAt?: string;
    ymdCompact?: string;
}): Promise<{ jobOrderId: number; jobOrderNo: string }> {
    const ymd =
        input.ymdCompact ??
        (() => {
            const now = new Date();
            return [
                now.getFullYear(),
                String(now.getMonth() + 1).padStart(2, "0"),
                String(now.getDate()).padStart(2, "0"),
            ].join("");
        })();
    const rand = Math.floor(1000 + Math.random() * 9000);
    const jobOrderNo = `JO-RWK-${ymd}-${rand}`;

    const createdJo = await createDirectusItem<Row>("manufacturing_job_orders", {
        parent_job_order_id: input.sourceType === "JOB_ORDER" ? input.sourceReferenceId : null,
        job_order_no: jobOrderNo,
        branch_id: input.branchId,
        product_id: input.productId,
        version_id: input.versionId,
        target_quantity: input.quantity,
        status: "Draft",
        planning_stage: "job_order_request",
        primary_work_center_id: input.routes[0]?.work_center_id ?? null,
        uom_id: input.unitId,
        created_by: input.actorId,
        ...(input.createdAt ? { created_at: input.createdAt } : {}),
        remarks:
            input.remarks
                ? `Rework from ${input.sourceReferenceNo} (${input.dispositionNo}): ${input.remarks}`
                : `Rework from ${input.sourceReferenceNo} (${input.dispositionNo})`,
    });

    const jobOrderId = num(createdJo.job_order_id, 0);

    if (jobOrderId > 0 && input.routes.length > 0) {
        await Promise.all(
            input.routes.map((r, idx) =>
                createDirectusItem("manufacturing_job_order_routes", {
                    job_order_id: jobOrderId,
                    sequence_order: r.sequence_order || idx + 1,
                    work_center_id: r.work_center_id ?? 1,
                    operation_id: r.operation_id || 1,
                    planned_setup_hours: 0,
                    planned_run_hours: 0,
                    estimated_labor_cost: 0,
                    status: "Pending",
                    routing_id: r.route_id,
                    requires_qa: 0,
                }).catch(() => null)
            )
        );
    }

    return { jobOrderId, jobOrderNo };
}

export async function fetchBadOrderQueue(filters: {
    search?: string;
    sourceType?: BadOrderSourceType;
    productId?: number;
    branchId?: number;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
}): Promise<{ items: BadOrderQueueItem[]; meta: QueueFilterMeta }> {
    const [
        poReceivingRaw,
        joYieldRaw,
        srDetailsRaw,
        dispositionsRaw,
        branchesRaw,
        unitsRaw,
        reasonsRaw,
    ] = await Promise.all([
        fetchDirectus("purchase_order_receiving", {
            limit: "300",
            sort: "-purchase_order_product_id",
            "filter[isPosted][_eq]": "1",
            "filter[is_reverted][_eq]": "0",
            "filter[qa_status][_in]": "FAILED,REJECTED,Failed,Rejected,failed,rejected",
            fields: [
                "purchase_order_product_id",
                "purchase_order_id",
                "product_id",
                "mm_lot_id",
                "batch_no",
                "expiry_date",
                "quantity_allocated",
                "received_quantity",
                "unit_price",
                "final_landed_unit_cost",
                "branch_id",
                "receipt_no",
                "received_date",
                "receipt_date",
                "rejection_reason",
            ].join(","),
        }).catch(() => []),
        fetchDirectus("manufacturing_job_order_yield_ledger", {
            limit: "300",
            sort: "-ledger_id",
            fields: [
                "ledger_id",
                "job_order_id",
                "rejected_quantity",
                "qa_rejected_quantity",
                "rejected_mm_lot_id",
                "rejected_lot_number",
                "rejected_manufacturing_date",
                "rejected_expiry_date",
                "rejected_inventory_condition",
                "remarks",
                "logged_at",
            ].join(","),
        }).catch(() => []),
        fetchDirectus("sales_return_details", {
            limit: "300",
            sort: "-detail_id",
            "filter[sales_return_type_id][_in]": "5,8",
            "filter[quantity][_gt]": "0",
            fields: [
                "detail_id",
                "return_no",
                "product_id",
                "unit_id",
                "quantity",
                "unit_price",
                "lot_id",
                "inventory_lot_id",
                "batch",
                "manufacturing_date",
                "expiry_date",
                "reason",
                "created_at",
            ].join(","),
        }).catch(() => []),
        fetchDirectus("mm_rejection_dispositions", {
            limit: "-1",
            "filter[status][_eq]": "POSTED",
            fields: "disposition_id,source_type,source_detail_id,quantity",
        }).catch(() => []),
        fetchDirectus("branches", {
            limit: "-1",
            sort: "branch_name",
            fields: "id,branch_name,branch_code,isBadStock,bad_stock_branch_id,isActive",
        }).catch(() => []),
        fetchDirectus("units", {
            limit: "-1",
            fields: "unit_id,unit_name,unit_shortcut",
        }).catch(() => []),
        fetchDirectus("qa_rejection_reasons", {
            limit: "-1",
            fields: "id,reason_code,reason_name,category",
        }).catch(() => []),
    ]);

    const reasonNameMap = new Map(
        reasonsRaw.map((r) => [
            num(r.id),
            r.category
                ? `${str(r.reason_name)} (${str(r.category)})`
                : str(r.reason_name),
        ])
    );

    const resolveSourceReason = (raw: string | null): string | null => {
        if (!raw) return null;
        return raw.replace(/Rejection reason ID:\s*(\d+)/gi, (_match, idStr: string) => {
            const resolved = reasonNameMap.get(Number(idStr));
            return resolved ? `Reason: ${resolved}` : `Reason #${idStr}`;
        });
    };

    // Filter JO yields with rejected qty > 0
    const joRejected = joYieldRaw.filter(
        (yl) => num(yl.qa_rejected_quantity ?? yl.rejected_quantity, 0) > 0
    );

    // Fetch parent headers for PO, JO, and Sales Returns
    const poIds = poReceivingRaw
        .map((r) => posId(r.purchase_order_id))
        .filter((id): id is number => id !== null);
    const joIds = joRejected
        .map((y) => posId(y.job_order_id))
        .filter((id): id is number => id !== null);
    const srNos = [
        ...new Set(srDetailsRaw.map((d) => str(d.return_no)).filter((s) => s.length > 0)),
    ];

    const [poHeaders, joHeaders, srHeaders] = await Promise.all([
        fetchByIds("purchase_order", "purchase_order_id", poIds, "purchase_order_id,purchase_order_no,branch_id").catch(() => []),
        fetchByIds("manufacturing_job_orders", "job_order_id", joIds, "job_order_id,job_order_no,product_id,version_id,branch_id,uom_id").catch(() => []),
        srNos.length > 0
            ? fetchDirectus("sales_return", {
                  limit: "-1",
                  "filter[return_number][_in]": srNos.join(","),
                  "filter[isReceived][_eq]": "1",
                  "filter[deleted_at][_null]": "true",
                  fields: "return_id,return_number,branch_id,received_at,return_date,remarks",
              }).catch(() => [])
            : Promise.resolve([]),
    ]);

    const poMap = new Map(poHeaders.map((p) => [posId(p.purchase_order_id)!, p]));
    const joMap = new Map(joHeaders.map((j) => [posId(j.job_order_id)!, j]));
    const srMap = new Map(srHeaders.map((s) => [str(s.return_number), s]));
    const branchMap = new Map(branchesRaw.map((b) => [posId(b.id)!, b]));
    const unitMap = new Map(unitsRaw.map((u) => [posId(u.unit_id)!, u]));

    // Sum disposed quantities by source key
    const disposedByKey = new Map<string, number>();
    for (const d of dispositionsRaw) {
        const st = str(d.source_type) as BadOrderSourceType;
        const detId = posId(d.source_detail_id);
        if (!detId) continue;
        const key = makeSourceKey(st, detId);
        disposedByKey.set(key, (disposedByKey.get(key) ?? 0) + num(d.quantity, 0));
    }

    // Collect all product IDs across all 3 sources
    const productIds = new Set<number>();
    for (const r of poReceivingRaw) {
        const pid = posId(r.product_id);
        if (pid) productIds.add(pid);
    }
    for (const y of joRejected) {
        const jo = joMap.get(num(y.job_order_id));
        const pid = posId(jo?.product_id);
        if (pid) productIds.add(pid);
    }
    for (const d of srDetailsRaw) {
        const pid = posId(d.product_id);
        if (pid) productIds.add(pid);
    }

    const productsRaw = await fetchByIds(
        "products",
        "product_id",
        Array.from(productIds),
        "product_id,product_code,product_name,unit_of_measurement"
    ).catch(() => []);
    const productMap = new Map(productsRaw.map((p) => [posId(p.product_id)!, p]));

    const unified: BadOrderQueueItem[] = [];

    // 1. Purchase Order bad orders
    for (const r of poReceivingRaw) {
        const detailId = num(r.purchase_order_product_id);
        const refId = num(r.purchase_order_id);
        const origQty = num(r.quantity_allocated, 0) || num(r.received_quantity, 0);
        if (origQty <= 0) continue;

        const pid = num(r.product_id);
        const prod = productMap.get(pid);
        const po = poMap.get(refId);
        const bId = num(r.branch_id || po?.branch_id, 1);
        const branch = branchMap.get(bId);
        const uId = posId(prod?.unit_of_measurement);
        const unit = uId ? unitMap.get(uId) : undefined;
        const key = makeSourceKey("PURCHASE_ORDER", detailId);
        const prog = computeDispositionProgress(origQty, disposedByKey.get(key) ?? 0);

        unified.push({
            key,
            sourceType: "PURCHASE_ORDER",
            sourceReferenceId: refId,
            sourceDetailId: detailId,
            sourceReferenceNo: str(po?.purchase_order_no || r.receipt_no, `PO-#${refId}`),
            productId: pid,
            productCode: str(prod?.product_code),
            productName: str(prod?.product_name, `Product #${pid}`),
            versionId: null,
            unitId: uId,
            uomLabel: str(unit?.unit_shortcut || unit?.unit_name, "pcs"),
            branchId: bId,
            branchName: str(branch?.branch_name, `Site #${bId}`),
            mmLotId: posId(r.mm_lot_id),
            inventoryLotId: null,
            batchNo: nullableStr(r.batch_no),
            manufacturingDate: null,
            expiryDate: nullableStr(r.expiry_date),
            unitCost: num(r.final_landed_unit_cost ?? r.unit_price, 0),
            ...prog,
            sourceReason: nullableStr(r.rejection_reason) ?? "PO QA Failed / Rejected",
            sourceDate: nullableStr(r.received_date ?? r.receipt_date),
        });
    }

    // 2. Job Order rejected yields
    for (const y of joRejected) {
        const detailId = num(y.ledger_id);
        const refId = num(y.job_order_id);
        const jo = joMap.get(refId);
        if (!jo) continue;

        const origQty = num(y.qa_rejected_quantity ?? y.rejected_quantity, 0);
        if (origQty <= 0) continue;

        const pid = num(jo.product_id);
        const prod = productMap.get(pid);
        const bId = num(jo.branch_id, 1);
        const branch = branchMap.get(bId);
        const uId = posId(jo.uom_id) ?? posId(prod?.unit_of_measurement);
        const unit = uId ? unitMap.get(uId) : undefined;
        const key = makeSourceKey("JOB_ORDER", detailId);
        const prog = computeDispositionProgress(origQty, disposedByKey.get(key) ?? 0);

        unified.push({
            key,
            sourceType: "JOB_ORDER",
            sourceReferenceId: refId,
            sourceDetailId: detailId,
            sourceReferenceNo: str(jo.job_order_no, `JO-#${refId}`),
            productId: pid,
            productCode: str(prod?.product_code),
            productName: str(prod?.product_name, `Product #${pid}`),
            versionId: posId(jo.version_id),
            unitId: uId,
            uomLabel: str(unit?.unit_shortcut || unit?.unit_name, "pcs"),
            branchId: bId,
            branchName: str(branch?.branch_name, `Site #${bId}`),
            mmLotId: posId(y.rejected_mm_lot_id),
            inventoryLotId: null,
            batchNo: nullableStr(y.rejected_lot_number),
            manufacturingDate: nullableStr(y.rejected_manufacturing_date),
            expiryDate: nullableStr(y.rejected_expiry_date),
            unitCost: 0,
            ...prog,
            sourceReason:
                resolveSourceReason(nullableStr(y.remarks)) ??
                nullableStr(y.rejected_inventory_condition) ??
                "JO Rejected Yield",
            sourceDate: nullableStr(y.logged_at),
        });
    }

    // 3. Sales Return bad orders
    for (const d of srDetailsRaw) {
        const sr = srMap.get(str(d.return_no));
        if (!sr) continue;

        const detailId = num(d.detail_id);
        const refId = num(sr.return_id);
        const origQty = num(d.quantity, 0);
        if (origQty <= 0) continue;

        const pid = num(d.product_id);
        const prod = productMap.get(pid);
        const bId = num(sr.branch_id, 1);
        const branch = branchMap.get(bId);
        const uId = posId(d.unit_id) ?? posId(prod?.unit_of_measurement);
        const unit = uId ? unitMap.get(uId) : undefined;
        const key = makeSourceKey("SALES_RETURN", detailId);
        const prog = computeDispositionProgress(origQty, disposedByKey.get(key) ?? 0);

        unified.push({
            key,
            sourceType: "SALES_RETURN",
            sourceReferenceId: refId,
            sourceDetailId: detailId,
            sourceReferenceNo: str(sr.return_number, `SR-#${refId}`),
            productId: pid,
            productCode: str(prod?.product_code),
            productName: str(prod?.product_name, `Product #${pid}`),
            versionId: null,
            unitId: uId,
            uomLabel: str(unit?.unit_shortcut || unit?.unit_name, "pcs"),
            branchId: bId,
            branchName: str(branch?.branch_name, `Site #${bId}`),
            mmLotId: posId(d.lot_id),
            inventoryLotId: posId(d.inventory_lot_id),
            batchNo: nullableStr(d.batch),
            manufacturingDate: nullableStr(d.manufacturing_date),
            expiryDate: nullableStr(d.expiry_date),
            unitCost: num(d.unit_price, 0),
            ...prog,
            sourceReason: nullableStr(d.reason) ?? nullableStr(sr.remarks) ?? "Sales Return Bad Stock",
            sourceDate: nullableStr(sr.received_at ?? sr.return_date ?? d.created_at),
        });
    }

    // Sort newest first
    unified.sort((a, b) => {
        const da = a.sourceDate ? Date.parse(a.sourceDate.replace(" ", "T")) : 0;
        const db = b.sourceDate ? Date.parse(b.sourceDate.replace(" ", "T")) : 0;
        return db - da;
    });

    // Apply filters
    let items = unified;
    if (filters.search && filters.search.trim()) {
        const q = filters.search.trim().toLowerCase();
        items = items.filter((it) => it.sourceReferenceNo.toLowerCase().includes(q));
    }
    if (filters.sourceType) {
        items = items.filter((it) => it.sourceType === filters.sourceType);
    }
    if (filters.productId) {
        items = items.filter((it) => it.productId === filters.productId);
    }
    if (filters.branchId) {
        items = items.filter((it) => it.branchId === filters.branchId);
    }
    if (filters.status && filters.status !== "all") {
        items = items.filter((it) => it.dispositionStatus === filters.status);
    }
    if (filters.dateFrom) {
        items = items.filter(
            (it) => it.sourceDate != null && it.sourceDate.slice(0, 10) >= filters.dateFrom!
        );
    }
    if (filters.dateTo) {
        items = items.filter(
            (it) => it.sourceDate != null && it.sourceDate.slice(0, 10) <= filters.dateTo!
        );
    }

    const referencedBadStockIds = new Set<number>();
    for (const b of branchesRaw) {
        const bsId = posId(b.bad_stock_branch_id);
        if (bsId) referencedBadStockIds.add(bsId);
    }

    const branchOptions: BranchOption[] = branchesRaw
        .filter((b) => num(b.isActive, 1) !== 0)
        .map((b) => {
            const id = num(b.id);
            return {
                id,
                branchName: str(b.branch_name),
                branchCode: str(b.branch_code),
                isBadStock: num(b.isBadStock, 0) === 1 || referencedBadStockIds.has(id),
                badStockBranchId: posId(b.bad_stock_branch_id),
            };
        });

    const productOptions: ProductFilterOption[] = productsRaw
        .map((p) => ({
            productId: num(p.product_id),
            productCode: str(p.product_code),
            productName: str(p.product_name),
        }))
        .sort((a, b) => a.productName.localeCompare(b.productName));

    return {
        items,
        meta: {
            products: productOptions,
            branches: branchOptions,
        },
    };
}

export async function fetchProductAlignedRoutes(
    productId: number,
    preferredVersionId?: number | null
): Promise<{
    activeVersionId: number | null;
    availableVersions: BomVersionOption[];
    routes: ProductRouteOption[];
}> {
    const versions = await fetchDirectus("product_manufacturing_version", {
        limit: "-1",
        "filter[product_id][_eq]": String(productId),
        "filter[is_deleted][_eq]": "0",
        "filter[status][_eq]": "Active",
        sort: "-is_primary,-version_id",
        fields: "version_id,version_name,status,is_primary",
    }).catch(() => []);

    const availableVersions: BomVersionOption[] = versions.map((v) => ({
        versionId: num(v.version_id),
        versionName: str(v.version_name, `Version #${num(v.version_id)}`),
        isPrimary: num(v.is_primary, 0) === 1,
    }));

    const versionIds = availableVersions.map((v) => v.versionId).filter((id) => id > 0);
    if (versionIds.length === 0) {
        return { activeVersionId: null, availableVersions: [], routes: [] };
    }

    const activeVersionId =
        (preferredVersionId && versionIds.includes(preferredVersionId) ? preferredVersionId : null) ??
        availableVersions.find((v) => v.isPrimary)?.versionId ??
        availableVersions[0].versionId;

    const versionMap = new Map(availableVersions.map((v) => [v.versionId, v]));

    const routes = await fetchByIds(
        "manufacturing_routes",
        "version_id",
        versionIds,
        "route_id,version_id,work_center_id,operation_id,sequence_order"
    ).catch(() => []);

    const routeIds = routes.map((r) => posId(r.route_id)).filter((id): id is number => id !== null);
    const wcIds = routes.map((r) => posId(r.work_center_id)).filter((id): id is number => id !== null);
    const opIds = routes.map((r) => posId(r.operation_id)).filter((id): id is number => id !== null);

    const [workCenters, operations, routeBoms] = await Promise.all([
        fetchByIds(
            "manufacturing_work_centers",
            "work_center_id",
            wcIds,
            "work_center_id,work_center_name,production_line_id,is_active"
        ).catch(() => []),
        fetchByIds(
            "manufacturing_operations",
            "id",
            opIds,
            "id,operation_name"
        ).catch(() => []),
        fetchByIds(
            "manufacturing_routes_bom",
            "route_id",
            routeIds,
            "id,route_id"
        ).catch(() => []),
    ]);

    const lineIds = workCenters
        .map((w) => posId(w.production_line_id))
        .filter((id): id is number => id !== null);
    const lines = await fetchByIds(
        "manufacturing_production_lines",
        "production_line_id",
        lineIds,
        "production_line_id,line_name,is_active"
    ).catch(() => []);

    const wcMap = new Map(workCenters.map((w) => [posId(w.work_center_id)!, w]));
    const opMap = new Map(operations.map((o) => [posId(o.id)!, o]));
    const lineMap = new Map(lines.map((l) => [posId(l.production_line_id)!, l]));
    const bomCountMap = new Map<number, number>();
    for (const rb of routeBoms) {
        const rId = posId(rb.route_id);
        if (rId) bomCountMap.set(rId, (bomCountMap.get(rId) ?? 0) + 1);
    }

    const mappedRoutes = routes
        .map((r) => {
            const routeId = num(r.route_id);
            const vId = num(r.version_id);
            const wcId = num(r.work_center_id);
            const opId = num(r.operation_id, 0);
            const wc = wcMap.get(wcId);
            const op = opMap.get(opId);
            const lineId = posId(wc?.production_line_id);
            const line = lineId ? lineMap.get(lineId) : undefined;
            return {
                routeId,
                versionId: vId,
                versionName: versionMap.get(vId)?.versionName ?? `Version #${vId}`,
                sequenceOrder: num(r.sequence_order, 0),
                workCenterId: wcId,
                workCenterName: str(wc?.work_center_name, `Work Center #${wcId}`),
                productionLineId: lineId,
                productionLineName: line ? str(line.line_name) : null,
                operationId: opId,
                operationName: str(op?.operation_name, `Operation #${opId}`),
                bomIngredientCount: bomCountMap.get(routeId) ?? 0,
            };
        })
        .sort((a, b) => a.versionId - b.versionId || a.sequenceOrder - b.sequenceOrder);

    return {
        activeVersionId,
        availableVersions,
        routes: mappedRoutes,
    };
}

export async function fetchBadOrderDetail(
    sourceType: BadOrderSourceType,
    sourceDetailId: number
): Promise<BadOrderDetailResponse | null> {
    const queue = await fetchBadOrderQueue({ sourceType });
    const item = queue.items.find((i) => i.sourceDetailId === sourceDetailId);
    if (!item) return null;

    const [routeBundle, reasonsRaw, lotsRaw, unitsRaw, historyRaw] = await Promise.all([
        fetchProductAlignedRoutes(item.productId, item.versionId),
        fetchDirectus("qa_rejection_reasons", {
            limit: "-1",
            "filter[is_active][_eq]": "1",
            sort: "reason_name",
            fields: "id,reason_code,reason_name,category",
        }).catch(() => []),
        fetchDirectus("mm_lots", {
            limit: "-1",
            "filter[status][_eq]": "ACTIVE",
            sort: "lot_name",
            fields: "lot_id,lot_name,branch_id,unit_id,max_batch_capacity",
        }).catch(() => []),
        fetchDirectus("units", {
            limit: "-1",
            fields: "unit_id,unit_name,unit_shortcut",
        }).catch(() => []),
        fetchDirectus("mm_rejection_dispositions", {
            limit: "-1",
            sort: "-disposition_id",
            "filter[source_type][_eq]": sourceType,
            "filter[source_detail_id][_eq]": String(sourceDetailId),
            fields: [
                "disposition_id",
                "disposition_no",
                "disposition_action",
                "quantity",
                "target_branch_id",
                "target_mm_lot_id",
                "rework_routes_json",
                "rework_job_order_id",
                "rejection_reason_id",
                "remarks",
                "status",
                "created_by",
                "created_at",
            ].join(","),
        }).catch(() => []),
    ]);

    const userIds = historyRaw
        .map((h) => posId(h.created_by))
        .filter((id): id is number => id !== null);
    const reworkJoIds = historyRaw
        .map((h) => posId(h.rework_job_order_id))
        .filter((id): id is number => id !== null);

    const [users, reworkJos] = await Promise.all([
        fetchByIds(
            "user",
            "user_id",
            userIds,
            "user_id,user_fname,user_lname,user_email"
        ).catch(() => []),
        fetchByIds(
            "manufacturing_job_orders",
            "job_order_id",
            reworkJoIds,
            "job_order_id,job_order_no"
        ).catch(() => []),
    ]);

    const userMap = new Map(users.map((u) => [posId(u.user_id)!, u]));
    const reworkJoMap = new Map(reworkJos.map((j) => [posId(j.job_order_id)!, str(j.job_order_no)]));
    const branchMap = new Map(queue.meta.branches.map((b) => [b.id, b]));
    const lotMap = new Map(lotsRaw.map((l) => [posId(l.lot_id)!, l]));
    const reasonMap = new Map(reasonsRaw.map((r) => [posId(r.id)!, r]));

    const history: DispositionHistoryItem[] = historyRaw.map((h) => {
        const tgtBranchId = posId(h.target_branch_id);
        const tgtLotId = posId(h.target_mm_lot_id);
        const rId = posId(h.rejection_reason_id);
        const reworkJoId = posId(h.rework_job_order_id);
        const actorId = num(h.created_by, 0);

        let reworkRoutes: ReworkRouteSnapshot[] = [];
        if (Array.isArray(h.rework_routes_json)) {
            reworkRoutes = h.rework_routes_json as ReworkRouteSnapshot[];
        } else if (typeof h.rework_routes_json === "string") {
            try {
                const parsed = JSON.parse(h.rework_routes_json);
                if (Array.isArray(parsed)) reworkRoutes = parsed as ReworkRouteSnapshot[];
            } catch {
                // ignore
            }
        }

        return {
            dispositionId: num(h.disposition_id),
            dispositionNo: str(h.disposition_no),
            action: str(h.disposition_action) as DispositionAction,
            quantity: num(h.quantity, 0),
            targetBranchId: tgtBranchId,
            targetBranchName: tgtBranchId ? (branchMap.get(tgtBranchId)?.branchName ?? null) : null,
            targetLotId: tgtLotId,
            targetLotName: tgtLotId ? str(lotMap.get(tgtLotId)?.lot_name, `Lot #${tgtLotId}`) : null,
            reworkRoutes,
            reworkJobOrderId: reworkJoId,
            reworkJobOrderNo: reworkJoId ? (reworkJoMap.get(reworkJoId) ?? `JO #${reworkJoId}`) : null,
            reasonId: rId,
            reasonName: rId ? str(reasonMap.get(rId)?.reason_name, `Reason #${rId}`) : null,
            remarks: nullableStr(h.remarks),
            status: str(h.status, "POSTED"),
            createdById: actorId,
            createdByName: formatUserName(userMap.get(actorId)),
            createdAt: nullableStr(h.created_at),
        };
    });

    const rejectionReasons: RejectionReasonOption[] = reasonsRaw.map((r) => ({
        id: num(r.id),
        reasonCode: str(r.reason_code),
        reasonName: str(r.reason_name),
        category: nullableStr(r.category),
    }));

    const unitMap = new Map(unitsRaw.map((u) => [posId(u.unit_id)!, u]));

    const lots: LotOption[] = lotsRaw.map((l) => {
        const lotId = num(l.lot_id);
        const uId = num(l.unit_id);
        const unit = unitMap.get(uId);
        return {
            lotId,
            lotName: str(l.lot_name),
            branchId: num(l.branch_id),
            unitId: uId,
            unitLabel: str(unit?.unit_shortcut || unit?.unit_name, "pcs"),
            maxBatchCapacity: num(l.max_batch_capacity, 0),
            currentStock: 0,
        };
    });

    return {
        item,
        history,
        activeVersionId: routeBundle.activeVersionId,
        availableVersions: routeBundle.availableVersions,
        productRoutes: routeBundle.routes,
        rejectionReasons,
        branches: queue.meta.branches,
        lots,
    };
}
