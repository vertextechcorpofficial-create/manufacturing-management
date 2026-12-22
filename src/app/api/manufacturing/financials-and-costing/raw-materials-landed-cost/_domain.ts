import { isValidTimeZone, nowUtcSql, parseUtc } from "@/lib/datetime";
import type { AuthorizedModuleActor } from "./_auth";
import {
    chunkArray,
    directusRequest,
    fetchAll,
    RawMaterialsLandedCostError,
    type DirectusRow,
} from "./_fetch";
import {
    computePhpEquivalent,
    FX_RATE_SCALE,
    meanOf,
    medianOf,
    minMaxDecimal,
    MONEY_SCALE,
    parseDecimalStrict,
    percentChange,
    percentRatio,
    spreadPctOf,
} from "./_median";
import {
    AUDIT_ACTION_TYPES,
    ELIGIBLE_PRODUCT_TYPE_IDS,
    QUOTE_STATUSES,
    type AddSupplierQuoteInput,
    type AddSupplierQuoteResult,
    type AuditActionType,
    type AuditLogPayload,
    type AuditLogRow,
    type CurrencyOption,
    type FilterOptionsPayload,
    type ItemLandedCostRow,
    type ItemsListPayload,
    type KpiMetrics,
    type QuoteStatus,
    type SaveItemQuotesResult,
    type SaveQuoteLineInput,
    type SoftDeleteQuoteResult,
    type SupplierOption,
    type SupplierQuoteRow,
} from "./_types";

const ITEM_COSTS_COLLECTION = "mm_rm_item_landed_costs";
const QUOTES_COLLECTION = "mm_rm_supplier_landed_costs";
const HISTORY_COLLECTION = "mm_rm_supplier_landed_cost_history";
const PRODUCT_PER_SUPPLIER_COLLECTION = "product_per_supplier";
const PO_COMPUTATIONS_COLLECTION = "purchase_order_landed_cost_computations";
const PO_ALLOCATIONS_COLLECTION = "purchase_order_landed_cost_allocations";
const FOREX_COLLECTION = "forex_configurations";
const GENERAL_SETTING_COLLECTION = "general_setting";

const QUOTE_FIELDS =
    "id,product_id,supplier_id,currency_code,input_amount,fx_rate,php_equivalent,effective_date,status,remarks,is_deleted,created_by,created_at,updated_by,updated_at";
const HISTORY_FIELDS =
    "id,supplier_landed_cost_id,product_id,supplier_id,action_type,old_currency_code,new_currency_code,old_input_amount,new_input_amount,old_fx_rate,new_fx_rate,old_php_equivalent,new_php_equivalent,old_effective_date,new_effective_date,old_status,new_status,old_remarks,new_remarks,old_item_median_php,new_item_median_php,actor_id,created_at";
const PRODUCT_FIELDS =
    "product_id,product_code,product_name,product_type,parent_id,unit_of_measurement.unit_shortcut,unit_of_measurement.unit_name";
const SUPPLIER_FIELDS = "id,supplier_name,supplier_shortcut,is_foreign,currency,isActive";
const FOREX_FIELDS = "forex_id,currency_code,currency_name,symbol,exchange_rate,effective_date";

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_CODE_RE = /^[A-Z]{3}$/;
const MAX_MONEY_DECIMAL = "99999999999999.9999"; // DECIMAL(18,4)
const MAX_FX_RATE_DECIMAL = "999999999999.999999"; // DECIMAL(18,6)

interface ProductMeta {
    productId: number;
    productCode: string;
    productName: string;
    productTypeId: number | null;
    effectiveProductTypeId: number | null;
    productTypeName: string;
    parentId: number | null;
    uom: string;
}

interface StoredQuoteRow {
    id: number;
    productId: number;
    supplierId: number;
    currencyCode: string;
    inputAmount: string;
    fxRate: string;
    phpEquivalent: string;
    effectiveDate: string;
    status: QuoteStatus;
    remarks: string | null;
    updatedAtUtc: string;
    updatedBy: number;
}

function asPositiveInt(value: unknown): number | null {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function asNullableString(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text.length > 0 ? text : null;
}

function asBool(value: unknown): boolean {
    return value === true || value === 1 || value === "1";
}

function asMoneyString(value: unknown): string | null {
    const dec = parseDecimalStrict(value);
    return dec ? dec.toFixed(MONEY_SCALE) : null;
}

function asFxRateString(value: unknown): string | null {
    const dec = parseDecimalStrict(value);
    if (!dec || dec.compare(0) <= 0) return null;
    return dec.toFixed(FX_RATE_SCALE);
}

function asDateOnly(value: unknown): string | null {
    const raw = asNullableString(value);
    if (!raw) return null;
    const candidate = raw.slice(0, 10);
    if (!DATE_ONLY_RE.test(candidate)) return null;
    const [y, m, d] = candidate.split("-").map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (
        Number.isNaN(check.getTime()) ||
        check.getUTCFullYear() !== y ||
        check.getUTCMonth() !== m - 1 ||
        check.getUTCDate() !== d
    ) {
        return null;
    }
    return candidate;
}

function asQuoteStatus(value: unknown): QuoteStatus | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return (QUOTE_STATUSES as readonly string[]).includes(trimmed)
        ? (trimmed as QuoteStatus)
        : null;
}

function asAuditActionType(value: unknown): AuditActionType | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim().toUpperCase();
    return (AUDIT_ACTION_TYPES as readonly string[]).includes(trimmed)
        ? (trimmed as AuditActionType)
        : null;
}

function extractUomLabel(uomValue: unknown): string {
    if (uomValue && typeof uomValue === "object") {
        const rec = uomValue as DirectusRow;
        return asNullableString(rec.unit_shortcut) || asNullableString(rec.unit_name) || "-";
    }
    return "-";
}

function rethrowTableSetupError(error: unknown, tableName: string): never {
    if (error instanceof RawMaterialsLandedCostError) {
        const msg = error.message.toLowerCase();
        const code = error.code.toUpperCase();
        const isMissingOrForbidden =
            error.status === 404 ||
            code === "FORBIDDEN" ||
            msg.includes("doesn't exist") ||
            msg.includes("does not exist") ||
            msg.includes("unknown collection") ||
            msg.includes("unknown column") ||
            msg.includes("is_deleted") ||
            msg.includes("no permission") ||
            msg.includes("forbidden");
        if (isMissingOrForbidden) {
            throw new RawMaterialsLandedCostError(
                503,
                "TABLE_NOT_READY",
                `Table "${tableName}" or its latest columns are not ready in Directus yet. Please run the latest SQL DDL / ALTER TABLE statements, refresh the Directus schema, and grant read/write access to DIRECTUS_STATIC_TOKEN.`,
                { tableName, originalCode: error.code }
            );
        }
        throw error;
    }
    throw error;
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

export async function loadConfiguredTimeZone(): Promise<string> {
    const params = new URLSearchParams({
        filter: JSON.stringify({ setting_key: { _eq: "time_zone" } }),
        fields: "setting_key,setting_value",
        limit: "1",
    });
    const res = await directusRequest<DirectusRow[]>(
        `/items/${GENERAL_SETTING_COLLECTION}?${params.toString()}`
    );
    const rawValue = asNullableString(res.data?.[0]?.setting_value);
    if (!rawValue) {
        throw new RawMaterialsLandedCostError(
            500,
            "TIMEZONE_NOT_CONFIGURED",
            "Setting 'time_zone' is missing in general_setting."
        );
    }
    if (!isValidTimeZone(rawValue)) {
        throw new RawMaterialsLandedCostError(
            500,
            "INVALID_TIMEZONE",
            `Invalid IANA timezone "${rawValue}" in general_setting.time_zone.`
        );
    }
    return rawValue;
}

async function loadProductTypeNameMap(): Promise<Map<number, string>> {
    const params = new URLSearchParams({
        filter: JSON.stringify({ id: { _in: [...ELIGIBLE_PRODUCT_TYPE_IDS] } }),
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

async function loadAllEligibleProducts(
    productTypeMap?: Map<number, string>
): Promise<Map<number, ProductMeta & { effectiveProductTypeId: number }>> {
    const [resolvedTypeMap, directRows] = await Promise.all([
        productTypeMap ? Promise.resolve(productTypeMap) : loadProductTypeNameMap(),
        fetchAll<DirectusRow>("products", {
            filter: {
                _and: [
                    { isActive: { _eq: 1 } },
                    { product_type: { _in: [...ELIGIBLE_PRODUCT_TYPE_IDS] } },
                ],
            },
            fields: PRODUCT_FIELDS,
            sortField: "product_id",
        }),
    ]);

    const result = new Map<number, ProductMeta & { effectiveProductTypeId: number }>();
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
            productTypeName: resolvedTypeMap.get(typeId) || "-",
            parentId: asPositiveInt(row.parent_id),
            uom: extractUomLabel(row.unit_of_measurement),
        });
    }

    if (parentIds.length > 0) {
        const childRows = await fetchAllByIds<DirectusRow>("products", "parent_id", parentIds, {
            extraFilters: [{ isActive: { _eq: 1 } }, { product_type: { _null: true } }],
            fields: PRODUCT_FIELDS,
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
            });
        }
    }

    return result;
}

