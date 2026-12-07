import { DecimalValue } from "@/modules/manufacturing-management/decimal";
import { nowUtcSql, parseUtc } from "@/lib/datetime";
import type { AuthorizedModuleActor } from "./_auth";
import {
    chunkArray,
    countRows,
    directusRequest,
    directusUploadFile,
    fetchAll,
    patchByQuery,
    RawMaterialsLandedCostError,
    type DirectusRow,
} from "./_fetch";
import {
    computePayloadHash,
    computePreviewHash,
    medianOf,
    minMaxDecimal,
    MONEY_SCALE,
    parseDecimalStrict,
    percentChange,
    percentRatio,
    pickLatestSample,
    QTY_SCALE,
    subtractMonthsClamped,
    sumDecimalStrings,
    weightedAverage,
} from "./_median";
import {
    ELIGIBLE_PRODUCT_TYPE_IDS,
    PACKAGING_PRODUCT_TYPE_ID,
    RAW_MATERIAL_PRODUCT_TYPE_ID,
    type ComponentAnalysisPayload,
    type ComponentAnalysisRow,
    type CurrencyOption,
    type ExcludedSummary,
    type ExclusionReasonCode,
    type ExclusionRecordRow,
    type FilterOptionsPayload,
    type ItemMedianRow,
    type ItemMediansPayload,
    type ItemTrendPoint,
    type KpiSummary,
    type PreviewItemPayload,
    type RegisterAttachmentLine,
    type RegisterAuditPayload,
    type RegisterComputationMetadata,
    type RegisterDetailPayload,
    type RegisterExclusionHistoryRow,
    type RegisterExpenseLine,
    type RegisterPoApprovalHistoryRow,
    type RegisterRow,
    type RegisterSampleLine,
    type SheetAction,
    type SheetAttachmentItem,
    type SheetDetailItem,
    type SheetDetailPayload,
    type SheetHistoryItem,
    type SheetPreviewPayload,
    type SheetStatus,
    type SheetSummaryRow,
} from "./_types";

const FINISHED_GOODS_PRODUCT_TYPE_ID = 388;

// All collections queried through Directus are real MySQL tables with primary keys
// (Directus does not auto-expose MySQL views without manual schema overrides).
const SNAPSHOTS_COLLECTION = "mm_rm_landed_cost_snapshots";
const ITEMS_COLLECTION = "mm_rm_landed_cost_snapshot_items";
const SAMPLES_COLLECTION = "mm_rm_landed_cost_snapshot_samples";
const ATTACHMENTS_COLLECTION = "mm_rm_landed_cost_snapshot_attachments";
const HISTORY_COLLECTION = "mm_rm_landed_cost_snapshot_history";
const EXCLUSIONS_COLLECTION = "mm_rm_landed_cost_exclusions";

const COMPUTATIONS_COLLECTION = "purchase_order_landed_cost_computations";
const ALLOCATIONS_COLLECTION = "purchase_order_landed_cost_allocations";
const EXPENSES_COLLECTION = "purchase_order_landed_cost_expenses";
const PO_ATTACHMENTS_COLLECTION = "purchase_order_landed_cost_attachments";
const VALUATION_LEDGER_COLLECTION = "purchase_order_inventory_valuation_ledger";
const JOURNAL_ENTRIES_COLLECTION = "purchase_order_landed_cost_journal_entries";
const JOURNAL_LINES_COLLECTION = "purchase_order_landed_cost_journal_lines";
const LANDED_COST_SETTINGS_COLLECTION = "manufacturing_landed_cost_settings";
const PURCHASE_ORDER_COLLECTION = "purchase_order";
const PURCHASE_ORDER_PRODUCTS_COLLECTION = "purchase_order_products";
const PO_APPROVAL_HISTORY_COLLECTION = "purchase_order_approval_history";
const CHART_OF_ACCOUNTS_COLLECTION = "chart_of_accounts";

// Explicit schema-verified field lists (verified against live DB DDL; never use fields=*)
const COMPUTATION_DETAIL_FIELDS =
    "id,purchase_order_id,allocation_rule,status,source_flow,total_shipment_value,total_landed_fee,rounding_variance,finalization_key,created_by,finalized_by,created_at,finalized_at,fg_value_share,fg_fee_pool,exchange_rate";
const AUDIT_ALLOCATION_FIELDS =
    "id,computation_id,purchase_order_product_id,receiving_line_id,product_id,category_type,received_quantity,base_unit_cost_php,allocated_fee,rounding_variance,added_unit_cost,final_landed_unit_cost,is_rounding_recipient";
const VALUATION_LEDGER_FIELDS =
    "id,computation_id,purchase_order_id,purchase_order_product_id,product_id,quantity,unit_cost_before,unit_cost_after,valuation_delta,posting_key,posted_by,posted_at";
const JOURNAL_ENTRY_FIELDS =
    "id,computation_id,purchase_order_id,entry_no,status,total_debit,total_credit,posting_date,posted_by,created_at";
const JOURNAL_LINE_FIELDS = "id,entry_id,account_id,line_code,debit,credit,remarks";
const CHART_OF_ACCOUNTS_FIELDS = "coa_id,gl_code,account_title";
const LANDED_COST_SETTINGS_FIELDS =
    "id,inventory_account_id,rounding_variance_account_id,is_active";
const PURCHASE_ORDER_AUDIT_FIELDS = "purchase_order_id,currency_code,is_import,exchange_rate";
const PURCHASE_ORDER_PRODUCT_AUDIT_FIELDS =
    "purchase_order_product_id,purchase_order_id,unit_price,unit_price_foreign";
const PO_APPROVAL_HISTORY_FIELDS =
    "history_id,purchase_order_id,action,approval_stage,actor_id,remarks,created_at";

const SNAPSHOT_DETAIL_FIELDS =
    "id,status,current_revision,is_save_complete,window_months,window_from_utc,window_to_utc,item_count,remarks,idempotency_key,payload_hash,posting_ref,revised_from_snapshot_id,reverses_snapshot_id,created_by,created_at,submitted_by,submitted_at,reviewed_by,reviewed_at,approved_by,approved_at,posted_by,posted_at,finalized_by,finalized_at,rejected_by,rejected_at,rejection_reason,reversed_by,reversed_at,reversal_reason,cancelled_by,cancelled_at,cancel_reason";
const SNAPSHOT_ITEM_FIELDS =
    "id,snapshot_id,revision_no,product_id,product_type_id,sample_count,total_quantity,min_landed_unit_cost,max_landed_unit_cost,median_landed_unit_cost,median_purchase_unit_cost,weighted_avg_landed_unit_cost,latest_landed_unit_cost,previous_snapshot_id,previous_median_landed_unit_cost";
const SNAPSHOT_SAMPLE_FIELDS =
    "id,snapshot_id,revision_no,product_id,allocation_id,computation_id,purchase_order_id,eligible_quantity,purchase_unit_cost,landed_unit_cost,finalized_at_utc";
const SNAPSHOT_ATTACHMENT_FIELDS =
    "id,snapshot_id,directus_file_id,file_name,mime_type,file_size,status,uploaded_by,uploaded_at,removed_by,removed_at";
const SNAPSHOT_HISTORY_FIELDS =
    "id,snapshot_id,revision_no,event_type,from_status,to_status,note,actor_id,created_at";

const AUDIT_TOLERANCE = 0.011;
const VARIANCE_TOLERANCE = 0.000001;
const EXCHANGE_RATE_AUDIT_SCALE = 6;

const INCOMPLETE_SAVE_GRACE_MS = 5 * 60 * 1000;
const WRITE_CHUNK_SIZE = 200;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const ALLOWED_ATTACHMENT_EXTS = [".pdf", ".xlsx", ".png", ".jpg", ".jpeg"];

function asPositiveInt(value: unknown): number | null {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function asNullableString(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text.length > 0 ? text : null;
}

function asMoneyString(value: unknown): string | null {
    const dec = parseDecimalStrict(value);
    return dec ? dec.toFixed(MONEY_SCALE) : null;
}

function asQtyString(value: unknown): string | null {
    const dec = parseDecimalStrict(value);
    return dec ? dec.toFixed(QTY_SCALE) : null;
}

function asExchangeRateString(value: unknown): string | null {
    const dec = parseDecimalStrict(value);
    if (!dec || dec.compare(0) <= 0) return null;
    return dec.toFixed(MONEY_SCALE);
}

function asBool(value: unknown): boolean {
    return value === true || value === 1 || value === "1";
}

function resolveProductTypeName(
    typeId: number | null,
    typeNameMap: Map<number, string>
): string {
    if (!typeId) return "-";
    return typeNameMap.get(typeId) || "-";
}

async function loadProductTypeNameMap(): Promise<Map<number, string>> {
    const params = new URLSearchParams({
        filter: JSON.stringify({
            id: { _in: [FINISHED_GOODS_PRODUCT_TYPE_ID, ...ELIGIBLE_PRODUCT_TYPE_IDS] },
        }),
        fields: "id,name",
        limit: "10",
    });
    const res = await directusRequest<DirectusRow[]>(`/items/product_type?${params.toString()}`);
    const map = new Map<number, string>();
    for (const row of Array.isArray(res.data) ? res.data : []) {
        const id = asPositiveInt(row.id);
        const name = asNullableString(row.name);
        if (id && name) map.set(id, name);
    }
    return map;
}

function formatLandedCostNo(computationId: number, createdAtUtc: string | null | undefined): string {
    const parsed = parseUtc(createdAtUtc);
    const year = parsed ? parsed.getUTCFullYear() : new Date().getUTCFullYear();
    return `LC-${year}-${String(computationId).padStart(6, "0")}`;
}

export function formatSheetNo(id: number, createdAtUtc: string | null | undefined): string {
    const parsed = parseUtc(createdAtUtc);
    const year = parsed ? parsed.getUTCFullYear() : new Date().getUTCFullYear();
    return `RMLC-${year}-${String(id).padStart(6, "0")}`;
}

export function formatPostingRef(id: number, createdAtUtc: string | null | undefined): string {
    const parsed = parseUtc(createdAtUtc);
    const year = parsed ? parsed.getUTCFullYear() : new Date().getUTCFullYear();
    return `RMLC-POST-${year}-${String(id).padStart(6, "0")}`;
}

function resolveWindowBounds(
    windowMonths: number | null | undefined,
    windowToUtcInput?: string | null,
    windowFromUtcInput?: string | null
): { windowMonths: number | null; windowFromUtc: string | null; windowToUtc: string; toDate: Date } {
    const normalizedMonths =
        windowMonths === null || windowMonths === undefined ? null : Number(windowMonths);
    if (
        normalizedMonths !== null &&
        (!Number.isInteger(normalizedMonths) || normalizedMonths <= 0 || normalizedMonths > 120)
    ) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_WINDOW_MONTHS",
            "Window months must be a positive whole number or All time."
        );
    }

    let toDate: Date;
    if (windowToUtcInput && windowToUtcInput.trim()) {
        const parsed = parseUtc(windowToUtcInput.trim());
        if (!parsed) {
            throw new RawMaterialsLandedCostError(
                400,
                "INVALID_WINDOW_TO_UTC",
                "Invalid window cutoff timestamp."
            );
        }
        if (parsed.getTime() > Date.now() + 60_000) {
            throw new RawMaterialsLandedCostError(
                400,
                "FUTURE_WINDOW_TO_UTC",
                "Window cutoff timestamp cannot be in the future."
            );
        }
        toDate = parsed;
    } else {
        toDate = new Date();
    }

    const windowToUtc = nowUtcSql(toDate);
    if (!windowToUtc) {
        throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to format UTC cutoff.");
    }

    let windowFromUtc: string | null = null;
    if (normalizedMonths !== null) {
        const fromDate = subtractMonthsClamped(toDate, normalizedMonths);
        windowFromUtc = nowUtcSql(fromDate);
        if (!windowFromUtc) {
            throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to format UTC start.");
        }
    } else if (windowFromUtcInput && windowFromUtcInput.trim()) {
        const parsedFrom = parseUtc(windowFromUtcInput.trim());
        if (!parsedFrom) {
            throw new RawMaterialsLandedCostError(
                400,
                "INVALID_WINDOW_FROM_UTC",
                "Invalid start date for custom date range."
            );
        }
        if (parsedFrom.getTime() > toDate.getTime()) {
            throw new RawMaterialsLandedCostError(
                400,
                "INVALID_DATE_RANGE",
                "Start date must be on or before the end date."
            );
        }
        windowFromUtc = nowUtcSql(parsedFrom);
        if (!windowFromUtc) {
            throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to format UTC start.");
        }
    }

    return { windowMonths: normalizedMonths, windowFromUtc, windowToUtc, toDate };
}

async function fetchAllByIds<T extends DirectusRow>(
    collection: string,
    idField: string,
    ids: number[],
    options: {
        extraFilters?: Record<string, unknown>[];
        fields?: string;
        sortField: string;
    }
): Promise<T[]> {
    const unique = Array.from(new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)));
    if (unique.length === 0) return [];
    const results: T[] = [];
    for (const chunk of chunkArray(unique, 200)) {
        const parts: Record<string, unknown>[] = [{ [idField]: { _in: chunk } }];
        if (options.extraFilters) parts.push(...options.extraFilters);
        const batch = await fetchAll<T>(collection, {
            filter: parts.length === 1 ? parts[0] : { _and: parts },
            fields: options.fields,
            sortField: options.sortField,
        });
        results.push(...batch);
    }
    return results;
}

async function loadSupplierNameMap(supplierIds: number[]): Promise<Map<number, string>> {
    const ids = Array.from(new Set(supplierIds.filter((id) => id > 0)));
    const map = new Map<number, string>();
    if (ids.length === 0) return map;
    for (const chunk of chunkArray(ids, 200)) {
        const params = new URLSearchParams({
            filter: JSON.stringify({ id: { _in: chunk } }),
            fields: "id,supplier_name",
            limit: String(chunk.length),
        });
        const res = await directusRequest<DirectusRow[]>(`/items/suppliers?${params.toString()}`);
        for (const row of Array.isArray(res.data) ? res.data : []) {
            const id = asPositiveInt(row.id);
            const name = asNullableString(row.supplier_name);
            if (id && name) map.set(id, name);
        }
    }
    return map;
}

async function loadBranchNameMap(branchIds: number[]): Promise<Map<number, string>> {
    const ids = Array.from(new Set(branchIds.filter((id) => id > 0)));
    const map = new Map<number, string>();
    if (ids.length === 0) return map;
    for (const chunk of chunkArray(ids, 200)) {
        const params = new URLSearchParams({
            filter: JSON.stringify({ id: { _in: chunk } }),
            fields: "id,branch_name",
            limit: String(chunk.length),
        });
        const res = await directusRequest<DirectusRow[]>(`/items/branches?${params.toString()}`);
        for (const row of Array.isArray(res.data) ? res.data : []) {
            const id = asPositiveInt(row.id);
            const name = asNullableString(row.branch_name);
            if (id && name) map.set(id, name);
        }
    }
    return map;
}

async function loadUserNameMap(userIds: number[]): Promise<Map<number, string>> {
    const ids = Array.from(new Set(userIds.filter((id) => id > 0)));
    const map = new Map<number, string>();
    if (ids.length === 0) return map;
    for (const chunk of chunkArray(ids, 200)) {
        const params = new URLSearchParams({
            filter: JSON.stringify({ user_id: { _in: chunk } }),
            fields: "user_id,user_fname,user_lname,user_email",
            limit: String(chunk.length),
        });
        const res = await directusRequest<DirectusRow[]>(`/items/user?${params.toString()}`);
        for (const row of Array.isArray(res.data) ? res.data : []) {
            const id = asPositiveInt(row.user_id);
            if (!id) continue;
            const full = [asNullableString(row.user_fname), asNullableString(row.user_lname)]
                .filter(Boolean)
                .join(" ");
            map.set(id, full || asNullableString(row.user_email) || "-");
        }
    }
    return map;
}

interface ProductMeta {
    productId: number;
    productCode: string;
    productName: string;
    productTypeId: number | null;
    effectiveProductTypeId: number | null;
    parentId: number | null;
    uom: string;
    costPerUnit: string | null;
}

function extractUomLabel(uomValue: unknown): string {
    if (uomValue && typeof uomValue === "object") {
        const rec = uomValue as DirectusRow;
        return asNullableString(rec.unit_shortcut) || asNullableString(rec.unit_name) || "-";
    }
    return "-";
}

/**
 * Loads product metadata and resolves `COALESCE(p.product_type, parent.product_type)`
 * cleanly for child SKUs whose own `product_type` is NULL.
 */
async function loadProductsByIds(productIds: number[]): Promise<Map<number, ProductMeta>> {
    const ids = Array.from(new Set(productIds.filter((id) => id > 0)));
    const map = new Map<number, ProductMeta>();
    if (ids.length === 0) return map;

    const loadBatch = async (batchIds: number[]) => {
        for (const chunk of chunkArray(batchIds, 200)) {
            const params = new URLSearchParams({
                filter: JSON.stringify({ product_id: { _in: chunk } }),
                fields: "product_id,product_code,product_name,product_type,parent_id,cost_per_unit,unit_of_measurement.unit_shortcut,unit_of_measurement.unit_name",
                limit: String(chunk.length),
            });
            const res = await directusRequest<DirectusRow[]>(`/items/products?${params.toString()}`);
            for (const row of Array.isArray(res.data) ? res.data : []) {
                const productId = asPositiveInt(row.product_id);
                if (!productId) continue;
                const ownType = asPositiveInt(row.product_type);
                map.set(productId, {
                    productId,
                    productCode: asNullableString(row.product_code) || "-",
                    productName: asNullableString(row.product_name) || "-",
                    productTypeId: ownType,
                    effectiveProductTypeId: ownType,
                    parentId: asPositiveInt(row.parent_id),
                    uom: extractUomLabel(row.unit_of_measurement),
                    costPerUnit: asMoneyString(row.cost_per_unit),
                });
            }
        }
    };

    await loadBatch(ids);

    // Resolve parent product_type for any child SKU whose own product_type is NULL
    const missingParentIds = Array.from(map.values())
        .filter((p) => p.productTypeId === null && p.parentId !== null && !map.has(p.parentId))
        .map((p) => p.parentId as number);

    if (missingParentIds.length > 0) {
        await loadBatch(missingParentIds);
    }

    for (const meta of map.values()) {
        if (meta.productTypeId === null && meta.parentId !== null) {
            const parent = map.get(meta.parentId);
            if (parent?.productTypeId) {
                meta.effectiveProductTypeId = parent.productTypeId;
            }
        }
    }

    return map;
}

async function loadAllEligibleMasterProducts(
    productTypeMap?: Map<number, string>
): Promise<
    Map<number, ProductMeta & { effectiveProductTypeId: number; productTypeName: string }>
