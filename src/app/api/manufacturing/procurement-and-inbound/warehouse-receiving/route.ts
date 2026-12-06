import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { formatPhtDateTime } from "@/app/api/manufacturing/directus-api";
import { procurementDirectusFetch } from "@/app/api/manufacturing/procurement/_directus";
import {
    INVENTORY_STATUS,
    LEGACY_FOR_PICKUP_STATUS_ID,
    WAREHOUSE_RECEIVING_QUEUE_INVENTORY_STATUS_IDS,
    WAREHOUSE_RECEIVING_STARTABLE_INVENTORY_STATUS_IDS,
    inventoryStatusToPurchaseOrderStatus,
    type InventoryStatusId
} from "@/app/api/manufacturing/procurement/_domain";
import {
    PURCHASE_ORDER_MODULE_PATHS,
    PurchaseOrderAuthorizationError,
    requirePurchaseOrderModuleAccess
} from "@/app/api/manufacturing/procurement-and-inbound/incoming-shipments/_auth";
import type {
    WarehouseReceiptHistoryStatus,
    WarehouseReceiptTypeOption,
    WarehouseReceivingReceiptHistory,
    WarehouseReceivingReceiptHistoryLine
} from "@/modules/manufacturing-management/procurement-and-inbound/warehouse-receiving/types";
import { WAREHOUSE_RECEIPT_QUANTITY_EPSILON } from "@/modules/manufacturing-management/procurement-and-inbound/warehouse-receiving/quantity-validation";
import { resolveProductCategoryTypes } from "@/app/api/manufacturing/procurement/_category-type";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RECEIPT_NUMBER_MAX_LENGTH = 40;
const QUANTITY_EPSILON = WAREHOUSE_RECEIPT_QUANTITY_EPSILON;

const positiveId = z.coerce.number().int().positive();
const warehouseLineSchema = z.object({
    lineId: positiveId,
    productId: positiveId,
    receivedQuantity: z.coerce.number().finite().min(0)
});
const warehouseUnlistedLineSchema = z.object({
    productId: positiveId,
    receivedQuantity: z.coerce.number().finite().min(0),
    reason: z.string().trim().max(255).nullable().optional()
});

const warehouseRequestSchema = z.object({
    action: z.enum(["start", "save_draft", "submit_to_qa"]),
    purchaseOrderId: positiveId,
    workflowRevision: z.coerce.number().int().nonnegative(),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
    receiptNumber: z.string().trim().max(RECEIPT_NUMBER_MAX_LENGTH).nullable().optional(),
    receiptType: z.enum(["full", "partial"]).nullable().optional(),
    supplierDocumentTypeId: z.coerce.number().int().positive().nullable().optional(),
    receiptDate: z.string().trim().nullable().optional(),
    branchId: positiveId.optional(),
    lines: z.array(warehouseLineSchema).optional(),
    unlistedLines: z.array(warehouseUnlistedLineSchema).optional()
});

type WarehouseRequest = z.infer<typeof warehouseRequestSchema>;

interface DirectusOrder {
    purchase_order_id?: unknown;
    purchase_order_no?: unknown;
    reference?: unknown;
    supplier_name?: unknown;
    branch_id?: unknown;
    inventory_status?: unknown;
    payment_status?: unknown;
    workflow_revision?: unknown;
    currency_code?: unknown;
    total_amount?: unknown;
    total_foreign_currency?: unknown;
    date_approved?: unknown;
    remark?: unknown;
    date_encoded?: unknown;
    warehouse_receiving_at?: unknown;
    warehouse_received_by?: unknown;
}

interface DirectusLine {
    purchase_order_product_id?: unknown;
    purchase_order_id?: unknown;
    product_id?: unknown;
    branch_id?: unknown;
    ordered_quantity?: unknown;
    received?: unknown;
    unit_price?: unknown;
    unit_price_foreign?: unknown;
    discounted_amount?: unknown;
    discount_percent?: unknown;
    total_amount?: unknown;
    is_unlisted?: unknown;
}

interface DirectusProduct {
    product_id?: unknown;
    product_name?: unknown;
    product_code?: unknown;
}

interface DirectusReceiptType {
    id?: unknown;
    type?: unknown;
    shortcut?: unknown;
    max_length?: unknown;
    isOfficial?: unknown;
    is_thermal?: unknown;
}

interface DirectusReceiving {
    id?: unknown;
    purchase_order_product_id?: unknown;
    purchase_order_id?: unknown;
    purchase_order_line_id?: unknown;
    receiving_header_id?: unknown;
    product_id?: unknown;
    branch_id?: unknown;
    receipt_no?: unknown;
    receipt_date?: unknown;
    received_date?: unknown;
    received_quantity?: unknown;
    quantity_allocated?: unknown;
    quantity_rejected?: unknown;
    isPosted?: unknown;
    is_reverted?: unknown;
    receiving_method?: unknown;
    receipt_type?: unknown;
    qa_status?: unknown;
    is_replacement?: unknown;
    is_over_received?: unknown;
    over_delivery_quantity?: unknown;
    is_unlisted?: unknown;
    unlisted_reason?: unknown;
}

interface DirectusHeader {
    id?: unknown;
    receiving_ticket_no?: unknown;
    purchase_order_id?: unknown;
    branch_id?: unknown;
    workflow_revision?: unknown;
    idempotency_key?: unknown;
    posting_status?: unknown;
    created_by?: unknown;
    receipt_date?: unknown;
    receipt_type?: unknown;
    quantity_status?: unknown;
}

interface DirectusBranch {
    id?: unknown;
    branch_name?: unknown;
    branch_code?: unknown;
    isActive?: unknown;
}

class WarehouseReceivingError extends Error {
    constructor(message: string, readonly statusCode = 500) {
        super(message);
    }
}

function effectiveReceivedQuantity(row: DirectusReceiving): number {
    return Math.max(0, numberValue(row.received_quantity));
}

function bodyRows(body: unknown): Record<string, unknown>[] {
    return body && typeof body === "object" && "data" in body && Array.isArray(body.data)
        ? body.data as Record<string, unknown>[]
        : [];
}

function bodyData(body: unknown): Record<string, unknown> | null {
    return body && typeof body === "object" && "data" in body && body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? body.data as Record<string, unknown>
        : null;
}

function relationId(value: unknown, keys: string[] = ["id"]): number | null {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "object") {
        const record = value as Record<string, unknown>;
        for (const key of keys) {
            const nested = relationId(record[key], keys);
            if (nested !== null) return nested;
        }
        return null;
    }
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function numberValue(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function isOne(value: unknown): boolean {
    return value === true || Number(value) === 1;
}

function isWarehouse(row: DirectusReceiving): boolean {
    return String(row.receiving_method || "").trim().toUpperCase() === "WAREHOUSE";
}

function isUnposted(row: DirectusReceiving): boolean {
    return !isOne(row.isPosted) && !isOne(row.is_reverted);
}

function headerId(row: DirectusReceiving): number | null {
    return relationId(row.receiving_header_id, ["id", "receiving_header_id"]);
}

function lineId(row: DirectusReceiving | DirectusLine): number | null {
    return relationId(
        "purchase_order_line_id" in row ? row.purchase_order_line_id : row.purchase_order_product_id,
        ["purchase_order_product_id", "id"]
    );
}

function productId(row: DirectusReceiving | DirectusLine): number | null {
    return relationId(row.product_id, ["product_id", "id"]);
}

function validateDateOnly(value: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new WarehouseReceivingError("Receipt Date must use YYYY-MM-DD format.", 400);
    }
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
        throw new WarehouseReceivingError("Receipt Date is not a valid calendar date.", 400);
    }
    return value;
}

function directusUrl(path: string): string {
    return path.startsWith("/") ? path : `/${path}`;
}

async function directusJson(path: string, init?: RequestInit) {
    const response = await procurementDirectusFetch(directusUrl(path), init);
    const text = await response.text();
    let body: unknown = null;
    try {
        body = text ? JSON.parse(text) : null;
    } catch {
        body = text;
    }
    return { response, body, text };
}

async function directusRows(path: string, message: string): Promise<Record<string, unknown>[]> {
    const result = await directusJson(path);
    if (!result.response.ok) throw new WarehouseReceivingError(message, 503);
    return bodyRows(result.body);
}

