export type SupplierKpiStatus = "Preferred" | "Watchlist" | "At Risk" | "Unrated";
export type SupplierTendency = "Improving" | "Stable" | "Declining" | "Unrated";
export type LeadTimeMode = "calendar" | "working";
export type ReportingPeriod = "12m" | "ytd" | "q4" | "q3" | "90d" | "30d" | "all";
export type OriginScope = "all" | "domestic" | "imported";
export type OriginMetric = "suppliers" | "receiptQty" | "poValue";
export type TrendMetric = "score" | "leadTime" | "fulfillment" | "otd";

export interface SupplierKpiPolicyConfig {
    weights: {
        leadTime: number;
        fulfillment: number;
        otd: number;
        quality: number;
    };
    targets: {
        leadTimeDaysDomestic: number;
        leadTimeDaysImported: number;
        fulfillmentPct: number;
        otdPct: number;
        qualityPct: number;
        scoreTarget: number;
    };
    thresholds: {
        preferredMin: number;
        watchlistMin: number;
        tendencyTolerance: number;
        originConcentrationPct: number;
    };
}

export const DEFAULT_SUPPLIER_KPI_POLICY: SupplierKpiPolicyConfig = {
    weights: {
        leadTime: 0.3,
        fulfillment: 0.35,
        otd: 0.25,
        quality: 0.1
    },
    targets: {
        leadTimeDaysDomestic: 7,
        leadTimeDaysImported: 21,
        fulfillmentPct: 98,
        otdPct: 95,
        qualityPct: 98,
        scoreTarget: 90
    },
    thresholds: {
        preferredMin: 90,
        watchlistMin: 80,
        tendencyTolerance: 2.0,
        originConcentrationPct: 50
    }
};

export interface SupplierMasterItem {
    id: number;
    name: string;
    shortcut: string | null;
    country: string;
    isOriginVerified: boolean;
    supplierType: string;
    isForeign: boolean;
    currency: string;
    paymentTerms: string | null;
    deliveryTerms: string | null;
    contactPerson: string | null;
    emailAddress: string | null;
    isActive: boolean;
    dateAdded: string | null;
}

export interface BranchOption {
    id: number;
    name: string;
    code: string;
}

export interface NormalizedPoLine {
    poLineId: number;
    poId: number;
    poNo: string;
    supplierId: number;
    branchId: number | null;
    branchName: string;
    productId: number;
    productCode: string;
    productName: string;
    itemCategory: string;
    uomLabel: string;
    orderedQuantity: number;
    unitPrice: number;
    lineTotalAmount: number;
    dateApproved: string | null;
    dateEncoded: string | null;
    requiredDeliveryDate: string | null;
    inventoryStatus: number;
    inventoryStatusLabel: string;
    isImport: boolean;
    currencyCode: string;
    isUnlisted: boolean;
}

export interface NormalizedReceipt {
    receiptId: number;
    poId: number;
    poNo: string;
    poLineId: number | null;
    receivingHeaderId: number | null;
    receiptTicketNo: string | null;
    supplierId: number;
    branchId: number | null;
    branchName: string;
    productId: number;
    productCode: string;
    productName: string;
    itemCategory: string;
    receiptNo: string | null;
    receiptDate: string | null;
    receivedQuantity: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
    quarantinedQuantity: number;
    totalAmount: number;
    qaStatus: string | null;
    rejectionReason: string | null;
    isPosted: boolean;
    isReplacement: boolean;
    isOverReceived: boolean;
    quarantineDispositionId: number | null;
}

export interface NormalizedQuarantineDisposition {
    id: number;
    sourceReceivingId: number;
    poId: number;
    poNo: string;
    poLineId: number;
    supplierId: number;
    branchId: number | null;
    productId: number;
    productName: string;
    batchNo: string;
    reason: string;
    dispositionType: string;
    requestedQuantity: number;
    processedQuantity: number;
    remainingQuantity: number;
    status: string;
    isOpen: boolean;
    createdAt: string | null;
    processedAt: string | null;
}

export interface NormalizedSupplierMemo {
    id: number;
    supplierId: number;
    memoNumber: string;
    type: number;
    date: string;
    amount: number;
    reason: string | null;
    status: string;
}