> {
    const [resolvedTypeMap, directRows] = await Promise.all([
        productTypeMap ? Promise.resolve(productTypeMap) : loadProductTypeNameMap(),
        fetchAll<DirectusRow>("products", {
            filter: {
                _and: [
                    { isActive: { _eq: 1 } },
                    { product_type: { _in: [...ELIGIBLE_PRODUCT_TYPE_IDS] } },
                ],
            },
            fields: "product_id,product_code,product_name,product_type,parent_id,cost_per_unit,unit_of_measurement.unit_shortcut,unit_of_measurement.unit_name",
            sortField: "product_id",
        }),
    ]);

    const result = new Map<
        number,
        ProductMeta & { effectiveProductTypeId: number; productTypeName: string }
    >();
    const parentIds: number[] = [];

    for (const row of directRows) {
        const productId = asPositiveInt(row.product_id);
        const typeId = asPositiveInt(row.product_type);
        if (!productId || !typeId) continue;
        parentIds.push(productId);
        result.set(productId, {
            productId,
            productCode: asNullableString(row.product_code) || "-",
            productName: asNullableString(row.product_name) || "-",
            productTypeId: typeId,
            effectiveProductTypeId: typeId,
            productTypeName: resolveProductTypeName(typeId, resolvedTypeMap),
            parentId: asPositiveInt(row.parent_id),
            uom: extractUomLabel(row.unit_of_measurement),
            costPerUnit: asMoneyString(row.cost_per_unit),
        });
    }

    if (parentIds.length > 0) {
        const childRows = await fetchAllByIds<DirectusRow>("products", "parent_id", parentIds, {
            extraFilters: [{ isActive: { _eq: 1 } }, { product_type: { _null: true } }],
            fields: "product_id,product_code,product_name,product_type,parent_id,cost_per_unit,unit_of_measurement.unit_shortcut,unit_of_measurement.unit_name",
            sortField: "product_id",
        });
        for (const row of childRows) {
            const productId = asPositiveInt(row.product_id);
            const parentId = asPositiveInt(row.parent_id);
            if (!productId || !parentId || result.has(productId)) continue;
            const parent = result.get(parentId);
            if (!parent) continue;
            result.set(productId, {
                productId,
                productCode: asNullableString(row.product_code) || "-",
                productName: asNullableString(row.product_name) || "-",
                productTypeId: null,
                effectiveProductTypeId: parent.effectiveProductTypeId,
                productTypeName: parent.productTypeName,
                parentId,
                uom: extractUomLabel(row.unit_of_measurement),
                costPerUnit: asMoneyString(row.cost_per_unit),
            });
        }
    }

    return result;
}

async function loadPurchaseOrderMap(
    poIds: number[]
): Promise<
    Map<
        number,
        {
            purchaseOrderId: number;
            purchaseOrderNo: string;
            supplierId: number | null;
            branchId: number | null;
            currencyCode: string;
            exchangeRate: string | null;
        }
    >
> {
    const map = new Map<
        number,
        {
            purchaseOrderId: number;
            purchaseOrderNo: string;
            supplierId: number | null;
            branchId: number | null;
            currencyCode: string;
            exchangeRate: string | null;
        }
    >();
    const rows = await fetchAllByIds<DirectusRow>(
        PURCHASE_ORDER_COLLECTION,
        "purchase_order_id",
        poIds,
        {
            fields: "purchase_order_id,purchase_order_no,supplier_name,branch_id,currency_code,exchange_rate",
            sortField: "purchase_order_id",
        }
    );
    for (const row of rows) {
        const id = asPositiveInt(row.purchase_order_id);
        if (!id) continue;
        const rawCurrency = asNullableString(row.currency_code);
        map.set(id, {
            purchaseOrderId: id,
            purchaseOrderNo: asNullableString(row.purchase_order_no) || "-",
            supplierId: asPositiveInt(row.supplier_name),
            branchId: asPositiveInt(row.branch_id),
            currencyCode: rawCurrency ? rawCurrency.toUpperCase() : "-",
            exchangeRate: asExchangeRateString(row.exchange_rate),
        });
    }
    return map;
}

async function loadActiveExclusionsMap(): Promise<Map<number, { id: number; reason: string }>> {
    const rows = await fetchAll<DirectusRow>(EXCLUSIONS_COLLECTION, {
        filter: { status: { _eq: "ACTIVE" } },
        fields: "id,allocation_id,reason",
        sortField: "id",
    });
    const map = new Map<number, { id: number; reason: string }>();
    for (const row of rows) {
        const id = asPositiveInt(row.id);
        const allocId = asPositiveInt(row.allocation_id);
        if (!id || !allocId) continue;
        map.set(allocId, { id, reason: asNullableString(row.reason) || "-" });
    }
    return map;
}

function evaluateExclusionReason(
    allocRow: DirectusRow,
    activeExclusions: Map<number, { id: number; reason: string }>
): { reason: ExclusionReasonCode | null; exclusionId: number | null; manualNote: string | null } {
    const qty = parseDecimalStrict(allocRow.received_quantity);
    if (!qty || qty.compare(0) <= 0) {
        return { reason: "ZERO_QTY", exclusionId: null, manualNote: null };
    }
    const landed = parseDecimalStrict(allocRow.final_landed_unit_cost);
    if (!landed || landed.compare(0) <= 0) {
        return { reason: "NON_POSITIVE_COST", exclusionId: null, manualNote: null };
    }
    const baseCost = parseDecimalStrict(allocRow.base_unit_cost_php);
    const commVal = parseDecimalStrict(allocRow.commercial_value);
    const allocFee = parseDecimalStrict(allocRow.allocated_fee);
    if (!baseCost || !commVal || !allocFee) {
        return { reason: "MISSING_AMOUNT", exclusionId: null, manualNote: null };
    }
    const allocId = asPositiveInt(allocRow.id);
    if (allocId) {
        const manual = activeExclusions.get(allocId);
        if (manual) {
            return { reason: "MANUAL", exclusionId: manual.id, manualNote: manual.reason };
        }
    }
    return { reason: null, exclusionId: null, manualNote: null };
}

interface FinalizedDataset {
    rmPkgSamples: RegisterSampleLine[];
    registerRows: RegisterRow[];
}

/**
 * Core table-backed loader that replaces `v_mm_rm_landed_cost_samples` and
 * `v_mm_rm_landed_cost_register` by joining the real base tables directly via
 * truncation-proof `fetchAll` calls.
 */
async function loadFinalizedDataset(options: {
    computationId?: number;
    windowFromUtc?: string | null;
    windowToUtc?: string | null;
    dateFromUtc?: string | null;
    dateToUtc?: string | null;
    afterUtc?: string | null;
    productIds?: number[];
    skipRegisterAggregation?: boolean;
}): Promise<FinalizedDataset> {
    const compFilters: Record<string, unknown>[] = [{ status: { _eq: "FINALIZED" } }];
    if (options.computationId) compFilters.push({ id: { _eq: options.computationId } });
    if (options.windowFromUtc) compFilters.push({ finalized_at: { _gt: options.windowFromUtc } });
    if (options.windowToUtc) compFilters.push({ finalized_at: { _lte: options.windowToUtc } });
    if (options.dateFromUtc) compFilters.push({ finalized_at: { _gte: options.dateFromUtc } });
    if (options.dateToUtc) compFilters.push({ finalized_at: { _lte: options.dateToUtc } });
    if (options.afterUtc) compFilters.push({ finalized_at: { _gt: options.afterUtc } });

    const computations = await fetchAll<DirectusRow>(COMPUTATIONS_COLLECTION, {
        filter: compFilters.length === 1 ? compFilters[0] : { _and: compFilters },
        fields: "id,purchase_order_id,status,allocation_rule,exchange_rate,total_shipment_value,total_landed_fee,created_at,finalized_at",
        sortField: "id",
    });

    if (computations.length === 0) {
        return { rmPkgSamples: [], registerRows: [] };
    }

    const compById = new Map<number, DirectusRow>();
    const compIds: number[] = [];
    const poIds: number[] = [];
    for (const c of computations) {
        const cid = asPositiveInt(c.id);
        const poId = asPositiveInt(c.purchase_order_id);
        if (!cid || !poId) continue;
        compById.set(cid, c);
        compIds.push(cid);
        poIds.push(poId);
    }

    const allocExtraFilters: Record<string, unknown>[] = [];
    if (options.productIds && options.productIds.length > 0 && options.skipRegisterAggregation) {
        allocExtraFilters.push({ product_id: { _in: options.productIds } });
    }

    const [allocRows, poMap, activeExclusions] = await Promise.all([
        fetchAllByIds<DirectusRow>(ALLOCATIONS_COLLECTION, "computation_id", compIds, {
            extraFilters: allocExtraFilters.length > 0 ? allocExtraFilters : undefined,
            fields: "id,computation_id,product_id,received_quantity,base_unit_cost_php,commercial_value,allocated_fee,final_landed_unit_cost",
            sortField: "id",
        }),
        loadPurchaseOrderMap(poIds),
        loadActiveExclusionsMap(),
    ]);

    if (allocRows.length === 0) {
        return { rmPkgSamples: [], registerRows: [] };
    }

    const productIds = allocRows
        .map((a) => asPositiveInt(a.product_id))
        .filter((v): v is number => v !== null);
    const supplierIds = Array.from(poMap.values())
        .map((p) => p.supplierId)
        .filter((v): v is number => v !== null);
    const branchIds = Array.from(poMap.values())
        .map((p) => p.branchId)
        .filter((v): v is number => v !== null);

    const [productMap, supplierMap, branchMap, productTypeMap] = await Promise.all([
        loadProductsByIds(productIds),
        loadSupplierNameMap(supplierIds),
        loadBranchNameMap(branchIds),
        loadProductTypeNameMap(),
    ]);

    const rmPkgSamples: RegisterSampleLine[] = [];

    interface RegAgg {
        computationId: number;
        comp: DirectusRow;
        po: {
            purchaseOrderId: number;
            purchaseOrderNo: string;
            supplierId: number | null;
            branchId: number | null;
            currencyCode: string;
            exchangeRate: string | null;
        };
        rmPkgProductIds: Set<number>;
        rmPkgLineCount: number;
        rmPkgPurchase: DecimalValue;
        rmPkgAdded: DecimalValue;
        fgLineCount: number;
        excludedLineCount: number;
    }

    const regAggMap = new Map<number, RegAgg>();

    for (const a of allocRows) {
        const allocationId = asPositiveInt(a.id);
        const computationId = asPositiveInt(a.computation_id);
        const productId = asPositiveInt(a.product_id);
        if (!allocationId || !computationId || !productId) continue;

        const comp = compById.get(computationId);
        if (!comp) continue;
        const poId = asPositiveInt(comp.purchase_order_id);
        if (!poId) continue;
        const po = poMap.get(poId);
        if (!po) continue;

        const product = productMap.get(productId);
        const typeId = product?.effectiveProductTypeId ?? null;
        if (typeId === null) continue;

        let agg = regAggMap.get(computationId);
        if (!agg && !options.skipRegisterAggregation) {
            agg = {
                computationId,
                comp,
                po,
                rmPkgProductIds: new Set<number>(),
                rmPkgLineCount: 0,
                rmPkgPurchase: DecimalValue.from(0),
                rmPkgAdded: DecimalValue.from(0),
                fgLineCount: 0,
                excludedLineCount: 0,
            };
            regAggMap.set(computationId, agg);
        }

        if (typeId === FINISHED_GOODS_PRODUCT_TYPE_ID) {
            if (agg) agg.fgLineCount += 1;
            continue;
        }

        if (typeId !== RAW_MATERIAL_PRODUCT_TYPE_ID && typeId !== PACKAGING_PRODUCT_TYPE_ID) {
            continue;
        }

        const excl = evaluateExclusionReason(a, activeExclusions);
        const commValDec = parseDecimalStrict(a.commercial_value) ?? DecimalValue.from(0);
        const allocFeeDec = parseDecimalStrict(a.allocated_fee) ?? DecimalValue.from(0);

        if (agg) {
            agg.rmPkgLineCount += 1;
            agg.rmPkgProductIds.add(productId);
            agg.rmPkgPurchase = agg.rmPkgPurchase.add(commValDec);
            agg.rmPkgAdded = agg.rmPkgAdded.add(allocFeeDec);
            if (excl.reason !== null) agg.excludedLineCount += 1;
        }

        const supplierName = po.supplierId ? supplierMap.get(po.supplierId) || "-" : "-";
        const branchName = po.branchId ? branchMap.get(po.branchId) || "-" : "-";

        rmPkgSamples.push({
            allocationId,
            computationId,
            landedCostNo: formatLandedCostNo(computationId, asNullableString(comp.created_at)),
            purchaseOrderId: poId,
            purchaseOrderNo: po.purchaseOrderNo,
            supplierId: po.supplierId,
            supplierName,
            branchId: po.branchId,
            branchName,
            poCurrencyCode: po.currencyCode,
            productId,
            productCode: product?.productCode || "-",
            productName: product?.productName || "-",
            productTypeId: typeId,
            productTypeName: resolveProductTypeName(typeId, productTypeMap),
            uom: product?.uom || "-",
            eligibleQuantity: asQtyString(a.received_quantity),
            purchaseUnitCost: asMoneyString(a.base_unit_cost_php),
            landedUnitCost: asMoneyString(a.final_landed_unit_cost),
            purchaseValue: asMoneyString(a.commercial_value),
            additionalCost: asMoneyString(a.allocated_fee),
            finalizedAtUtc: asNullableString(comp.finalized_at),
            exclusionReason: excl.reason,
            exclusionId: excl.exclusionId,
            manualExclusionNote: excl.manualNote,
        });
    }

    const fgTypeName = resolveProductTypeName(FINISHED_GOODS_PRODUCT_TYPE_ID, productTypeMap);
    const registerRows: RegisterRow[] = [];
    for (const agg of regAggMap.values()) {
        if (agg.rmPkgLineCount === 0) continue;
        const purchaseVal = agg.rmPkgPurchase.toFixed(MONEY_SCALE);
        const addVal = agg.rmPkgAdded.toFixed(MONEY_SCALE);
        const landedVal = agg.rmPkgPurchase.add(agg.rmPkgAdded).toFixed(MONEY_SCALE);
        registerRows.push({
            computationId: agg.computationId,
            landedCostNo: formatLandedCostNo(agg.computationId, asNullableString(agg.comp.created_at)),
            status: asNullableString(agg.comp.status) || "-",
            purchaseOrderId: agg.po.purchaseOrderId,
            purchaseOrderNo: agg.po.purchaseOrderNo,
            supplierId: agg.po.supplierId,
            supplierName: agg.po.supplierId ? supplierMap.get(agg.po.supplierId) || "-" : "-",
            branchId: agg.po.branchId,
            branchName: agg.po.branchId ? branchMap.get(agg.po.branchId) || "-" : "-",
            poCurrencyCode: agg.po.currencyCode,
            poExchangeRate: asExchangeRateString(agg.comp.exchange_rate) ?? agg.po.exchangeRate,
            allocationRule: asNullableString(agg.comp.allocation_rule) || "-",
            poTotalShipmentValue: asMoneyString(agg.comp.total_shipment_value),
            poTotalLandedFee: asMoneyString(agg.comp.total_landed_fee),
            rmPkgItemCount: agg.rmPkgProductIds.size,
            rmPkgPurchaseValue: purchaseVal,
            rmPkgAdditionalCost: addVal,
            rmPkgLandedTotal: landedVal,
            addedCostPct: percentRatio(addVal, purchaseVal),
            fgLineCount: agg.fgLineCount,
            fgProductTypeName: fgTypeName,
            excludedLineCount: agg.excludedLineCount,
            finalizedAtUtc: asNullableString(agg.comp.finalized_at),
        });
    }

    return { rmPkgSamples, registerRows };
}

interface CurrentReferenceRecord {
    productId: number;
    snapshotId: number;
    revisionNo: number;
    productTypeId: number;
    productTypeName: string;
    sampleCount: number;
    referenceLandedUnitCost: string;
    medianPurchaseUnitCost: string;
    sheetStatus: SheetStatus;
    postingRef: string | null;
    postedAtUtc: string | null;
}

/**
 * Table-backed equivalent of `v_mm_rm_landed_cost_current`:
 * Latest `Posted` or `Finalized` sheet per product ordered by `(posted_at DESC, id DESC)`.
 */
async function loadCurrentReferenceMap(
    productTypeMap?: Map<number, string>
): Promise<Map<number, CurrentReferenceRecord>> {
    const [resolvedTypeMap, activeSheets] = await Promise.all([
        productTypeMap ? Promise.resolve(productTypeMap) : loadProductTypeNameMap(),
        fetchAll<DirectusRow>(SNAPSHOTS_COLLECTION, {
            filter: { status: { _in: ["Posted", "Finalized"] } },
            fields: "id,status,current_revision,posting_ref,posted_at",
            sortField: "id",
        }),
    ]);

    const map = new Map<number, CurrentReferenceRecord>();
    if (activeSheets.length === 0) return map;

    // Sort newest posted first: (posted_at DESC, id DESC)
    const sortedSheets = [...activeSheets].sort((a, b) => {
        const tA = parseUtc(a.posted_at)?.getTime() ?? 0;
        const tB = parseUtc(b.posted_at)?.getTime() ?? 0;
        if (tB !== tA) return tB - tA;
        return (asPositiveInt(b.id) || 0) - (asPositiveInt(a.id) || 0);
    });

    const sheetMetaById = new Map<
        number,
        {
            id: number;
            rank: number;
            currentRevision: number;
            status: SheetStatus;
            postingRef: string | null;
            postedAtUtc: string | null;
        }
    >();

    sortedSheets.forEach((s, index) => {
        const id = asPositiveInt(s.id);
        if (!id) return;
        sheetMetaById.set(id, {
            id,
            rank: index,
            currentRevision: asPositiveInt(s.current_revision) || 1,
            status: (asNullableString(s.status) as SheetStatus) || "Posted",
            postingRef: asNullableString(s.posting_ref),
            postedAtUtc: asNullableString(s.posted_at),
        });
    });

    const allItems = await fetchAllByIds<DirectusRow>(
        ITEMS_COLLECTION,
        "snapshot_id",
        Array.from(sheetMetaById.keys()),
        {
            fields: "id,snapshot_id,revision_no,product_id,product_type_id,sample_count,median_landed_unit_cost,median_purchase_unit_cost",
            sortField: "id",
        }
    );

    const bestRankByProduct = new Map<number, number>();
    for (const item of allItems) {
        const snapshotId = asPositiveInt(item.snapshot_id);
        const productId = asPositiveInt(item.product_id);
        const revNo = asPositiveInt(item.revision_no);
        const refCost = asMoneyString(item.median_landed_unit_cost);
        const purchCost = asMoneyString(item.median_purchase_unit_cost);
        if (!snapshotId || !productId || !revNo || !refCost || !purchCost) continue;

        const sheet = sheetMetaById.get(snapshotId);
        if (!sheet || sheet.currentRevision !== revNo) continue;

        const existingRank = bestRankByProduct.get(productId);
        if (existingRank !== undefined && existingRank <= sheet.rank) continue;

        const typeId = asPositiveInt(item.product_type_id) || RAW_MATERIAL_PRODUCT_TYPE_ID;
        bestRankByProduct.set(productId, sheet.rank);
        map.set(productId, {
            productId,
            snapshotId,
            revisionNo: revNo,
            productTypeId: typeId,
            productTypeName: resolveProductTypeName(typeId, resolvedTypeMap),
            sampleCount: Number(item.sample_count) || 0,
            referenceLandedUnitCost: refCost,
            medianPurchaseUnitCost: purchCost,
            sheetStatus: sheet.status,
            postingRef: sheet.postingRef,
            postedAtUtc: sheet.postedAtUtc,
        });
    }

    return map;
}