async function loadOrder(purchaseOrderId: number): Promise<DirectusOrder> {
    const result = await directusJson(`/items/purchase_order/${purchaseOrderId}?fields=purchase_order_id,purchase_order_no,reference,supplier_name,branch_id,inventory_status,payment_status,workflow_revision,currency_code,total_amount,total_foreign_currency,date_approved,remark,date_encoded,warehouse_receiving_at,warehouse_received_by`);
    if (result.response.status === 404) throw new WarehouseReceivingError("Purchase order not found.", 404);
    if (!result.response.ok) throw new WarehouseReceivingError("Unable to load the purchase order.", 503);
    const order = bodyData(result.body) as DirectusOrder | null;
    if (!order) throw new WarehouseReceivingError("Purchase order data is unavailable.", 503);
    return order;
}

async function loadLines(purchaseOrderId: number) {
    const params = new URLSearchParams({
        "filter[purchase_order_id][_eq]": String(purchaseOrderId),
        fields: "purchase_order_product_id,purchase_order_id,product_id,branch_id,ordered_quantity,received,unit_price,unit_price_foreign,discounted_amount,discount_percent,total_amount,is_unlisted",
        limit: "-1",
        sort: "purchase_order_product_id"
    });
    const rows = await directusRows(`/items/purchase_order_products?${params.toString()}`, "Unable to load purchase-order lines.");
    const productIds = [...new Set(rows.map(productId).filter((id): id is number => id !== null))];
    const products = productIds.length === 0
        ? []
        : await directusRows(
            `/items/products?filter[product_id][_in]=${productIds.join(",")}&fields=product_id,product_name,product_code&limit=-1`,
            "Unable to load purchase-order products."
        );
    const productMap = new Map(products.map(product => [relationId(product.product_id, ["product_id", "id"]), product as DirectusProduct]));
    return rows.map(row => {
        const id = lineId(row as DirectusLine);
        const product = productMap.get(productId(row as DirectusLine) || 0);
        return {
            lineId: id || 0,
            productId: productId(row as DirectusLine) || 0,
            productName: String(product?.product_name || `Product #${productId(row as DirectusLine) || ""}`),
            productCode: String(product?.product_code || ""),
            orderedQuantity: numberValue(row.ordered_quantity),
            receivedFlag: isOne(row.received),
            unitPrice: numberValue(row.unit_price),
            unitPriceForeign: numberValue(row.unit_price_foreign),
            discountedAmount: numberValue(row.discounted_amount),
            discountPercent: numberValue(row.discount_percent),
            totalAmount: numberValue(row.total_amount),
            branchId: relationId(row.branch_id, ["id", "branch_id"]),
            isUnlisted: isOne(row.is_unlisted)
        };
    });
}

async function loadReceivingProducts(productIds: number[]) {
    if (productIds.length === 0) return [];
    return await directusRows(
        `/items/products?filter[product_id][_in]=${productIds.join(",")}&fields=product_id,product_name,product_code,isActive,unit_of_measurement.unit_shortcut,unit_of_measurement.unit_name&limit=-1`,
        "Unable to load unlisted receiving products."
    );
}

async function loadReceivingRows(purchaseOrderId: number): Promise<DirectusReceiving[]> {
    const params = new URLSearchParams({
        "filter[purchase_order_id][_eq]": String(purchaseOrderId),
        "filter[is_reverted][_eq]": "0",
        fields: "purchase_order_product_id,purchase_order_id,purchase_order_line_id,receiving_header_id,product_id,branch_id,receipt_no,receipt_date,received_date,received_quantity,quantity_allocated,isPosted,is_reverted,is_replacement,receiving_method,receipt_type,qa_status,is_unlisted,unlisted_reason",
        limit: "-1",
        sort: "purchase_order_product_id"
    });
    return await directusRows(`/items/purchase_order_receiving?${params.toString()}`, "Unable to load receiving history.") as DirectusReceiving[];
}

async function loadHeaders(purchaseOrderId: number): Promise<DirectusHeader[]> {
    const params = new URLSearchParams({
        "filter[purchase_order_id][_eq]": String(purchaseOrderId),
        fields: "id,receiving_ticket_no,purchase_order_id,branch_id,workflow_revision,idempotency_key,posting_status,created_by,receipt_date,receipt_type,quantity_status",
        limit: "-1",
        sort: "-id"
    });
    return await directusRows(`/items/purchase_order_receiving_headers?${params.toString()}`, "Unable to load receiving drafts.") as DirectusHeader[];
}

async function loadBranch(branchId: number): Promise<DirectusBranch> {
    const result = await directusJson(`/items/branches/${branchId}?fields=id,branch_name,branch_code,isActive`);
    if (!result.response.ok) throw new WarehouseReceivingError("The selected receiving branch could not be loaded.", 503);
    const branch = bodyData(result.body) as DirectusBranch | null;
    if (!branch || (branch.isActive !== undefined && !isOne(branch.isActive))) {
        throw new WarehouseReceivingError("The selected receiving branch is not active.", 400);
    }
    return branch;
}

async function loadSupplierName(value: unknown): Promise<string> {
    const supplierId = relationId(value, ["id", "supplier_id"]);
    if (!supplierId) return "Unknown supplier";
    const result = await directusJson(`/items/suppliers/${supplierId}?fields=id,supplier_name`);
    if (!result.response.ok) return `Supplier #${supplierId}`;
    const supplier = bodyData(result.body);
    return String(supplier?.supplier_name || `Supplier #${supplierId}`);
}

async function findWarehouseHeader(purchaseOrderId: number, workflowRevision: number): Promise<DirectusHeader | null> {
    const headers = await loadHeaders(purchaseOrderId);
    return headers.find(header =>
        Number(header.workflow_revision) === workflowRevision
        && String(header.posting_status || "") === "Reserved"
    ) || null;
}

async function duplicateReceiptNumber(receiptNumber: string, currentHeaderId: number): Promise<boolean> {
    const params = new URLSearchParams({
        "filter[receiving_ticket_no][_eq]": receiptNumber,
        fields: "id",
        limit: "-1"
    });
    const rows = await directusRows(`/items/purchase_order_receiving_headers?${params.toString()}`, "Unable to verify Receipt Number uniqueness.");
    return rows.some(row => Number(row.id) !== currentHeaderId);
}

async function patchPurchaseOrderConditionally(
    purchaseOrderId: number,
    currentStatus: number,
    currentRevision: number,
    data: Record<string, unknown>
): Promise<boolean> {
    const result = await directusJson(`/items/purchase_order?fields=purchase_order_id,inventory_status,workflow_revision`, {
        method: "PATCH",
        body: JSON.stringify({
            query: {
                filter: {
                    purchase_order_id: { _eq: purchaseOrderId },
                    inventory_status: { _eq: currentStatus },
                    workflow_revision: { _eq: currentRevision }
                },
                limit: 1
            },
            data
        })
    });
    if (!result.response.ok) {
        throw new WarehouseReceivingError("Unable to update the purchase-order workflow.", 503);
    }
    return bodyRows(result.body).length === 1;
}

async function patchHeader(headerId: number, data: Record<string, unknown>) {
    const result = await directusJson(`/items/purchase_order_receiving_headers/${headerId}`, {
        method: "PATCH",
        body: JSON.stringify({
            ...data,
            updated_at: formatPhtDateTime()
        })
    });
    if (!result.response.ok) throw new WarehouseReceivingError("Unable to persist the warehouse receiving draft.", 503);
}

async function deleteReceivingRow(id: number) {
    const result = await directusJson(`/items/purchase_order_receiving/${id}`, { method: "DELETE" });
    if (!result.response.ok) throw new WarehouseReceivingError(`Warehouse draft line ${id} could not be removed during rollback.`, 503);
}

async function writeWorkflowHistory(input: {
    purchaseOrderId: number;
    action: string;
    actorId: number;
    fromStatus: number;
    toStatus: number;
    revisionBefore: number;
    revisionAfter: number;
    remarks: string;
}) {
    const result = await directusJson("/items/purchase_order_approval_history", {
        method: "POST",
        body: JSON.stringify({
            purchase_order_id: input.purchaseOrderId,
            action: input.action,
            approval_stage: "System",
            actor_id: input.actorId,
            actor_role_id: null,
            remarks: input.remarks,
            from_inventory_status: input.fromStatus,
            to_inventory_status: input.toStatus,
            revision_before: input.revisionBefore,
            revision_after: input.revisionAfter,
            created_at: formatPhtDateTime()
        })
    });
    if (!result.response.ok) throw new WarehouseReceivingError("Purchase-order workflow history could not be recorded.", 503);
}