async function loadProductsByIds(productIds: number[]): Promise<Map<number, ProductMeta>> {
    const unique = Array.from(new Set(productIds.filter((id) => id > 0)));
    const map = new Map<number, ProductMeta>();
    if (unique.length === 0) return map;

    const [typeMap, rows] = await Promise.all([
        loadProductTypeNameMap(),
        fetchAllByIds<DirectusRow>("products", "product_id", unique, {
            fields: PRODUCT_FIELDS,
            sortField: "product_id",
        }),
    ]);

    for (const row of rows) {
        const productId = asPositiveInt(row.product_id);
        if (!productId) continue;
        const ownType = asPositiveInt(row.product_type);
        map.set(productId, {
            productId,
            productCode: asNullableString(row.product_code) || "-",
            productName: asNullableString(row.product_name) || "-",
            productTypeId: ownType,
            effectiveProductTypeId: ownType,
            productTypeName: ownType ? typeMap.get(ownType) || "-" : "-",
            parentId: asPositiveInt(row.parent_id),
            uom: extractUomLabel(row.unit_of_measurement),
        });
    }

    const missingParents = Array.from(map.values())
        .filter((p) => p.productTypeId === null && p.parentId !== null && !map.has(p.parentId))
        .map((p) => p.parentId as number);

    if (missingParents.length > 0) {
        const parentRows = await fetchAllByIds<DirectusRow>("products", "product_id", missingParents, {
            fields: PRODUCT_FIELDS,
            sortField: "product_id",
        });
        for (const row of parentRows) {
            const productId = asPositiveInt(row.product_id);
            if (!productId) continue;
            const ownType = asPositiveInt(row.product_type);
            map.set(productId, {
                productId,
                productCode: asNullableString(row.product_code) || "-",
                productName: asNullableString(row.product_name) || "-",
                productTypeId: ownType,
                effectiveProductTypeId: ownType,
                productTypeName: ownType ? typeMap.get(ownType) || "-" : "-",
                parentId: asPositiveInt(row.parent_id),
                uom: extractUomLabel(row.unit_of_measurement),
            });
        }
    }

    for (const meta of map.values()) {
        if (meta.productTypeId === null && meta.parentId !== null) {
            const parent = map.get(meta.parentId);
            if (parent?.productTypeId) {
                meta.effectiveProductTypeId = parent.productTypeId;
                meta.productTypeName = parent.productTypeName;
            }
        }
    }

    return map;
}

function mapSupplierRow(row: DirectusRow): SupplierOption | null {
    const id = asPositiveInt(row.id);
    const name = asNullableString(row.supplier_name);
    if (!id || !name) return null;
    const rawCur = asNullableString(row.currency);
    const normalizedCur = rawCur ? rawCur.toUpperCase() : null;
    return {
        id,
        name,
        shortcut: asNullableString(row.supplier_shortcut),
        isForeign: asBool(row.is_foreign),
        defaultCurrency: normalizedCur && CURRENCY_CODE_RE.test(normalizedCur) ? normalizedCur : null,
    };
}