export async function listFilterOptions(): Promise<FilterOptionsPayload> {
    const [activeBranches, activeSuppliers, activeForex, productTypeMap, dataset] =
        await Promise.all([
            fetchAll<DirectusRow>("branches", {
                filter: { isActive: { _eq: 1 } },
                fields: "id,branch_name,branch_code",
                sortField: "id",
            }),
            fetchAll<DirectusRow>("suppliers", {
                filter: { isActive: { _eq: 1 } },
                fields: "id,supplier_name",
                sortField: "id",
            }),
            fetchAll<DirectusRow>("forex_configurations", {
                filter: { is_active: { _eq: 1 } },
                fields: "forex_id,currency_code,currency_name,symbol,exchange_rate,effective_date",
                sortField: "forex_id",
            }),
            loadProductTypeNameMap(),
            loadFinalizedDataset({}),
        ]);

    const supplierMap = new Map<number, string>();
    for (const row of activeSuppliers) {
        const id = asPositiveInt(row.id);
        const name = asNullableString(row.supplier_name);
        if (id && name) supplierMap.set(id, name);
    }

    const branchMap = new Map<number, { name: string; code: string | null }>();
    for (const row of activeBranches) {
        const id = asPositiveInt(row.id);
        const name = asNullableString(row.branch_name);
        if (id && name) {
            branchMap.set(id, { name, code: asNullableString(row.branch_code) });
        }
    }

    const currencyMap = new Map<string, CurrencyOption>();
    for (const row of activeForex) {
        const code = asNullableString(row.currency_code)?.toUpperCase();
        if (!code) continue;
        currencyMap.set(code, {
            currencyCode: code,
            currencyName: asNullableString(row.currency_name) || code,
            symbol: asNullableString(row.symbol),
            exchangeRate: asExchangeRateString(row.exchange_rate),
            effectiveDate: asNullableString(row.effective_date),
        });
    }

    // Merge any historical inactive supplier/branch/currency referenced on finalized POs
    for (const row of dataset.registerRows) {
        if (row.supplierId && !supplierMap.has(row.supplierId)) {
            supplierMap.set(row.supplierId, row.supplierName);
        }
        if (row.branchId && !branchMap.has(row.branchId)) {
            branchMap.set(row.branchId, { name: row.branchName, code: null });
        }
        const poCur = row.poCurrencyCode?.trim().toUpperCase();
        if (poCur && poCur !== "-" && !currencyMap.has(poCur)) {
            currencyMap.set(poCur, {
                currencyCode: poCur,
                currencyName: poCur,
                symbol: null,
                exchangeRate: row.poExchangeRate,
                effectiveDate: null,
            });
        }
    }

    const productTypes = ELIGIBLE_PRODUCT_TYPE_IDS.map((id) => ({
        id,
        name: resolveProductTypeName(id, productTypeMap),
    }));

    return {
        suppliers: Array.from(supplierMap.entries())
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        branches: Array.from(branchMap.entries())
            .map(([id, info]) => ({ id, name: info.name, code: info.code }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        currencies: Array.from(currencyMap.values()).sort((a, b) =>
            a.currencyCode.localeCompare(b.currencyCode)
        ),
        productTypes,
    };
}

export async function listRegister(input: {
    q?: string | null;
    supplierId?: number | null;
    branchId?: number | null;
    poCurrencyCode?: string | null;
    dateFromUtc?: string | null;
    dateToUtc?: string | null;
    page?: number;
    pageSize?: number;
}): Promise<{ rows: RegisterRow[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.max(1, Math.min(input.pageSize ?? 20, 100));

    const { registerRows } = await loadFinalizedDataset({
        dateFromUtc: input.dateFromUtc,
        dateToUtc: input.dateToUtc,
    });

    let mapped = registerRows;
    if (input.supplierId) mapped = mapped.filter((r) => r.supplierId === input.supplierId);
    if (input.branchId) mapped = mapped.filter((r) => r.branchId === input.branchId);
    if (input.poCurrencyCode) {
        const cur = input.poCurrencyCode.toUpperCase();
        mapped = mapped.filter((r) => r.poCurrencyCode.toUpperCase() === cur);
    }

    const queryText = (input.q || "").trim().toLowerCase();
    if (queryText) {
        mapped = mapped.filter(
            (r) =>
                r.landedCostNo.toLowerCase().includes(queryText) ||
                r.purchaseOrderNo.toLowerCase().includes(queryText) ||
                r.supplierName.toLowerCase().includes(queryText) ||
                r.branchName.toLowerCase().includes(queryText) ||
                r.poCurrencyCode.toLowerCase().includes(queryText)
        );
    }

    mapped.sort((a, b) => {
        const tA = parseUtc(a.finalizedAtUtc)?.getTime() ?? 0;
        const tB = parseUtc(b.finalizedAtUtc)?.getTime() ?? 0;
        if (tB !== tA) return tB - tA;
        return b.computationId - a.computationId;
    });

    const total = mapped.length;
    const start = (page - 1) * pageSize;
    return {
        rows: mapped.slice(start, start + pageSize),
        total,
        page,
        pageSize,
    };
}

function asAuditNumber(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function roundAuditMoney(value: number): number {
    return Number(DecimalValue.from(value).toFixed(MONEY_SCALE));
}

function withinAuditTolerance(actual: number, expected: number): boolean {
    return Math.abs(actual - expected) < AUDIT_TOLERANCE;
}

function withinVarianceTolerance(actual: number, expected: number): boolean {
    return Math.abs(actual - expected) < VARIANCE_TOLERANCE;
}

function hasAuditNumericValue(value: unknown): boolean {
    return value !== null && value !== undefined && String(value).trim() !== "" && Number.isFinite(Number(value));
}

function resolveAuditCurrencyContract(
    purchaseOrder: DirectusRow,
    exchangeRateOverride?: unknown
): { currencyCode: string; isForeign: boolean; exchangeRate: number } {
    const rawCurrencyCode = String(purchaseOrder.currency_code ?? "").trim().toUpperCase();
    if (!rawCurrencyCode && Number(purchaseOrder.is_import) === 1) {
        throw new Error(
            "This imported purchase order has no recorded invoice currency."
        );
    }

    const currencyCode = rawCurrencyCode || "PHP";
    if (currencyCode === "PHP") {
        return { currencyCode, isForeign: false, exchangeRate: 1 };
    }

    const exchangeRate =
        exchangeRateOverride === undefined ||
        exchangeRateOverride === null ||
        String(exchangeRateOverride).trim() === ""
            ? Number(purchaseOrder.exchange_rate)
            : Number(exchangeRateOverride);
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
        throw new Error(
            `A positive PHP exchange rate is required for ${currencyCode} purchase orders.`
        );
    }

    return {
        currencyCode,
        isForeign: true,
        exchangeRate: Number(DecimalValue.from(exchangeRate).toFixed(EXCHANGE_RATE_AUDIT_SCALE)),
    };
}

function resolveAuditBaseUnitCostPhp(
    line: DirectusRow,
    currency: { currencyCode: string; isForeign: boolean; exchangeRate: number }
): number {
    const lineId = asPositiveInt(line.purchase_order_product_id);
    const rawPrice = currency.isForeign ? line.unit_price_foreign : line.unit_price;
    if (!hasAuditNumericValue(rawPrice) || Number(rawPrice) < 0) {
        const priceField = currency.isForeign ? "foreign unit price" : "PHP unit price";
        throw new Error(
            `Purchase order line ${lineId ?? "-"} is missing a valid ${priceField} for ${currency.currencyCode} verification.`
        );
    }
    const txPrice = Number(rawPrice);
    return Number(
        (currency.isForeign
            ? DecimalValue.from(txPrice).multiply(currency.exchangeRate)
            : DecimalValue.from(txPrice)
        ).toFixed(MONEY_SCALE)
    );
}

/**
 * Self-contained read-only landed-cost verification for a finalized PO computation.
 * Queries only explicit, schema-verified columns from the live landed-cost tables.
 */
async function buildRegisterAudit(
    compRow: DirectusRow,
    purchaseOrderId: number
): Promise<RegisterAuditPayload> {
    const computationId = asPositiveInt(compRow.id);
    if (!computationId) {
        return {
            purchaseOrderId,
            computationId: null,
            auditStatus: "NOT_APPLICABLE",
            computation: null,
            allocation: {
                totalAllocatedFee: 0,
                expectedFee: 0,
                matchesTotal: false,
                currency: null,
                lines: [],
            },
            valuation: {
                rowCount: 0,
                totalQuantity: 0,
                expectedQuantity: 0,
                totalDelta: 0,
                matches: false,
                masterCostDriftCount: 0,
                rows: [],
            },
            accountingVariance: {
                required: false,
                variance: 0,
                expectedAmount: 0,
                debitTotal: 0,
                creditTotal: 0,
                balanced: false,
                status: "NOT_APPLICABLE",
                entry: null,
                lines: [],
            },
            reasons: ["No landed-cost computation exists for this purchase order."],
        };
    }

    const [
        allocationRows,
        valuationRows,
        journalEntries,
        settingsRows,
        poRes,
        purchaseOrderLines,
    ] = await Promise.all([
        fetchAll<DirectusRow>(ALLOCATIONS_COLLECTION, {
            filter: { computation_id: { _eq: computationId } },
            fields: AUDIT_ALLOCATION_FIELDS,
            sortField: "id",
        }),
        fetchAll<DirectusRow>(VALUATION_LEDGER_COLLECTION, {
            filter: { computation_id: { _eq: computationId } },
            fields: VALUATION_LEDGER_FIELDS,
            sortField: "id",
        }),
        fetchAll<DirectusRow>(JOURNAL_ENTRIES_COLLECTION, {
            filter: { computation_id: { _eq: computationId } },
            fields: JOURNAL_ENTRY_FIELDS,
            sortField: "id",
        }),
        fetchAll<DirectusRow>(LANDED_COST_SETTINGS_COLLECTION, {
            filter: { is_active: { _eq: 1 } },
            fields: LANDED_COST_SETTINGS_FIELDS,
            sortField: "id",
        }),
        directusRequest<DirectusRow>(
            `/items/${PURCHASE_ORDER_COLLECTION}/${purchaseOrderId}?fields=${PURCHASE_ORDER_AUDIT_FIELDS}`
        ),
        fetchAll<DirectusRow>(PURCHASE_ORDER_PRODUCTS_COLLECTION, {
            filter: { purchase_order_id: { _eq: purchaseOrderId } },
            fields: PURCHASE_ORDER_PRODUCT_AUDIT_FIELDS,
            sortField: "purchase_order_product_id",
        }),
    ]);

    const purchaseOrder = poRes.data || {};
    const settingsRow = settingsRows[0];
    const inventoryAccountId = asPositiveInt(settingsRow?.inventory_account_id);
    const varianceAccountId = asPositiveInt(settingsRow?.rounding_variance_account_id);

    const auditProductIds: number[] = [];
    for (const row of allocationRows) {
        const pid = asPositiveInt(row.product_id);
        if (pid) auditProductIds.push(pid);
    }
    for (const row of valuationRows) {
        const pid = asPositiveInt(row.product_id);
        if (pid) auditProductIds.push(pid);
    }

    const productRows =
        auditProductIds.length > 0
            ? await fetchAllByIds<DirectusRow>("products", "product_id", auditProductIds, {
                  fields: "product_id,product_name,cost_per_unit",
                  sortField: "product_id",
              })
            : [];
    const productById = new Map<number, DirectusRow>();
    for (const prod of productRows) {
        const pid = asPositiveInt(prod.product_id);
        if (pid) productById.set(pid, prod);
    }

    const allocationLines = allocationRows.map((row) => {
        const pid = asPositiveInt(row.product_id);
        return {
            id: asPositiveInt(row.id),
            purchaseOrderProductId: asPositiveInt(row.purchase_order_product_id),
            productId: pid,
            productName: pid ? asNullableString(productById.get(pid)?.product_name) || "-" : "-",
            categoryType: asNullableString(row.category_type),
            receivedQuantity: asAuditNumber(row.received_quantity),
            baseUnitCostPhp: asAuditNumber(row.base_unit_cost_php),
            allocatedFee: asAuditNumber(row.allocated_fee),
            addedUnitCost: asAuditNumber(row.added_unit_cost),
            finalLandedUnitCost: asAuditNumber(row.final_landed_unit_cost),
            roundingVariance: asAuditNumber(row.rounding_variance),
        };
    });

    let currencyContract: { currencyCode: string; isForeign: boolean; exchangeRate: number } | null = null;
    let currencyContractError: string | null = null;
    try {
        currencyContract = resolveAuditCurrencyContract(purchaseOrder, compRow.exchange_rate);
    } catch (err) {
        currencyContractError =
            err instanceof Error ? err.message : "Purchase order currency could not be verified.";
    }

    const poLineById = new Map<number, DirectusRow>();
    for (const line of purchaseOrderLines) {
        const lid = asPositiveInt(line.purchase_order_product_id);
        if (lid) poLineById.set(lid, line);
    }

    const currencyAuditLines = allocationLines.map((line) => {
        const sourceLine = line.purchaseOrderProductId
            ? poLineById.get(line.purchaseOrderProductId)
            : undefined;
        if (!currencyContract || !sourceLine) {
            return {
                id: line.id,
                productId: line.productId,
                productName: line.productName,
                categoryType: line.categoryType,
                receivedQuantity: line.receivedQuantity,
                baseUnitCostPhp: line.baseUnitCostPhp,
                expectedBaseUnitCostPhp: null,
                allocatedFee: line.allocatedFee,
                addedUnitCost: line.addedUnitCost,
                finalLandedUnitCost: line.finalLandedUnitCost,
                roundingVariance: line.roundingVariance,
                currencyConsistent: false,
                currencyReason:
                    currencyContractError || "No matching purchase order line was found for this allocation.",
            };
        }
        try {
            const expectedBaseUnitCostPhp = resolveAuditBaseUnitCostPhp(sourceLine, currencyContract);
            const currencyConsistent = withinAuditTolerance(
                line.baseUnitCostPhp,
                expectedBaseUnitCostPhp
            );
            return {
                id: line.id,
                productId: line.productId,
                productName: line.productName,
                categoryType: line.categoryType,
                receivedQuantity: line.receivedQuantity,
                baseUnitCostPhp: line.baseUnitCostPhp,
                expectedBaseUnitCostPhp,
                allocatedFee: line.allocatedFee,
                addedUnitCost: line.addedUnitCost,
                finalLandedUnitCost: line.finalLandedUnitCost,
                roundingVariance: line.roundingVariance,
                currencyConsistent,
                currencyReason: currencyConsistent
                    ? null
                    : `Recorded PHP base cost ${line.baseUnitCostPhp.toFixed(MONEY_SCALE)} does not match ${currencyContract.currencyCode} converted at ${currencyContract.exchangeRate}.`,
            };
        } catch (err) {
            return {
                id: line.id,
                productId: line.productId,
                productName: line.productName,
                categoryType: line.categoryType,
                receivedQuantity: line.receivedQuantity,
                baseUnitCostPhp: line.baseUnitCostPhp,
                expectedBaseUnitCostPhp: null,
                allocatedFee: line.allocatedFee,
                addedUnitCost: line.addedUnitCost,
                finalLandedUnitCost: line.finalLandedUnitCost,
                roundingVariance: line.roundingVariance,
                currencyConsistent: false,
                currencyReason:
                    err instanceof Error ? err.message : "Allocation currency could not be verified.",
            };
        }
    });

    const expectedFee = asAuditNumber(compRow.total_landed_fee);
    const totalAllocatedFee = roundAuditMoney(
        allocationLines.reduce((sum, line) => sum + line.allocatedFee, 0)
    );
    const allocationMatches =
        allocationLines.length > 0 && withinAuditTolerance(totalAllocatedFee, expectedFee);
    const currencyMatches =
        currencyAuditLines.length > 0 &&
        currencyContract !== null &&
        currencyAuditLines.every((line) => line.currencyConsistent);

    const valuationProductCounts = new Map<number, number>();
    const valuationAuditRows = valuationRows.map((row) => {
        const pid = asPositiveInt(row.product_id);
        if (pid) valuationProductCounts.set(pid, (valuationProductCounts.get(pid) || 0) + 1);
        const quantity = asAuditNumber(row.quantity);
        const unitCostBefore = asAuditNumber(row.unit_cost_before);
        const unitCostAfter = asAuditNumber(row.unit_cost_after);
        const valuationDelta = asAuditNumber(row.valuation_delta);
        const expectedValuationDelta = roundAuditMoney((unitCostAfter - unitCostBefore) * quantity);
        const prodRow = pid ? productById.get(pid) : undefined;
        const currentProductCost =
            prodRow && hasAuditNumericValue(prodRow.cost_per_unit)
                ? asAuditNumber(prodRow.cost_per_unit)
                : null;
        return {
            id: asPositiveInt(row.id),
            productId: pid,
            productName: pid ? asNullableString(prodRow?.product_name) || "-" : "-",
            quantity,
            unitCostBefore,
            unitCostAfter,
            valuationDelta,
            expectedValuationDelta,
            currentProductCost,
            equationMatches: quantity > 0 && withinAuditTolerance(valuationDelta, expectedValuationDelta),
            matchesProductCost:
                currentProductCost !== null && withinAuditTolerance(currentProductCost, unitCostAfter),
        };
    });

    const expectedQuantity = allocationLines.reduce((sum, line) => sum + line.receivedQuantity, 0);
    const totalQuantity = valuationAuditRows.reduce((sum, row) => sum + row.quantity, 0);
    const totalDelta = roundAuditMoney(
        valuationAuditRows.reduce((sum, row) => sum + row.valuationDelta, 0)
    );
    const expectedUnallocatedFee = roundAuditMoney(
        allocationLines.reduce(
            (sum, line) => sum + line.allocatedFee - roundAuditMoney(line.addedUnitCost * line.receivedQuantity),
            0
        )
    );
    const valuationMatches =
        valuationAuditRows.length > 0 &&
        withinAuditTolerance(totalQuantity, expectedQuantity) &&
        valuationAuditRows.every((row) => row.equationMatches && row.productId !== null) &&
        Array.from(valuationProductCounts.values()).every((count) => count === 1);
    const masterCostDriftCount = valuationAuditRows.filter(
        (row) => row.currentProductCost !== null && !row.matchesProductCost
    ).length;

    const storedVariance = asAuditNumber(compRow.rounding_variance);
    const variance = expectedUnallocatedFee;
    const varianceMatches = withinVarianceTolerance(storedVariance, expectedUnallocatedFee);
    const accountingRequired = Math.abs(variance) > VARIANCE_TOLERANCE;

    const sortedEntries = [...journalEntries].sort(
        (a, b) => (asPositiveInt(b.id) || 0) - (asPositiveInt(a.id) || 0)
    );
    const selectedEntry = sortedEntries[0];
    const selectedEntryId = asPositiveInt(selectedEntry?.id);
    const journalLines = selectedEntryId
        ? await fetchAll<DirectusRow>(JOURNAL_LINES_COLLECTION, {
              filter: { entry_id: { _eq: selectedEntryId } },
              fields: JOURNAL_LINE_FIELDS,
              sortField: "id",
          })
        : [];

    const accountIds = journalLines
        .map((row) => asPositiveInt(row.account_id))
        .filter((v): v is number => v !== null);
    const coaRows =
        accountIds.length > 0
            ? await fetchAllByIds<DirectusRow>(CHART_OF_ACCOUNTS_COLLECTION, "coa_id", accountIds, {
                  fields: CHART_OF_ACCOUNTS_FIELDS,
                  sortField: "coa_id",
              })
            : [];
    const coaById = new Map<number, { glCode: string | null; accountTitle: string | null }>();
    for (const row of coaRows) {
        const coaId = asPositiveInt(row.coa_id);
        if (!coaId) continue;
        coaById.set(coaId, {
            glCode: asNullableString(row.gl_code),
            accountTitle: asNullableString(row.account_title),
        });
    }

    const accountingLines = journalLines.map((row) => {
        const accountId = asPositiveInt(row.account_id);
        const coa = accountId ? coaById.get(accountId) : undefined;
        return {
            id: asPositiveInt(row.id),
            accountId,
            glCode: coa?.glCode ?? null,
            accountTitle: coa?.accountTitle ?? null,
            lineCode: asNullableString(row.line_code) || "-",
            debit: asAuditNumber(row.debit),
            credit: asAuditNumber(row.credit),
            remarks: asNullableString(row.remarks) || "-",
        };
    });
    const debitTotal = roundAuditMoney(accountingLines.reduce((sum, l) => sum + l.debit, 0));
    const creditTotal = roundAuditMoney(accountingLines.reduce((sum, l) => sum + l.credit, 0));
    const expectedVarianceAmount = roundAuditMoney(Math.abs(variance));
    const inventoryLine = accountingLines.find((l) => l.accountId === inventoryAccountId);
    const varianceLine = accountingLines.find((l) => l.accountId === varianceAccountId);
    const directionMatches =
        !accountingRequired ||
        Boolean(
            inventoryLine &&
                varianceLine &&
                (variance > 0
                    ? withinVarianceTolerance(inventoryLine.debit, expectedVarianceAmount) &&
                      withinVarianceTolerance(varianceLine.credit, expectedVarianceAmount)
                    : withinVarianceTolerance(inventoryLine.credit, expectedVarianceAmount) &&
                      withinVarianceTolerance(varianceLine.debit, expectedVarianceAmount))
        );
    const accountingBalanced = !accountingRequired
        ? journalEntries.length === 0
        : journalEntries.length === 1 &&
          String(selectedEntry?.status || "").toUpperCase() === "POSTED" &&
          accountingLines.length === 2 &&
          withinVarianceTolerance(asAuditNumber(selectedEntry?.total_debit), expectedVarianceAmount) &&
          withinVarianceTolerance(asAuditNumber(selectedEntry?.total_credit), expectedVarianceAmount) &&
          withinVarianceTolerance(debitTotal, creditTotal) &&
          withinVarianceTolerance(debitTotal, expectedVarianceAmount) &&
          accountingLines.every(
              (l) => l.accountId === inventoryAccountId || l.accountId === varianceAccountId
          ) &&
          accountingLines.some((l) => l.accountId === inventoryAccountId) &&
          accountingLines.some((l) => l.accountId === varianceAccountId) &&
          directionMatches;

    const accountingStatus =
        !accountingRequired && journalEntries.length === 0
            ? "NOT_APPLICABLE"
            : accountingBalanced
              ? "POSTED"
              : "NOT_VERIFIED";

    const compStatus = asNullableString(compRow.status) || "-";
    const reasons: string[] = [];
    if (compStatus !== "FINALIZED") {
        reasons.push(`Computation status is ${compStatus}, not FINALIZED.`);
    }
    if (!allocationMatches) {
        reasons.push("Item allocations do not reconcile to the computation total landed charges.");
    }
    if (!currencyMatches) {
        reasons.push(
            currencyContractError ||
                "Recorded PHP base costs do not reconcile to the purchase order currency and exchange rate."
        );
    }
    if (!valuationMatches) {
        reasons.push("Inventory valuation rows do not reconcile to the received allocation quantities.");
    }
    if (!varianceMatches) {
        reasons.push(
            `Stored rounding variance ${storedVariance.toFixed(MONEY_SCALE)} does not match derived residual ${expectedUnallocatedFee.toFixed(MONEY_SCALE)}.`
        );
    }
    if (accountingStatus === "NOT_VERIFIED") {
        reasons.push(
            accountingRequired
                ? "The required rounding-variance journal is missing, unbalanced, or does not match configured accounts."
                : "A rounding-variance journal exists even though the computation has no material rounding variance."
        );
    }

    const auditStatus =
        compStatus === "FINALIZED" &&
        allocationMatches &&
        currencyMatches &&
        valuationMatches &&
        varianceMatches &&
        accountingStatus !== "NOT_VERIFIED"
            ? "VERIFIED"
            : "NOT_VERIFIED";

    return {
        purchaseOrderId,
        computationId,
        auditStatus,
        computation: {
            id: computationId,
            purchaseOrderId,
            allocationRule: asNullableString(compRow.allocation_rule) || "-",
            status: compStatus,
            exchangeRate: hasAuditNumericValue(compRow.exchange_rate)
                ? asAuditNumber(compRow.exchange_rate)
                : null,
            totalLandedFee: expectedFee,
            roundingVariance: variance,
            fgValueShare: asAuditNumber(compRow.fg_value_share),
            fgFeePool: asAuditNumber(compRow.fg_fee_pool),
            finalizationKey: asNullableString(compRow.finalization_key),
            finalizedAt: asNullableString(compRow.finalized_at),
        },
        allocation: {
            totalAllocatedFee,
            expectedFee,
            matchesTotal: allocationMatches,
            currency: currencyContract
                ? {
                      currencyCode: currencyContract.currencyCode,
                      exchangeRate: currencyContract.exchangeRate,
                      isForeign: currencyContract.isForeign,
                      matches: currencyMatches,
                  }
                : {
                      currencyCode: asNullableString(purchaseOrder.currency_code)?.toUpperCase() || "-",
                      exchangeRate: hasAuditNumericValue(purchaseOrder.exchange_rate)
                          ? asAuditNumber(purchaseOrder.exchange_rate)
                          : null,
                      isForeign: Number(purchaseOrder.is_import) === 1,
                      matches: false,
                  },
            lines: currencyAuditLines,
        },
        valuation: {
            rowCount: valuationAuditRows.length,
            totalQuantity,
            expectedQuantity,
            totalDelta,
            matches: valuationMatches,
            masterCostDriftCount,
            rows: valuationAuditRows,
        },
        accountingVariance: {
            required: accountingRequired,
            variance,
            expectedAmount: expectedVarianceAmount,
            debitTotal,
            creditTotal,
            balanced: accountingBalanced,
            status: accountingStatus,
            entry: selectedEntryId
                ? {
                      id: selectedEntryId,
                      entryNo: asNullableString(selectedEntry?.entry_no),
                      status: asNullableString(selectedEntry?.status),
                      totalDebit: asAuditNumber(selectedEntry?.total_debit),
                      totalCredit: asAuditNumber(selectedEntry?.total_credit),
                      postingDate: asNullableString(selectedEntry?.posting_date),
                  }
                : null,
            lines: accountingLines,
        },
        reasons,
    };
}

export async function getRegisterDetail(computationId: number): Promise<RegisterDetailPayload> {
    if (!Number.isSafeInteger(computationId) || computationId <= 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_COMPUTATION_ID",
            "Valid landed cost ID is required."
        );
    }

    const [dataset, rawExpenses, rawAttachments, rawCompRes] = await Promise.all([
        loadFinalizedDataset({ computationId }),
        fetchAll<DirectusRow>(EXPENSES_COLLECTION, {
            filter: { computation_id: { _eq: computationId } },
            fields: "id,overhead_id,chart_of_account_id,expense_type,amount_php",
            sortField: "id",
        }),
        fetchAll<DirectusRow>(PO_ATTACHMENTS_COLLECTION, {
            filter: { computation_id: { _eq: computationId } },
            fields: "id,directus_file_id,document_type,file_name,mime_type,file_size,uploaded_at",
            sortField: "id",
        }),
        directusRequest<DirectusRow>(
            `/items/${COMPUTATIONS_COLLECTION}/${computationId}?fields=${COMPUTATION_DETAIL_FIELDS}`
        ),
    ]);

    const header = dataset.registerRows[0];
    if (!header) {
        throw new RawMaterialsLandedCostError(
            404,
            "REGISTER_NOT_FOUND",
            "Finalized landed-cost record was not found."
        );
    }

    const allocationIds = dataset.rmPkgSamples.map((s) => s.allocationId);
    const sampleByAllocId = new Map(dataset.rmPkgSamples.map((s) => [s.allocationId, s]));
    const compRow = rawCompRes.data || {};

    let audit: RegisterAuditPayload | null = null;
    let auditError: string | null = null;

    const [auditOutcome, rawExclusions, rawPoApprovalHistory] = await Promise.all([
        header.purchaseOrderId > 0
            ? buildRegisterAudit(compRow, header.purchaseOrderId)
                  .then((data) => ({ data, error: null as string | null }))
                  .catch((err) => ({
                      data: null as RegisterAuditPayload | null,
                      error:
                          err instanceof Error && err.message
                              ? err.message
                              : "Unable to load landed-cost verification audit.",
                  }))
            : Promise.resolve({
                  data: null as RegisterAuditPayload | null,
                  error: "Missing purchase order reference for audit check.",
              }),
        allocationIds.length > 0
            ? fetchAllByIds<DirectusRow>(EXCLUSIONS_COLLECTION, "allocation_id", allocationIds, {
                  fields: "id,allocation_id,status,reason,excluded_by,excluded_at,restored_by,restored_at,restore_reason",
                  sortField: "id",
              })
            : Promise.resolve([] as DirectusRow[]),
        header.purchaseOrderId > 0
            ? fetchAll<DirectusRow>(PO_APPROVAL_HISTORY_COLLECTION, {
                  filter: { purchase_order_id: { _eq: header.purchaseOrderId } },
                  fields: PO_APPROVAL_HISTORY_FIELDS,
                  sortField: "history_id",
              })
            : Promise.resolve([] as DirectusRow[]),
    ]);

    audit = auditOutcome.data;
    auditError = auditOutcome.error;

    const compCreatedBy = asPositiveInt(compRow.created_by);
    const compFinalizedBy = asPositiveInt(compRow.finalized_by);

    const userIds: number[] = [];
    if (compCreatedBy) userIds.push(compCreatedBy);
    if (compFinalizedBy) userIds.push(compFinalizedBy);
    for (const ex of rawExclusions) {
        const eb = asPositiveInt(ex.excluded_by);
        if (eb) userIds.push(eb);
        const rb = asPositiveInt(ex.restored_by);
        if (rb) userIds.push(rb);
    }
    for (const hist of rawPoApprovalHistory) {
        const actorId = asPositiveInt(hist.actor_id);
        if (actorId) userIds.push(actorId);
    }
    const userMap = await loadUserNameMap(userIds);

    const computationMeta: RegisterComputationMetadata = {
        createdByName: compCreatedBy ? userMap.get(compCreatedBy) || "-" : null,
        createdAtUtc: asNullableString(compRow.created_at),
        finalizedByName: compFinalizedBy ? userMap.get(compFinalizedBy) || "-" : null,
        finalizedAtUtc: asNullableString(compRow.finalized_at),
        finalizationKey: asNullableString(compRow.finalization_key),
        sourceFlow: asNullableString(compRow.source_flow),
        roundingVariance: asMoneyString(compRow.rounding_variance),
    };

    const exclusionHistory: RegisterExclusionHistoryRow[] = rawExclusions
        .map((r): RegisterExclusionHistoryRow => {
            const allocId = asPositiveInt(r.allocation_id) || 0;
            const sample = sampleByAllocId.get(allocId);
            const excludedBy = asPositiveInt(r.excluded_by) || 0;
            const restoredBy = asPositiveInt(r.restored_by);
            return {
                id: asPositiveInt(r.id) || 0,
                allocationId: allocId,
                productCode: sample?.productCode || "-",
                productName: sample?.productName || "-",
                status: asNullableString(r.status) === "RESTORED" ? "RESTORED" : "ACTIVE",
                reason: asNullableString(r.reason) || "-",
                excludedBy,
                excludedByName: excludedBy ? userMap.get(excludedBy) || "-" : "-",
                excludedAtUtc: asNullableString(r.excluded_at) || "",
                restoredBy,
                restoredByName: restoredBy ? userMap.get(restoredBy) || "-" : null,
                restoredAtUtc: asNullableString(r.restored_at),
                restoreReason: asNullableString(r.restore_reason),
            };
        })
        .sort((a, b) => b.id - a.id);

    const poApprovalHistory: RegisterPoApprovalHistoryRow[] = rawPoApprovalHistory
        .map((row): RegisterPoApprovalHistoryRow => {
            const actorId = asPositiveInt(row.actor_id) || 0;
            return {
                historyId: asPositiveInt(row.history_id) || 0,
                action: asNullableString(row.action) || "-",
                approvalStage: asNullableString(row.approval_stage) || "-",
                actorId,
                actorName: actorId ? userMap.get(actorId) || "-" : "-",
                remarks: asNullableString(row.remarks),
                createdAtUtc: asNullableString(row.created_at) || "",
            };
        })
        .sort((a, b) => b.historyId - a.historyId);

    const expenses: RegisterExpenseLine[] = rawExpenses.map((e) => {
        const amt = asMoneyString(e.amount_php);
        return {
            id: asPositiveInt(e.id) || 0,
            overheadId: asPositiveInt(e.overhead_id),
            chartOfAccountId: asPositiveInt(e.chart_of_account_id),
            expenseType: asNullableString(e.expense_type) || "-",
            amountPhp: amt,
            pctOfPoPurchaseValue:
                amt && header.poTotalShipmentValue
                    ? percentRatio(amt, header.poTotalShipmentValue)
                    : null,
        };
    });

    const attachments: RegisterAttachmentLine[] = rawAttachments.map((a) => ({
        id: asPositiveInt(a.id) || 0,
        directusFileId: asNullableString(a.directus_file_id) || "",
        documentType: asNullableString(a.document_type) || "-",
        fileName: asNullableString(a.file_name) || "-",
        mimeType: asNullableString(a.mime_type),
        fileSize: a.file_size === null || a.file_size === undefined ? null : Number(a.file_size),
        uploadedAt: asNullableString(a.uploaded_at),
    }));

    return {
        header,
        lines: dataset.rmPkgSamples,
        expenses,
        attachments,
        computationMeta,
        exclusionHistory,
        poApprovalHistory,
        audit,
        auditError,
    };
}

export async function listItemMedians(input: {
    windowMonths?: number | null;
    windowFromUtc?: string | null;
    windowToUtc?: string | null;
    productTypeId?: number | null;
    q?: string | null;
    driftThresholdPct?: number;
    onlyWithPrices?: boolean;
    page?: number;
    pageSize?: number;
}): Promise<ItemMediansPayload> {
    const { windowMonths, windowFromUtc, windowToUtc } = resolveWindowBounds(
        input.windowMonths,
        input.windowToUtc,
        input.windowFromUtc
    );
    const isCustomRange = windowMonths === null && windowFromUtc !== null;
    const driftThresholdPct =
        Number.isFinite(input.driftThresholdPct) && (input.driftThresholdPct as number) >= 0
            ? (input.driftThresholdPct as number)
            : 10;
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.max(1, Math.min(input.pageSize ?? 25, 100));

    const productTypeMap = await loadProductTypeNameMap();
    const [windowDataset, allTimeDataset, masterProducts, currentRefMap, pendingCount] =
        await Promise.all([
            loadFinalizedDataset(
                isCustomRange
                    ? {
                          dateFromUtc: windowFromUtc,
                          dateToUtc: windowToUtc,
                          skipRegisterAggregation: true,
                      }
                    : {
                          windowFromUtc,
                          windowToUtc,
                          skipRegisterAggregation: true,
                      }
            ),
            loadFinalizedDataset({}),
            loadAllEligibleMasterProducts(productTypeMap),
            loadCurrentReferenceMap(productTypeMap),
            countRows(SNAPSHOTS_COLLECTION, {
                status: { _in: ["Draft", "For Review", "For Approval", "Approved"] },
            }),
        ]);

    const eligibleByProduct = new Map<number, RegisterSampleLine[]>();
    const excludedRows: RegisterSampleLine[] = [];
    const excludedByReason: Record<ExclusionReasonCode, number> = {
        ZERO_QTY: 0,
        NON_POSITIVE_COST: 0,
        MISSING_AMOUNT: 0,
        MANUAL: 0,
    };

    for (const mapped of windowDataset.rmPkgSamples) {
        if (mapped.exclusionReason !== null) {
            excludedByReason[mapped.exclusionReason] += 1;
            excludedRows.push(mapped);
            continue;
        }
        const bucket = eligibleByProduct.get(mapped.productId) || [];
        bucket.push(mapped);
        eligibleByProduct.set(mapped.productId, bucket);
    }

    const productIdSet = new Set<number>([
        ...masterProducts.keys(),
        ...eligibleByProduct.keys(),
    ]);

    const allItemRows: ItemMedianRow[] = [];
    let itemsWithRef = 0;
    let driftingCount = 0;

    for (const productId of productIdSet) {
        const master = masterProducts.get(productId);
        const samples = eligibleByProduct.get(productId) || [];
        const firstSample = samples[0];
        const productTypeId =
            master?.effectiveProductTypeId ??
            firstSample?.productTypeId ??
            RAW_MATERIAL_PRODUCT_TYPE_ID;
        const productTypeName =
            master?.productTypeName ??
            firstSample?.productTypeName ??
            resolveProductTypeName(productTypeId, productTypeMap);

        const ref = currentRefMap.get(productId);
        if (ref) itemsWithRef += 1;

        const landedCosts = samples
            .map((s) => s.landedUnitCost)
            .filter((v): v is string => v !== null);
        const purchaseCosts = samples
            .map((s) => s.purchaseUnitCost)
            .filter((v): v is string => v !== null);
        const qtyValues = samples
            .map((s) => s.eligibleQuantity)
            .filter((v): v is string => v !== null);

        const minMax = minMaxDecimal(landedCosts);
        const medianLanded = medianOf(landedCosts);
        const medianPurchase = medianOf(purchaseCosts);
        const totalQuantity = qtyValues.length > 0 ? sumDecimalStrings(qtyValues, QTY_SCALE) : null;
        const weightedAvg = weightedAverage(
            samples
                .filter((s) => s.landedUnitCost !== null && s.eligibleQuantity !== null)
                .map((s) => ({
                    qty: s.eligibleQuantity as string,
                    cost: s.landedUnitCost as string,
                }))
        );

        const latestSample = pickLatestSample(
            samples
                .filter((s) => s.finalizedAtUtc !== null && s.landedUnitCost !== null)
                .map((s) => ({
                    finalizedAtUtc: s.finalizedAtUtc as string,
                    allocationId: s.allocationId,
                    landedUnitCost: s.landedUnitCost as string,
                }))
        );

        const spread = minMax ? percentChange(minMax.max, minMax.min) : null;
        const changeVsRef =
            medianLanded && ref
                ? percentChange(medianLanded, ref.referenceLandedUnitCost)
                : null;

        const latestVsRef =
            latestSample && ref
                ? percentChange(latestSample.landedUnitCost, ref.referenceLandedUnitCost)
                : null;
        const latestVsRefDec = parseDecimalStrict(latestVsRef);
        const absDrift =
            latestVsRefDec && latestVsRefDec.compare(0) < 0
                ? latestVsRefDec.negate()
                : latestVsRefDec;
        const isDrifting =
            absDrift !== null && absDrift.compare(DecimalValue.from(driftThresholdPct)) > 0;
        if (isDrifting) driftingCount += 1;

        const sortedSamples = [...samples].sort((a, b) => {
            const tA = parseUtc(a.finalizedAtUtc)?.getTime() ?? 0;
            const tB = parseUtc(b.finalizedAtUtc)?.getTime() ?? 0;
            if (tB !== tA) return tB - tA;
            return b.allocationId - a.allocationId;
        });

        allItemRows.push({
            productId,
            productCode: master?.productCode ?? firstSample?.productCode ?? "-",
            productName: master?.productName ?? firstSample?.productName ?? "-",
            productTypeId,
            productTypeName,
            uom: master?.uom ?? firstSample?.uom ?? "-",
            sampleCount: samples.length,
            fewPricesWarning: samples.length > 0 && samples.length < 3,
            totalQuantity,
            minLandedUnitCost: minMax?.min ?? null,
            maxLandedUnitCost: minMax?.max ?? null,
            spreadPct: spread,
            medianLandedUnitCost: medianLanded,
            medianPurchaseUnitCost: medianPurchase,
            weightedAvgLandedUnitCost: weightedAvg,
            latestLandedUnitCost: latestSample?.landedUnitCost ?? null,
            latestFinalizedAtUtc: latestSample?.finalizedAtUtc ?? null,
            referenceLandedUnitCost: ref?.referenceLandedUnitCost ?? null,
            referenceSheetId: ref?.snapshotId ?? null,
            referencePostingRef: ref?.postingRef ?? null,
            referencePostedAtUtc: ref?.postedAtUtc ?? null,
            changeVsReferencePct: changeVsRef,
            latestVsReferencePct: latestVsRef,
            isDrifting,
            itemMasterCost: master?.costPerUnit ?? null,
            eligibleSamples: sortedSamples,
        });
    }

    const kpis: KpiSummary = {
        finalizedSheetCount: allTimeDataset.registerRows.length,
        rmPkgLandedTotalPhp: sumDecimalStrings(
            allTimeDataset.registerRows.map((r) => r.rmPkgLandedTotal),
            MONEY_SCALE
        ),
        itemsWithReferenceCount: itemsWithRef,
        driftingItemCount: itemsWithRef > 0 ? driftingCount : null,
        pendingSheetCount: pendingCount,
    };

    let filtered = allItemRows;
    if (
        input.productTypeId &&
        ELIGIBLE_PRODUCT_TYPE_IDS.includes(input.productTypeId as 389 | 390)
    ) {
        filtered = filtered.filter((row) => row.productTypeId === input.productTypeId);
    }
    if (input.onlyWithPrices) {
        filtered = filtered.filter((row) => row.sampleCount > 0);
    }
    const queryText = (input.q || "").trim().toLowerCase();
    if (queryText) {
        filtered = filtered.filter(
            (row) =>
                row.productName.toLowerCase().includes(queryText) ||
                row.productCode.toLowerCase().includes(queryText) ||
                row.productTypeName.toLowerCase().includes(queryText)
        );
    }

    filtered.sort((a, b) => {
        if (a.sampleCount > 0 && b.sampleCount === 0) return -1;
        if (a.sampleCount === 0 && b.sampleCount > 0) return 1;
        return a.productName.localeCompare(b.productName);
    });

    const totalItems = filtered.length;
    const start = (page - 1) * pageSize;

    const excluded: ExcludedSummary = {
        total: excludedRows.length,
        byReason: excludedByReason,
        rows: excludedRows.sort((a, b) => {
            const tA = parseUtc(a.finalizedAtUtc)?.getTime() ?? 0;
            const tB = parseUtc(b.finalizedAtUtc)?.getTime() ?? 0;
            if (tB !== tA) return tB - tA;
            return b.allocationId - a.allocationId;
        }),
    };

    return {
        windowMonths,
        windowFromUtc,
        windowToUtc,
        driftThresholdPct,
        items: filtered.slice(start, start + pageSize),
        totalItems,
        page,
        pageSize,
        excluded,
        kpis,
    };
}

/**
 * All-time eligible landed unit cost timeline for one product (independent of the pinned window).
 */
export async function getItemTrend(productId: number): Promise<ItemTrendPoint[]> {
    if (!Number.isSafeInteger(productId) || productId <= 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_PRODUCT_ID",
            "Valid product ID is required."
        );
    }

    const { rmPkgSamples } = await loadFinalizedDataset({
        productIds: [productId],
        skipRegisterAggregation: true,
    });

    return rmPkgSamples
        .filter(
            (s) =>
                s.productId === productId &&
                s.exclusionReason === null &&
                s.eligibleQuantity !== null &&
                s.landedUnitCost !== null &&
                s.purchaseUnitCost !== null &&
                s.finalizedAtUtc !== null
        )
        .map((s): ItemTrendPoint => ({
            allocationId: s.allocationId,
            computationId: s.computationId,
            landedCostNo: s.landedCostNo,
            purchaseOrderNo: s.purchaseOrderNo,
            supplierName: s.supplierName,
            eligibleQuantity: s.eligibleQuantity as string,
            purchaseUnitCost: s.purchaseUnitCost as string,
            landedUnitCost: s.landedUnitCost as string,
            finalizedAtUtc: s.finalizedAtUtc as string,
        }))
        .sort((a, b) => {
            const tA = parseUtc(a.finalizedAtUtc)?.getTime() ?? 0;
            const tB = parseUtc(b.finalizedAtUtc)?.getTime() ?? 0;
            if (tA !== tB) return tA - tB;
            return a.allocationId - b.allocationId;
        });
}

/**
 * PO-level Cost Component Analysis.
 * Deduplicates `poTotalShipmentValue` by `computationId` before summing so
 * multi-expense POs never inflate the purchase-value denominator.
 */
export async function getComponentAnalysis(input: {
    windowMonths?: number | null;
    windowFromUtc?: string | null;
    windowToUtc?: string | null;
    supplierId?: number | null;
    branchId?: number | null;
    poCurrencyCode?: string | null;
}): Promise<ComponentAnalysisPayload> {
    const { windowMonths, windowFromUtc, windowToUtc } = resolveWindowBounds(
        input.windowMonths,
        input.windowToUtc,
        input.windowFromUtc
    );
    const isCustomRange = windowMonths === null && windowFromUtc !== null;

    const { registerRows } = await loadFinalizedDataset(
        isCustomRange
            ? {
                  dateFromUtc: windowFromUtc,
                  dateToUtc: windowToUtc,
              }
            : {
                  windowFromUtc,
                  windowToUtc,
              }
    );

    let matchingRegs = registerRows;
    if (input.supplierId) matchingRegs = matchingRegs.filter((r) => r.supplierId === input.supplierId);
    if (input.branchId) matchingRegs = matchingRegs.filter((r) => r.branchId === input.branchId);
    if (input.poCurrencyCode) {
        const cur = input.poCurrencyCode.toUpperCase();
        matchingRegs = matchingRegs.filter((r) => r.poCurrencyCode.toUpperCase() === cur);
    }

    const compIds = matchingRegs.map((r) => r.computationId);
    const poPurchaseByComp = new Map<number, DecimalValue>();
    for (const r of matchingRegs) {
        const dec = parseDecimalStrict(r.poTotalShipmentValue);
        if (dec) poPurchaseByComp.set(r.computationId, dec);
    }

    const rawExpenses =
        compIds.length > 0
            ? await fetchAllByIds<DirectusRow>(EXPENSES_COLLECTION, "computation_id", compIds, {
                  fields: "id,computation_id,expense_type,amount_php",
                  sortField: "id",
              })
            : [];

    const groupMap = new Map<string, { total: DecimalValue; compIds: Set<number> }>();
    const expenseCompIds = new Set<number>();
    let totalAdditional = DecimalValue.from(0);

    for (const row of rawExpenses) {
        const compId = asPositiveInt(row.computation_id);
        const amount = parseDecimalStrict(row.amount_php);
        if (!compId || !amount) continue;

        expenseCompIds.add(compId);
        const expenseType = asNullableString(row.expense_type) || "-";
        const existing = groupMap.get(expenseType) || {
            total: DecimalValue.from(0),
            compIds: new Set<number>(),
        };
        existing.total = existing.total.add(amount);
        existing.compIds.add(compId);
        groupMap.set(expenseType, existing);
        totalAdditional = totalAdditional.add(amount);
    }

    // Deduplicate PO purchase value across computations that had expenses
    let dedupedPoPurchase = DecimalValue.from(0);
    for (const compId of expenseCompIds) {
        const val = poPurchaseByComp.get(compId);
        if (val) dedupedPoPurchase = dedupedPoPurchase.add(val);
    }

    const dedupedStr = dedupedPoPurchase.toFixed(MONEY_SCALE);
    const totalAddStr = totalAdditional.toFixed(MONEY_SCALE);

    const rows: ComponentAnalysisRow[] = Array.from(groupMap.entries())
        .map(([expenseType, agg]) => {
            const totalStr = agg.total.toFixed(MONEY_SCALE);
            const poCount = agg.compIds.size;
            const avgStr =
                poCount > 0 ? agg.total.divideRounded(poCount, MONEY_SCALE).toFixed(MONEY_SCALE) : "0.0000";
            return {
                expenseType,
                totalAmountPhp: totalStr,
                poCount,
                avgPerPoPhp: avgStr,
                shareOfAdditionalCostPct: percentRatio(totalStr, totalAddStr),
                pctOfPoPurchaseValue: percentRatio(totalStr, dedupedStr),
            };
        })
        .sort((a, b) => DecimalValue.from(b.totalAmountPhp).compare(DecimalValue.from(a.totalAmountPhp)));

    return {
        windowMonths,
        windowFromUtc,
        windowToUtc,
        totalPoCount: expenseCompIds.size,
        dedupedPoPurchaseValuePhp: dedupedStr,
        totalAdditionalCostPhp: totalAddStr,
        overallPctOfPoPurchaseValue: percentRatio(totalAddStr, dedupedStr),
        rows,
    };
}

export async function listExclusions(): Promise<ExclusionRecordRow[]> {
    const rawRows = await fetchAll<DirectusRow>(EXCLUSIONS_COLLECTION, {
        fields: "id,allocation_id,status,reason,excluded_by,excluded_at,restored_by,restored_at,restore_reason",
        sortField: "id",
    });

    const userIds: number[] = [];
    for (const r of rawRows) {
        const eb = asPositiveInt(r.excluded_by);
        if (eb) userIds.push(eb);
        const rb = asPositiveInt(r.restored_by);
        if (rb) userIds.push(rb);
    }
    const userMap = await loadUserNameMap(userIds);

    return rawRows
        .map((r): ExclusionRecordRow => {
            const excludedBy = asPositiveInt(r.excluded_by) || 0;
            const restoredBy = asPositiveInt(r.restored_by);
            return {
                id: asPositiveInt(r.id) || 0,
                allocationId: asPositiveInt(r.allocation_id) || 0,
                status: asNullableString(r.status) === "RESTORED" ? "RESTORED" : "ACTIVE",
                reason: asNullableString(r.reason) || "-",
                excludedBy,
                excludedByName: excludedBy ? userMap.get(excludedBy) || "-" : "-",
                excludedAtUtc: asNullableString(r.excluded_at) || "",
                restoredBy,
                restoredByName: restoredBy ? userMap.get(restoredBy) || "-" : null,
                restoredAtUtc: asNullableString(r.restored_at),
                restoreReason: asNullableString(r.restore_reason),
            };
        })
        .sort((a, b) => b.id - a.id);
}

export async function excludeAllocation(
    allocationId: number,
    reason: string,
    actor: AuthorizedModuleActor
): Promise<ExclusionRecordRow> {
    if (!Number.isSafeInteger(allocationId) || allocationId <= 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_ALLOCATION_ID",
            "Valid allocation line ID is required."
        );
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
        throw new RawMaterialsLandedCostError(
            400,
            "EXCLUSION_REASON_REQUIRED",
            "Please provide a clear reason (at least 3 characters) for excluding this price line."
        );
    }

    // Verify allocation exists on a FINALIZED computation for an eligible RM/Packaging product
    const allocRes = await directusRequest<DirectusRow>(
        `/items/${ALLOCATIONS_COLLECTION}/${allocationId}?fields=id,computation_id,product_id`
    ).catch((err) => {
        if (err instanceof RawMaterialsLandedCostError && err.status === 404) {
            throw new RawMaterialsLandedCostError(
                404,
                "ALLOCATION_NOT_FOUND",
                "This finalized Raw Material / Packaging price line was not found."
            );
        }
        throw err;
    });

    const computationId = asPositiveInt(allocRes.data?.computation_id);
    const productId = asPositiveInt(allocRes.data?.product_id);
    if (!computationId || !productId) {
        throw new RawMaterialsLandedCostError(404, "ALLOCATION_NOT_FOUND", "Allocation record is invalid.");
    }

    const [compRes, productMap, existingExcl] = await Promise.all([
        directusRequest<DirectusRow>(`/items/${COMPUTATIONS_COLLECTION}/${computationId}?fields=id,status`),
        loadProductsByIds([productId]),
        fetchAll<DirectusRow>(EXCLUSIONS_COLLECTION, {
            filter: { _and: [{ allocation_id: { _eq: allocationId } }, { status: { _eq: "ACTIVE" } }] },
            fields: "id",
            sortField: "id",
        }),
    ]);

    if (asNullableString(compRes.data?.status) !== "FINALIZED") {
        throw new RawMaterialsLandedCostError(
            409,
            "COMPUTATION_NOT_FINALIZED",
            "Only finalized landed-cost lines can be excluded."
        );
    }
    const typeId = productMap.get(productId)?.effectiveProductTypeId ?? null;
    if (typeId !== RAW_MATERIAL_PRODUCT_TYPE_ID && typeId !== PACKAGING_PRODUCT_TYPE_ID) {
        throw new RawMaterialsLandedCostError(
            400,
            "PRODUCT_TYPE_NOT_ELIGIBLE",
            "Only Raw Material and Packaging Item lines can be excluded here."
        );
    }
    if (existingExcl.length > 0) {
        throw new RawMaterialsLandedCostError(409, "ALREADY_EXCLUDED", "This price line is already excluded.");
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to generate UTC timestamp.");
    }

    try {
        const created = await directusRequest<DirectusRow>(`/items/${EXCLUSIONS_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify({
                allocation_id: allocationId,
                status: "ACTIVE",
                reason: trimmedReason,
                excluded_by: actor.userId,
                excluded_at: nowUtc,
            }),
        });
        const row = created.data;
        return {
            id: asPositiveInt(row.id) || 0,
            allocationId,
            status: "ACTIVE",
            reason: trimmedReason,
            excludedBy: actor.userId,
            excludedByName: actor.displayName,
            excludedAtUtc: asNullableString(row.excluded_at) || nowUtc,
            restoredBy: null,
            restoredByName: null,
            restoredAtUtc: null,
            restoreReason: null,
        };
    } catch (err) {
        if (err instanceof RawMaterialsLandedCostError && err.code === "RECORD_NOT_UNIQUE") {
            throw new RawMaterialsLandedCostError(
                409,
                "ALREADY_EXCLUDED",
                "This price line is already actively excluded."
            );
        }
        throw err;
    }
}

export async function restoreExclusion(
    exclusionId: number,
    restoreReason: string,
    actor: AuthorizedModuleActor
): Promise<ExclusionRecordRow> {
    if (!Number.isSafeInteger(exclusionId) || exclusionId <= 0) {
        throw new RawMaterialsLandedCostError(400, "INVALID_EXCLUSION_ID", "Valid exclusion ID is required.");
    }
    const trimmedReason = restoreReason.trim();
    if (trimmedReason.length < 3) {
        throw new RawMaterialsLandedCostError(
            400,
            "RESTORE_REASON_REQUIRED",
            "Please provide a clear reason (at least 3 characters) for restoring this price line."
        );
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to generate UTC timestamp.");
    }

    const updated = await patchByQuery<DirectusRow>(
        EXCLUSIONS_COLLECTION,
        { _and: [{ id: { _eq: exclusionId } }, { status: { _eq: "ACTIVE" } }] },
        {
            status: "RESTORED",
            restored_by: actor.userId,
            restored_at: nowUtc,
            restore_reason: trimmedReason,
        }
    );

    if (updated.length !== 1) {
        throw new RawMaterialsLandedCostError(
            409,
            "EXCLUSION_STATE_CONFLICT",
            "This exclusion is no longer active or was already restored."
        );
    }

    const row = updated[0];
    const excludedBy = asPositiveInt(row.excluded_by) || 0;
    const userMap = await loadUserNameMap(excludedBy ? [excludedBy] : []);
    return {
        id: exclusionId,
        allocationId: asPositiveInt(row.allocation_id) || 0,
        status: "RESTORED",
        reason: asNullableString(row.reason) || "-",
        excludedBy,
        excludedByName: excludedBy ? userMap.get(excludedBy) || "-" : "-",
        excludedAtUtc: asNullableString(row.excluded_at) || "",
        restoredBy: actor.userId,
        restoredByName: actor.displayName,
        restoredAtUtc: asNullableString(row.restored_at) || nowUtc,
        restoreReason: trimmedReason,
    };
}

export async function buildSheetPreview(input: {
    windowMonths?: number | null;
    windowFromUtc?: string | null;
    windowToUtc?: string | null;
    productIds: number[];
}): Promise<SheetPreviewPayload> {
    const uniqueProductIds = Array.from(
        new Set(input.productIds.filter((id) => Number.isSafeInteger(id) && id > 0))
    ).sort((a, b) => a - b);

    if (uniqueProductIds.length === 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "PRODUCTS_REQUIRED",
            "Select at least one Raw Material or Packaging item before previewing."
        );
    }

    const { windowMonths, windowFromUtc, windowToUtc } = resolveWindowBounds(
        input.windowMonths,
        input.windowToUtc,
        input.windowFromUtc
    );
    const isCustomRange = windowMonths === null && windowFromUtc !== null;

    const productTypeMap = await loadProductTypeNameMap();
    const [dataset, productMap, currentRefMap] = await Promise.all([
        loadFinalizedDataset(
            isCustomRange
                ? {
                      dateFromUtc: windowFromUtc,
                      dateToUtc: windowToUtc,
                      productIds: uniqueProductIds,
                      skipRegisterAggregation: true,
                  }
                : {
                      windowFromUtc,
                      windowToUtc,
                      productIds: uniqueProductIds,
                      skipRegisterAggregation: true,
                  }
        ),
        loadProductsByIds(uniqueProductIds),
        loadCurrentReferenceMap(productTypeMap),
    ]);

    const samplesByProduct = new Map<number, RegisterSampleLine[]>();
    for (const s of dataset.rmPkgSamples) {
        if (s.exclusionReason !== null) continue;
        const list = samplesByProduct.get(s.productId) || [];
        list.push(s);
        samplesByProduct.set(s.productId, list);
    }

    const missingProducts: string[] = [];
    const items: PreviewItemPayload[] = [];
    let totalSampleRows = 0;

    for (const productId of uniqueProductIds) {
        const prod = productMap.get(productId);
        const rows = samplesByProduct.get(productId) || [];
        if (rows.length === 0) {
            missingProducts.push(
                prod ? `${prod.productCode} (${prod.productName})` : `Item #${productId}`
            );
            continue;
        }

        const parsedSamples: PreviewItemPayload["samples"] = [];
        for (const s of rows) {
            if (
                !s.eligibleQuantity ||
                !s.purchaseUnitCost ||
                !s.landedUnitCost ||
                !s.finalizedAtUtc ||
                DecimalValue.from(s.eligibleQuantity).compare(0) <= 0 ||
                DecimalValue.from(s.landedUnitCost).compare(0) <= 0 ||
                DecimalValue.from(s.purchaseUnitCost).compare(0) < 0
            ) {
                throw new RawMaterialsLandedCostError(
                    422,
                    "INVALID_SAMPLE_DATA",
                    `Item ${prod?.productName || `#${productId}`} has a null or non-positive cost/quantity on allocation #${s.allocationId}. Posting halted.`
                );
            }
            parsedSamples.push({
                allocationId: s.allocationId,
                computationId: s.computationId,
                purchaseOrderId: s.purchaseOrderId,
                purchaseOrderNo: s.purchaseOrderNo,
                eligibleQuantity: s.eligibleQuantity,
                purchaseUnitCost: s.purchaseUnitCost,
                landedUnitCost: s.landedUnitCost,
                finalizedAtUtc: s.finalizedAtUtc,
            });
        }

        const landedCosts = parsedSamples.map((s) => s.landedUnitCost);
        const purchaseCosts = parsedSamples.map((s) => s.purchaseUnitCost);
        const minMax = minMaxDecimal(landedCosts);
        const medianLanded = medianOf(landedCosts);
        const medianPurchase = medianOf(purchaseCosts);
        const weightedAvg = weightedAverage(
            parsedSamples.map((s) => ({ qty: s.eligibleQuantity, cost: s.landedUnitCost }))
        );
        const totalQty = sumDecimalStrings(
            parsedSamples.map((s) => s.eligibleQuantity),
            QTY_SCALE
        );
        const latest = pickLatestSample(parsedSamples);

        if (!minMax || !medianLanded || !medianPurchase || !weightedAvg || !latest) {
            throw new RawMaterialsLandedCostError(
                422,
                "MEDIAN_COMPUTATION_FAILED",
                `Unable to compute valid median values for ${prod?.productName || `Item #${productId}`}. Posting halted.`
            );
        }

        const productTypeId = rows[0].productTypeId;
        const prevRef = currentRefMap.get(productId);

        totalSampleRows += parsedSamples.length;
        items.push({
            productId,
            productCode: prod?.productCode || "-",
            productName: prod?.productName || "-",
            productTypeId,
            productTypeName: resolveProductTypeName(productTypeId, productTypeMap),
            uom: prod?.uom || "-",
            sampleCount: parsedSamples.length,
            totalQuantity: totalQty,
            minLandedUnitCost: minMax.min,
            maxLandedUnitCost: minMax.max,
            medianLandedUnitCost: medianLanded,
            medianPurchaseUnitCost: medianPurchase,
            weightedAvgLandedUnitCost: weightedAvg,
            latestLandedUnitCost: latest.landedUnitCost,
            previousSnapshotId: prevRef?.snapshotId ?? null,
            previousMedianLandedUnitCost: prevRef?.referenceLandedUnitCost ?? null,
            samples: parsedSamples,
        });
    }

    if (missingProducts.length > 0) {
        throw new RawMaterialsLandedCostError(
            422,
            "MISSING_ELIGIBLE_PRICES",
            `Cannot create a cost sheet because these items have no eligible finalized prices in the selected window: ${missingProducts.slice(0, 5).join(", ")}${missingProducts.length > 5 ? ` (+${missingProducts.length - 5} more)` : ""}.`,
            { missingProducts }
        );
    }

    const previewHash = computePreviewHash({
        items: items.map((item) => ({
            productId: item.productId,
            median: item.medianLandedUnitCost,
            samples: item.samples.map((s) => ({
                allocationId: s.allocationId,
                landedUnitCost: s.landedUnitCost,
                eligibleQuantity: s.eligibleQuantity,
            })),
        })),
        windowMonths,
        windowFromUtc,
        windowToUtc,
    });

    return {
        windowMonths,
        windowFromUtc,
        windowToUtc,
        previewHash,
        items,
        totalSampleRows,
    };
}