function orderBranchId(order: DirectusOrder): number {
    const branchId = relationId(order.branch_id, ["id", "branch_id"]);
    if (!branchId) throw new WarehouseReceivingError("The purchase order does not have a valid receiving branch.", 409);
    return branchId;
}

function statusId(order: DirectusOrder): number {
    const status = Number(order.inventory_status);
    return Number.isSafeInteger(status) ? status : 0;
}

function workflowRevision(order: DirectusOrder): number {
    const revision = Number(order.workflow_revision || 0);
    return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

function dateOnly(value: unknown): string | null {
    if (value === null || value === undefined || value === "") return null;
    const normalized = String(value).trim();
    return normalized ? normalized.slice(0, 10) : null;
}

async function loadReceiptTypes(): Promise<WarehouseReceiptTypeOption[]> {
    const params = new URLSearchParams({
        fields: "id,type,shortcut,max_length,isOfficial,is_thermal",
        sort: "id",
        limit: "-1"
    });
    const rows = await directusRows(`/items/sales_invoice_type?${params.toString()}`, "Unable to load receipt types.") as DirectusReceiptType[];
    const result: WarehouseReceiptTypeOption[] = [];
    for (const row of rows) {
        const id = relationId(row.id);
        const type = String(row.type || "").trim();
        const shortcut = String(row.shortcut || "").trim();
        const maxLength = Number(row.max_length) || 40;
        const isOfficial = row.isOfficial === null || row.isOfficial === undefined ? null : isOne(row.isOfficial);
        const isThermal = isOne(row.is_thermal);
        if (id && type) {
            result.push({
                id,
                type,
                shortcut: shortcut || type,
                label: shortcut ? `${type} (${shortcut})` : type,
                maxLength,
                isOfficial,
                isThermal
            });
        }
    }
    return result;
}

function buildReceiptHistory(
    receivingRows: DirectusReceiving[],
    headers: DirectusHeader[],
    lines: Array<{
        lineId: number;
        productId: number;
        productName: string;
        productCode: string;
    }>,
    receiptTypeMap: Map<number, WarehouseReceiptTypeOption>,
    receiptTypeByCode: Map<string, WarehouseReceiptTypeOption>,
    currentHeaderId: number,
    currentStatus: number,
    productsById: Map<number, { productName: string; productCode: string }> = new Map()
): WarehouseReceivingReceiptHistory[] {
    const headersById = new Map<number, DirectusHeader>();
    for (const header of headers) {
        const id = relationId(header.id);
        if (id) headersById.set(id, header);
    }
    const linesById = new Map(lines.map(line => [line.lineId, line]));
    const grouped = new Map<string, {
        id: number | null;
        receiptNumber: string;
        receiptDate: string | null;
        receiptType: string | null;
        supplierDocumentTypeId?: number | null;
        supplierDocumentTypeCode?: string | null;
        status: WarehouseReceiptHistoryStatus;
        isCurrent: boolean;
        totalReceivedQuantity: number;
        lines: Map<number, WarehouseReceivingReceiptHistoryLine>;
    }>();

    for (const row of receivingRows) {
        if (isOne(row.is_reverted) || isOne(row.is_replacement)) continue;

        const rowHeaderId = headerId(row);
        const isCurrent = currentHeaderId > 0
            && isWarehouse(row)
            && isUnposted(row)
            && rowHeaderId === currentHeaderId;
        const header = rowHeaderId ? headersById.get(rowHeaderId) : undefined;
        const isAwaitingQa = !isCurrent && (!isOne(row.isPosted) || header?.posting_status === "Reserved");

        const receiptNumber = String(header?.receiving_ticket_no || row.receipt_no || "Unnumbered receipt").trim();
        const key = rowHeaderId ? `header:${rowHeaderId}` : `legacy:${receiptNumber}`;
        const status: WarehouseReceiptHistoryStatus = isCurrent
            ? (currentStatus === INVENTORY_STATUS.QA_RECEIVING || currentStatus === LEGACY_FOR_PICKUP_STATUS_ID ? "Awaiting QA" : "Current Draft")
            : isAwaitingQa
                ? "Awaiting QA"
                : (rowHeaderId ? "Posted" : "Legacy");

        const rawDocTypeId = relationId(header?.receipt_type) ?? relationId(row.receipt_type);
        const rawDocTypeCode = typeof header?.receipt_type === "string" ? header.receipt_type.trim().toUpperCase() : null;
        const matchedDocType = (rawDocTypeId ? receiptTypeMap.get(rawDocTypeId) : null)
            ?? (rawDocTypeCode ? receiptTypeByCode.get(rawDocTypeCode) : null);

        const existing = grouped.get(key);
        const entry = existing || {
            id: rowHeaderId,
            receiptNumber,
            receiptDate: dateOnly(header?.receipt_date) || dateOnly(row.receipt_date) || dateOnly(row.received_date),
            receiptType: matchedDocType?.shortcut || (header?.receipt_type == null
                ? (row.receipt_type == null ? null : String(row.receipt_type))
                : String(header.receipt_type)),
            supplierDocumentTypeId: matchedDocType?.id ?? rawDocTypeId ?? null,
            supplierDocumentTypeCode: matchedDocType?.shortcut ?? rawDocTypeCode ?? null,
            status,
            isCurrent,
            totalReceivedQuantity: 0,
            lines: new Map<number, WarehouseReceivingReceiptHistoryLine>()
        };

        entry.isCurrent = entry.isCurrent || isCurrent;
        entry.totalReceivedQuantity += effectiveReceivedQuantity(row);
        const receivingLineId = lineId(row);
        if (receivingLineId) {
            const line = linesById.get(receivingLineId);
            const productIdValue = productId(row) || line?.productId || 0;
            const product = productsById.get(productIdValue);
            const lineEntry = entry.lines.get(receivingLineId) || {
                lineId: receivingLineId,
                productId: productIdValue,
                productName: line?.productName || product?.productName || `Product #${productIdValue || ""}`,
                productCode: line?.productCode || product?.productCode || "",
                receivedQuantity: 0,
                isUnlisted: isOne(row.is_unlisted)
            };
            lineEntry.receivedQuantity += effectiveReceivedQuantity(row);
            entry.lines.set(receivingLineId, lineEntry);
        }
        grouped.set(key, entry);
    }

    return [...grouped.values()]
        .map(entry => ({
            ...entry,
            lines: [...entry.lines.values()]
                .filter(line => line.receivedQuantity > QUANTITY_EPSILON)
                .sort((left, right) => left.lineId - right.lineId)
        }))
        .filter(entry => entry.lines.length > 0 || entry.isCurrent)
        .sort((left, right) =>
            Number(right.isCurrent) - Number(left.isCurrent)
            || String(right.receiptDate || "").localeCompare(String(left.receiptDate || ""))
            || (right.id || 0) - (left.id || 0)
        );
}

async function buildOrderView(order: DirectusOrder) {
    const purchaseOrderId = relationId(order.purchase_order_id, ["purchase_order_id", "id"]);
    if (!purchaseOrderId) throw new WarehouseReceivingError("Purchase order data is invalid.", 503);
    const [lines, receivingRows, headers, supplierName, branch, receiptTypes] = await Promise.all([
        loadLines(purchaseOrderId),
        loadReceivingRows(purchaseOrderId),
        loadHeaders(purchaseOrderId),
        loadSupplierName(order.supplier_name),
        loadBranch(orderBranchId(order)),
        loadReceiptTypes()
    ]);
    const receiptTypeMap = new Map(receiptTypes.map(item => [item.id, item]));
    const receiptTypeByCode = new Map(receiptTypes.map(item => [item.shortcut.toUpperCase(), item]));
    const warehouseHeaders = headers.filter(header => String(header.posting_status || "") === "Reserved");
    const currentWarehouseHeader = statusId(order) === INVENTORY_STATUS.WAREHOUSE_RECEIVING
        ? warehouseHeaders.find(header => Number(header.workflow_revision) === workflowRevision(order)) || null
        : null;
    const warehouseHeaderId = Number(currentWarehouseHeader?.id || 0);
    const warehouseRows = receivingRows.filter(row =>
        isWarehouse(row)
        && isUnposted(row)
        && headerId(row) === warehouseHeaderId
    );
    const recordedPriorRows = receivingRows.filter(row => {
        if (isOne(row.is_reverted) || isOne(row.is_replacement)) return false;
        if (warehouseHeaderId > 0 && headerId(row) === warehouseHeaderId) return false;
        return true;
    });
    const previousByLine = new Map<number, number>();
    for (const row of recordedPriorRows) {
        const id = lineId(row);
        if (!id) continue;
        previousByLine.set(id, (previousByLine.get(id) || 0) + effectiveReceivedQuantity(row));
    }
    const draftByLine = new Map<number, number>();
    for (const row of warehouseRows) {
        const id = lineId(row);
        if (!id) continue;
        draftByLine.set(id, (draftByLine.get(id) || 0) + Math.max(0, numberValue(row.received_quantity)));
    }
    const unlistedRows = warehouseRows.filter(row => isOne(row.is_unlisted));
    const unlistedProductIds = [...new Set(unlistedRows.map(productId).filter((id): id is number => id !== null))];
    const unlistedProducts = await loadReceivingProducts(unlistedProductIds);
    const productsById = new Map(unlistedProducts.map(product => {
        const id = relationId(product.product_id, ["product_id", "id"]) || 0;
        const uom = product.unit_of_measurement && typeof product.unit_of_measurement === "object"
            ? String((product.unit_of_measurement as Record<string, unknown>).unit_shortcut
                || (product.unit_of_measurement as Record<string, unknown>).unit_name
                || "PCS")
            : "PCS";
        return [id, {
            productName: String(product.product_name || `Product #${id}`),
            productCode: String(product.product_code || ""),
            uom
        }] as const;
    }));
    const unlistedByProduct = new Map<number, {
        clientId: string;
        receivingLineId?: number;
        productId: number;
        productName: string;
        productCode: string;
        uom: string;
        receivedQuantity: string;
        unitPrice: number;
        isUnlisted: true;
    }>();
    for (const row of unlistedRows) {
        const pid = productId(row);
        if (!pid) continue;
        const product = productsById.get(pid);
        const receivingLineId = relationId(row.purchase_order_product_id, ["purchase_order_product_id", "id"]) || undefined;
        const existing = unlistedByProduct.get(pid);
        const quantity = Math.max(0, numberValue(row.received_quantity));
        if (existing) {
            existing.receivedQuantity = String(Number(existing.receivedQuantity) + quantity);
            continue;
        }
        unlistedByProduct.set(pid, {
            clientId: `receiving-${receivingLineId || pid}`,
            receivingLineId,
            productId: pid,
            productName: product?.productName || `Product #${pid}`,
            productCode: product?.productCode || "",
            uom: product?.uom || "PCS",
            receivedQuantity: String(quantity),
            unitPrice: 0,
            isUnlisted: true
        });
    }
    const viewLines = lines.map(line => {
        const previouslyReceivedQuantity = line.isUnlisted ? 0 : (previousByLine.get(line.lineId) || 0);
        const currentReceivedQuantity = draftByLine.get(line.lineId) || 0;
        const orderedQuantity = line.isUnlisted ? 0 : line.orderedQuantity;
        return {
            ...line,
            orderedQuantity,
            previouslyReceivedQuantity,
            currentReceivedQuantity,
            remainingQuantity: Math.max(0, orderedQuantity - previouslyReceivedQuantity),
            allowableQuantity: Math.max(0, orderedQuantity - previouslyReceivedQuantity)
        };
    });
    const receiptHistory = buildReceiptHistory(
        receivingRows,
        headers,
        lines,
        receiptTypeMap,
        receiptTypeByCode,
        warehouseHeaderId,
        statusId(order),
        productsById
    );

    let draftSupplierDocumentTypeId: number | null = null;
    let draftSupplierDocumentTypeCode: string | null = null;
    if (currentWarehouseHeader) {
        const parsedHeaderTypeId = relationId(currentWarehouseHeader.receipt_type);
        const matched = parsedHeaderTypeId
            ? receiptTypeMap.get(parsedHeaderTypeId)
            : (typeof currentWarehouseHeader.receipt_type === "string" ? receiptTypeByCode.get(currentWarehouseHeader.receipt_type.trim().toUpperCase()) : null);
        draftSupplierDocumentTypeId = matched?.id ?? parsedHeaderTypeId ?? null;
        draftSupplierDocumentTypeCode = matched?.shortcut ?? null;
    }

    return {
        id: purchaseOrderId,
        poNumber: String(order.purchase_order_no || order.reference || `PO-${purchaseOrderId}`),
        purchaseOrderNumber: String(order.purchase_order_no || ""),
        referenceNumber: order.reference ? String(order.reference) : null,
        supplierName,
        supplierId: relationId(order.supplier_name, ["id", "supplier_id"]),
        branch: {
            id: relationId(branch.id, ["id", "branch_id"]) || orderBranchId(order),
            name: String(branch.branch_name || ""),
            code: String(branch.branch_code || "")
        },
        branchId: orderBranchId(order),
        status: inventoryStatusToPurchaseOrderStatus(statusId(order), Number(order.payment_status)) as string,
        inventoryStatus: statusId(order) as InventoryStatusId,
        workflowRevision: workflowRevision(order),
        currencyCode: String(order.currency_code || "PHP").trim().toUpperCase(),
        totalAmount: numberValue(order.total_amount),
        totalPhpAmount: numberValue(order.total_amount),
        totalForeignAmount: order.total_foreign_currency == null
            ? null
            : numberValue(order.total_foreign_currency),
        dateApproved: order.date_approved ? String(order.date_approved) : null,
        warehouseReceivingAt: order.warehouse_receiving_at ? String(order.warehouse_receiving_at) : null,
        warehouseReceivedBy: relationId(order.warehouse_received_by, ["id", "user_id"]),
        remarks: String(order.remark || "").trim(),
        lines: viewLines,
        unlistedLines: [...unlistedByProduct.values()],
        receiptHistory,
        draft: statusId(order) === INVENTORY_STATUS.WAREHOUSE_RECEIVING && currentWarehouseHeader
            ? {
                id: Number(currentWarehouseHeader.id),
                receiptNumber: String(currentWarehouseHeader.receiving_ticket_no || ""),
                receiptDate: currentWarehouseHeader.receipt_date ? String(currentWarehouseHeader.receipt_date).slice(0, 10) : "",
                receiptType: (String(currentWarehouseHeader.quantity_status || "").toUpperCase() === "FULL" ? "full" : "partial") as "full" | "partial",
                supplierDocumentTypeId: draftSupplierDocumentTypeId,
                supplierDocumentTypeCode: draftSupplierDocumentTypeCode,
                quantityStatus: String(currentWarehouseHeader.quantity_status || "PARTIAL") as "FULL" | "PARTIAL",
                postingStatus: String(currentWarehouseHeader.posting_status || "Reserved")
            }
            : null,
        pendingQaReceipt: null
    };
}

async function requireReceiptMetadata(command: WarehouseRequest) {
    const receiptNumber = command.receiptNumber?.trim() || "";
    if (!receiptNumber) throw new WarehouseReceivingError("Receipt Number is required.", 400);

    const receiptDate = command.receiptDate?.trim() || "";
    if (!receiptDate) throw new WarehouseReceivingError("Receipt Date is required.", 400);

    const supplierDocumentTypeId = relationId(command.supplierDocumentTypeId);
    let selectedDocType: WarehouseReceiptTypeOption | null = null;
    if (supplierDocumentTypeId) {
        const receiptTypes = await loadReceiptTypes();
        selectedDocType = receiptTypes.find(type => type.id === supplierDocumentTypeId) || null;
        if (!selectedDocType) {
            throw new WarehouseReceivingError("Selected Receipt Type is invalid.", 400);
        }
    } else if (command.action === "submit_to_qa") {
        throw new WarehouseReceivingError("Receipt Type is required before submitting to QA.", 400);
    }

    const maxAllowedLength = selectedDocType?.maxLength || RECEIPT_NUMBER_MAX_LENGTH;
    if (receiptNumber.length > maxAllowedLength) {
        throw new WarehouseReceivingError(`Receipt Number cannot exceed ${maxAllowedLength} characters for ${selectedDocType?.shortcut || "this receipt type"}.`, 400);
    }

    return {
        receiptNumber,
        receiptDate: validateDateOnly(receiptDate),
        receiptType: command.receiptType || "full",
        supplierDocumentTypeId: selectedDocType?.id ?? null,
        supplierDocumentTypeCode: selectedDocType?.shortcut ?? null
    };
}

async function validateWarehouseLines(order: DirectusOrder, command: WarehouseRequest, headerIdValue: number) {
    const purchaseOrderId = relationId(order.purchase_order_id, ["purchase_order_id", "id"]) || 0;
    const submittedLines = command.lines || [];
    const lines = await loadLines(purchaseOrderId);
    const submittedById = new Map<number, typeof submittedLines[number]>();
    for (const line of submittedLines) {
        if (submittedById.has(line.lineId)) throw new WarehouseReceivingError("Duplicate purchase-order lines are not allowed.", 400);
        submittedById.set(line.lineId, line);
    }
    const poLineIds = new Set(lines.map(line => line.lineId));
    const missingLine = lines.find(line => !submittedById.has(line.lineId));
    if (missingLine) {
        throw new WarehouseReceivingError(`Missing warehouse quantity for line ${missingLine.lineId}.`, 400);
    }
    const unknownLine = submittedLines.find(line => !poLineIds.has(line.lineId));
    if (unknownLine) {
        throw new WarehouseReceivingError(`Line ${unknownLine.lineId} does not belong to this purchase order.`, 400);
    }

    const receivingRows = await loadReceivingRows(purchaseOrderId);
    const recordedPriorRows = receivingRows.filter(row => {
        if (isOne(row.is_reverted) || isOne(row.is_replacement)) return false;
        if (headerIdValue > 0 && headerId(row) === headerIdValue) return false;
        return true;
    });
    const postedByLine = new Map<number, number>();
    for (const row of recordedPriorRows) {
        const id = lineId(row);
        if (id) postedByLine.set(id, (postedByLine.get(id) || 0) + effectiveReceivedQuantity(row));
    }
    const validated = lines.map(line => {
        const submitted = submittedById.get(line.lineId)!;
        if (submitted.productId !== line.productId) throw new WarehouseReceivingError(`Product mismatch for line ${line.lineId}.`, 400);
        const previous = postedByLine.get(line.lineId) || 0;
        const allowable = Math.max(0, line.orderedQuantity - previous);
        return {
            line,
            quantity: submitted.receivedQuantity,
            overage: Math.max(0, submitted.receivedQuantity - allowable)
        };
    });

    const rawUnlisted = command.unlistedLines || [];
    const unlistedProductIds: number[] = [];
    for (const item of rawUnlisted) {
        if (unlistedProductIds.includes(item.productId)) {
            throw new WarehouseReceivingError(`Unlisted product ${item.productId} is duplicated.`, 400);
        }
        if (lines.some(line => line.productId === item.productId)) {
            throw new WarehouseReceivingError(`Product ${item.productId} is already a purchase-order line.`, 400);
        }
        unlistedProductIds.push(item.productId);
    }
    const products = unlistedProductIds.length > 0 ? await loadReceivingProducts(unlistedProductIds) : [];
    const productsById = new Map(products.map(product => [relationId(product.product_id, ["product_id", "id"]), product] as const));
    for (const productIdValue of unlistedProductIds) {
        const product = productsById.get(productIdValue);
        if (!product || !isOne(product.isActive === undefined ? 1 : product.isActive)) {
            throw new WarehouseReceivingError(`Unlisted product ${productIdValue} is not active or does not exist.`, 400);
        }
    }
    let categoryTypes = new Map<number, string>();
    if (unlistedProductIds.length > 0) {
        try {
            categoryTypes = await resolveProductCategoryTypes(unlistedProductIds) as Map<number, string>;
        } catch {
            categoryTypes = new Map();
        }
    }
    const unlisted = rawUnlisted
        .filter(item => item.receivedQuantity > QUANTITY_EPSILON)
        .map(item => {
            const product = productsById.get(item.productId);
            const uomRelation = product?.unit_of_measurement && typeof product.unit_of_measurement === "object"
                ? product.unit_of_measurement as Record<string, unknown>
                : null;
            return {
                productId: item.productId,
                quantity: item.receivedQuantity,
                reason: item.reason?.trim() || null,
                productName: String(product?.product_name || `Product #${item.productId}`),
                productCode: String(product?.product_code || ""),
                uom: String(uomRelation?.unit_shortcut || uomRelation?.unit_name || "PCS"),
                categoryType: categoryTypes.get(item.productId) || "RAW_MATERIAL"
            };
        });

    if (command.action === "submit_to_qa") {
        const metadata = await requireReceiptMetadata(command);
        const total = validated.reduce((sum, item) => sum + item.quantity, 0)
            + unlisted.reduce((sum, item) => sum + item.quantity, 0);
        if (metadata.receiptType === "partial" && total <= QUANTITY_EPSILON) {
            throw new WarehouseReceivingError("A partial warehouse receipt must include at least one received quantity.", 400);
        }
        if (metadata.receiptType === "full" && validated.some(item => item.quantity + QUANTITY_EPSILON < Math.max(0, item.line.orderedQuantity - (postedByLine.get(item.line.lineId) || 0)))) {
            throw new WarehouseReceivingError("A full warehouse receipt must cover the remaining quantity on every line.", 400);
        }
    }
    void headerIdValue;
    return { validated, unlisted };
}

async function persistWarehouseDraft(order: DirectusOrder, command: WarehouseRequest, options: { skipBuildView?: boolean } = {}) {
    const purchaseOrderId = relationId(order.purchase_order_id, ["purchase_order_id", "id"]) || 0;
    const header = await findWarehouseHeader(purchaseOrderId, workflowRevision(order));
    if (!header) throw new WarehouseReceivingError("The warehouse receiving draft could not be found. Start Warehouse Receiving again.", 409);
    const headerIdValue = Number(header.id);
    if (!Number.isSafeInteger(headerIdValue) || headerIdValue <= 0) throw new WarehouseReceivingError("The warehouse receiving draft has an invalid header ID.", 503);
    const metadata = await requireReceiptMetadata(command);
    const { validated, unlisted } = await validateWarehouseLines(order, command, headerIdValue);
    if (await duplicateReceiptNumber(metadata.receiptNumber, headerIdValue)) {
        throw new WarehouseReceivingError("Receipt Number is already in use.", 409);
    }
    const priorHeader = {
        receiving_ticket_no: header.receiving_ticket_no ?? null,
        receipt_date: header.receipt_date ?? null,
        receipt_type: header.receipt_type ?? null,
        quantity_status: header.quantity_status ?? "PARTIAL"
    };
    const existingRows = (await loadReceivingRows(purchaseOrderId)).filter(row => isWarehouse(row) && isUnposted(row) && headerId(row) === headerIdValue);
    const existingByLine = new Map(existingRows.filter(row => !isOne(row.is_unlisted)).map(row => [lineId(row) || 0, row]));
    const existingUnlistedByProduct = new Map<number, DirectusReceiving>();
    for (const row of existingRows.filter(row => isOne(row.is_unlisted))) {
        const productIdValue = productId(row);
        if (productIdValue) existingUnlistedByProduct.set(productIdValue, row);
    }
    const createdIds: number[] = [];
    const createdPoLineIds: number[] = [];
    const updatedSnapshots: Array<{ id: number; data: Record<string, unknown> }> = [];
    const branchId = relationId(order.branch_id, ["id", "branch_id"]);
    try {
        await patchHeader(headerIdValue, {
            receiving_ticket_no: metadata.receiptNumber,
            receipt_date: metadata.receiptDate,
            receipt_type: metadata.supplierDocumentTypeId ?? metadata.supplierDocumentTypeCode ?? metadata.receiptType,
            quantity_status: metadata.receiptType === "full" ? "FULL" : "PARTIAL"
        });
        await Promise.all(validated.map(async item => {
            const receiptRow = existingByLine.get(item.line.lineId);
            if (item.quantity <= QUANTITY_EPSILON) {
                if (receiptRow) {
                    const id = Number(receiptRow.purchase_order_product_id);
                    await deleteReceivingRow(id);
                }
                return;
            }
            const payload = {
                purchase_order_id: purchaseOrderId,
                purchase_order_line_id: item.line.lineId,
                product_id: item.line.productId,
                branch_id: branchId,
                receiving_header_id: headerIdValue,
                receipt_no: metadata.receiptNumber,
                receipt_date: metadata.receiptDate,
                received_date: null,
                received_quantity: item.quantity,
                quantity_allocated: 0,
                isPosted: 0,
                is_reverted: 0,
                receiving_method: "WAREHOUSE",
                receipt_type: metadata.supplierDocumentTypeId,
                qa_status: "Pending",
                is_over_received: item.overage > QUANTITY_EPSILON ? 1 : 0,
                over_delivery_quantity: item.overage > QUANTITY_EPSILON ? item.overage : 0,
                batch_no: null,
                mm_lot_id: null,
                expiry_date: null,
                unit_price: item.line.unitPrice,
                discounted_amount: item.line.discountedAmount,
                total_amount: item.line.totalAmount,
                allocated_expense_php: 0,
                final_landed_unit_cost: item.line.unitPrice,
                rejection_reason: null,
                is_unlisted: 0,
                unlisted_reason: null
            } as Record<string, unknown>;
            if (receiptRow) {
                const id = Number(receiptRow.purchase_order_product_id);
                updatedSnapshots.push({
                    id,
                    data: Object.fromEntries(Object.keys(payload).map(key => [key, (receiptRow as Record<string, unknown>)[key] ?? null]))
                });
                const result = await directusJson(`/items/purchase_order_receiving/${id}`, {
                    method: "PATCH",
                    body: JSON.stringify(payload)
                });
                if (!result.response.ok) throw new WarehouseReceivingError("Unable to update a warehouse receiving line.", 503);
            } else {
                const result = await directusJson("/items/purchase_order_receiving", {
                    method: "POST",
                    body: JSON.stringify(payload)
                });
                if (!result.response.ok) throw new WarehouseReceivingError("Unable to create a warehouse receiving line.", 503);
                const createdId = Number(bodyData(result.body)?.purchase_order_product_id || bodyData(result.body)?.id);
                if (!Number.isSafeInteger(createdId) || createdId <= 0) throw new WarehouseReceivingError("Directus did not return the warehouse receiving line ID.", 503);
                createdIds.push(createdId);
            }
        }));

        const unlistedLineIdByProduct = new Map<number, number>();
        if (command.action === "submit_to_qa") {
            for (const item of unlisted) {
                const existingRow = existingUnlistedByProduct.get(item.productId);
                const linkedLineId = existingRow
                    ? relationId(existingRow.purchase_order_line_id, ["purchase_order_product_id", "id"])
                    : null;
                if (linkedLineId) {
                    unlistedLineIdByProduct.set(item.productId, linkedLineId);
                    continue;
                }
                const createLine = await directusJson("/items/purchase_order_products", {
                    method: "POST",
                    body: JSON.stringify({
                        purchase_order_id: purchaseOrderId,
                        product_id: item.productId,
                        ordered_quantity: item.quantity,
                        unit_price: 0,
                        unit_price_foreign: 0,
                        vat_amount: 0,
                        withholding_amount: 0,
                        total_amount: 0,
                        branch_id: branchId,
                        gross_amount: 0,
                        discounted_amount: 0,
                        net_amount: 0,
                        purchase_intent: "Buffer_Stock",
                        gross_amount_foreign: 0,
                        net_amount_foreign: 0,
                        discount_percent: 0,
                        vat_percent: 0,
                        withholding_percent: 0,
                        discount_mode: "Percentage",
                        discount_amount_foreign: 0,
                        category_type: item.categoryType,
                        is_unlisted: 1
                    })
                });
                if (!createLine.response.ok) throw new WarehouseReceivingError("Unable to add the unlisted item to the purchase order.", 503);
                const createdLineId = Number(
                    bodyData(createLine.body)?.purchase_order_product_id
                    || bodyData(createLine.body)?.id
                );
                if (!Number.isSafeInteger(createdLineId) || createdLineId <= 0) {
                    throw new WarehouseReceivingError("Directus did not return the unlisted purchase-order line ID.", 503);
                }
                createdPoLineIds.push(createdLineId);
                unlistedLineIdByProduct.set(item.productId, createdLineId);
            }
        }

        for (const item of unlisted) {
            const receiptRow = existingUnlistedByProduct.get(item.productId);
            const unlistedPayload = {
                purchase_order_id: purchaseOrderId,
                purchase_order_line_id: unlistedLineIdByProduct.get(item.productId) ?? null,
                product_id: item.productId,
                branch_id: branchId,
                receiving_header_id: headerIdValue,
                receipt_no: metadata.receiptNumber,
                receipt_date: metadata.receiptDate,
                received_date: null,
                received_quantity: item.quantity,
                quantity_allocated: 0,
                isPosted: 0,
                is_reverted: 0,
                receiving_method: "WAREHOUSE",
                receipt_type: metadata.supplierDocumentTypeId,
                qa_status: "Pending",
                is_over_received: 1,
                over_delivery_quantity: item.quantity,
                batch_no: null,
                mm_lot_id: null,
                expiry_date: null,
                unit_price: 0,
                discounted_amount: 0,
                total_amount: 0,
                allocated_expense_php: 0,
                final_landed_unit_cost: 0,
                rejection_reason: null,
                is_unlisted: 1,
                unlisted_reason: item.reason
            } as Record<string, unknown>;
            if (receiptRow) {
                const id = Number(receiptRow.purchase_order_product_id);
                updatedSnapshots.push({
                    id,
                    data: Object.fromEntries(Object.keys(unlistedPayload).map(key => [key, (receiptRow as Record<string, unknown>)[key] ?? null]))
                });
                const result = await directusJson(`/items/purchase_order_receiving/${id}`, {
                    method: "PATCH",
                    body: JSON.stringify(unlistedPayload)
                });
                if (!result.response.ok) throw new WarehouseReceivingError("Unable to update an unlisted receiving line.", 503);
            } else {
                const result = await directusJson("/items/purchase_order_receiving", {
                    method: "POST",
                    body: JSON.stringify(unlistedPayload)
                });
                if (!result.response.ok) throw new WarehouseReceivingError("Unable to create an unlisted receiving line.", 503);
                const createdId = Number(bodyData(result.body)?.purchase_order_product_id || bodyData(result.body)?.id);
                if (!Number.isSafeInteger(createdId) || createdId <= 0) throw new WarehouseReceivingError("Directus did not return the unlisted receiving line ID.", 503);
                createdIds.push(createdId);
            }
        }

        const submittedUnlistedProductIds = new Set(unlisted.map(item => item.productId));
        for (const [productIdValue, row] of existingUnlistedByProduct) {
            if (!submittedUnlistedProductIds.has(productIdValue)) {
                await deleteReceivingRow(Number(row.purchase_order_product_id));
            }
        }
    } catch (error) {
        await patchHeader(headerIdValue, priorHeader).catch(() => undefined);
        for (const snapshot of [...updatedSnapshots].reverse()) {
            await directusJson(`/items/purchase_order_receiving/${snapshot.id}`, { method: "PATCH", body: JSON.stringify(snapshot.data) }).catch(() => undefined);
        }
        for (const id of [...createdIds].reverse()) await deleteReceivingRow(id).catch(() => undefined);
        for (const id of [...createdPoLineIds].reverse()) {
            await directusJson(`/items/purchase_order_products/${id}`, { method: "DELETE" }).catch(() => undefined);
        }
        throw error;
    }
    if (options.skipBuildView) return null as unknown as ReturnType<typeof buildOrderView>;
    return buildOrderView(await loadOrder(purchaseOrderId));
}

async function startWarehouseReceiving(order: DirectusOrder, command: WarehouseRequest, actorId: number) {
    const purchaseOrderId = relationId(order.purchase_order_id, ["purchase_order_id", "id"]) || 0;
    const currentStatus = statusId(order);
    const currentRevision = workflowRevision(order);
    if (currentStatus === INVENTORY_STATUS.WAREHOUSE_RECEIVING) {
        const header = await findWarehouseHeader(purchaseOrderId, currentRevision);
        if (!header) throw new WarehouseReceivingError("The purchase order is in Warehouse Receiving but its draft is missing.", 409);
        return buildOrderView(order);
    }
    if (!WAREHOUSE_RECEIVING_STARTABLE_INVENTORY_STATUS_IDS.some((status: number) => status === currentStatus)) {
        throw new WarehouseReceivingError("This purchase order cannot be started in Warehouse Receiving.", 409);
    }
    const currentView = await buildOrderView(order);
    if (
        !currentView.lines.some(line => line.remainingQuantity > QUANTITY_EPSILON)
        && !(command.unlistedLines || []).some(line => line.receivedQuantity > QUANTITY_EPSILON)
    ) {
        throw new WarehouseReceivingError("This purchase order has no remaining quantity to receive.", 409);
    }
    const branchId = orderBranchId(order);
    await loadBranch(branchId);
    const nextRevision = currentRevision + 1;
    const idempotencyKey = command.idempotencyKey || randomUUID();
    const existingByKey = await directusRows(
        `/items/purchase_order_receiving_headers?filter[idempotency_key][_eq]=${encodeURIComponent(idempotencyKey)}&fields=id,posting_status&limit=1`,
        "Unable to verify a previous warehouse receiving start."
    );
    if (existingByKey.length > 0) return buildOrderView(await loadOrder(purchaseOrderId));
    const previousWarehouseReceivingAt = order.warehouse_receiving_at ?? null;
    const updated = await patchPurchaseOrderConditionally(purchaseOrderId, currentStatus, currentRevision, {
        inventory_status: INVENTORY_STATUS.WAREHOUSE_RECEIVING,
        workflow_revision: nextRevision,
        warehouse_receiving_at: formatPhtDateTime()
    });
    if (!updated) throw new WarehouseReceivingError("The purchase order changed. Reload it before starting warehouse receiving.", 409);
    let createdHeaderId: number | null = null;
    try {
        const result = await directusJson("/items/purchase_order_receiving_headers", {
            method: "POST",
            body: JSON.stringify({
                purchase_order_id: purchaseOrderId,
                branch_id: branchId,
                receiving_ticket_no: null,
                receipt_date: null,
                receipt_type: "full",
                quantity_status: "PARTIAL",
                workflow_revision: nextRevision,
                idempotency_key: idempotencyKey,
                posting_status: "Reserved",
                created_by: actorId,
                created_at: formatPhtDateTime()
            })
        });
        if (!result.response.ok) throw new WarehouseReceivingError("Unable to create the warehouse receiving draft.", 503);
        createdHeaderId = Number(bodyData(result.body)?.id);
        if (!Number.isSafeInteger(createdHeaderId) || createdHeaderId <= 0) throw new WarehouseReceivingError("Directus did not return the warehouse receiving draft ID.", 503);
        await writeWorkflowHistory({
            purchaseOrderId,
            action: "Warehouse Receiving Started",
            actorId,
            fromStatus: currentStatus,
            toStatus: INVENTORY_STATUS.WAREHOUSE_RECEIVING,
            revisionBefore: currentRevision,
            revisionAfter: nextRevision,
            remarks: "Warehouse receiving started."
        });
    } catch (error) {
        if (createdHeaderId) await directusJson(`/items/purchase_order_receiving_headers/${createdHeaderId}`, { method: "DELETE" }).catch(() => undefined);
        await patchPurchaseOrderConditionally(purchaseOrderId, INVENTORY_STATUS.WAREHOUSE_RECEIVING, nextRevision, {
            inventory_status: currentStatus,
            workflow_revision: currentRevision,
            warehouse_receiving_at: previousWarehouseReceivingAt
        }).catch(() => undefined);
        throw error;
    }
    return buildOrderView(await loadOrder(purchaseOrderId));
}

async function submitWarehouseReceiving(order: DirectusOrder, command: WarehouseRequest, actorId: number) {
    const purchaseOrderId = relationId(order.purchase_order_id, ["purchase_order_id", "id"]) || 0;
    let currentStatus = statusId(order);
    let currentRevision = workflowRevision(order);

    // Auto-start the warehouse receiving draft for eligible POs, including a
    // received PO when the receipt contains unlisted items.
    if (currentStatus !== INVENTORY_STATUS.WAREHOUSE_RECEIVING) {
        const hasUnlisted = (command.unlistedLines || []).some(line => line.receivedQuantity > QUANTITY_EPSILON);
        if (
            currentStatus === INVENTORY_STATUS.APPROVED
            || currentStatus === INVENTORY_STATUS.PARTIALLY_RECEIVED
            || (currentStatus === INVENTORY_STATUS.RECEIVED && hasUnlisted)
        ) {
            await startWarehouseReceiving(order, command, actorId);
            const reloadedOrder = await loadOrder(purchaseOrderId);
            currentStatus = statusId(reloadedOrder);
            currentRevision = workflowRevision(reloadedOrder);
            order = reloadedOrder;
        } else {
            throw new WarehouseReceivingError("The purchase order must be in Warehouse Receiving before it can be sent to QA.", 409);
        }
    }
    await persistWarehouseDraft(order, command, { skipBuildView: true });
    const nextRevision = currentRevision + 1;
    const previousWarehouseReceivedBy = relationId(order.warehouse_received_by, ["id", "user_id"]);
    const updated = await patchPurchaseOrderConditionally(purchaseOrderId, currentStatus, currentRevision, {
        inventory_status: INVENTORY_STATUS.QA_RECEIVING,
        workflow_revision: nextRevision,
        warehouse_received_by: actorId
    });
    if (!updated) throw new WarehouseReceivingError("The purchase order changed while it was being sent to QA. Reload and try again.", 409);
    const header = await findWarehouseHeader(purchaseOrderId, currentRevision);
    if (!header) throw new WarehouseReceivingError("The warehouse receiving draft could not be found after handoff.", 503);
    const headerIdValue = Number(header.id);
    try {
        await Promise.all([
            patchHeader(headerIdValue, { workflow_revision: nextRevision }),
            writeWorkflowHistory({
                purchaseOrderId,
                action: "Warehouse Receiving Submitted to QA",
                actorId,
                fromStatus: currentStatus,
                toStatus: INVENTORY_STATUS.QA_RECEIVING,
                revisionBefore: currentRevision,
                revisionAfter: nextRevision,
                remarks: (() => {
                    const unlistedCount = (command.unlistedLines || [])
                        .filter(line => line.receivedQuantity > QUANTITY_EPSILON)
                        .length;
                    return unlistedCount > 0
                        ? `Warehouse receipt completed and submitted to QA Receiving with ${unlistedCount} unlisted item${unlistedCount === 1 ? "" : "s"}.`
                        : "Warehouse receipt completed and submitted to QA Receiving.";
                })()
            })
        ]);
    } catch (error) {
        await patchHeader(headerIdValue, { workflow_revision: currentRevision }).catch(() => undefined);
        await patchPurchaseOrderConditionally(purchaseOrderId, INVENTORY_STATUS.QA_RECEIVING, nextRevision, {
            inventory_status: currentStatus,
            workflow_revision: currentRevision,
            warehouse_received_by: previousWarehouseReceivedBy
        }).catch(() => undefined);
        throw error;
    }
    return buildOrderView(await loadOrder(purchaseOrderId));
}

export async function GET(request: Request) {
    try {
        await requirePurchaseOrderModuleAccess({ modulePath: PURCHASE_ORDER_MODULE_PATHS.warehouseReceiving });
        const { searchParams } = new URL(request.url);
        const purchaseOrderId = Number(searchParams.get("purchaseOrderId") || searchParams.get("poId") || 0);
        if (purchaseOrderId > 0) {
            const order = await loadOrder(purchaseOrderId);
            if (!WAREHOUSE_RECEIVING_QUEUE_INVENTORY_STATUS_IDS.some((status: number) => status === statusId(order))) {
                throw new WarehouseReceivingError("This purchase order is not available in Warehouse Receiving.", 409);
            }
            return NextResponse.json({ data: await buildOrderView(order) });
        }

        const search = (searchParams.get("search") || "").trim().toLowerCase();
        const supplierId = Number(searchParams.get("supplierId") || 0);
        const currency = (searchParams.get("currency") || "").trim().toUpperCase();
        const status = (searchParams.get("status") || "").trim();
        const dateFrom = searchParams.get("dateFrom") ? validateDateOnly(searchParams.get("dateFrom") || "") : null;
        const dateTo = searchParams.get("dateTo") ? validateDateOnly(searchParams.get("dateTo") || "") : null;
        if (dateFrom && dateTo && dateFrom > dateTo) {
            throw new WarehouseReceivingError("Date Approved range is invalid: the start date must be on or before the end date.", 400);
        }

        const params = new URLSearchParams({
            "filter[inventory_status][_in]": WAREHOUSE_RECEIVING_QUEUE_INVENTORY_STATUS_IDS.join(","),
            fields: "purchase_order_id,purchase_order_no,reference,supplier_name,branch_id,inventory_status,payment_status,workflow_revision,currency_code,total_amount,total_foreign_currency,date_approved,remark,date_encoded,warehouse_receiving_at,warehouse_received_by",
            limit: "-1",
            sort: "-date_approved,-date_encoded"
        });

        const orders = await directusRows(`/items/purchase_order?${params.toString()}`, "Unable to load the Warehouse Receiving queue.") as DirectusOrder[];

        // Extract distinct supplier and branch IDs to batch-fetch names
        const supplierIds = [...new Set(
            orders
                .map(order => relationId(order.supplier_name, ["id", "supplier_id"]))
                .filter((id): id is number => id !== null)
        )];
        const branchIds = [...new Set(
            orders
                .map(order => relationId(order.branch_id, ["id", "branch_id"]))
                .filter((id): id is number => id !== null)
        )];

        const [suppliers, branches] = await Promise.all([
            supplierIds.length === 0
                ? []
                : directusRows(`/items/suppliers?filter[id][_in]=${supplierIds.join(",")}&fields=id,supplier_name&limit=-1`, "Unable to load suppliers."),
            branchIds.length === 0
                ? []
                : directusRows(`/items/branches?filter[id][_in]=${branchIds.join(",")}&fields=id,branch_name,branch_code,isActive&limit=-1`, "Unable to load branches.")
        ]);

        const supplierMap = new Map<number, string>();
        for (const s of suppliers) {
            const sid = relationId(s.id, ["id", "supplier_id"]);
            if (sid) supplierMap.set(sid, String(s.supplier_name || `Supplier #${sid}`));
        }

        const branchMap = new Map<number, { id: number; name: string; code: string }>();
        for (const b of branches) {
            const bid = relationId(b.id, ["id", "branch_id"]);
            if (bid) {
                branchMap.set(bid, {
                    id: bid,
                    name: String(b.branch_name || ""),
                    code: String(b.branch_code || "")
                });
            }
        }

        const queueItems = orders.map(order => {
            const pId = relationId(order.purchase_order_id, ["purchase_order_id", "id"]) || 0;
            const sId = relationId(order.supplier_name, ["id", "supplier_id"]);
            const bId = relationId(order.branch_id, ["id", "branch_id"]) || 0;
            const branchInfo = branchMap.get(bId) || { id: bId, name: "", code: "" };
            const supplierName = sId ? (supplierMap.get(sId) || `Supplier #${sId}`) : "Unknown supplier";

            return {
                id: pId,
                poNumber: String(order.purchase_order_no || order.reference || `PO-${pId}`),
                purchaseOrderNumber: String(order.purchase_order_no || ""),
                referenceNumber: order.reference ? String(order.reference) : null,
                supplierName,
                supplierId: sId,
                branch: branchInfo,
                branchId: bId,
                status: inventoryStatusToPurchaseOrderStatus(statusId(order), Number(order.payment_status)) as string,
                inventoryStatus: statusId(order) as InventoryStatusId,
                workflowRevision: workflowRevision(order),
                currencyCode: String(order.currency_code || "PHP").trim().toUpperCase(),
                totalAmount: numberValue(order.total_amount),
                totalPhpAmount: numberValue(order.total_amount),
                totalForeignAmount: order.total_foreign_currency == null ? null : numberValue(order.total_foreign_currency),
                dateApproved: order.date_approved ? String(order.date_approved) : null,
                warehouseReceivingAt: order.warehouse_receiving_at ? String(order.warehouse_receiving_at) : null,
                warehouseReceivedBy: relationId(order.warehouse_received_by, ["id", "user_id"]),
                remarks: String(order.remark || "").trim(),
                lines: [],
                unlistedLines: [],
                receiptHistory: [],
                draft: null,
                pendingQaReceipt: null
            };
        });

        const supplierOptions = [...new Map(
            queueItems
                .filter(item => item.supplierId !== null)
                .map(item => [item.supplierId as number, { id: item.supplierId as number, name: item.supplierName }])
        ).values()].sort((left, right) => left.name.localeCompare(right.name));

        const currencyOptions = [...new Set(
            orders
                .map(order => String(order.currency_code || "PHP").trim().toUpperCase())
                .filter(Boolean)
        )].sort();

        const filtered = queueItems.filter(item => {
            const approvedDate = item.dateApproved?.slice(0, 10) || null;
            return (!search || `${item.poNumber} ${item.purchaseOrderNumber} ${item.referenceNumber || ""} ${item.supplierName} ${item.remarks} ${item.status}`.toLowerCase().includes(search))
                && (!supplierId || item.supplierId === supplierId)
                && (!currency || currency === "ALL" || item.currencyCode === currency)
                && (!status || status === "ALL" || item.status === status)
                && (!dateFrom || (approvedDate !== null && approvedDate >= dateFrom))
                && (!dateTo || (approvedDate !== null && approvedDate <= dateTo));
        });

        const page = Math.max(1, Number(searchParams.get("page") || 1));
        const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 25)));
        const start = (page - 1) * limit;
        const receiptTypeOptions = await loadReceiptTypes();
        return NextResponse.json({
            data: {
                items: filtered.slice(start, start + limit),
                page,
                limit,
                total: filtered.length,
                supplierOptions,
                currencyOptions,
                receiptTypeOptions
            }
        });
    } catch (error) {
        const status = error instanceof PurchaseOrderAuthorizationError
            ? error.status
            : error instanceof WarehouseReceivingError
                ? error.statusCode
                : 500;
        return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to load Warehouse Receiving." }, { status });
    }
}