async function loadActiveSuppliers(): Promise<SupplierOption[]> {
    const rows = await fetchAll<DirectusRow>("suppliers", {
        filter: { isActive: { _neq: 0 } },
        fields: SUPPLIER_FIELDS,
        sortField: "id",
    });
    const list: SupplierOption[] = [];
    for (const row of rows) {
        if (row.isActive !== undefined && !asBool(row.isActive)) continue;
        const mapped = mapSupplierRow(row);
        if (mapped) list.push(mapped);
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
}

async function loadSuppliersByIds(supplierIds: number[]): Promise<Map<number, SupplierOption>> {
    const map = new Map<number, SupplierOption>();
    const rows = await fetchAllByIds<DirectusRow>("suppliers", "id", supplierIds, {
        fields: SUPPLIER_FIELDS,
        sortField: "id",
    });
    for (const row of rows) {
        const mapped = mapSupplierRow(row);
        if (mapped) map.set(mapped.id, mapped);
    }
    return map;
}

async function loadActiveCurrencies(): Promise<CurrencyOption[]> {
    const rows = await fetchAll<DirectusRow>(FOREX_COLLECTION, {
        filter: { is_active: { _eq: 1 } },
        fields: FOREX_FIELDS,
        sortField: "forex_id",
    });

    const byCode = new Map<string, CurrencyOption>();
    for (const row of rows) {
        const code = asNullableString(row.currency_code)?.toUpperCase() || null;
        if (!code || !CURRENCY_CODE_RE.test(code)) continue;
        byCode.set(code, {
            currencyCode: code,
            currencyName: asNullableString(row.currency_name) || code,
            symbol: asNullableString(row.symbol),
            exchangeRate: code === "PHP" ? "1.000000" : asFxRateString(row.exchange_rate),
            effectiveDate: asDateOnly(row.effective_date),
        });
    }

    const phpEntry: CurrencyOption = {
        currencyCode: "PHP",
        currencyName: byCode.get("PHP")?.currencyName || "Philippine Peso",
        symbol: byCode.get("PHP")?.symbol || "₱",
        exchangeRate: "1.000000",
        effectiveDate: byCode.get("PHP")?.effectiveDate || null,
    };
    byCode.delete("PHP");

    const rest = Array.from(byCode.values()).sort((a, b) =>
        a.currencyCode.localeCompare(b.currencyCode)
    );
    return [phpEntry, ...rest];
}

async function loadUserNameMap(userIds: number[]): Promise<Map<number, string>> {
    const unique = Array.from(new Set(userIds.filter((id) => id > 0)));
    const map = new Map<number, string>();
    if (unique.length === 0) return map;
    for (const chunk of chunkArray(unique, 200)) {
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

async function loadProductSupplierLinkSet(productIds: number[]): Promise<Set<string>> {
    const set = new Set<string>();
    const rows = await fetchAllByIds<DirectusRow>(
        PRODUCT_PER_SUPPLIER_COLLECTION,
        "product_id",
        productIds,
        {
            fields: "id,product_id,supplier_id",
            sortField: "id",
        }
    );
    for (const row of rows) {
        const pid = asPositiveInt(row.product_id);
        const sid = asPositiveInt(row.supplier_id);
        if (pid && sid) set.add(`${pid}:${sid}`);
    }
    return set;
}

async function loadPoRegMedianMap(
    productIds: number[]
): Promise<Map<number, { median: string; sampleCount: number }>> {
    const map = new Map<number, { median: string; sampleCount: number }>();
    const uniqueProductIds = Array.from(new Set(productIds.filter((id) => id > 0)));
    if (uniqueProductIds.length === 0) return map;

    const computations = await fetchAll<DirectusRow>(PO_COMPUTATIONS_COLLECTION, {
        filter: { status: { _eq: "FINALIZED" } },
        fields: "id",
        sortField: "id",
    });

    const compIds = computations
        .map((c) => asPositiveInt(c.id))
        .filter((id): id is number => id !== null);
    if (compIds.length === 0) return map;

    const allocs: DirectusRow[] = [];
    for (const prodChunk of chunkArray(uniqueProductIds, 200)) {
        for (const compChunk of chunkArray(compIds, 200)) {
            const batch = await fetchAll<DirectusRow>(PO_ALLOCATIONS_COLLECTION, {
                filter: {
                    _and: [
                        { computation_id: { _in: compChunk } },
                        { product_id: { _in: prodChunk } },
                    ],
                },
                fields: "id,product_id,received_quantity,final_landed_unit_cost",
                sortField: "id",
            });
            allocs.push(...batch);
        }
    }

    const grouped = new Map<number, string[]>();
    for (const row of allocs) {
        const productId = asPositiveInt(row.product_id);
        if (!productId) continue;
        const qty = parseDecimalStrict(row.received_quantity);
        const cost = parseDecimalStrict(row.final_landed_unit_cost);
        if (!qty || qty.compare(0) <= 0 || !cost || cost.compare(0) <= 0) continue;
        const list = grouped.get(productId) || [];
        list.push(cost.toFixed(MONEY_SCALE));
        grouped.set(productId, list);
    }

    for (const [productId, costs] of grouped.entries()) {
        const median = medianOf(costs);
        if (median) {
            map.set(productId, { median, sampleCount: costs.length });
        }
    }
    return map;
}

function mapStoredQuote(row: DirectusRow): StoredQuoteRow | null {
    const id = asPositiveInt(row.id);
    const productId = asPositiveInt(row.product_id);
    const supplierId = asPositiveInt(row.supplier_id);
    const currencyCode = asNullableString(row.currency_code)?.toUpperCase() || null;
    const inputAmount = asMoneyString(row.input_amount);
    const fxRate = asFxRateString(row.fx_rate);
    const phpEquivalent = asMoneyString(row.php_equivalent);
    const effectiveDate = asDateOnly(row.effective_date);
    const status = asQuoteStatus(row.status);
    const updatedAtUtc = asNullableString(row.updated_at) || asNullableString(row.created_at) || "";
    const updatedBy = asPositiveInt(row.updated_by) || asPositiveInt(row.created_by) || 0;

    if (
        !id ||
        !productId ||
        !supplierId ||
        !currencyCode ||
        !inputAmount ||
        !fxRate ||
        !phpEquivalent ||
        !effectiveDate ||
        !status
    ) {
        return null;
    }

    return {
        id,
        productId,
        supplierId,
        currencyCode,
        inputAmount,
        fxRate,
        phpEquivalent,
        effectiveDate,
        status,
        remarks: asNullableString(row.remarks),
        updatedAtUtc,
        updatedBy,
    };
}

async function fetchStoredQuotes(filter?: Record<string, unknown>): Promise<StoredQuoteRow[]> {
    try {
        const liveFilter: Record<string, unknown> = { is_deleted: { _eq: 0 } };
        const combinedFilter: Record<string, unknown> =
            filter && Object.keys(filter).length > 0
                ? { _and: [liveFilter, filter] }
                : liveFilter;
        const rows = await fetchAll<DirectusRow>(QUOTES_COLLECTION, {
            filter: combinedFilter,
            fields: QUOTE_FIELDS,
            sortField: "id",
        });
        const result: StoredQuoteRow[] = [];
        for (const row of rows) {
            if (asBool(row.is_deleted)) continue;
            const mapped = mapStoredQuote(row);
            if (mapped) result.push(mapped);
        }
        return result;
    } catch (error) {
        rethrowTableSetupError(error, QUOTES_COLLECTION);
    }
}

async function fetchItemLandedCostUpdatedMap(productIds?: number[]): Promise<Map<number, string>> {
    const map = new Map<number, string>();
    try {
        const rows = productIds
            ? await fetchAllByIds<DirectusRow>(ITEM_COSTS_COLLECTION, "product_id", productIds, {
                  fields: "product_id,updated_at",
                  sortField: "product_id",
              })
            : await fetchAll<DirectusRow>(ITEM_COSTS_COLLECTION, {
                  fields: "product_id,updated_at",
                  sortField: "product_id",
              });
        for (const row of rows) {
            const productId = asPositiveInt(row.product_id);
            const updatedAt = asNullableString(row.updated_at);
            if (productId && updatedAt) {
                map.set(productId, updatedAt);
            }
        }
        return map;
    } catch (error) {
        rethrowTableSetupError(error, ITEM_COSTS_COLLECTION);
    }
}

function buildItemRow(
    product: ProductMeta & { effectiveProductTypeId: number },
    rawQuotes: StoredQuoteRow[],
    supplierMap: Map<number, SupplierOption>,
    linkSet: Set<string>,
    userNameMap: Map<number, string>,
    poRegMedianMap: Map<number, { median: string; sampleCount: number }>,
    itemCostUpdatedAtUtc?: string | null
): ItemLandedCostRow {
    const quotes: SupplierQuoteRow[] = rawQuotes
        .map((q) => {
            const supplier = supplierMap.get(q.supplierId);
            return {
                id: q.id,
                productId: q.productId,
                supplierId: q.supplierId,
                supplierName: supplier?.name || `Supplier #${q.supplierId}`,
                supplierShortcut: supplier?.shortcut || null,
                isForeign: supplier?.isForeign ?? q.currencyCode !== "PHP",
                isLinkedInMaster: linkSet.has(`${q.productId}:${q.supplierId}`),
                currencyCode: q.currencyCode,
                inputAmount: q.inputAmount,
                fxRate: q.fxRate,
                phpEquivalent: q.phpEquivalent,
                effectiveDate: q.effectiveDate,
                status: q.status,
                remarks: q.remarks,
                updatedAtUtc: q.updatedAtUtc,
                updatedByName: q.updatedBy ? userNameMap.get(q.updatedBy) || "-" : "-",
            };
        })
        .sort((a, b) => {
            if (a.status !== b.status) return a.status === "Active" ? -1 : 1;
            return a.supplierName.localeCompare(b.supplierName);
        });

    const activePhpValues = quotes
        .filter((q) => q.status === "Active")
        .map((q) => q.phpEquivalent);

    const bounds = minMaxDecimal(activePhpValues);
    const spreadPct =
        activePhpValues.length >= 2 && bounds ? spreadPctOf(bounds.min, bounds.max) : null;
    const supplierMedianPhp = medianOf(activePhpValues);
    const supplierMeanPhp = meanOf(activePhpValues);
    const poRef = poRegMedianMap.get(product.productId) || null;
    const poRegMedianPhp = poRef ? poRef.median : null;
    const varianceVsPoPct =
        supplierMedianPhp && poRegMedianPhp
            ? percentChange(supplierMedianPhp, poRegMedianPhp)
            : null;

    let lastUpdatedAtUtc: string | null = null;
    let lastUpdatedTime = -Infinity;
    const considerTimestamp = (candidate: string | null | undefined) => {
        if (!candidate) return;
        const parsed = parseUtc(candidate)?.getTime() ?? -Infinity;
        if (parsed > lastUpdatedTime) {
            lastUpdatedTime = parsed;
            lastUpdatedAtUtc = candidate;
        }
    };
    for (const q of rawQuotes) {
        considerTimestamp(q.updatedAtUtc);
    }
    considerTimestamp(itemCostUpdatedAtUtc);

    return {
        productId: product.productId,
        productCode: product.productCode,
        productName: product.productName,
        productTypeId: product.effectiveProductTypeId,
        productTypeName: product.productTypeName,
        uom: product.uom,
        activeSupplierCount: activePhpValues.length,
        totalQuoteCount: quotes.length,
        minPhp: bounds ? bounds.min : null,
        maxPhp: bounds ? bounds.max : null,
        spreadPct,
        supplierMedianPhp,
        supplierMeanPhp,
        poRegMedianPhp,
        poRegSampleCount: poRef ? poRef.sampleCount : 0,
        varianceVsPoPct,
        lastUpdatedAtUtc,
        quotes,
    };
}

const AUDIT_ACTION_SEARCH_LABELS: Record<AuditActionType, string> = {
    CREATED: "added",
    UPDATED: "updated",
    DEACTIVATED: "deactivated",
    REACTIVATED: "reactivated",
    DELETED: "deleted",
};

function computeKpisFromQuotes(
    eligibleProductIds: Iterable<number>,
    allStoredQuotes: readonly StoredQuoteRow[]
): KpiMetrics {
    const activePhpByProduct = new Map<number, string[]>();
    let eligibleItemCount = 0;
    for (const pid of eligibleProductIds) {
        eligibleItemCount += 1;
        activePhpByProduct.set(pid, []);
    }

    for (const q of allStoredQuotes) {
        if (q.status !== "Active") continue;
        const list = activePhpByProduct.get(q.productId);
        if (list) list.push(q.phpEquivalent);
    }

    let itemsWithActiveQuotesCount = 0;
    let itemsUnderThreeSuppliersCount = 0;
    const spreads: string[] = [];

    for (const values of activePhpByProduct.values()) {
        if (values.length > 0) itemsWithActiveQuotesCount += 1;
        if (values.length < 3) itemsUnderThreeSuppliersCount += 1;
        if (values.length >= 2) {
            const bounds = minMaxDecimal(values);
            const spread = bounds ? spreadPctOf(bounds.min, bounds.max) : null;
            if (spread !== null) spreads.push(spread);
        }
    }

    const multiQuoteItemCount = spreads.length;
    const avgSupplierSpreadPct =
        multiQuoteItemCount > 0
            ? (() => {
                  const mean = meanOf(spreads);
                  const dec = parseDecimalStrict(mean);
                  return dec ? dec.toFixed(2) : null;
              })()
            : null;

    return {
        eligibleItemCount,
        itemsWithActiveQuotesCount,
        coveragePct:
            eligibleItemCount > 0
                ? percentRatio(String(itemsWithActiveQuotesCount), String(eligibleItemCount))
                : null,
        avgSupplierSpreadPct,
        multiQuoteItemCount,
        itemsUnderThreeSuppliersCount,
    };
}

/**
 * Targeted post-mutation reload: fetches PO allocations, supplier links, supplier metadata,
 * and actor names ONLY for the single mutated product while computing KPIs from lightweight
 * live quote rows.
 */
async function reloadSingleItemAndKpis(productId: number): Promise<{
    item: ItemLandedCostRow;
    kpis: KpiMetrics;
    timeZone: string;
}> {
    const [typeMap, timeZone] = await Promise.all([
        loadProductTypeNameMap(),
        loadConfiguredTimeZone(),
    ]);

    const [productsMap, allStoredQuotes] = await Promise.all([
        loadAllEligibleProducts(typeMap),
        fetchStoredQuotes(),
    ]);

    const product = productsMap.get(productId);
    if (!product) {
        throw new RawMaterialsLandedCostError(
            500,
            "REFRESH_FAILED",
            "Changes were saved, but the item could not be reloaded. Please refresh."
        );
    }

    const itemQuotes = allStoredQuotes.filter((q) => q.productId === productId);
    const itemSupplierIds = itemQuotes.map((q) => q.supplierId);
    const itemUserIds = itemQuotes.map((q) => q.updatedBy).filter((id) => id > 0);

    const [linkSet, poRegMedianMap, supplierMap, userNameMap, itemCostUpdatedMap] = await Promise.all([
        loadProductSupplierLinkSet([productId]),
        loadPoRegMedianMap([productId]),
        loadSuppliersByIds(itemSupplierIds),
        loadUserNameMap(itemUserIds),
        fetchItemLandedCostUpdatedMap([productId]),
    ]);

    const item = buildItemRow(
        product,
        itemQuotes,
        supplierMap,
        linkSet,
        userNameMap,
        poRegMedianMap,
        itemCostUpdatedMap.get(productId) ?? null
    );
    const kpis = computeKpisFromQuotes(productsMap.keys(), allStoredQuotes);

    return { item, kpis, timeZone };
}

function computeKpis(allItems: readonly ItemLandedCostRow[]): KpiMetrics {
    const eligibleItemCount = allItems.length;
    const itemsWithActiveQuotesCount = allItems.filter((i) => i.activeSupplierCount > 0).length;
    const itemsUnderThreeSuppliersCount = allItems.filter((i) => i.activeSupplierCount < 3).length;
    const spreads = allItems
        .filter((i) => i.activeSupplierCount >= 2 && i.spreadPct !== null)
        .map((i) => i.spreadPct as string);
    const multiQuoteItemCount = spreads.length;
    const avgSupplierSpreadPct =
        multiQuoteItemCount > 0
            ? (() => {
                  const mean = meanOf(spreads);
                  const dec = parseDecimalStrict(mean);
                  return dec ? dec.toFixed(2) : null;
              })()
            : null;

    return {
        eligibleItemCount,
        itemsWithActiveQuotesCount,
        coveragePct:
            eligibleItemCount > 0
                ? percentRatio(String(itemsWithActiveQuotesCount), String(eligibleItemCount))
                : null,
        avgSupplierSpreadPct,
        multiQuoteItemCount,
        itemsUnderThreeSuppliersCount,
    };
}

export async function listFilterOptions(actor: AuthorizedModuleActor): Promise<FilterOptionsPayload> {
    const [suppliers, currencies, typeMap, timeZone] = await Promise.all([
        loadActiveSuppliers(),
        loadActiveCurrencies(),
        loadProductTypeNameMap(),
        loadConfiguredTimeZone(),
    ]);

    const productTypes = ELIGIBLE_PRODUCT_TYPE_IDS.map((id) => ({
        id,
        name: typeMap.get(id) || "-",
    }));

    return {
        suppliers,
        currencies,
        productTypes,
        timeZone,
        actorName: actor.displayName,
        actorRoleLabel: actor.roleLabel,
    };
}

export type ItemSortBy =
    | "quoted_first"
    | "code_asc"
    | "most_suppliers"
    | "median_desc"
    | "spread_desc"
    | "updated_desc";

export interface ListItemsParams {
    q?: string | null;
    productTypeId?: number | null;
    supplierId?: number | null;
    onlyWithQuotes?: boolean;
    underThreeSuppliers?: boolean;
    sortBy?: string | null;
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
}

function compareItemCode(a: ItemLandedCostRow, b: ItemLandedCostRow): number {
    const codeCmp = a.productCode.localeCompare(b.productCode, undefined, { numeric: true });
    if (codeCmp !== 0) return codeCmp;
    return a.productName.localeCompare(b.productName);
}

function compareNullableDecimalDesc(a: string | null, b: string | null): number {
    const dA = parseDecimalStrict(a);
    const dB = parseDecimalStrict(b);
    if (dA && !dB) return -1;
    if (!dA && dB) return 1;
    if (!dA && !dB) return 0;
    return dB!.compare(dA!);
}

function sortItems(rows: ItemLandedCostRow[], sortByRaw?: string | null): ItemLandedCostRow[] {
    const sortBy = (sortByRaw || "quoted_first").trim().toLowerCase() as ItemSortBy;
    rows.sort((a, b) => {
        switch (sortBy) {
            case "code_asc":
                return compareItemCode(a, b);
            case "most_suppliers":
                if (a.activeSupplierCount !== b.activeSupplierCount) {
                    return b.activeSupplierCount - a.activeSupplierCount;
                }
                return compareItemCode(a, b);
            case "median_desc": {
                const cmp = compareNullableDecimalDesc(a.supplierMedianPhp, b.supplierMedianPhp);
                return cmp !== 0 ? cmp : compareItemCode(a, b);
            }
            case "spread_desc": {
                const cmp = compareNullableDecimalDesc(a.spreadPct, b.spreadPct);
                return cmp !== 0 ? cmp : compareItemCode(a, b);
            }
            case "updated_desc": {
                const tA = a.lastUpdatedAtUtc ? (parseUtc(a.lastUpdatedAtUtc)?.getTime() ?? 0) : 0;
                const tB = b.lastUpdatedAtUtc ? (parseUtc(b.lastUpdatedAtUtc)?.getTime() ?? 0) : 0;
                if (tA !== tB) return tB - tA;
                return compareItemCode(a, b);
            }
            case "quoted_first":
            default: {
                const aQuoted = a.activeSupplierCount > 0 ? 1 : 0;
                const bQuoted = b.activeSupplierCount > 0 ? 1 : 0;
                if (aQuoted !== bQuoted) return bQuoted - aQuoted;
                if (aQuoted && a.activeSupplierCount !== b.activeSupplierCount) {
                    return b.activeSupplierCount - a.activeSupplierCount;
                }
                return compareItemCode(a, b);
            }
        }
    });
    return rows;
}

export async function listItemLandedCosts(params: ListItemsParams): Promise<ItemsListPayload> {
    const [typeMap, timeZone] = await Promise.all([
        loadProductTypeNameMap(),
        loadConfiguredTimeZone(),
    ]);

    const productsMap = await loadAllEligibleProducts(typeMap);
    const eligibleProductIds = Array.from(productsMap.keys());

    const [storedQuotes, linkSet, poRegMedianMap, itemCostUpdatedMap] = await Promise.all([
        fetchStoredQuotes(),
        loadProductSupplierLinkSet(eligibleProductIds),
        loadPoRegMedianMap(eligibleProductIds),
        fetchItemLandedCostUpdatedMap(),
    ]);

    const supplierIds = storedQuotes.map((q) => q.supplierId);
    const userIds = storedQuotes.map((q) => q.updatedBy).filter((id) => id > 0);
    const [supplierMap, userNameMap] = await Promise.all([
        loadSuppliersByIds(supplierIds),
        loadUserNameMap(userIds),
    ]);

    const quotesByProduct = new Map<number, StoredQuoteRow[]>();
    for (const q of storedQuotes) {
        if (!productsMap.has(q.productId)) continue;
        const list = quotesByProduct.get(q.productId) || [];
        list.push(q);
        quotesByProduct.set(q.productId, list);
    }

    const allItems: ItemLandedCostRow[] = Array.from(productsMap.values())
        .map((product) =>
            buildItemRow(
                product,
                quotesByProduct.get(product.productId) || [],
                supplierMap,
                linkSet,
                userNameMap,
                poRegMedianMap,
                itemCostUpdatedMap.get(product.productId) ?? null
            )
        )
        .sort((a, b) => {
            const codeCmp = a.productCode.localeCompare(b.productCode, undefined, { numeric: true });
            if (codeCmp !== 0) return codeCmp;
            return a.productName.localeCompare(b.productName);
        });

    const kpis = computeKpis(allItems);

    const search = (params.q || "").trim().toLowerCase();
    const filtered = allItems.filter((item) => {
        if (params.productTypeId && item.productTypeId !== params.productTypeId) return false;
        if (params.supplierId && !item.quotes.some((q) => q.supplierId === params.supplierId)) {
            return false;
        }
        if (params.onlyWithQuotes && item.activeSupplierCount === 0) return false;
        if (params.underThreeSuppliers && item.activeSupplierCount >= 3) return false;
        if (search) {
            const matchItem =
                item.productCode.toLowerCase().includes(search) ||
                item.productName.toLowerCase().includes(search) ||
                item.uom.toLowerCase().includes(search);
            const matchSupplier = item.quotes.some(
                (q) =>
                    q.supplierName.toLowerCase().includes(search) ||
                    (q.supplierShortcut || "").toLowerCase().includes(search)
            );
            if (!matchItem && !matchSupplier) return false;
        }
        return true;
    });

    sortItems(filtered, params.sortBy);

    if (params.exportAll) {
        return {
            items: filtered,
            totalItems: filtered.length,
            page: 1,
            pageSize: Math.max(filtered.length, 1),
            kpis,
            timeZone,
        };
    }

    const pageSize = Math.max(1, Math.min(params.pageSize ?? 20, 100));
    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const page = Math.max(1, Math.min(params.page ?? 1, totalPages));
    const start = (page - 1) * pageSize;

    return {
        items: filtered.slice(start, start + pageSize),
        totalItems,
        page,
        pageSize,
        kpis,
        timeZone,
    };
}

export interface ListAuditParams {
    productId: number;
    actionType?: string | null;
    q?: string | null;
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
}

export async function listAuditLog(params: ListAuditParams): Promise<AuditLogPayload> {
    const productId = asPositiveInt(params.productId);
    if (!productId) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_PRODUCT_ID",
            "A valid productId is required to view audit history."
        );
    }

    const timeZone = await loadConfiguredTimeZone();

    const filterParts: Record<string, unknown>[] = [{ product_id: { _eq: productId } }];
    if (params.actionType) {
        const normalizedAction = asAuditActionType(params.actionType);
        if (normalizedAction) filterParts.push({ action_type: { _eq: normalizedAction } });
    }

    let rawRows: DirectusRow[];
    try {
        rawRows = await fetchAll<DirectusRow>(HISTORY_COLLECTION, {
            filter:
                filterParts.length === 0
                    ? undefined
                    : filterParts.length === 1
                      ? filterParts[0]
                      : { _and: filterParts },
            fields: HISTORY_FIELDS,
            sortField: "id",
        });
    } catch (error) {
        rethrowTableSetupError(error, HISTORY_COLLECTION);
    }

    // Sort newest first by created_at DESC, id DESC
    rawRows.sort((a, b) => {
        const tA = parseUtc(a.created_at)?.getTime() ?? 0;
        const tB = parseUtc(b.created_at)?.getTime() ?? 0;
        if (tA !== tB) return tB - tA;
        return (asPositiveInt(b.id) ?? 0) - (asPositiveInt(a.id) ?? 0);
    });

    const productIds = rawRows
        .map((r) => asPositiveInt(r.product_id))
        .filter((id): id is number => id !== null);
    const supplierIds = rawRows
        .map((r) => asPositiveInt(r.supplier_id))
        .filter((id): id is number => id !== null);
    const actorIds = rawRows
        .map((r) => asPositiveInt(r.actor_id))
        .filter((id): id is number => id !== null);

    const [productMap, supplierMap, userNameMap] = await Promise.all([
        loadProductsByIds(productIds),
        loadSuppliersByIds(supplierIds),
        loadUserNameMap(actorIds),
    ]);

    const mapped: AuditLogRow[] = [];
    for (const row of rawRows) {
        const id = asPositiveInt(row.id);
        const supplierLandedCostId = asPositiveInt(row.supplier_landed_cost_id);
        const productId = asPositiveInt(row.product_id);
        const supplierId = asPositiveInt(row.supplier_id);
        const actionType = asAuditActionType(row.action_type);
        const newCurrencyCode = asNullableString(row.new_currency_code)?.toUpperCase() || null;
        const newInputAmount = asMoneyString(row.new_input_amount);
        const newFxRate = asFxRateString(row.new_fx_rate);
        const newPhpEquivalent = asMoneyString(row.new_php_equivalent);
        const newEffectiveDate = asDateOnly(row.new_effective_date);
        const newStatus = asQuoteStatus(row.new_status);
        const actorId = asPositiveInt(row.actor_id);
        const createdAtUtc = asNullableString(row.created_at);

        if (
            !id ||
            !supplierLandedCostId ||
            !productId ||
            !supplierId ||
            !actionType ||
            !newCurrencyCode ||
            !newInputAmount ||
            !newFxRate ||
            !newPhpEquivalent ||
            !newEffectiveDate ||
            !newStatus ||
            !actorId ||
            !createdAtUtc
        ) {
            continue;
        }

        const product = productMap.get(productId);
        const supplier = supplierMap.get(supplierId);
        mapped.push({
            id,
            supplierLandedCostId,
            productId,
            productCode: product?.productCode || "-",
            productName: product?.productName || `Item #${productId}`,
            supplierId,
            supplierName: supplier?.name || `Supplier #${supplierId}`,
            supplierShortcut: supplier?.shortcut || null,
            actionType,
            oldCurrencyCode: asNullableString(row.old_currency_code)?.toUpperCase() || null,
            newCurrencyCode,
            oldInputAmount: asMoneyString(row.old_input_amount),
            newInputAmount,
            oldFxRate: asFxRateString(row.old_fx_rate),
            newFxRate,
            oldPhpEquivalent: asMoneyString(row.old_php_equivalent),
            newPhpEquivalent,
            oldEffectiveDate: asDateOnly(row.old_effective_date),
            newEffectiveDate,
            oldStatus: asQuoteStatus(row.old_status),
            newStatus,
            oldRemarks: asNullableString(row.old_remarks),
            newRemarks: asNullableString(row.new_remarks),
            oldItemMedianPhp: asMoneyString(row.old_item_median_php),
            newItemMedianPhp: asMoneyString(row.new_item_median_php),
            actorId,
            actorName: userNameMap.get(actorId) || "-",
            createdAtUtc,
        });
    }

    const search = (params.q || "").trim().toLowerCase();
    const filtered = search
        ? mapped.filter((row) => {
              return (
                  row.productCode.toLowerCase().includes(search) ||
                  row.productName.toLowerCase().includes(search) ||
                  row.supplierName.toLowerCase().includes(search) ||
                  (row.supplierShortcut || "").toLowerCase().includes(search) ||
                  row.actorName.toLowerCase().includes(search) ||
                  (row.newRemarks || "").toLowerCase().includes(search) ||
                  (row.oldRemarks || "").toLowerCase().includes(search) ||
                  row.actionType.toLowerCase().includes(search) ||
                  AUDIT_ACTION_SEARCH_LABELS[row.actionType].includes(search)
              );
          })
        : mapped;

    if (params.exportAll) {
        return {
            rows: filtered,
            totalRows: filtered.length,
            page: 1,
            pageSize: Math.max(filtered.length, 1),
            timeZone,
        };
    }

    const pageSize = Math.max(1, Math.min(params.pageSize ?? 20, 100));
    const totalRows = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    const page = Math.max(1, Math.min(params.page ?? 1, totalPages));
    const start = (page - 1) * pageSize;

    return {
        rows: filtered.slice(start, start + pageSize),
        totalRows,
        page,
        pageSize,
        timeZone,
    };
}

interface NormalizedQuoteLine {
    id: number | null;
    supplierId: number;
    currencyCode: string;
    inputAmount: string;
    fxRate: string;
    phpEquivalent: string;
    effectiveDate: string;
    status: QuoteStatus;
    remarks: string | null;
    expectedUpdatedAtUtc: string | null;
}

function normalizeAndValidateQuoteLine(
    line: SaveQuoteLineInput,
    rowIndex: number
): NormalizedQuoteLine {
    const label = `Quote row #${rowIndex + 1}`;
    const supplierId = asPositiveInt(line.supplierId);
    if (!supplierId) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_SUPPLIER",
            `${label}: Please select a valid supplier.`
        );
    }

    const currencyCode = (line.currencyCode || "").trim().toUpperCase();
    if (!CURRENCY_CODE_RE.test(currencyCode)) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_CURRENCY",
            `${label}: Please select a valid 3-letter currency code.`
        );
    }

    const amountDec = parseDecimalStrict(line.inputAmount);
    if (!amountDec || amountDec.compare(0) <= 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_INPUT_AMOUNT",
            `${label}: Input amount must be a number greater than 0.`
        );
    }
    const inputAmount = amountDec.toFixed(MONEY_SCALE);
    const roundedAmountDec = parseDecimalStrict(inputAmount)!;
    if (roundedAmountDec.compare(0) <= 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_INPUT_AMOUNT",
            `${label}: Input amount rounds to 0.0000. Enter at least 0.0001.`
        );
    }
    if (roundedAmountDec.compare(MAX_MONEY_DECIMAL) > 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "INPUT_AMOUNT_OUT_OF_RANGE",
            `${label}: Input amount exceeds the maximum allowed value (${MAX_MONEY_DECIMAL}).`
        );
    }

    let fxRate: string;
    if (currencyCode === "PHP") {
        fxRate = "1.000000";
    } else {
        const rateDec = parseDecimalStrict(line.fxRate);
        if (!rateDec || rateDec.compare(0) <= 0) {
            throw new RawMaterialsLandedCostError(
                400,
                "INVALID_FX_RATE",
                `${label}: Exchange rate for ${currencyCode} must be a number greater than 0.`
            );
        }
        fxRate = rateDec.toFixed(FX_RATE_SCALE);
        const roundedFxDec = parseDecimalStrict(fxRate)!;
        if (roundedFxDec.compare(0) <= 0) {
            throw new RawMaterialsLandedCostError(
                400,
                "INVALID_FX_RATE",
                `${label}: Exchange rate for ${currencyCode} rounds to 0.000000. Enter at least 0.000001.`
            );
        }
        if (roundedFxDec.compare(MAX_FX_RATE_DECIMAL) > 0) {
            throw new RawMaterialsLandedCostError(
                400,
                "FX_RATE_OUT_OF_RANGE",
                `${label}: Exchange rate exceeds the maximum allowed value (${MAX_FX_RATE_DECIMAL}).`
            );
        }
    }

    const phpEquivalent = computePhpEquivalent(inputAmount, fxRate);
    const phpDec = phpEquivalent ? parseDecimalStrict(phpEquivalent) : null;
    if (!phpEquivalent || !phpDec || phpDec.compare(0) <= 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_PHP_EQUIVALENT",
            `${label}: Computed PHP equivalent must be greater than 0.`
        );
    }
    if (phpDec.compare(MAX_MONEY_DECIMAL) > 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "PHP_EQUIVALENT_OUT_OF_RANGE",
            `${label}: Computed PHP equivalent exceeds the maximum allowed value (${MAX_MONEY_DECIMAL}).`
        );
    }

    const effectiveDate = asDateOnly(line.effectiveDate);
    if (!effectiveDate) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_EFFECTIVE_DATE",
            `${label}: Effective date is required (YYYY-MM-DD).`
        );
    }

    const status = asQuoteStatus(line.status);
    if (!status) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_STATUS",
            `${label}: Status must be Active or Inactive.`
        );
    }

    const remarksRaw = typeof line.remarks === "string" ? line.remarks.trim() : "";
    if (remarksRaw.length > 500) {
        throw new RawMaterialsLandedCostError(
            400,
            "REMARKS_TOO_LONG",
            `${label}: Remarks cannot exceed 500 characters.`
        );
    }

    return {
        id: line.id ? asPositiveInt(line.id) : null,
        supplierId,
        currencyCode,
        inputAmount,
        fxRate,
        phpEquivalent,
        effectiveDate,
        status,
        remarks: remarksRaw.length > 0 ? remarksRaw : null,
        expectedUpdatedAtUtc: asNullableString(line.expectedUpdatedAtUtc),
    };
}