async function appendHistorySafe(input: {
    snapshotId: number;
    revisionNo: number;
    eventType: string;
    fromStatus: string | null;
    toStatus: string;
    note?: string | null;
    actorId: number;
}): Promise<string | null> {
    const nowUtc = nowUtcSql();
    if (!nowUtc) return "Failed to generate UTC timestamp for audit history.";
    try {
        await directusRequest(`/items/${HISTORY_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify({
                snapshot_id: input.snapshotId,
                revision_no: input.revisionNo,
                event_type: input.eventType,
                from_status: input.fromStatus,
                to_status: input.toStatus,
                note: input.note ? input.note.trim().slice(0, 500) : null,
                actor_id: input.actorId,
                created_at: nowUtc,
            }),
        });
        return null;
    } catch (err) {
        return err instanceof Error
            ? `Action succeeded, but writing audit history failed: ${err.message}`
            : "Action succeeded, but writing audit history failed.";
    }
}

async function writeRevisionRowsAndVerify(
    snapshotId: number,
    revisionNo: number,
    items: PreviewItemPayload[]
): Promise<void> {
    const itemPayloads = items.map((item) => ({
        snapshot_id: snapshotId,
        revision_no: revisionNo,
        product_id: item.productId,
        product_type_id: item.productTypeId,
        sample_count: item.sampleCount,
        total_quantity: item.totalQuantity,
        min_landed_unit_cost: item.minLandedUnitCost,
        max_landed_unit_cost: item.maxLandedUnitCost,
        median_landed_unit_cost: item.medianLandedUnitCost,
        median_purchase_unit_cost: item.medianPurchaseUnitCost,
        weighted_avg_landed_unit_cost: item.weightedAvgLandedUnitCost,
        latest_landed_unit_cost: item.latestLandedUnitCost,
        previous_snapshot_id: item.previousSnapshotId,
        previous_median_landed_unit_cost: item.previousMedianLandedUnitCost,
    }));

    for (const chunk of chunkArray(itemPayloads, WRITE_CHUNK_SIZE)) {
        await directusRequest(`/items/${ITEMS_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify(chunk),
        });
    }

    const samplePayloads = items.flatMap((item) =>
        item.samples.map((s) => ({
            snapshot_id: snapshotId,
            revision_no: revisionNo,
            product_id: item.productId,
            allocation_id: s.allocationId,
            computation_id: s.computationId,
            purchase_order_id: s.purchaseOrderId,
            eligible_quantity: s.eligibleQuantity,
            purchase_unit_cost: s.purchaseUnitCost,
            landed_unit_cost: s.landedUnitCost,
            finalized_at_utc: s.finalizedAtUtc,
        }))
    );

    for (const chunk of chunkArray(samplePayloads, WRITE_CHUNK_SIZE)) {
        await directusRequest(`/items/${SAMPLES_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify(chunk),
        });
    }

    const [writtenItems, writtenSamples] = await Promise.all([
        countRows(ITEMS_COLLECTION, {
            _and: [{ snapshot_id: { _eq: snapshotId } }, { revision_no: { _eq: revisionNo } }],
        }),
        countRows(SAMPLES_COLLECTION, {
            _and: [{ snapshot_id: { _eq: snapshotId } }, { revision_no: { _eq: revisionNo } }],
        }),
    ]);

    if (writtenItems !== itemPayloads.length || writtenSamples !== samplePayloads.length) {
        throw new RawMaterialsLandedCostError(
            503,
            "WRITE_VERIFICATION_FAILED",
            `Saved row count mismatch (items ${writtenItems}/${itemPayloads.length}, samples ${writtenSamples}/${samplePayloads.length}). Commit halted.`
        );
    }
}

async function lookupByIdempotencyKey(idempotencyKey: string): Promise<DirectusRow | null> {
    const params = new URLSearchParams({
        filter: JSON.stringify({ idempotency_key: { _eq: idempotencyKey } }),
        fields: "id,status,is_save_complete,payload_hash,created_at",
        limit: "1",
    });
    const res = await directusRequest<DirectusRow[]>(
        `/items/${SNAPSHOTS_COLLECTION}?${params.toString()}`
    );
    return Array.isArray(res.data) && res.data.length > 0 ? res.data[0] : null;
}

async function handleExistingIdempotentRow(
    existing: DirectusRow,
    payloadHash: string
): Promise<SheetDetailPayload> {
    const existingId = asPositiveInt(existing.id) || 0;
    const existingHash = asNullableString(existing.payload_hash) || "";
    const existingStatus = (asNullableString(existing.status) as SheetStatus) || "Draft";
    const isComplete = asBool(existing.is_save_complete);

    if (existingHash !== payloadHash) {
        throw new RawMaterialsLandedCostError(
            409,
            "KEY_REUSED",
            "This submission key was already used with a different selection or window. Please refresh and try again."
        );
    }

    if (existingStatus === "Cancelled" || existingStatus === "Rejected" || existingStatus === "Reversed") {
        throw new RawMaterialsLandedCostError(
            409,
            "CLOSED_USE_NEW_KEY",
            `The earlier cost sheet is ${existingStatus}. Start a fresh draft to save again.`
        );
    }

    if (isComplete) {
        return getSheetDetail(existingId);
    }

    const createdMs = parseUtc(existing.created_at)?.getTime() ?? Date.now();
    const ageMs = Date.now() - createdMs;
    if (ageMs < INCOMPLETE_SAVE_GRACE_MS) {
        throw new RawMaterialsLandedCostError(
            409,
            "IN_PROGRESS",
            "This cost sheet is currently being saved. Please wait a moment and try again."
        );
    }

    throw new RawMaterialsLandedCostError(
        409,
        "INCOMPLETE_DRAFT_CANCEL_AND_RETRY",
        `Sheet ${formatSheetNo(existingId, asNullableString(existing.created_at))} did not finish saving. Cancel it from Reference Cost Sheets, then create a new draft.`,
        { snapshotId: existingId }
    );
}

export async function createDraftSheet(
    input: {
        windowMonths?: number | null;
        windowFromUtc?: string | null;
        windowToUtc: string;
        productIds: number[];
        previewHash: string;
        remarks?: string | null;
        idempotencyKey: string;
        revisedFromSnapshotId?: number | null;
        reversesSnapshotId?: number | null;
    },
    actor: AuthorizedModuleActor
): Promise<{ detail: SheetDetailPayload; historyWarning: string | null }> {
    const idempotencyKey = input.idempotencyKey.trim();
    if (idempotencyKey.length < 8 || idempotencyKey.length > 36) {
        throw new RawMaterialsLandedCostError(400, "INVALID_IDEMPOTENCY_KEY", "A valid request key is required.");
    }
    if (!input.previewHash || !input.previewHash.trim()) {
        throw new RawMaterialsLandedCostError(400, "PREVIEW_HASH_REQUIRED", "Preview verification hash is required.");
    }

    const { windowMonths, windowFromUtc, windowToUtc } = resolveWindowBounds(
        input.windowMonths,
        input.windowToUtc,
        input.windowFromUtc
    );
    const remarks = input.remarks ? input.remarks.trim().slice(0, 500) : null;
    const payloadHash = computePayloadHash({
        productIds: input.productIds,
        windowMonths,
        windowToUtc,
        previewHash: input.previewHash.trim(),
        remarks,
    });

    const existing = await lookupByIdempotencyKey(idempotencyKey);
    if (existing) {
        const detail = await handleExistingIdempotentRow(existing, payloadHash);
        return { detail, historyWarning: null };
    }

    const freshPreview = await buildSheetPreview({
        windowMonths,
        windowFromUtc,
        windowToUtc,
        productIds: input.productIds,
    });

    if (freshPreview.previewHash !== input.previewHash.trim()) {
        throw new RawMaterialsLandedCostError(
            409,
            "PREVIEW_CHANGED",
            "Underlying finalized prices or exclusions changed since your preview. Please review the refreshed values before saving.",
            { preview: freshPreview }
        );
    }

    // Duplicate cost sheet guard: prevent saving a duplicate active/open sheet with identical payload or identical draft items & medians
    const openNonTerminalStatuses: SheetStatus[] = [
        "Draft",
        "For Review",
        "For Approval",
        "Approved",
        "Posted",
        "Finalized",
    ];
    const [sameHashRows, openDrafts] = await Promise.all([
        fetchAll<DirectusRow>(SNAPSHOTS_COLLECTION, {
            filter: {
                _and: [
                    { payload_hash: { _eq: payloadHash } },
                    { status: { _in: openNonTerminalStatuses } },
                    { is_save_complete: { _eq: 1 } },
                ],
            },
            fields: "id,status,created_at",
            sortField: "id",
        }),
        !input.revisedFromSnapshotId && !input.reversesSnapshotId
            ? fetchAll<DirectusRow>(SNAPSHOTS_COLLECTION, {
                  filter: {
                      _and: [
                          { status: { _eq: "Draft" } },
                          { is_save_complete: { _eq: 1 } },
                          { item_count: { _eq: freshPreview.items.length } },
                          freshPreview.windowMonths === null
                              ? { window_months: { _null: true } }
                              : { window_months: { _eq: freshPreview.windowMonths } },
                      ],
                  },
                  fields: "id,current_revision,created_at",
                  sortField: "id",
              })
            : Promise.resolve([]),
    ]);

    if (sameHashRows.length > 0) {
        const dup = sameHashRows[0];
        const dupId = asPositiveInt(dup.id) || 0;
        const dupNo = formatSheetNo(dupId, asNullableString(dup.created_at));
        throw new RawMaterialsLandedCostError(
            409,
            "DUPLICATE_COST_SHEET",
            `An identical cost sheet (${dupNo}, ${asNullableString(dup.status) || "Active"}) already exists.`,
            { duplicateSnapshotId: dupId, duplicateSheetNo: dupNo }
        );
    }

    if (openDrafts.length > 0) {
        const draftIds = openDrafts
            .map((d) => asPositiveInt(d.id))
            .filter((v): v is number => v !== null);
        const draftRevById = new Map<number, number>();
        const draftCreatedById = new Map<number, string | null>();
        for (const d of openDrafts) {
            const did = asPositiveInt(d.id);
            if (!did) continue;
            draftRevById.set(did, asPositiveInt(d.current_revision) || 1);
            draftCreatedById.set(did, asNullableString(d.created_at));
        }
        const draftItemRows = await fetchAllByIds<DirectusRow>(
            ITEMS_COLLECTION,
            "snapshot_id",
            draftIds,
            {
                fields: "snapshot_id,revision_no,product_id,median_landed_unit_cost",
                sortField: "id",
            }
        );
        const signatureTarget = freshPreview.items
            .map((i) => `${i.productId}:${i.medianLandedUnitCost}`)
            .sort()
            .join("|");
        const byDraft = new Map<number, string[]>();
        for (const row of draftItemRows) {
            const sid = asPositiveInt(row.snapshot_id);
            const rev = asPositiveInt(row.revision_no);
            const pid = asPositiveInt(row.product_id);
            const med = asMoneyString(row.median_landed_unit_cost);
            if (!sid || !rev || !pid || !med || draftRevById.get(sid) !== rev) continue;
            const list = byDraft.get(sid) || [];
            list.push(`${pid}:${med}`);
            byDraft.set(sid, list);
        }
        for (const [sid, parts] of byDraft.entries()) {
            if (parts.sort().join("|") === signatureTarget) {
                const dupNo = formatSheetNo(sid, draftCreatedById.get(sid));
                throw new RawMaterialsLandedCostError(
                    409,
                    "DUPLICATE_COST_SHEET",
                    `A Draft cost sheet (${dupNo}) with the exact same items and median costs already exists. Open and edit that draft instead.`,
                    { duplicateSnapshotId: sid, duplicateSheetNo: dupNo }
                );
            }
        }
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to generate UTC timestamp.");
    }

    let snapshotId = 0;
    try {
        const created = await directusRequest<DirectusRow>(`/items/${SNAPSHOTS_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify({
                status: "Draft",
                current_revision: 1,
                is_save_complete: 0,
                window_months: freshPreview.windowMonths,
                window_from_utc: freshPreview.windowFromUtc,
                window_to_utc: freshPreview.windowToUtc,
                item_count: freshPreview.items.length,
                remarks,
                idempotency_key: idempotencyKey,
                payload_hash: payloadHash,
                revised_from_snapshot_id: input.revisedFromSnapshotId ?? null,
                reverses_snapshot_id: input.reversesSnapshotId ?? null,
                created_by: actor.userId,
                created_at: nowUtc,
            }),
        });
        snapshotId = asPositiveInt(created.data?.id) || 0;
    } catch (err) {
        if (err instanceof RawMaterialsLandedCostError && err.code === "RECORD_NOT_UNIQUE") {
            const raced = await lookupByIdempotencyKey(idempotencyKey);
            if (raced) {
                const detail = await handleExistingIdempotentRow(raced, payloadHash);
                return { detail, historyWarning: null };
            }
        }
        throw err;
    }

    if (!snapshotId) {
        throw new RawMaterialsLandedCostError(503, "HEADER_CREATE_FAILED", "Failed to create cost sheet header.");
    }

    await writeRevisionRowsAndVerify(snapshotId, 1, freshPreview.items);

    const flipped = await patchByQuery<DirectusRow>(
        SNAPSHOTS_COLLECTION,
        {
            _and: [
                { id: { _eq: snapshotId } },
                { status: { _eq: "Draft" } },
                { is_save_complete: { _eq: 0 } },
            ],
        },
        { is_save_complete: 1 }
    );

    if (flipped.length !== 1) {
        throw new RawMaterialsLandedCostError(
            409,
            "STATE_CONFLICT",
            "Draft status changed while saving. Please inspect the sheet in Reference Cost Sheets."
        );
    }

    const historyWarning = await appendHistorySafe({
        snapshotId,
        revisionNo: 1,
        eventType: "CREATED",
        fromStatus: null,
        toStatus: "Draft",
        note: input.revisedFromSnapshotId
            ? `Revised from sheet #${input.revisedFromSnapshotId}`
            : input.reversesSnapshotId
              ? `Replacement for reversed sheet #${input.reversesSnapshotId}`
              : remarks,
        actorId: actor.userId,
    });

    const detail = await getSheetDetail(snapshotId);
    return { detail, historyWarning };
}