export interface SupplierKpiWorkspacePayload {
    lastRefreshedAt: string;
    dataCutoffAt: string;
    policy: SupplierKpiPolicyConfig;
    suppliers: SupplierMasterItem[];
    branches: BranchOption[];
    supplierTypes: string[];
    itemCategories: string[];
    countries: string[];
    poLines: NormalizedPoLine[];
    receipts: NormalizedReceipt[];
    quarantines: NormalizedQuarantineDisposition[];
    memos: NormalizedSupplierMemo[];
}

export interface SupplierKpiFilters {
    search: string;
    period: ReportingPeriod;
    branchId: string;
    supplierType: string;
    itemCategory: string;
    originScope: OriginScope;
    country: string;
    status: "all" | SupplierKpiStatus;
    tendency: "all" | SupplierTendency;
    leadTimeMode: LeadTimeMode;
}

export interface SupplierKpiDataException {
    id: string;
    supplierId: number;
    supplierName: string;
    poNo: string | null;
    category:
        | "Receipt Before Approval"
        | "Missing Promised Date"
        | "Missing Approval Date"
        | "Unverified Origin"
        | "Missing Receipt Date";
    severity: "critical" | "warning";
    message: string;
}

export interface SupplierKpiAlert {
    id: string;
    type:
        | "Lead-Time Breach"
        | "Low Fulfillment"
        | "Declining Tendency"
        | "Origin Concentration"
        | "Critical Supply Risk"
        | "Data Quality Exception";
    severity: "critical" | "warning" | "info";
    supplierId: number | null;
    supplierName: string;
    metricValue: string;
    description: string;
    recipient: string;
}

export interface SupplierMonthlyHistoryPoint {
    monthKey: string;
    monthLabel: string;
    score: number | null;
    leadTimeDays: number | null;
    fulfillmentPct: number | null;
    otdPct: number | null;
    targetScore: number;
    receiptCount: number;
}

export interface SupplierKpiRow {
    supplierId: number;
    supplierName: string;
    supplierShortcut: string | null;
    origin: string;
    isOriginVerified: boolean;
    isForeign: boolean;
    supplierType: string;
    primaryItemCategory: string;
    itemCategories: string[];
    avgLeadTimeDays: number | null;
    leadTimeTargetDays: number;
    leadTimeScore: number | null;
    fulfillmentPct: number | null;
    otdPct: number | null;
    qualityPct: number | null;
    kpiScore: number | null;
    priorScore: number | null;
    scoreDelta: number | null;
    tendency: SupplierTendency;
    status: SupplierKpiStatus;
    statusReason: string;
    hasIncompleteData: boolean;
    missingKpiMetrics: string[];
    eligiblePoCount: number;
    openPoCount: number;
    overduePoCount: number;
    pendingDueDatePoCount: number;
    receiptCount: number;
    orderedQty: number;
    receivedQty: number;
    acceptedQty: number;
    rejectedQty: number;
    quarantinedQty: number;
    totalPoValue: number;
    openQuarantineCount: number;
    memoCount: number;
    memoTotalAmount: number;
    exceptionCount: number;
    hasCriticalException: boolean;
    lastReceiptDate: string | null;
    monthlyHistory: SupplierMonthlyHistoryPoint[];
}

export interface OriginBreakdownItem {
    country: string;
    isVerified: boolean;
    supplierCount: number;
    receiptQty: number;
    poValue: number;
    sharePct: number;
    isConcentrated: boolean;
}

export interface KpiSummaryMetrics {
    avgLeadTimeDays: number | null;
    leadTimeDeltaDays: number | null;
    avgFulfillmentPct: number | null;
    fulfillmentDeltaPct: number | null;
    avgOtdPct: number | null;
    otdDeltaPct: number | null;
    improvingCount: number;
    decliningCount: number;
    atRiskCount: number;
    preferredCount: number;
    watchlistCount: number;
    unratedCount: number;
    totalSuppliers: number;
    ratedSuppliers: number;
}

export interface ComputedSupplierKpiDataset {
    rows: SupplierKpiRow[];
    summary: KpiSummaryMetrics;
    trendSeries: SupplierMonthlyHistoryPoint[];
    originBreakdown: OriginBreakdownItem[];
    alerts: SupplierKpiAlert[];
    exceptions: SupplierKpiDataException[];
    filteredPoLines: NormalizedPoLine[];
    filteredReceipts: NormalizedReceipt[];
}