function isSameQuote(existing: StoredQuoteRow, next: NormalizedQuoteLine): boolean {
    return (
        existing.currencyCode === next.currencyCode &&
        existing.inputAmount === next.inputAmount &&
        existing.fxRate === next.fxRate &&
        existing.phpEquivalent === next.phpEquivalent &&
        existing.effectiveDate === next.effectiveDate &&
        existing.status === next.status &&
        (existing.remarks ?? null) === (next.remarks ?? null)
    );
}

async function ensureProductSupplierLinks(
    productId: number,
    supplierIds: number[]
): Promise<void> {
    const existingSet = await loadProductSupplierLinkSet([productId]);
    const uniqueSuppliers = Array.from(new Set(supplierIds));
    for (const supplierId of uniqueSuppliers) {
        if (existingSet.has(`${productId}:${supplierId}`)) continue;
        try {
            await directusRequest<DirectusRow>(`/items/${PRODUCT_PER_SUPPLIER_COLLECTION}`, {
                method: "POST",
                body: JSON.stringify({
                    product_id: productId,
                    supplier_id: supplierId,
                    price_changeable: 0,
                }),
            });
            existingSet.add(`${productId}:${supplierId}`);
        } catch (error) {
            if (
                error instanceof RawMaterialsLandedCostError &&
                (error.code === "RECORD_NOT_UNIQUE" || error.status === 409)
            ) {
                continue;
            }
            throw error;
        }
    }
}