async function getMaxRevisionNo(snapshotId: number, fallbackRevision: number): Promise<number> {
    const params = new URLSearchParams({
        filter: JSON.stringify({ snapshot_id: { _eq: snapshotId } }),
        fields: "revision_no",
        sort: "-revision_no",
        limit: "1",
    });
    const res = await directusRequest<DirectusRow[]>(`/items/${ITEMS_COLLECTION}?${params.toString()}`);
    const top = Array.isArray(res.data) && res.data.length > 0 ? asPositiveInt(res.data[0].revision_no) : null;
    return Math.max(fallbackRevision, top ?? 0);
}

export async function updateDraftSheet(
    snapshotId: number,
    input: {
        expectedRevision: number;
        remarks?: string | null;
        refresh?: boolean;
        windowMonths?: number | null;
        windowFromUtc?: string | null;
        windowToUtc?: string;
        productIds?: number[];
        previewHash?: string;
    },
    actor: AuthorizedModuleActor
): Promise<{ detail: SheetDetailPayload; historyWarning: string | null }> {
    if (!Number.isSafeInteger(snapshotId) || snapshotId <= 0) {
        throw new RawMaterialsLandedCostError(400, "INVALID_SHEET_ID", "Valid sheet ID is required.");
    }
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision <= 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "EXPECTED_REVISION_REQUIRED",
            "Expected revision number is required."
        );
    }

    const headerRes = await directusRequest<DirectusRow>(
        `/items/${SNAPSHOTS_COLLECTION}/${snapshotId}?fields=id,status,current_revision,is_save_complete,remarks`
    );
    const header = headerRes.data;
    if (!header || !asPositiveInt(header.id)) {
        throw new RawMaterialsLandedCostError(404, "SHEET_NOT_FOUND", "Reference cost sheet was not found.");
    }
    if (asNullableString(header.status) !== "Draft") {
        throw new RawMaterialsLandedCostError(409, "NOT_DRAFT", "Only Draft cost sheets can be edited.");
    }
    if (!asBool(header.is_save_complete)) {
        throw new RawMaterialsLandedCostError(
            409,
            "INCOMPLETE_DRAFT",
            "This draft did not finish saving and cannot be edited. Cancel it and create a new draft."
        );
    }
    const currentRevision = asPositiveInt(header.current_revision) || 1;
    if (currentRevision !== input.expectedRevision) {
        throw new RawMaterialsLandedCostError(
            409,
            "REVISION_CONFLICT",
            "This draft was updated in another session. Please reload the latest revision before saving."
        );
    }

    const remarks =
        input.remarks !== undefined
            ? input.remarks
                ? input.remarks.trim().slice(0, 500)
                : null
            : asNullableString(header.remarks);

    if (!input.refresh) {
        const updated = await patchByQuery<DirectusRow>(
            SNAPSHOTS_COLLECTION,
            {
                _and: [
                    { id: { _eq: snapshotId } },
                    { status: { _eq: "Draft" } },
                    { current_revision: { _eq: input.expectedRevision } },
                ],
            },
            { remarks }
        );
        if (updated.length !== 1) {
            throw new RawMaterialsLandedCostError(
                409,
                "REVISION_CONFLICT",
                "This draft changed before your edit could be saved. Please reload."
            );
        }
        const historyWarning = await appendHistorySafe({
            snapshotId,
            revisionNo: currentRevision,
            eventType: "DRAFT_EDITED",
            fromStatus: "Draft",
            toStatus: "Draft",
            note: "Updated remarks",
            actorId: actor.userId,
        });
        return { detail: await getSheetDetail(snapshotId), historyWarning };
    }

    if (
        !input.windowToUtc ||
        !input.previewHash ||
        !Array.isArray(input.productIds) ||
        input.productIds.length === 0
    ) {
        throw new RawMaterialsLandedCostError(
            400,
            "REFRESH_PAYLOAD_INCOMPLETE",
            "Window, selected items, and preview hash are required to refresh draft medians."
        );
    }

    const freshPreview = await buildSheetPreview({
        windowMonths: input.windowMonths,
        windowFromUtc: input.windowFromUtc,
        windowToUtc: input.windowToUtc,
        productIds: input.productIds,
    });

    if (freshPreview.previewHash !== input.previewHash.trim()) {
        throw new RawMaterialsLandedCostError(
            409,
            "PREVIEW_CHANGED",
            "Underlying finalized prices or exclusions changed since your preview. Please review the refreshed values.",
            { preview: freshPreview }
        );
    }

    const maxRev = await getMaxRevisionNo(snapshotId, currentRevision);
    const nextRevision = maxRev + 1;

    await writeRevisionRowsAndVerify(snapshotId, nextRevision, freshPreview.items);

    const payloadHash = computePayloadHash({
        productIds: input.productIds,
        windowMonths: freshPreview.windowMonths,
        windowToUtc: freshPreview.windowToUtc,
        previewHash: freshPreview.previewHash,
        remarks,
    });

    const flipped = await patchByQuery<DirectusRow>(
        SNAPSHOTS_COLLECTION,
        {
            _and: [
                { id: { _eq: snapshotId } },
                { status: { _eq: "Draft" } },
                { current_revision: { _eq: input.expectedRevision } },
            ],
        },
        {
            current_revision: nextRevision,
            window_months: freshPreview.windowMonths,
            window_from_utc: freshPreview.windowFromUtc,
            window_to_utc: freshPreview.windowToUtc,
            item_count: freshPreview.items.length,
            payload_hash: payloadHash,
            remarks,
        }
    );

    if (flipped.length !== 1) {
        throw new RawMaterialsLandedCostError(
            409,
            "REVISION_CONFLICT",
            "Another edit landed while refreshing this draft. Please reload and review the latest revision."
        );
    }

    const historyWarning = await appendHistorySafe({
        snapshotId,
        revisionNo: nextRevision,
        eventType: "DRAFT_EDITED",
        fromStatus: "Draft",
        toStatus: "Draft",
        note: `Refreshed items and medians (revision ${nextRevision}, ${freshPreview.items.length} items)`,
        actorId: actor.userId,
    });

    return { detail: await getSheetDetail(snapshotId), historyWarning };
}