export async function POST(request: Request) {
    try {
        const rawBody = await request.json().catch(() => null);
        const parsed = warehouseRequestSchema.safeParse(rawBody);
        if (!parsed.success) {
            return NextResponse.json({ error: "Invalid Warehouse Receiving request.", details: parsed.error.flatten() }, { status: 400 });
        }
        const actor = await requirePurchaseOrderModuleAccess({ modulePath: PURCHASE_ORDER_MODULE_PATHS.warehouseReceiving });
        const command = parsed.data;
        let order = await loadOrder(command.purchaseOrderId);
        if (workflowRevision(order) !== command.workflowRevision) {
            throw new WarehouseReceivingError("This purchase order changed. Reload it before continuing.", 409);
        }
        if (command.action === "start") {
            return NextResponse.json({ data: await startWarehouseReceiving(order, command, actor.userId) });
        }
        let currentStatus = statusId(order);
        const hasUnlisted = (command.unlistedLines || []).some(line => line.receivedQuantity > QUANTITY_EPSILON);
        if (
            command.action === "save_draft"
            && currentStatus !== INVENTORY_STATUS.WAREHOUSE_RECEIVING
        ) {
            if (
                hasUnlisted
                && (
                    currentStatus === INVENTORY_STATUS.APPROVED
                    || currentStatus === INVENTORY_STATUS.PARTIALLY_RECEIVED
                    || currentStatus === INVENTORY_STATUS.RECEIVED
                )
            ) {
                await startWarehouseReceiving(order, command, actor.userId);
                order = await loadOrder(command.purchaseOrderId);
                currentStatus = statusId(order);
            } else {
                throw new WarehouseReceivingError("The purchase order must be in Warehouse Receiving before saving a draft.", 409);
            }
        }
        if (
            command.action === "submit_to_qa"
            && currentStatus !== INVENTORY_STATUS.WAREHOUSE_RECEIVING
            && currentStatus !== INVENTORY_STATUS.APPROVED
            && currentStatus !== INVENTORY_STATUS.PARTIALLY_RECEIVED
            && !(currentStatus === INVENTORY_STATUS.RECEIVED && hasUnlisted)
        ) {
            throw new WarehouseReceivingError("The purchase order cannot be submitted to QA from its current status.", 409);
        }
        if (command.action === "save_draft") {
            return NextResponse.json({ data: await persistWarehouseDraft(order, command) });
        }
        return NextResponse.json({ data: await submitWarehouseReceiving(order, command, actor.userId) });
    } catch (error) {
        const status = error instanceof PurchaseOrderAuthorizationError
            ? error.status
            : error instanceof WarehouseReceivingError
                ? error.statusCode
                : 500;
        return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to process Warehouse Receiving." }, { status });
    }
}