async function hasItemLandedCostRow(productId: number): Promise<boolean> {
    try {
        const params = new URLSearchParams({
            filter: JSON.stringify({ product_id: { _eq: productId } }),
            fields: "product_id",
            limit: "1",
        });
        const res = await directusRequest<DirectusRow[]>(
            `/items/${ITEM_COSTS_COLLECTION}?${params.toString()}`
        );
        return Array.isArray(res.data) && res.data.length > 0;
    } catch (error) {
        rethrowTableSetupError(error, ITEM_COSTS_COLLECTION);
    }
}

async function upsertItemLandedCost(params: {
    productId: number;
    activeQuoteCount: number;
    landedUnitCostPhp: string | null;
    lastHistoryId: number | null;
    actorId: number;
    nowUtc: string;
}): Promise<void> {
    const exists = await hasItemLandedCostRow(params.productId);
    const payload: Record<string, unknown> = {
        active_quote_count: params.activeQuoteCount,
        landed_unit_cost_php: params.activeQuoteCount > 0 ? params.landedUnitCostPhp : null,
        updated_by: params.actorId,
        updated_at: params.nowUtc,
    };
    if (params.lastHistoryId) {
        payload.last_history_id = params.lastHistoryId;
    }

    try {
        if (exists) {
            await directusRequest<DirectusRow>(
                `/items/${ITEM_COSTS_COLLECTION}/${params.productId}`,
                {
                    method: "PATCH",
                    body: JSON.stringify(payload),
                }
            );
        } else {
            await directusRequest<DirectusRow>(`/items/${ITEM_COSTS_COLLECTION}`, {
                method: "POST",
                body: JSON.stringify({
                    product_id: params.productId,
                    ...payload,
                    last_history_id: params.lastHistoryId ?? null,
                    created_at: params.nowUtc,
                }),
            });
        }
    } catch (error) {
        rethrowTableSetupError(error, ITEM_COSTS_COLLECTION);
    }
}