export async function transitionSheet(
    snapshotId: number,
    input: {
        action: SheetAction;
        note?: string | null;
    },
    actor: AuthorizedModuleActor
): Promise<{ detail: SheetDetailPayload; historyWarning: string | null }> {
    if (!Number.isSafeInteger(snapshotId) || snapshotId <= 0) {
        throw new RawMaterialsLandedCostError(400, "INVALID_SHEET_ID", "Valid sheet ID is required.");
    }

    const headerRes = await directusRequest<DirectusRow>(
        `/items/${SNAPSHOTS_COLLECTION}/${snapshotId}?fields=id,status,current_revision,is_save_complete,posting_ref,created_at`
    );
    const header = headerRes.data;
    if (!header || !asPositiveInt(header.id)) {
        throw new RawMaterialsLandedCostError(404, "SHEET_NOT_FOUND", "Reference cost sheet was not found.");
    }

    const currentStatus = (asNullableString(header.status) as SheetStatus) || "Draft";
    const currentRevision = asPositiveInt(header.current_revision) || 1;
    const isComplete = asBool(header.is_save_complete);
    const note = (input.note ?? "").trim();
    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to generate UTC timestamp.");
    }

    if (input.action === "post" && currentStatus === "Posted" && asNullableString(header.posting_ref)) {
        return { detail: await getSheetDetail(snapshotId), historyWarning: null };
    }

    let filter: Record<string, unknown>;
    let updateData: Record<string, unknown>;
    let targetStatus: SheetStatus;
    let eventType: string;

    switch (input.action) {
        case "submit": {
            if (currentStatus !== "Draft") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only Draft sheets can be submitted for review."
                );
            }
            if (!isComplete) {
                throw new RawMaterialsLandedCostError(
                    409,
                    "INCOMPLETE_DRAFT",
                    "This draft did not finish saving and cannot be submitted. Cancel it and create a new draft."
                );
            }
            targetStatus = "For Review";
            eventType = "SUBMITTED";
            filter = {
                _and: [
                    { id: { _eq: snapshotId } },
                    { status: { _eq: "Draft" } },
                    { is_save_complete: { _eq: 1 } },
                ],
            };
            updateData = { status: "For Review", submitted_by: actor.userId, submitted_at: nowUtc };
            break;
        }
        case "return": {
            if (currentStatus !== "For Review" && currentStatus !== "For Approval") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only sheets in For Review or For Approval can be returned."
                );
            }
            if (note.length < 3) {
                throw new RawMaterialsLandedCostError(
                    400,
                    "REASON_REQUIRED",
                    "Please enter a reason for returning this sheet for revision."
                );
            }
            targetStatus = "Draft";
            eventType = "RETURNED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: currentStatus } }] };
            updateData = { status: "Draft" };
            break;
        }
        case "forward": {
            if (currentStatus !== "For Review") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only sheets in For Review can be forwarded for approval."
                );
            }
            targetStatus = "For Approval";
            eventType = "FORWARDED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: "For Review" } }] };
            updateData = { status: "For Approval", reviewed_by: actor.userId, reviewed_at: nowUtc };
            break;
        }
        case "approve": {
            if (currentStatus !== "For Approval") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only sheets in For Approval can be approved."
                );
            }
            targetStatus = "Approved";
            eventType = "APPROVED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: "For Approval" } }] };
            updateData = { status: "Approved", approved_by: actor.userId, approved_at: nowUtc };
            break;
        }
        case "reject": {
            if (currentStatus !== "For Approval") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only sheets in For Approval can be rejected."
                );
            }
            if (note.length < 3) {
                throw new RawMaterialsLandedCostError(400, "REASON_REQUIRED", "Please enter a rejection reason.");
            }
            targetStatus = "Rejected";
            eventType = "REJECTED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: "For Approval" } }] };
            updateData = {
                status: "Rejected",
                rejected_by: actor.userId,
                rejected_at: nowUtc,
                rejection_reason: note.slice(0, 500),
            };
            break;
        }
        case "post": {
            if (currentStatus !== "Approved") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only Approved sheets can be activated (Posted)."
                );
            }
            const postingRef = formatPostingRef(snapshotId, asNullableString(header.created_at));
            targetStatus = "Posted";
            eventType = "POSTED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: "Approved" } }] };
            updateData = {
                status: "Posted",
                posted_by: actor.userId,
                posted_at: nowUtc,
                posting_ref: postingRef,
            };
            break;
        }
        case "finalize": {
            if (currentStatus !== "Posted") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only Posted sheets can be finalized and locked."
                );
            }
            targetStatus = "Finalized";
            eventType = "FINALIZED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: "Posted" } }] };
            updateData = { status: "Finalized", finalized_by: actor.userId, finalized_at: nowUtc };
            break;
        }
        case "reverse": {
            if (currentStatus === "Finalized") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "FINALIZED_LOCKED",
                    "Finalized cost sheets are permanently locked and cannot be reversed."
                );
            }
            if (currentStatus !== "Posted") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only Posted sheets (before Finalize & Lock) can be reversed."
                );
            }
            if (note.length < 3) {
                throw new RawMaterialsLandedCostError(
                    400,
                    "REASON_REQUIRED",
                    "Please enter a reason for reversing this cost sheet."
                );
            }
            targetStatus = "Reversed";
            eventType = "REVERSED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: "Posted" } }] };
            updateData = {
                status: "Reversed",
                reversed_by: actor.userId,
                reversed_at: nowUtc,
                reversal_reason: note.slice(0, 500),
            };
            break;
        }
        case "cancel": {
            if (currentStatus !== "Draft" && currentStatus !== "Approved") {
                throw new RawMaterialsLandedCostError(
                    409,
                    "STATE_CONFLICT",
                    "Only Draft or Approved sheets can be cancelled."
                );
            }
            if (currentStatus === "Draft" && !isComplete) {
                const createdMs = parseUtc(header.created_at)?.getTime() ?? Date.now();
                if (Date.now() - createdMs < INCOMPLETE_SAVE_GRACE_MS) {
                    throw new RawMaterialsLandedCostError(
                        409,
                        "IN_PROGRESS",
                        "This draft is still saving. Wait 5 minutes before cancelling an incomplete save."
                    );
                }
            }
            if (note.length < 3) {
                throw new RawMaterialsLandedCostError(
                    400,
                    "REASON_REQUIRED",
                    "Please enter a reason for cancelling this sheet."
                );
            }
            targetStatus = "Cancelled";
            eventType = "CANCELLED";
            filter = { _and: [{ id: { _eq: snapshotId } }, { status: { _eq: currentStatus } }] };
            updateData = {
                status: "Cancelled",
                cancelled_by: actor.userId,
                cancelled_at: nowUtc,
                cancel_reason: note.slice(0, 500),
            };
            break;
        }
        default: {
            throw new RawMaterialsLandedCostError(400, "UNSUPPORTED_ACTION", "Unsupported workflow action.");
        }
    }

    const updated = await patchByQuery<DirectusRow>(SNAPSHOTS_COLLECTION, filter, updateData);
    if (updated.length !== 1) {
        throw new RawMaterialsLandedCostError(
            409,
            "STATE_CONFLICT",
            "This cost sheet was already updated by another action. Please reload."
        );
    }

    const historyWarning = await appendHistorySafe({
        snapshotId,
        revisionNo: currentRevision,
        eventType,
        fromStatus: currentStatus,
        toStatus: targetStatus,
        note: note || null,
        actorId: actor.userId,
    });

    return { detail: await getSheetDetail(snapshotId), historyWarning };
}

