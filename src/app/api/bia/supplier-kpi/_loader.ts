import { NextResponse } from "next/server";
import {
    DEFAULT_SUPPLIER_KPI_POLICY,
    type BranchOption,
    type NormalizedPoLine,
    type NormalizedQuarantineDisposition,
    type NormalizedReceipt,
    type NormalizedSupplierMemo,
    type SupplierKpiWorkspacePayload,
    type SupplierMasterItem
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

const DIRECTUS_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
const DIRECTUS_TOKEN = process.env.DIRECTUS_STATIC_TOKEN || "";
const CACHE_TTL_MS = 60_000;

let cachedPayload: { data: SupplierKpiWorkspacePayload; expiresAt: number } | null = null;
let inFlightLoad: Promise<SupplierKpiWorkspacePayload> | null = null;

const ELIGIBLE_PO_STATUS_IDS = new Set<number>([3, 6, 9, 11, 12, 14, 16]);
const ELIGIBLE_PO_STATUS_QUERY = "3,6,9,11,12,14,16";

const PO_STATUS_LABELS: Record<number, string> = {
    1: "Requested",
    3: "Approved",
    6: "Received",
    7: "Cancelled",
    9: "Partially Received",
    10: "Awaiting Payment",
    11: "For Pickup",
    12: "In Transit",
    13: "Rejected",
    14: "Warehouse Receiving",
    15: "Revision",
    16: "QA Receiving"
};

function getDirectusHeaders(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (DIRECTUS_TOKEN) {
        h["Authorization"] = `Bearer ${DIRECTUS_TOKEN}`;
    }
    return h;
}

async function fetchItems<T>(path: string, headers: Record<string, string>): Promise<T[]> {
    const res = await fetch(`${DIRECTUS_URL}${path}`, { headers, cache: "no-store" });
    if (!res.ok) {
        throw new Error(`Directus ${res.status} for ${path}`);
    }
    const json = (await res.json()) as { data?: T[] };
    return Array.isArray(json.data) ? json.data : [];
}

function toId(val: unknown): number | null {
    if (val === null || val === undefined || val === "") return null;
    if (typeof val === "object") {
        const rec = val as Record<string, unknown>;
        return toId(rec.id ?? rec.product_id ?? rec.unit_id ?? rec.purchase_order_id ?? null);
    }
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function toNum(val: unknown, fallback = 0): number {
    if (val === null || val === undefined || val === "") return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
}

function normalizeDateString(val: unknown): string | null {
    if (typeof val !== "string" || !val.trim()) return null;
    const trimmed = val.trim();
    return trimmed.includes("T") ? trimmed.split("T")[0] : trimmed.split(" ")[0];
}

function normalizeOriginCountry(raw: unknown): { country: string; isVerified: boolean } {
    if (typeof raw !== "string") return { country: "Unverified", isVerified: false };
    const cleaned = raw.trim();
    if (!cleaned) return { country: "Unverified", isVerified: false };
    const lower = cleaned.toLowerCase();
    if (lower === "n/a" || lower === "na" || lower === "none" || lower === "unknown" || lower === "-") {
        return { country: "Unverified", isVerified: false };
    }
    return { country: cleaned, isVerified: true };
}

function splitQaQuantities(
    receivedQty: number,
    qaStatusRaw: unknown
): { accepted: number; rejected: number; quarantined: number } {
    const status = String(qaStatusRaw ?? "").trim().toLowerCase();
    if (status.includes("reject") || status.includes("fail") || status.includes("bad")) {
        return { accepted: 0, rejected: receivedQty, quarantined: 0 };
    }
    if (status.includes("quarantine") || status.includes("hold")) {
        return { accepted: 0, rejected: 0, quarantined: receivedQty };
    }
    return { accepted: receivedQty, rejected: 0, quarantined: 0 };
}

interface DirectusSupplierRow {
    id: number;
    supplier_name?: string | null;
    supplier_shortcut?: string | null;
    country?: string | null;
    supplier_type?: string | null;
    is_foreign?: number | boolean | null;
    currency?: string | null;
    payment_terms?: string | null;
    delivery_terms?: string | null;
    contact_person?: string | null;
    email_address?: string | null;
    isActive?: number | boolean | null;
    date_added?: string | null;
}

interface DirectusBranchRow {
    id: number;
    branch_name?: string | null;
    branch_code?: string | null;
    isActive?: number | boolean | null;
}

interface DirectusProductRow {
    product_id: number;
    product_code?: string | null;
    product_name?: string | null;
    product_type?: unknown;
    unit_of_measurement?: unknown;
    isActive?: number | boolean | null;
}

interface DirectusProductTypeRow {
    id: number;
    name?: string | null;
}

interface DirectusUnitRow {
    unit_id: number;
    unit_name?: string | null;
    unit_shortcut?: string | null;
}

interface DirectusPurchaseOrderRow {
    purchase_order_id: number;
    purchase_order_no?: string | null;
    supplier_name?: unknown;
    branch_id?: unknown;
    date_encoded?: string | null;
    date?: string | null;
    date_approved?: string | null;
    lead_time_receiving?: string | null;
    date_received?: string | null;
    warehouse_receiving_at?: string | null;
    qa_received_at?: string | null;
    inventory_status?: unknown;
    currency_code?: string | null;
    exchange_rate?: number | string | null;
    total_amount?: number | string | null;
    total_foreign_currency?: number | string | null;
    is_import?: number | boolean | null;
    cancelled_at?: string | null;
}

interface DirectusPurchaseOrderProductRow {
    purchase_order_product_id: number;
    purchase_order_id?: unknown;
    product_id?: unknown;
    ordered_quantity?: number | string | null;
    unit_price?: number | string | null;
    total_amount?: number | string | null;
    net_amount?: number | string | null;
    branch_id?: unknown;
    category_type?: string | null;
    is_unlisted?: number | boolean | null;
}

interface DirectusReceivingRow {
    purchase_order_product_id: number;
    purchase_order_id?: unknown;
    purchase_order_line_id?: unknown;
    receiving_header_id?: unknown;
    product_id?: unknown;
    branch_id?: unknown;
    received_quantity?: number | string | null;
    total_amount?: number | string | null;
    receipt_no?: string | null;
    receipt_date?: string | null;
    received_date?: string | null;
    isPosted?: number | boolean | null;
    is_reverted?: number | boolean | null;
    qa_status?: string | null;
    rejection_reason?: string | null;
    is_over_received?: number | boolean | null;
    quarantine_disposition_id?: unknown;
    is_replacement?: number | boolean | null;
}

interface DirectusReceivingHeaderRow {
    id: number;
    receiving_ticket_no?: string | null;
    purchase_order_id?: unknown;
    receipt_date?: string | null;
    posting_status?: string | null;
}

interface DirectusQuarantineRow {
    id: number;
    source_receiving_id?: unknown;
    purchase_order_id?: unknown;
    purchase_order_line_id?: unknown;
    product_id?: unknown;
    supplier_id?: unknown;
    branch_id?: unknown;
    batch_no?: string | null;
    reason?: string | null;
    disposition_type?: string | null;
    requested_quantity?: number | string | null;
    processed_quantity?: number | string | null;
    remaining_quantity?: number | string | null;
    status?: string | null;
    created_at?: string | null;
    processed_at?: string | null;
}

interface DirectusRejectionReasonRow {
    id: number;
    reason_code?: string | null;
    reason_name?: string | null;
    category?: string | null;
    is_active?: number | boolean | null;
}

interface DirectusSupplierMemoRow {
    id: number;
    memo_number?: string | null;
    type?: number | null;
    supplier_id?: unknown;
    date?: string | null;
    amount?: number | string | null;
    reason?: string | null;
    status?: string | null;
    deleted_at?: string | null;
}

async function loadWorkspacePayload(): Promise<SupplierKpiWorkspacePayload> {
        const headers = getDirectusHeaders();

        const [
            suppliersRes,
            branchesRes,
            productTypesRes,
            unitsRes,
            productsRes,
            purchaseOrdersRes,
            poProductsRes,
            receivingRes,
            receivingHeadersRes,
            quarantinesRes,
            rejectionReasonsRes,
            memosRes
        ] = await Promise.all([
            fetchItems<DirectusSupplierRow>(
                "/items/suppliers?limit=-1&filter[isActive][_eq]=1&fields=id,supplier_name,supplier_shortcut,country,supplier_type,is_foreign,currency,payment_terms,delivery_terms,isActive",
                headers
            ).catch(() => [] as DirectusSupplierRow[]),
            fetchItems<DirectusBranchRow>(
                "/items/branches?limit=-1&filter[isActive][_eq]=1&fields=id,branch_name,branch_code,isActive",
                headers
            ).catch(() => [] as DirectusBranchRow[]),
            fetchItems<DirectusProductTypeRow>(
                "/items/product_type?limit=-1&fields=id,name",
                headers
            ).catch(() => [] as DirectusProductTypeRow[]),
            fetchItems<DirectusUnitRow>(
                "/items/units?limit=-1&fields=unit_id,unit_name,unit_shortcut",
                headers
            ).catch(() => [] as DirectusUnitRow[]),
            fetchItems<DirectusProductRow>(
                "/items/products?limit=-1&fields=product_id,product_code,product_name,product_type,unit_of_measurement",
                headers
            ).catch(() => [] as DirectusProductRow[]),
            fetchItems<DirectusPurchaseOrderRow>(
                `/items/purchase_order?limit=-1&filter[cancelled_at][_null]=true&filter[inventory_status][_in]=${ELIGIBLE_PO_STATUS_QUERY}&fields=purchase_order_id,purchase_order_no,supplier_name,branch_id,date_encoded,date,date_approved,lead_time_receiving,date_received,inventory_status,currency_code,is_import,cancelled_at`,
                headers
            ).catch(() => [] as DirectusPurchaseOrderRow[]),
            fetchItems<DirectusPurchaseOrderProductRow>(
                "/items/purchase_order_products?limit=-1&fields=purchase_order_product_id,purchase_order_id,product_id,ordered_quantity,total_amount,net_amount,branch_id,category_type,is_unlisted",
                headers
            ).catch(() => [] as DirectusPurchaseOrderProductRow[]),
            fetchItems<DirectusReceivingRow>(
                "/items/purchase_order_receiving?limit=-1&filter[is_reverted][_eq]=0&fields=purchase_order_product_id,purchase_order_id,purchase_order_line_id,receiving_header_id,product_id,branch_id,received_quantity,receipt_no,receipt_date,received_date,isPosted,is_reverted,qa_status,rejection_reason,is_over_received,quarantine_disposition_id,is_replacement",
                headers
            ).catch(() => [] as DirectusReceivingRow[]),
            fetchItems<DirectusReceivingHeaderRow>(
                "/items/purchase_order_receiving_headers?limit=-1&fields=id,receiving_ticket_no,receipt_date",
                headers
            ).catch(() => [] as DirectusReceivingHeaderRow[]),
            fetchItems<DirectusQuarantineRow>(
                "/items/purchase_order_quarantine_dispositions?limit=-1&fields=id,source_receiving_id,purchase_order_id,purchase_order_line_id,product_id,supplier_id,branch_id,batch_no,reason,disposition_type,requested_quantity,processed_quantity,remaining_quantity,status,created_at,processed_at",
                headers
            ).catch(() => [] as DirectusQuarantineRow[]),
            fetchItems<DirectusRejectionReasonRow>(
                "/items/qa_rejection_reasons?limit=-1&fields=id,reason_code,reason_name",
                headers
            ).catch(() => [] as DirectusRejectionReasonRow[]),
            fetchItems<DirectusSupplierMemoRow>(
                "/items/suppliers_memo?limit=-1&filter[deleted_at][_null]=true&fields=id,memo_number,type,supplier_id,date,amount,reason,status,deleted_at",
                headers
            ).catch(() => [] as DirectusSupplierMemoRow[])
        ]);

        const branches: BranchOption[] = branchesRes
            .filter((b) => b.isActive !== 0 && b.isActive !== false)
            .map((b) => ({
                id: Number(b.id),
                name: String(b.branch_name || `Branch #${b.id}`),
                code: String(b.branch_code || "")
            }))
            .sort((a, b) => a.name.localeCompare(b.name));

        const branchNameMap = new Map<number, string>(
            branchesRes.map((b) => [Number(b.id), String(b.branch_name || `Branch #${b.id}`)])
        );

        const productTypeMap = new Map<number, string>(
            productTypesRes.map((pt) => [Number(pt.id), String(pt.name || "General").trim()])
        );

        const unitMap = new Map<number, string>(
            unitsRes.map((u) => [Number(u.unit_id), String(u.unit_shortcut || u.unit_name || "PCS")])
        );

        const productMap = new Map<number, DirectusProductRow>(
            productsRes.map((p) => [Number(p.product_id), p])
        );

        const rejectionReasonByCode = new Map<string, string>();
        for (const rr of rejectionReasonsRes) {
            if (rr.reason_code && rr.reason_name) {
                rejectionReasonByCode.set(rr.reason_code.trim().toLowerCase(), rr.reason_name.trim());
            }
        }

        const headerTicketMap = new Map<number, DirectusReceivingHeaderRow>(
            receivingHeadersRes.map((h) => [Number(h.id), h])
        );

        // Eligible POs only (approved / active receiving / received; not cancelled/draft/rejected)
        const eligiblePoMap = new Map<number, DirectusPurchaseOrderRow>();
        for (const po of purchaseOrdersRes) {
            if (po.cancelled_at) continue;
            const statusId = toNum(po.inventory_status, 0);
            if (!ELIGIBLE_PO_STATUS_IDS.has(statusId)) continue;
            eligiblePoMap.set(Number(po.purchase_order_id), po);
        }

        const suppliers: SupplierMasterItem[] = suppliersRes
            .filter((s) => s.isActive !== 0 && s.isActive !== false)
            .map((s) => {
                const { country, isVerified } = normalizeOriginCountry(s.country);
                // Validate Domestic vs. Imported against home country (Philippines = Domestic; non-Philippines = Imported)
                const isForeign = isVerified
                    ? country.toLowerCase() !== "philippines"
                    : Boolean(s.is_foreign);
                return {
                    id: Number(s.id),
                    name: String(s.supplier_name || `Supplier #${s.id}`).trim(),
                    shortcut: s.supplier_shortcut ? String(s.supplier_shortcut).trim() : null,
                    country,
                    isOriginVerified: isVerified,
                    supplierType: String(s.supplier_type || "General").trim() || "General",
                    isForeign,
                    currency: String(s.currency || (isForeign ? "USD" : "PHP")).trim(),
                    paymentTerms: s.payment_terms ? String(s.payment_terms).trim() : null,
                    deliveryTerms: s.delivery_terms ? String(s.delivery_terms).trim() : null,
                    contactPerson: s.contact_person ? String(s.contact_person).trim() : null,
                    emailAddress: s.email_address ? String(s.email_address).trim() : null,
                    isActive: s.isActive !== 0 && s.isActive !== false,
                    dateAdded: normalizeDateString(s.date_added)
                };
            });

        const activeSupplierIds = new Set<number>(suppliers.map((s) => s.id));

        const resolveItemCategory = (product: DirectusProductRow | undefined, categoryType?: string | null): string => {
            if (categoryType && categoryType.trim()) return categoryType.trim();
            const ptId = toId(product?.product_type);
            if (ptId && productTypeMap.has(ptId)) {
                return productTypeMap.get(ptId) || "General";
            }
            return "General";
        };

        const poLines: NormalizedPoLine[] = [];
        for (const line of poProductsRes) {
            const poId = toId(line.purchase_order_id);
            if (!poId) continue;
            const po = eligiblePoMap.get(poId);
            if (!po) continue;

            const supplierId = toId(po.supplier_name);
            if (!supplierId || !activeSupplierIds.has(supplierId)) continue;

            const productId = toId(line.product_id) || 0;
            const prod = productMap.get(productId);
            const branchId = toId(line.branch_id) ?? toId(po.branch_id);
            const uomId = toId(prod?.unit_of_measurement);
            const statusId = toNum(po.inventory_status, 0);

            poLines.push({
                poLineId: Number(line.purchase_order_product_id),
                poId,
                poNo: String(po.purchase_order_no || `PO-${poId}`),
                supplierId,
                branchId,
                branchName: branchId ? branchNameMap.get(branchId) || `Branch #${branchId}` : "Unassigned",
                productId,
                productCode: String(prod?.product_code || (productId ? `ITEM-${productId}` : "N/A")),
                productName: String(prod?.product_name || `Product #${productId}`),
                itemCategory: resolveItemCategory(prod, line.category_type),
                uomLabel: uomId ? unitMap.get(uomId) || "PCS" : "PCS",
                orderedQuantity: Math.max(0, toNum(line.ordered_quantity, 0)),
                unitPrice: toNum(line.unit_price, 0),
                lineTotalAmount: toNum(line.net_amount ?? line.total_amount, 0),
                dateApproved: normalizeDateString(po.date_approved),
                dateEncoded: normalizeDateString(po.date_encoded || po.date),
                requiredDeliveryDate: normalizeDateString(po.lead_time_receiving),
                inventoryStatus: statusId,
                inventoryStatusLabel: PO_STATUS_LABELS[statusId] || `Status ${statusId}`,
                isImport: Boolean(po.is_import),
                currencyCode: String(po.currency_code || "PHP"),
                isUnlisted: Boolean(line.is_unlisted)
            });
        }

        const receipts: NormalizedReceipt[] = [];
        for (const r of receivingRes) {
            if (r.is_reverted) continue;
            const poId = toId(r.purchase_order_id);
            if (!poId) continue;
            const po = eligiblePoMap.get(poId);
            if (!po) continue;

            const supplierId = toId(po.supplier_name);
            if (!supplierId || !activeSupplierIds.has(supplierId)) continue;

            const productId = toId(r.product_id) || 0;
            const prod = productMap.get(productId);
            const branchId = toId(r.branch_id) ?? toId(po.branch_id);
            const headerId = toId(r.receiving_header_id);
            const headerRow = headerId ? headerTicketMap.get(headerId) : undefined;
            const receivedQty = Math.max(0, toNum(r.received_quantity, 0));
            const { accepted, rejected, quarantined } = splitQaQuantities(receivedQty, r.qa_status);

            const rawReason = r.rejection_reason ? String(r.rejection_reason).trim() : null;
            const mappedReason = rawReason
                ? rejectionReasonByCode.get(rawReason.toLowerCase()) || rawReason
                : null;

            receipts.push({
                receiptId: Number(r.purchase_order_product_id),
                poId,
                poNo: String(po.purchase_order_no || `PO-${poId}`),
                poLineId: toId(r.purchase_order_line_id),
                receivingHeaderId: headerId,
                receiptTicketNo: headerRow?.receiving_ticket_no || null,
                supplierId,
                branchId,
                branchName: branchId ? branchNameMap.get(branchId) || `Branch #${branchId}` : "Unassigned",
                productId,
                productCode: String(prod?.product_code || (productId ? `ITEM-${productId}` : "N/A")),
                productName: String(prod?.product_name || `Product #${productId}`),
                itemCategory: resolveItemCategory(prod),
                receiptNo: r.receipt_no ? String(r.receipt_no).trim() : null,
                receiptDate:
                    normalizeDateString(r.receipt_date) ||
                    normalizeDateString(r.received_date) ||
                    normalizeDateString(headerRow?.receipt_date) ||
                    normalizeDateString(po.date_received),
                receivedQuantity: receivedQty,
                acceptedQuantity: accepted,
                rejectedQuantity: rejected,
                quarantinedQuantity: quarantined,
                totalAmount: toNum(r.total_amount, 0),
                qaStatus: r.qa_status ? String(r.qa_status).trim() : null,
                rejectionReason: mappedReason,
                isPosted: Boolean(r.isPosted),
                isReplacement: Boolean(r.is_replacement),
                isOverReceived: Boolean(r.is_over_received),
                quarantineDispositionId: toId(r.quarantine_disposition_id)
            });
        }

        const quarantines: NormalizedQuarantineDisposition[] = [];
        for (const q of quarantinesRes) {
            const poId = toId(q.purchase_order_id);
            const po = poId ? eligiblePoMap.get(poId) : undefined;
            const supplierId = toId(q.supplier_id) ?? (po ? toId(po.supplier_name) : null);
            if (!supplierId || !activeSupplierIds.has(supplierId)) continue;

            const productId = toId(q.product_id) || 0;
            const prod = productMap.get(productId);
            const remaining = toNum(q.remaining_quantity, 0);
            const statusStr = String(q.status || "Pending").trim();
            const lowerStatus = statusStr.toLowerCase();
            const isOpen =
                remaining > 0 ||
                (!lowerStatus.includes("closed") &&
                    !lowerStatus.includes("completed") &&
                    !lowerStatus.includes("resolved") &&
                    !lowerStatus.includes("cancelled"));

            quarantines.push({
                id: Number(q.id),
                sourceReceivingId: toNum(q.source_receiving_id, 0),
                poId: poId || 0,
                poNo: po ? String(po.purchase_order_no || `PO-${poId}`) : poId ? `PO-${poId}` : "N/A",
                poLineId: toNum(q.purchase_order_line_id, 0),
                supplierId,
                branchId: toId(q.branch_id),
                productId,
                productName: String(prod?.product_name || `Product #${productId}`),
                batchNo: String(q.batch_no || ""),
                reason: String(q.reason || ""),
                dispositionType: String(q.disposition_type || "Quarantine"),
                requestedQuantity: toNum(q.requested_quantity, 0),
                processedQuantity: toNum(q.processed_quantity, 0),
                remainingQuantity: remaining,
                status: statusStr,
                isOpen,
                createdAt: normalizeDateString(q.created_at),
                processedAt: normalizeDateString(q.processed_at)
            });
        }

        const memos: NormalizedSupplierMemo[] = [];
        for (const m of memosRes) {
            if (m.deleted_at) continue;
            const supplierId = toId(m.supplier_id);
            if (!supplierId || !activeSupplierIds.has(supplierId)) continue;
            memos.push({
                id: Number(m.id),
                supplierId,
                memoNumber: String(m.memo_number || `MEMO-${m.id}`),
                type: toNum(m.type, 0),
                date: normalizeDateString(m.date) || "",
                amount: toNum(m.amount, 0),
                reason: m.reason ? String(m.reason).trim() : null,
                status: String(m.status || "Active").trim()
            });
        }

        const supplierTypes = Array.from(new Set(suppliers.map((s) => s.supplierType).filter(Boolean))).sort();
        const itemCategories = Array.from(
            new Set(poLines.map((l) => l.itemCategory).filter(Boolean))
        ).sort();
        const countries = Array.from(new Set(suppliers.map((s) => s.country).filter(Boolean))).sort();

        const nowIso = new Date().toISOString();
        const latestReceiptDate =
            receipts
                .map((r) => r.receiptDate)
                .filter((d): d is string => Boolean(d))
                .sort((a, b) => (a < b ? 1 : -1))[0] || nowIso.split("T")[0];

        return {
            lastRefreshedAt: nowIso,
            dataCutoffAt: latestReceiptDate,
            policy: DEFAULT_SUPPLIER_KPI_POLICY,
            suppliers,
            branches,
            supplierTypes,
            itemCategories,
            countries,
            poLines,
            receipts,
            quarantines,
            memos
        };
}

export async function GET(request: Request) {
    try {
        if (!DIRECTUS_URL) {
            return NextResponse.json(
                { error: "Directus API base URL is not configured." },
                { status: 500 }
            );
        }

        const { searchParams } = new URL(request.url);
        const forceRefresh = searchParams.get("refresh") === "true";
        const now = Date.now();

        if (!forceRefresh && cachedPayload && cachedPayload.expiresAt > now) {
            return NextResponse.json(cachedPayload.data);
        }

        if (!forceRefresh && inFlightLoad) {
            const shared = await inFlightLoad;
            return NextResponse.json(shared);
        }

        const loadPromise = loadWorkspacePayload()
            .then((data) => {
                cachedPayload = { data, expiresAt: Date.now() + CACHE_TTL_MS };
                return data;
            })
            .finally(() => {
                if (inFlightLoad === loadPromise) {
                    inFlightLoad = null;
                }
            });

        inFlightLoad = loadPromise;
        const payload = await loadPromise;
        return NextResponse.json(payload);
    } catch (error) {
        console.error("[BIA Supplier KPI API] GET Error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load Supplier KPI workspace" },
            { status: 500 }
        );
    }
}
