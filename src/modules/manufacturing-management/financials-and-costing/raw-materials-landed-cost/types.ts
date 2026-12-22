export const RAW_MATERIAL_PRODUCT_TYPE_ID = 389;
export const PACKAGING_PRODUCT_TYPE_ID = 390;

export type QuoteStatus = "Active" | "Inactive";
export type AuditActionType =
    | "CREATED"
    | "UPDATED"
    | "DEACTIVATED"
    | "REACTIVATED"
    | "DELETED";

export interface SupplierOption {
    id: number;
    name: string;
    shortcut: string | null;
    isForeign: boolean;
    defaultCurrency: string | null;
}

export interface CurrencyOption {
    currencyCode: string;
    currencyName: string;
    symbol: string | null;
    exchangeRate: string | null;
    effectiveDate: string | null;
}

export interface FilterOptionsPayload {
    suppliers: SupplierOption[];
    currencies: CurrencyOption[];
    productTypes: Array<{ id: number; name: string }>;
    timeZone: string;
    actorName: string;
    actorRoleLabel: string;
}

export interface SupplierQuoteRow {
    id: number;
    productId: number;
    supplierId: number;
    supplierName: string;
    supplierShortcut: string | null;
    isForeign: boolean;
    isLinkedInMaster: boolean;
    currencyCode: string;
    inputAmount: string;
    fxRate: string;
    phpEquivalent: string;
    effectiveDate: string;
    status: QuoteStatus;
    remarks: string | null;
    updatedAtUtc: string;
    updatedByName: string;
}

export interface ItemLandedCostRow {
    productId: number;
    productCode: string;
    productName: string;
    productTypeId: number;
    productTypeName: string;
    uom: string;
    activeSupplierCount: number;
    totalQuoteCount: number;
    minPhp: string | null;
    maxPhp: string | null;
    spreadPct: string | null;
    supplierMedianPhp: string | null;
    supplierMeanPhp: string | null;
    poRegMedianPhp: string | null;
    poRegSampleCount: number;
    varianceVsPoPct: string | null;
    lastUpdatedAtUtc: string | null;
    quotes: SupplierQuoteRow[];
}

export interface KpiMetrics {
    eligibleItemCount: number;
    itemsWithActiveQuotesCount: number;
    coveragePct: string | null;
    avgSupplierSpreadPct: string | null;
    multiQuoteItemCount: number;
    itemsUnderThreeSuppliersCount: number;
}

export interface ItemsListPayload {
    items: ItemLandedCostRow[];
    totalItems: number;
    page: number;
    pageSize: number;
    kpis: KpiMetrics;
    timeZone: string;
}

export interface AuditLogRow {
    id: number;
    supplierLandedCostId: number;
    productId: number;
    productCode: string;
    productName: string;
    supplierId: number;
    supplierName: string;
    supplierShortcut: string | null;
    actionType: AuditActionType;
    oldCurrencyCode: string | null;
    newCurrencyCode: string;
    oldInputAmount: string | null;
    newInputAmount: string;
    oldFxRate: string | null;
    newFxRate: string;
    oldPhpEquivalent: string | null;
    newPhpEquivalent: string;
    oldEffectiveDate: string | null;
    newEffectiveDate: string;
    oldStatus: QuoteStatus | null;
    newStatus: QuoteStatus;
    oldRemarks: string | null;
    newRemarks: string | null;
    oldItemMedianPhp: string | null;
    newItemMedianPhp: string | null;
    actorId: number;
    actorName: string;
    createdAtUtc: string;
}

export interface AuditLogPayload {
    rows: AuditLogRow[];
    totalRows: number;
    page: number;
    pageSize: number;
    timeZone: string;
}

export interface SaveQuoteLineInput {
    id?: number | null;
    supplierId: number;
    currencyCode: string;
    inputAmount: string;
    fxRate: string;
    effectiveDate: string;
    status: QuoteStatus;
    remarks: string | null;
    expectedUpdatedAtUtc?: string | null;
}

export interface SaveItemQuotesResult {
    item: ItemLandedCostRow;
    kpis: KpiMetrics;
    changedCount: number;
    savedAtUtc: string;
    timeZone: string;
}

export interface AddSupplierQuoteInput {
    supplierId: number;
    currencyCode: string;
    inputAmount: string;
    fxRate: string;
    effectiveDate: string;
    remarks: string | null;
}

export interface AddSupplierQuoteResult {
    item: ItemLandedCostRow;
    kpis: KpiMetrics;
    addedQuoteId: number;
    savedAtUtc: string;
    timeZone: string;
}

export interface SoftDeleteQuoteResult {
    item: ItemLandedCostRow;
    kpis: KpiMetrics;
    deletedQuoteId: number;
    savedAtUtc: string;
    timeZone: string;
}

export interface ComboboxOption {
    value: string;
    label: string;
    hint?: string;
    badge?: string;
    keywords?: string;
}

export type ItemSortBy =
    | "quoted_first"
    | "code_asc"
    | "most_suppliers"
    | "median_desc"
    | "spread_desc"
    | "updated_desc";

export interface FilterState {
    q: string;
    productTypeId: number | null;
    supplierId: number | null;
    onlyWithQuotes: boolean;
    underThreeSuppliers: boolean;
    sortBy: ItemSortBy;
    page: number;
    pageSize: number;
}

export interface DraftQuoteRow {
    localKey: string;
    id: number;
    supplierId: number;
    supplierName: string;
    supplierShortcut: string | null;
    isForeign: boolean;
    isLinkedInMaster: boolean;
    currencyCode: string;
    inputAmount: string;
    fxRate: string;
    effectiveDate: string;
    status: QuoteStatus;
    remarks: string;
    updatedAtUtc: string;
}

export interface NewQuoteDraft {
    supplierId: string;
    currencyCode: string;
    inputAmount: string;
    fxRate: string;
    effectiveDate: string;
    remarks: string;
}