async function upsertItemLandedCostWithRetry(params: {
    productId: number;
    activeQuoteCount: number;
    landedUnitCostPhp: string | null;
    lastHistoryId: number | null;
    actorId: number;
    nowUtc: string;
}): Promise<void> {
    try {
        await upsertItemLandedCost(params);
    } catch {
        await upsertItemLandedCost(params);
    }
}

export async function addSupplierQuote(
    input: { productId: number; quote: AddSupplierQuoteInput },
    actor: AuthorizedModuleActor
): Promise<AddSupplierQuoteResult> {
    const productId = asPositiveInt(input.productId);
    if (!productId) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_PRODUCT_ID",
            "A valid product ID is required."
        );
    }

    const line = normalizeAndValidateQuoteLine(
        {
            id: null,
            supplierId: input.quote.supplierId,
            currencyCode: input.quote.currencyCode,
            inputAmount: input.quote.inputAmount,
            fxRate: input.quote.fxRate,
            effectiveDate: input.quote.effectiveDate,
            status: "Active",
            remarks: input.quote.remarks ?? null,
        },
        0
    );

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(
            500,
            "UTC_FORMAT_FAILED",
            "Failed to generate UTC save timestamp."
        );
    }

    const [eligibleProducts, activeSuppliers, existingRows] = await Promise.all([
        loadAllEligibleProducts(),
        loadActiveSuppliers(),
        fetchStoredQuotes({ product_id: { _eq: productId } }),
    ]);

    const product = eligibleProducts.get(productId);
    if (!product) {
        throw new RawMaterialsLandedCostError(
            404,
            "PRODUCT_NOT_ELIGIBLE",
            "Selected item is not an active Raw Material or Packaging Item."
        );
    }

    if (existingRows.some((r) => r.supplierId === line.supplierId)) {
        throw new RawMaterialsLandedCostError(
            409,
            "SUPPLIER_ALREADY_EXISTS",
            "This supplier already has a quote for this item. Edit or reactivate the existing row instead."
        );
    }

    if (!activeSuppliers.some((s) => s.id === line.supplierId)) {
        throw new RawMaterialsLandedCostError(
            400,
            "INACTIVE_SUPPLIER",
            `Supplier #${line.supplierId} is not active and cannot be added.`
        );
    }

    const oldActivePhp = existingRows
        .filter((r) => r.status === "Active")
        .map((r) => r.phpEquivalent);
    const oldItemMedianPhp = medianOf(oldActivePhp);

    const newActivePhp = [...oldActivePhp, line.phpEquivalent];
    const newItemMedianPhp = medianOf(newActivePhp);

    await ensureProductSupplierLinks(productId, [line.supplierId]);

    let createdRow: DirectusRow;
    try {
        const res = await directusRequest<DirectusRow>(`/items/${QUOTES_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify({
                product_id: productId,
                supplier_id: line.supplierId,
                currency_code: line.currencyCode,
                input_amount: line.inputAmount,
                fx_rate: line.fxRate,
                php_equivalent: line.phpEquivalent,
                effective_date: line.effectiveDate,
                status: "Active",
                remarks: line.remarks,
                is_deleted: 0,
                created_by: actor.userId,
                created_at: nowUtc,
                updated_by: actor.userId,
                updated_at: nowUtc,
            }),
        });
        createdRow = res.data;
    } catch (error) {
        if (
            error instanceof RawMaterialsLandedCostError &&
            (error.code === "RECORD_NOT_UNIQUE" || error.status === 409)
        ) {
            throw new RawMaterialsLandedCostError(
                409,
                "SUPPLIER_ALREADY_EXISTS",
                "This supplier already has a quote for this item. Please refresh and edit the existing row instead."
            );
        }
        rethrowTableSetupError(error, QUOTES_COLLECTION);
    }

    const createdId = asPositiveInt(createdRow?.id);
    if (!createdId) {
        throw new RawMaterialsLandedCostError(
            503,
            "QUOTE_CREATE_NO_ID",
            "Quote was saved but no record ID was returned."
        );
    }

    let historyId: number | null = null;
    try {
        const histRes = await directusRequest<DirectusRow>(`/items/${HISTORY_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify({
                supplier_landed_cost_id: createdId,
                product_id: productId,
                supplier_id: line.supplierId,
                action_type: "CREATED",
                old_currency_code: null,
                new_currency_code: line.currencyCode,
                old_input_amount: null,
                new_input_amount: line.inputAmount,
                old_fx_rate: null,
                new_fx_rate: line.fxRate,
                old_php_equivalent: null,
                new_php_equivalent: line.phpEquivalent,
                old_effective_date: null,
                new_effective_date: line.effectiveDate,
                old_status: null,
                new_status: "Active",
                old_remarks: null,
                new_remarks: line.remarks,
                old_item_median_php: oldItemMedianPhp,
                new_item_median_php: newItemMedianPhp,
                actor_id: actor.userId,
                created_at: nowUtc,
            }),
        });
        historyId = asPositiveInt(histRes.data?.id);
    } catch (error) {
        await upsertItemLandedCostWithRetry({
            productId,
            activeQuoteCount: newActivePhp.length,
            landedUnitCostPhp: newItemMedianPhp,
            lastHistoryId: null,
            actorId: actor.userId,
            nowUtc,
        }).catch((syncError) => {
            console.error(
                "[Raw Materials Landed Cost] Failed to sync item summary after history error:",
                syncError
            );
        });
        rethrowTableSetupError(error, HISTORY_COLLECTION);
    }

    await upsertItemLandedCostWithRetry({
        productId,
        activeQuoteCount: newActivePhp.length,
        landedUnitCostPhp: newItemMedianPhp,
        lastHistoryId: historyId,
        actorId: actor.userId,
        nowUtc,
    });

    const refreshed = await reloadSingleItemAndKpis(productId);

    return {
        item: refreshed.item,
        kpis: refreshed.kpis,
        addedQuoteId: createdId,
        savedAtUtc: nowUtc,
        timeZone: refreshed.timeZone,
    };
}