export async function listSheets(input: {
    status?: string | null;
    q?: string | null;
    page?: number;
    pageSize?: number;
}): Promise<{ rows: SheetSummaryRow[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.max(1, Math.min(input.pageSize ?? 20, 100));

    const filter =
        input.status && input.status.trim()
            ? { status: { _eq: input.status.trim() } }
            : undefined;

    const rawRows = await fetchAll<DirectusRow>(SNAPSHOTS_COLLECTION, {
        filter,
        fields: "id,status,current_revision,is_save_complete,window_months,window_from_utc,window_to_utc,item_count,remarks,posting_ref,revised_from_snapshot_id,reverses_snapshot_id,created_by,created_at,approved_by,approved_at,posted_by,posted_at,finalized_by,finalized_at",
        sortField: "id",
    });

    const userIds: number[] = [];
    for (const r of rawRows) {
        for (const field of ["created_by", "approved_by", "posted_by", "finalized_by"]) {
            const uid = asPositiveInt(r[field]);
            if (uid) userIds.push(uid);
        }
    }
    const userMap = await loadUserNameMap(userIds);
    const nowMs = Date.now();

    let mapped: SheetSummaryRow[] = rawRows.map((r) => {
        const id = asPositiveInt(r.id) || 0;
        const createdAt = asNullableString(r.created_at) || "";
        const status = (asNullableString(r.status) as SheetStatus) || "Draft";
        const isComplete = asBool(r.is_save_complete);
        const createdMs = parseUtc(createdAt)?.getTime() ?? nowMs;
        const ageMs = Math.max(0, nowMs - createdMs);
        const incompleteSave = status === "Draft" && !isComplete && ageMs >= INCOMPLETE_SAVE_GRACE_MS;

        const createdBy = asPositiveInt(r.created_by) || 0;
        const approvedBy = asPositiveInt(r.approved_by);
        const postedBy = asPositiveInt(r.posted_by);
        const finalizedBy = asPositiveInt(r.finalized_by);

        return {
            id,
            sheetNo: formatSheetNo(id, createdAt),
            status,
            currentRevision: asPositiveInt(r.current_revision) || 1,
            isSaveComplete: isComplete,
            incompleteSave,
            incompleteAgeMinutes: status === "Draft" && !isComplete ? Math.floor(ageMs / 60_000) : null,
            windowMonths:
                r.window_months === null || r.window_months === undefined ? null : Number(r.window_months),
            windowFromUtc: asNullableString(r.window_from_utc),
            windowToUtc: asNullableString(r.window_to_utc) || "",
            itemCount: Number(r.item_count) || 0,
            remarks: asNullableString(r.remarks),
            postingRef: asNullableString(r.posting_ref),
            revisedFromSnapshotId: asPositiveInt(r.revised_from_snapshot_id),
            reversesSnapshotId: asPositiveInt(r.reverses_snapshot_id),
            createdBy,
            createdByName: createdBy ? userMap.get(createdBy) || "-" : "-",
            createdAtUtc: createdAt,
            approvedBy,
            approvedByName: approvedBy ? userMap.get(approvedBy) || "-" : null,
            approvedAtUtc: asNullableString(r.approved_at),
            postedBy,
            postedByName: postedBy ? userMap.get(postedBy) || "-" : null,
            postedAtUtc: asNullableString(r.posted_at),
            finalizedBy,
            finalizedByName: finalizedBy ? userMap.get(finalizedBy) || "-" : null,
            finalizedAtUtc: asNullableString(r.finalized_at),
            sameUserApproved:
                (approvedBy !== null && approvedBy === createdBy) ||
                (postedBy !== null && postedBy === createdBy),
        };
    });

    const queryText = (input.q || "").trim().toLowerCase();
    if (queryText) {
        mapped = mapped.filter(
            (r) =>
                r.sheetNo.toLowerCase().includes(queryText) ||
                (r.postingRef || "").toLowerCase().includes(queryText) ||
                (r.remarks || "").toLowerCase().includes(queryText) ||
                r.createdByName.toLowerCase().includes(queryText)
        );
    }

    mapped.sort((a, b) => b.id - a.id);
    const total = mapped.length;
    const start = (page - 1) * pageSize;

    return {
        rows: mapped.slice(start, start + pageSize),
        total,
        page,
        pageSize,
    };
}

export async function getSheetDetail(snapshotId: number): Promise<SheetDetailPayload> {
    if (!Number.isSafeInteger(snapshotId) || snapshotId <= 0) {
        throw new RawMaterialsLandedCostError(400, "INVALID_SHEET_ID", "Valid sheet ID is required.");
    }

    const headerRes = await directusRequest<DirectusRow>(
        `/items/${SNAPSHOTS_COLLECTION}/${snapshotId}?fields=${SNAPSHOT_DETAIL_FIELDS}`
    );
    const h = headerRes.data;
    if (!h || !asPositiveInt(h.id)) {
        throw new RawMaterialsLandedCostError(404, "SHEET_NOT_FOUND", "Reference cost sheet was not found.");
    }

    const status = (asNullableString(h.status) as SheetStatus) || "Draft";
    const currentRevision = asPositiveInt(h.current_revision) || 1;
    const isComplete = asBool(h.is_save_complete);
    const createdAt = asNullableString(h.created_at) || "";
    const windowToUtc = asNullableString(h.window_to_utc) || "";
    const nowMs = Date.now();
    const createdMs = parseUtc(createdAt)?.getTime() ?? nowMs;
    const ageMs = Math.max(0, nowMs - createdMs);
    const incompleteSave = status === "Draft" && !isComplete && ageMs >= INCOMPLETE_SAVE_GRACE_MS;

    const shouldLoadRows = isComplete;
    const checkNewer =
        Boolean(windowToUtc) &&
        (status === "Draft" || status === "For Review" || status === "For Approval" || status === "Approved");

    const [
        rawItems,
        rawSamples,
        rawAttachments,
        rawHistory,
        activeExclusionMap,
        currentRefMap,
        newerDataset,
    ] = await Promise.all([
        shouldLoadRows
            ? fetchAll<DirectusRow>(ITEMS_COLLECTION, {
                  filter: {
                      _and: [
                          { snapshot_id: { _eq: snapshotId } },
                          { revision_no: { _eq: currentRevision } },
                      ],
                  },
                  fields: SNAPSHOT_ITEM_FIELDS,
                  sortField: "id",
              })
            : Promise.resolve([]),
        shouldLoadRows
            ? fetchAll<DirectusRow>(SAMPLES_COLLECTION, {
                  filter: {
                      _and: [
                          { snapshot_id: { _eq: snapshotId } },
                          { revision_no: { _eq: currentRevision } },
                      ],
                  },
                  fields: SNAPSHOT_SAMPLE_FIELDS,
                  sortField: "id",
              })
            : Promise.resolve([]),
        fetchAll<DirectusRow>(ATTACHMENTS_COLLECTION, {
            filter: { _and: [{ snapshot_id: { _eq: snapshotId } }, { status: { _eq: "ACTIVE" } }] },
            fields: SNAPSHOT_ATTACHMENT_FIELDS,
            sortField: "id",
        }),
        fetchAll<DirectusRow>(HISTORY_COLLECTION, {
            filter: { snapshot_id: { _eq: snapshotId } },
            fields: SNAPSHOT_HISTORY_FIELDS,
            sortField: "id",
        }),
        loadActiveExclusionsMap(),
        loadCurrentReferenceMap(),
        checkNewer
            ? loadFinalizedDataset({ afterUtc: windowToUtc, skipRegisterAggregation: true })
            : Promise.resolve({ rmPkgSamples: [], registerRows: [] }),
    ]);

    const newerFinalizedCount = newerDataset.rmPkgSamples.filter(
        (s) => s.exclusionReason === null
    ).length;

    const userIds: number[] = [];
    for (const field of [
        "created_by",
        "submitted_by",
        "reviewed_by",
        "approved_by",
        "posted_by",
        "finalized_by",
        "rejected_by",
        "reversed_by",
        "cancelled_by",
    ]) {
        const uid = asPositiveInt(h[field]);
        if (uid) userIds.push(uid);
    }
    for (const a of rawAttachments) {
        const uid = asPositiveInt(a.uploaded_by);
        if (uid) userIds.push(uid);
    }
    for (const hist of rawHistory) {
        const uid = asPositiveInt(hist.actor_id);
        if (uid) userIds.push(uid);
    }

    const productIds = rawItems
        .map((r) => asPositiveInt(r.product_id))
        .filter((v): v is number => v !== null);
    const poIds = rawSamples
        .map((r) => asPositiveInt(r.purchase_order_id))
        .filter((v): v is number => v !== null);

    const [userMap, productMap, poMap, productTypeMap] = await Promise.all([
        loadUserNameMap(userIds),
        loadProductsByIds(productIds),
        loadPurchaseOrderMap(poIds),
        loadProductTypeNameMap(),
    ]);

    const samplesByProduct = new Map<number, SheetDetailItem["samples"]>();
    let excludedAfterSaveCount = 0;

    for (const s of rawSamples) {
        const pid = asPositiveInt(s.product_id) || 0;
        const allocId = asPositiveInt(s.allocation_id) || 0;
        const poId = asPositiveInt(s.purchase_order_id) || 0;
        const excl = activeExclusionMap.get(allocId) ?? null;
        if (excl !== null) excludedAfterSaveCount += 1;

        const bucket = samplesByProduct.get(pid) || [];
        bucket.push({
            id: asPositiveInt(s.id) || 0,
            allocationId: allocId,
            computationId: asPositiveInt(s.computation_id) || 0,
            purchaseOrderId: poId,
            purchaseOrderNo: poMap.get(poId)?.purchaseOrderNo || "-",
            eligibleQuantity: asQtyString(s.eligible_quantity),
            purchaseUnitCost: asMoneyString(s.purchase_unit_cost),
            landedUnitCost: asMoneyString(s.landed_unit_cost),
            finalizedAtUtc: asNullableString(s.finalized_at_utc),
            excludedAfterSave: excl !== null,
            excludedAfterSaveNote: excl?.reason ?? null,
        });
        samplesByProduct.set(pid, bucket);
    }

    const items: SheetDetailItem[] = rawItems.map((row) => {
        const productId = asPositiveInt(row.product_id) || 0;
        const prod = productMap.get(productId);
        const typeId = asPositiveInt(row.product_type_id) || 0;
        const median = asMoneyString(row.median_landed_unit_cost);
        const prevMedian = asMoneyString(row.previous_median_landed_unit_cost);
        const liveRef = currentRefMap.get(productId)?.referenceLandedUnitCost ?? null;

        return {
            id: asPositiveInt(row.id) || 0,
            revisionNo: asPositiveInt(row.revision_no) || currentRevision,
            productId,
            productCode: prod?.productCode || "-",
            productName: prod?.productName || "-",
            productTypeId: typeId,
            productTypeName: resolveProductTypeName(typeId || null, productTypeMap),
            uom: prod?.uom || "-",
            sampleCount: Number(row.sample_count) || 0,
            totalQuantity: asQtyString(row.total_quantity),
            minLandedUnitCost: asMoneyString(row.min_landed_unit_cost),
            maxLandedUnitCost: asMoneyString(row.max_landed_unit_cost),
            medianLandedUnitCost: median,
            medianPurchaseUnitCost: asMoneyString(row.median_purchase_unit_cost),
            weightedAvgLandedUnitCost: asMoneyString(row.weighted_avg_landed_unit_cost),
            latestLandedUnitCost: asMoneyString(row.latest_landed_unit_cost),
            previousSnapshotId: asPositiveInt(row.previous_snapshot_id),
            previousMedianLandedUnitCost: prevMedian,
            changeVsSavedPreviousPct: median && prevMedian ? percentChange(median, prevMedian) : null,
            liveReferenceLandedUnitCost: liveRef,
            changeVsLiveReferencePct: median && liveRef ? percentChange(median, liveRef) : null,
            samples: samplesByProduct.get(productId) || [],
        };
    });

    const attachments: SheetAttachmentItem[] = rawAttachments.map((a) => {
        const uid = asPositiveInt(a.uploaded_by) || 0;
        return {
            id: asPositiveInt(a.id) || 0,
            directusFileId: asNullableString(a.directus_file_id) || "",
            fileName: asNullableString(a.file_name) || "-",
            mimeType: asNullableString(a.mime_type),
            fileSize: a.file_size === null || a.file_size === undefined ? null : Number(a.file_size),
            uploadedBy: uid,
            uploadedByName: uid ? userMap.get(uid) || "-" : "-",
            uploadedAtUtc: asNullableString(a.uploaded_at) || "",
        };
    });

    const history: SheetHistoryItem[] = rawHistory
        .map((hist) => {
            const uid = asPositiveInt(hist.actor_id) || 0;
            return {
                id: asPositiveInt(hist.id) || 0,
                revisionNo: asPositiveInt(hist.revision_no) || 1,
                eventType: asNullableString(hist.event_type) || "-",
                fromStatus: asNullableString(hist.from_status),
                toStatus: asNullableString(hist.to_status) || "-",
                note: asNullableString(hist.note),
                actorId: uid,
                actorName: uid ? userMap.get(uid) || "-" : "-",
                createdAtUtc: asNullableString(hist.created_at) || "",
            };
        })
        .sort((a, b) => b.id - a.id);

    const resolveUser = (val: unknown): { id: number | null; name: string | null } => {
        const id = asPositiveInt(val);
        return { id, name: id ? userMap.get(id) || "-" : null };
    };

    const createdBy = asPositiveInt(h.created_by) || 0;
    const submitted = resolveUser(h.submitted_by);
    const reviewed = resolveUser(h.reviewed_by);
    const approved = resolveUser(h.approved_by);
    const posted = resolveUser(h.posted_by);
    const finalized = resolveUser(h.finalized_by);
    const rejected = resolveUser(h.rejected_by);
    const reversed = resolveUser(h.reversed_by);
    const cancelled = resolveUser(h.cancelled_by);

    return {
        sheet: {
            id: snapshotId,
            sheetNo: formatSheetNo(snapshotId, createdAt),
            status,
            currentRevision,
            isSaveComplete: isComplete,
            incompleteSave,
            incompleteAgeMinutes: status === "Draft" && !isComplete ? Math.floor(ageMs / 60_000) : null,
            windowMonths:
                h.window_months === null || h.window_months === undefined ? null : Number(h.window_months),
            windowFromUtc: asNullableString(h.window_from_utc),
            windowToUtc,
            itemCount: Number(h.item_count) || 0,
            remarks: asNullableString(h.remarks),
            postingRef: asNullableString(h.posting_ref),
            revisedFromSnapshotId: asPositiveInt(h.revised_from_snapshot_id),
            reversesSnapshotId: asPositiveInt(h.reverses_snapshot_id),
            createdBy,
            createdByName: createdBy ? userMap.get(createdBy) || "-" : "-",
            createdAtUtc: createdAt,
            submittedBy: submitted.id,
            submittedByName: submitted.name,
            submittedAtUtc: asNullableString(h.submitted_at),
            reviewedBy: reviewed.id,
            reviewedByName: reviewed.name,
            reviewedAtUtc: asNullableString(h.reviewed_at),
            approvedBy: approved.id,
            approvedByName: approved.name,
            approvedAtUtc: asNullableString(h.approved_at),
            postedBy: posted.id,
            postedByName: posted.name,
            postedAtUtc: asNullableString(h.posted_at),
            finalizedBy: finalized.id,
            finalizedByName: finalized.name,
            finalizedAtUtc: asNullableString(h.finalized_at),
            rejectedBy: rejected.id,
            rejectedByName: rejected.name,
            rejectedAtUtc: asNullableString(h.rejected_at),
            rejectionReason: asNullableString(h.rejection_reason),
            reversedBy: reversed.id,
            reversedByName: reversed.name,
            reversedAtUtc: asNullableString(h.reversed_at),
            reversalReason: asNullableString(h.reversal_reason),
            cancelledBy: cancelled.id,
            cancelledByName: cancelled.name,
            cancelledAtUtc: asNullableString(h.cancelled_at),
            cancelReason: asNullableString(h.cancel_reason),
            sameUserApproved:
                (approved.id !== null && approved.id === createdBy) ||
                (posted.id !== null && posted.id === createdBy),
        },
        items,
        attachments,
        history,
        sheetAgeHours: Math.round((ageMs / 3_600_000) * 10) / 10,
        newerFinalizedCount,
        excludedAfterSaveCount,
    };
}

export async function uploadSheetAttachment(
    snapshotId: number,
    file: File,
    actor: AuthorizedModuleActor
): Promise<{ attachment: SheetAttachmentItem; historyWarning: string | null }> {
    if (!Number.isSafeInteger(snapshotId) || snapshotId <= 0) {
        throw new RawMaterialsLandedCostError(400, "INVALID_SHEET_ID", "Valid sheet ID is required.");
    }
    const lowerName = file.name.toLowerCase();
    if (!ALLOWED_ATTACHMENT_EXTS.some((ext) => lowerName.endsWith(ext))) {
        throw new RawMaterialsLandedCostError(
            400,
            "ATTACHMENT_TYPE_INVALID",
            "Only PDF, XLSX, PNG, and JPG supporting documents are accepted."
        );
    }
    if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) {
        throw new RawMaterialsLandedCostError(
            413,
            "ATTACHMENT_SIZE_INVALID",
            "Supporting documents must be between 1 byte and 25 MB."
        );
    }

    const headerRes = await directusRequest<DirectusRow>(
        `/items/${SNAPSHOTS_COLLECTION}/${snapshotId}?fields=id,status,current_revision`
    );
    const header = headerRes.data;
    if (!header || !asPositiveInt(header.id)) {
        throw new RawMaterialsLandedCostError(404, "SHEET_NOT_FOUND", "Reference cost sheet was not found.");
    }
    if (asNullableString(header.status) !== "Draft") {
        throw new RawMaterialsLandedCostError(
            409,
            "NOT_DRAFT",
            "Supporting documents can only be uploaded while the sheet is in Draft."
        );
    }

    const existingAttachments = await fetchAll<DirectusRow>(ATTACHMENTS_COLLECTION, {
        filter: { _and: [{ snapshot_id: { _eq: snapshotId } }, { status: { _eq: "ACTIVE" } }] },
        fields: "id,file_name",
        sortField: "id",
    });
    const normalizedFileName = file.name.trim().toLowerCase();
    if (
        existingAttachments.some(
            (row) => (asNullableString(row.file_name) || "").toLowerCase() === normalizedFileName
        )
    ) {
        throw new RawMaterialsLandedCostError(
            409,
            "DUPLICATE_ATTACHMENT",
            `A document named "${file.name}" is already attached to this cost sheet.`
        );
    }

    const uploaded = await directusUploadFile(file);
    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to generate UTC timestamp.");
    }

    const created = await directusRequest<DirectusRow>(`/items/${ATTACHMENTS_COLLECTION}`, {
        method: "POST",
        body: JSON.stringify({
            snapshot_id: snapshotId,
            directus_file_id: uploaded.id,
            file_name: file.name.slice(0, 255),
            mime_type: file.type ? file.type.slice(0, 150) : null,
            file_size: file.size,
            status: "ACTIVE",
            uploaded_by: actor.userId,
            uploaded_at: nowUtc,
        }),
    });

    const revisionNo = asPositiveInt(header.current_revision) || 1;
    const historyWarning = await appendHistorySafe({
        snapshotId,
        revisionNo,
        eventType: "ATTACHMENT_ADDED",
        fromStatus: "Draft",
        toStatus: "Draft",
        note: `Attached ${file.name}`,
        actorId: actor.userId,
    });

    return {
        attachment: {
            id: asPositiveInt(created.data?.id) || 0,
            directusFileId: uploaded.id,
            fileName: file.name,
            mimeType: file.type || null,
            fileSize: file.size,
            uploadedBy: actor.userId,
            uploadedByName: actor.displayName,
            uploadedAtUtc: asNullableString(created.data?.uploaded_at) || nowUtc,
        },
        historyWarning,
    };
}