export async function softDeleteSupplierQuote(
    input: { productId: number; quoteId: number; reason: string },
    actor: AuthorizedModuleActor
): Promise<SoftDeleteQuoteResult> {
    const productId = asPositiveInt(input.productId);
    const quoteId = asPositiveInt(input.quoteId);
    const trimmedReason = typeof input.reason === "string" ? input.reason.trim() : "";

    if (!productId) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_PRODUCT_ID",
            "A valid product ID is required."
        );
    }
    if (!quoteId) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_QUOTE_ID",
            "A valid supplier quote ID is required."
        );
    }
    if (trimmedReason.length < 3 || trimmedReason.length > 500) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_DELETE_REASON",
            "Please provide a delete reason between 3 and 500 characters."
        );
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(
            500,
            "UTC_FORMAT_FAILED",
            "Failed to generate UTC delete timestamp."
        );
    }

    const [eligibleProducts, existingRows] = await Promise.all([
        loadAllEligibleProducts(),
        fetchStoredQuotes({ product_id: { _eq: productId } }),
    ]);

    if (!eligibleProducts.get(productId)) {
        throw new RawMaterialsLandedCostError(
            404,
            "PRODUCT_NOT_ELIGIBLE",
            "Selected item is not an active Raw Material or Packaging Item."
        );
    }

    const existing = existingRows.find((r) => r.id === quoteId);
    if (!existing) {
        throw new RawMaterialsLandedCostError(
            404,
            "QUOTE_NOT_FOUND",
            "Quote not found or has already been removed."
        );
    }

    const oldActivePhp = existingRows
        .filter((r) => r.status === "Active")
        .map((r) => r.phpEquivalent);
    const oldItemMedianPhp = medianOf(oldActivePhp);

    const newActivePhp = existingRows
        .filter((r) => r.id !== existing.id && r.status === "Active")
        .map((r) => r.phpEquivalent);
    const newItemMedianPhp = medianOf(newActivePhp);

    try {
        await directusRequest<DirectusRow>(`/items/${QUOTES_COLLECTION}/${existing.id}`, {
            method: "PATCH",
            body: JSON.stringify({
                is_deleted: 1,
                status: "Inactive",
                deleted_at: nowUtc,
                deleted_by: actor.userId,
                delete_reason: trimmedReason,
                updated_by: actor.userId,
                updated_at: nowUtc,
            }),
        });
    } catch (error) {
        rethrowTableSetupError(error, QUOTES_COLLECTION);
    }

    let historyId: number | null = null;
    try {
        const histRes = await directusRequest<DirectusRow>(`/items/${HISTORY_COLLECTION}`, {
            method: "POST",
            body: JSON.stringify({
                supplier_landed_cost_id: existing.id,
                product_id: productId,
                supplier_id: existing.supplierId,
                action_type: "DELETED",
                old_currency_code: existing.currencyCode,
                new_currency_code: existing.currencyCode,
                old_input_amount: existing.inputAmount,
                new_input_amount: existing.inputAmount,
                old_fx_rate: existing.fxRate,
                new_fx_rate: existing.fxRate,
                old_php_equivalent: existing.phpEquivalent,
                new_php_equivalent: existing.phpEquivalent,
                old_effective_date: existing.effectiveDate,
                new_effective_date: existing.effectiveDate,
                old_status: existing.status,
                new_status: "Inactive",
                old_remarks: existing.remarks,
                new_remarks: trimmedReason,
                old_item_median_php: oldItemMedianPhp,
                new_item_median_php: newItemMedianPhp,
                actor_id: actor.userId,
                created_at: nowUtc,
            }),
        });
        historyId = asPositiveInt(histRes.data?.id);
    } catch (error) {
        await upsertItemLandedCostWithRetry({
            productId,
            activeQuoteCount: newActivePhp.length,
            landedUnitCostPhp: newItemMedianPhp,
            lastHistoryId: null,
            actorId: actor.userId,
            nowUtc,
        }).catch((syncError) => {
            console.error(
                "[Raw Materials Landed Cost] Failed to sync item summary after delete history error:",
                syncError
            );
        });
        rethrowTableSetupError(error, HISTORY_COLLECTION);
    }

    await upsertItemLandedCostWithRetry({
        productId,
        activeQuoteCount: newActivePhp.length,
        landedUnitCostPhp: newItemMedianPhp,
        lastHistoryId: historyId,
        actorId: actor.userId,
        nowUtc,
    });

    const refreshed = await reloadSingleItemAndKpis(productId);

    return {
        item: refreshed.item,
        kpis: refreshed.kpis,
        deletedQuoteId: existing.id,
        savedAtUtc: nowUtc,
        timeZone: refreshed.timeZone,
    };
}

export async function saveItemQuotes(
    input: { productId: number; quotes: SaveQuoteLineInput[] },
    actor: AuthorizedModuleActor
): Promise<SaveItemQuotesResult> {
    const productId = asPositiveInt(input.productId);
    if (!productId) {
        throw new RawMaterialsLandedCostError(
            400,
            "INVALID_PRODUCT_ID",
            "A valid product ID is required."
        );
    }

    if (!Array.isArray(input.quotes) || input.quotes.length === 0) {
        throw new RawMaterialsLandedCostError(
            400,
            "EMPTY_QUOTES",
            "Add at least one supplier quote before saving."
        );
    }

    const normalizedLines = input.quotes.map((line, index) =>
        normalizeAndValidateQuoteLine(line, index)
    );

    const seenSuppliers = new Set<number>();
    for (const line of normalizedLines) {
        if (seenSuppliers.has(line.supplierId)) {
            throw new RawMaterialsLandedCostError(
                400,
                "DUPLICATE_SUPPLIER",
                "Each supplier can only have one quote per item."
            );
        }
        seenSuppliers.add(line.supplierId);
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new RawMaterialsLandedCostError(
            500,
            "UTC_FORMAT_FAILED",
            "Failed to generate UTC save timestamp."
        );
    }

    const [eligibleProducts, activeSuppliers, existingRows] = await Promise.all([
        loadAllEligibleProducts(),
        loadActiveSuppliers(),
        fetchStoredQuotes({ product_id: { _eq: productId } }),
    ]);

    const product = eligibleProducts.get(productId);
    if (!product) {
        throw new RawMaterialsLandedCostError(
            404,
            "PRODUCT_NOT_ELIGIBLE",
            "Selected item is not an active Raw Material or Packaging Item."
        );
    }

    const existingById = new Map<number, StoredQuoteRow>();
    const existingBySupplierId = new Map<number, StoredQuoteRow>();
    for (const row of existingRows) {
        existingById.set(row.id, row);
        existingBySupplierId.set(row.supplierId, row);
    }

    // Concurrency guard: if DB quotes differ from submitted set, another user added/changed quotes
    const submittedSupplierIds = new Set(normalizedLines.map((l) => l.supplierId));
    for (const existing of existingRows) {
        if (!submittedSupplierIds.has(existing.supplierId)) {
            throw new RawMaterialsLandedCostError(
                409,
                "CONCURRENT_MODIFICATION",
                "Another user added or changed supplier quotes for this item. Please refresh and try again."
            );
        }
    }

    const activeSupplierIdSet = new Set(activeSuppliers.map((s) => s.id));
    for (const line of normalizedLines) {
        const alreadyExistsOnItem = existingBySupplierId.has(line.supplierId);
        if (!alreadyExistsOnItem && !activeSupplierIdSet.has(line.supplierId)) {
            throw new RawMaterialsLandedCostError(
                400,
                "INACTIVE_SUPPLIER",
                `Supplier #${line.supplierId} is not active and cannot be added.`
            );
        }
    }

    const oldActivePhp = existingRows
        .filter((r) => r.status === "Active")
        .map((r) => r.phpEquivalent);
    const oldItemMedianPhp = medianOf(oldActivePhp);

    const newActivePhp = normalizedLines
        .filter((l) => l.status === "Active")
        .map((l) => l.phpEquivalent);
    const newItemMedianPhp = medianOf(newActivePhp);

    const toUpdate: Array<{ existing: StoredQuoteRow; next: NormalizedQuoteLine; actionType: AuditActionType }> = [];

    for (const line of normalizedLines) {
        const existing =
            (line.id ? existingById.get(line.id) : undefined) ||
            existingBySupplierId.get(line.supplierId);
        if (!existing) {
            if (line.id !== null) {
                throw new RawMaterialsLandedCostError(
                    409,
                    "CONCURRENT_MODIFICATION",
                    "One of the quotes was removed by another user. Please refresh and try again."
                );
            }
            throw new RawMaterialsLandedCostError(
                400,
                "USE_ADD_QUOTE_ACTION",
                'Use "+ Add Quote" to add a new supplier quote.'
            );
        }
        if (!isSameQuote(existing, line)) {
            if (line.expectedUpdatedAtUtc) {
                const expectedTime = parseUtc(line.expectedUpdatedAtUtc)?.getTime();
                const currentTime = parseUtc(existing.updatedAtUtc)?.getTime();
                const isMismatch =
                    expectedTime !== undefined && currentTime !== undefined
                        ? expectedTime !== currentTime
                        : line.expectedUpdatedAtUtc.trim() !== existing.updatedAtUtc.trim();
                if (isMismatch) {
                    throw new RawMaterialsLandedCostError(
                        409,
                        "CONCURRENT_MODIFICATION",
                        "This supplier quote was updated by another user while you were editing. Please refresh and try again."
                    );
                }
            }
            let actionType: AuditActionType = "UPDATED";
            if (existing.status === "Active" && line.status === "Inactive") {
                actionType = "DEACTIVATED";
            } else if (existing.status === "Inactive" && line.status === "Active") {
                actionType = "REACTIVATED";
            }
            toUpdate.push({ existing, next: line, actionType });
        }
    }

    const changedCount = toUpdate.length;
    let lastHistoryId: number | null = null;
    if (changedCount > 0) {
        // Ensure all referenced suppliers exist in product_per_supplier
        const suppliersToLink = toUpdate.map((u) => u.next.supplierId);
        await ensureProductSupplierLinks(productId, suppliersToLink);

        for (const { existing, next, actionType } of toUpdate) {
            try {
                await directusRequest<DirectusRow>(`/items/${QUOTES_COLLECTION}/${existing.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                        currency_code: next.currencyCode,
                        input_amount: next.inputAmount,
                        fx_rate: next.fxRate,
                        php_equivalent: next.phpEquivalent,
                        effective_date: next.effectiveDate,
                        status: next.status,
                        remarks: next.remarks,
                        updated_by: actor.userId,
                        updated_at: nowUtc,
                    }),
                });
            } catch (error) {
                rethrowTableSetupError(error, QUOTES_COLLECTION);
            }

            try {
                const histRes = await directusRequest<DirectusRow>(`/items/${HISTORY_COLLECTION}`, {
                    method: "POST",
                    body: JSON.stringify({
                        supplier_landed_cost_id: existing.id,
                        product_id: productId,
                        supplier_id: next.supplierId,
                        action_type: actionType,
                        old_currency_code: existing.currencyCode,
                        new_currency_code: next.currencyCode,
                        old_input_amount: existing.inputAmount,
                        new_input_amount: next.inputAmount,
                        old_fx_rate: existing.fxRate,
                        new_fx_rate: next.fxRate,
                        old_php_equivalent: existing.phpEquivalent,
                        new_php_equivalent: next.phpEquivalent,
                        old_effective_date: existing.effectiveDate,
                        new_effective_date: next.effectiveDate,
                        old_status: existing.status,
                        new_status: next.status,
                        old_remarks: existing.remarks,
                        new_remarks: next.remarks,
                        old_item_median_php: oldItemMedianPhp,
                        new_item_median_php: newItemMedianPhp,
                        actor_id: actor.userId,
                        created_at: nowUtc,
                    }),
                });
                const histId = asPositiveInt(histRes.data?.id);
                if (histId) lastHistoryId = histId;
            } catch (error) {
                await upsertItemLandedCostWithRetry({
                    productId,
                    activeQuoteCount: newActivePhp.length,
                    landedUnitCostPhp: newItemMedianPhp,
                    lastHistoryId,
                    actorId: actor.userId,
                    nowUtc,
                }).catch((syncError) => {
                    console.error(
                        "[Raw Materials Landed Cost] Failed to sync item summary after save history error:",
                        syncError
                    );
                });
                rethrowTableSetupError(error, HISTORY_COLLECTION);
            }
        }

        await upsertItemLandedCostWithRetry({
            productId,
            activeQuoteCount: newActivePhp.length,
            landedUnitCostPhp: newItemMedianPhp,
            lastHistoryId,
            actorId: actor.userId,
            nowUtc,
        });
    } else {
        // Backfill missing mm_rm_item_landed_costs row for previously saved items
        const hasSummary = await hasItemLandedCostRow(productId);
        if (!hasSummary && existingRows.length > 0) {
            await upsertItemLandedCost({
                productId,
                activeQuoteCount: newActivePhp.length,
                landedUnitCostPhp: newItemMedianPhp,
                lastHistoryId: null,
                actorId: actor.userId,
                nowUtc,
            });
        }
    }

    // Recompute refreshed item + KPIs (targeted single-product lookup)
    const refreshed = await reloadSingleItemAndKpis(productId);

    return {
        item: refreshed.item,
        kpis: refreshed.kpis,
        changedCount,
        savedAtUtc: nowUtc,
        timeZone: refreshed.timeZone,
    };
}