export async function removeSheetAttachment(
    snapshotId: number,
    attachmentId: number,
    actor: AuthorizedModuleActor
): Promise<{ historyWarning: string | null }> {
    if (
        !Number.isSafeInteger(snapshotId) ||
        snapshotId <= 0 ||
        !Number.isSafeInteger(attachmentId) ||
        attachmentId <= 0
    ) {
        throw new RawMaterialsLandedCostError(400, "INVALID_IDS", "Valid sheet and attachment IDs are required.");
    }

    const headerRes = await directusRequest<DirectusRow>(
        `/items/${SNAPSHOTS_COLLECTION}/${snapshotId}?fields=id,status,current_revision`
    );
    const header = headerRes.data;
    if (!header || !asPositiveInt(header.id)) {
        throw new RawMaterialsLandedCostError(404, "SHEET_NOT_FOUND", "Reference cost sheet was not found.");
    }
    if (asNullableString(header.status) !== "Draft") {
        throw new RawMaterialsLandedCostError(
            409,
            "NOT_DRAFT",
            "Documents can only be removed while the sheet is in Draft."
        );
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(500, "UTC_FORMAT_FAILED", "Failed to generate UTC timestamp.");
    }

    const updated = await patchByQuery<DirectusRow>(
        ATTACHMENTS_COLLECTION,
        {
            _and: [
                { id: { _eq: attachmentId } },
                { snapshot_id: { _eq: snapshotId } },
                { status: { _eq: "ACTIVE" } },
            ],
        },
        {
            status: "REMOVED",
            removed_by: actor.userId,
            removed_at: nowUtc,
        }
    );

    if (updated.length !== 1) {
        throw new RawMaterialsLandedCostError(
            409,
            "ATTACHMENT_NOT_ACTIVE",
            "Document was already removed or does not belong to this sheet."
        );
    }

    const fileName = asNullableString(updated[0].file_name) || `Attachment #${attachmentId}`;
    const revisionNo = asPositiveInt(header.current_revision) || 1;
    const historyWarning = await appendHistorySafe({
        snapshotId,
        revisionNo,
        eventType: "ATTACHMENT_REMOVED",
        fromStatus: "Draft",
        toStatus: "Draft",
        note: `Removed ${fileName}`,
        actorId: actor.userId,
    });

    return { historyWarning };
}
