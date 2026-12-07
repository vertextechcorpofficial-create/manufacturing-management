export const RAW_MATERIAL_PRODUCT_TYPE_ID = 389;
export const PACKAGING_PRODUCT_TYPE_ID = 390;
export const ELIGIBLE_PRODUCT_TYPE_IDS = [
    RAW_MATERIAL_PRODUCT_TYPE_ID,
    PACKAGING_PRODUCT_TYPE_ID,
] as const;

export const SHEET_STATUSES = [
    "Draft",
    "For Review",
    "For Approval",
    "Approved",
    "Posted",
    "Finalized",
    "Rejected",
    "Reversed",
    "Cancelled",
] as const;

export type SheetStatus = (typeof SHEET_STATUSES)[number];

export type ExclusionReasonCode =
    | "ZERO_QTY"
    | "NON_POSITIVE_COST"
    | "MISSING_AMOUNT"
    | "MANUAL";

export type SheetAction =
    | "submit"
    | "return"
    | "forward"
    | "approve"
    | "reject"
    | "post"
    | "finalize"
    | "reverse"
    | "cancel";

export interface CurrencyOption {
    currencyCode: string;
    currencyName: string;
    symbol: string | null;
    exchangeRate: string | null;
    effectiveDate: string | null;
}

export interface LiveForexCurrencyMeta {
    code: string;
    name: string;
    symbol: string | null;
}

export interface LiveForexPayload {
    base: string;
    date: string;
    ratesToBase: Record<string, number>;
    currencies: LiveForexCurrencyMeta[];
    cached: boolean;
}

export interface FilterOptionsPayload {
    suppliers: Array<{ id: number; name: string }>;
    branches: Array<{ id: number; name: string; code: string | null }>;
    currencies: CurrencyOption[];
    productTypes: Array<{ id: number; name: string }>;
}

export interface RegisterRow {
    computationId: number;
    landedCostNo: string;
    status: string;
    purchaseOrderId: number;
    purchaseOrderNo: string;
    supplierId: number | null;
    supplierName: string;
    branchId: number | null;
    branchName: string;
    poCurrencyCode: string;
    poExchangeRate: string | null;
    allocationRule: string;
    poTotalShipmentValue: string | null;
    poTotalLandedFee: string | null;
    rmPkgItemCount: number;
    rmPkgPurchaseValue: string;
    rmPkgAdditionalCost: string;
    rmPkgLandedTotal: string;
    addedCostPct: string | null;
    fgLineCount: number;
    fgProductTypeName: string;
    excludedLineCount: number;
    finalizedAtUtc: string | null;
}

export interface RegisterSampleLine {
    allocationId: number;
    computationId: number;
    landedCostNo: string;
    purchaseOrderId: number;
    purchaseOrderNo: string;
    supplierId: number | null;
    supplierName: string;
    branchId: number | null;
    branchName: string;
    poCurrencyCode: string;
    productId: number;
    productCode: string;
    productName: string;
    productTypeId: number;
    productTypeName: string;
    uom: string;
    eligibleQuantity: string | null;
    purchaseUnitCost: string | null;
    landedUnitCost: string | null;
    purchaseValue: string | null;
    additionalCost: string | null;
    finalizedAtUtc: string | null;
    exclusionReason: ExclusionReasonCode | null;
    exclusionId: number | null;
    manualExclusionNote: string | null;
}

export interface RegisterExpenseLine {
    id: number;
    overheadId: number | null;
    chartOfAccountId: number | null;
    expenseType: string;
    amountPhp: string | null;
    pctOfPoPurchaseValue: string | null;
}

export interface RegisterAttachmentLine {
    id: number;
    directusFileId: string;
    documentType: string;
    fileName: string;
    mimeType: string | null;
    fileSize: number | null;
    uploadedAt: string | null;
}

export interface RegisterAuditValuationRow {
    id: number | null;
    productId: number | null;
    productName: string;
    quantity: number;
    unitCostBefore: number;
    unitCostAfter: number;
    valuationDelta: number;
    expectedValuationDelta: number;
    currentProductCost: number | null;
    equationMatches: boolean;
    matchesProductCost: boolean;
}

export interface RegisterAuditJournalLine {
    id: number | null;
    accountId: number | null;
    glCode: string | null;
    accountTitle: string | null;
    lineCode: string;
    debit: number;
    credit: number;
    remarks: string;
}

export interface RegisterAuditPayload {
    purchaseOrderId: number;
    computationId: number | null;
    auditStatus: string;
    computation: {
        id: number;
        purchaseOrderId: number;
        allocationRule: string;
        status: string;
        exchangeRate: number | null;
        totalLandedFee: number;
        roundingVariance: number;
        fgValueShare: number;
        fgFeePool: number;
        finalizationKey: string | null;
        finalizedAt: string | null;
    } | null;
    allocation: {
        totalAllocatedFee: number;
        expectedFee: number;
        matchesTotal: boolean;
        currency: {
            currencyCode: string;
            exchangeRate: number | null;
            isForeign: boolean;
            matches: boolean;
        } | null;
        lines: Array<{
            id: number | null;
            productId: number | null;
            productName: string;
            categoryType: string | null;
            receivedQuantity: number;
            baseUnitCostPhp: number;
            expectedBaseUnitCostPhp: number | null;
            allocatedFee: number;
            addedUnitCost: number;
            finalLandedUnitCost: number;
            roundingVariance: number;
            currencyConsistent: boolean;
            currencyReason: string | null;
        }>;
    };
    valuation: {
        rowCount: number;
        totalQuantity: number;
        expectedQuantity: number;
        totalDelta: number;
        matches: boolean;
        masterCostDriftCount: number;
        rows: RegisterAuditValuationRow[];
    };
    accountingVariance: {
        required: boolean;
        variance: number;
        expectedAmount: number;
        debitTotal: number;
        creditTotal: number;
        balanced: boolean;
        status: string;
        entry: {
            id: number;
            entryNo: string | null;
            status: string | null;
            totalDebit: number;
            totalCredit: number;
            postingDate: string | null;
        } | null;
        lines: RegisterAuditJournalLine[];
    };
    reasons: string[];
}

export interface RegisterComputationMetadata {
    createdByName: string | null;
    createdAtUtc: string | null;
    finalizedByName: string | null;
    finalizedAtUtc: string | null;
    finalizationKey: string | null;
    sourceFlow: string | null;
    roundingVariance: string | null;
}

export interface RegisterExclusionHistoryRow extends ExclusionRecordRow {
    productCode: string;
    productName: string;
}

export interface RegisterPoApprovalHistoryRow {
    historyId: number;
    action: string;
    approvalStage: string;
    actorId: number;
    actorName: string;
    remarks: string | null;
    createdAtUtc: string;
}

export interface RegisterDetailPayload {
    header: RegisterRow;
    lines: RegisterSampleLine[];
    expenses: RegisterExpenseLine[];
    attachments: RegisterAttachmentLine[];
    computationMeta: RegisterComputationMetadata;
    exclusionHistory: RegisterExclusionHistoryRow[];
    poApprovalHistory: RegisterPoApprovalHistoryRow[];
    audit: RegisterAuditPayload | null;
    auditError: string | null;
}

export interface ItemMedianRow {
    productId: number;
    productCode: string;
    productName: string;
    productTypeId: number;
    productTypeName: string;
    uom: string;
    sampleCount: number;
    fewPricesWarning: boolean;
    totalQuantity: string | null;
    minLandedUnitCost: string | null;
    maxLandedUnitCost: string | null;
    spreadPct: string | null;
    medianLandedUnitCost: string | null;
    medianPurchaseUnitCost: string | null;
    weightedAvgLandedUnitCost: string | null;
    latestLandedUnitCost: string | null;
    latestFinalizedAtUtc: string | null;
    referenceLandedUnitCost: string | null;
    referenceSheetId: number | null;
    referencePostingRef: string | null;
    referencePostedAtUtc: string | null;
    changeVsReferencePct: string | null;
    latestVsReferencePct: string | null;
    isDrifting: boolean;
    itemMasterCost: string | null;
    eligibleSamples: RegisterSampleLine[];
}

export interface ExcludedSummary {
    total: number;
    byReason: Record<ExclusionReasonCode, number>;
    rows: RegisterSampleLine[];
}

export interface KpiSummary {
    finalizedSheetCount: number;
    rmPkgLandedTotalPhp: string;
    itemsWithReferenceCount: number;
    driftingItemCount: number | null;
    pendingSheetCount: number;
}

export interface ItemMediansPayload {
    windowMonths: number | null;
    windowFromUtc: string | null;
    windowToUtc: string;
    driftThresholdPct: number;
    items: ItemMedianRow[];
    totalItems: number;
    page: number;
    pageSize: number;
    excluded: ExcludedSummary;
    kpis: KpiSummary;
}

export interface ItemTrendPoint {
    allocationId: number;
    computationId: number;
    landedCostNo: string;
    purchaseOrderNo: string;
    supplierName: string;
    eligibleQuantity: string;
    purchaseUnitCost: string;
    landedUnitCost: string;
    finalizedAtUtc: string;
}

export interface PreviewItemPayload {
    productId: number;
    productCode: string;
    productName: string;
    productTypeId: number;
    productTypeName: string;
    uom: string;
    sampleCount: number;
    totalQuantity: string;
    minLandedUnitCost: string;
    maxLandedUnitCost: string;
    medianLandedUnitCost: string;
    medianPurchaseUnitCost: string;
    weightedAvgLandedUnitCost: string;
    latestLandedUnitCost: string;
    previousSnapshotId: number | null;
    previousMedianLandedUnitCost: string | null;
    samples: Array<{
        allocationId: number;
        computationId: number;
        purchaseOrderId: number;
        purchaseOrderNo: string;
        eligibleQuantity: string;
        purchaseUnitCost: string;
        landedUnitCost: string;
        finalizedAtUtc: string;
    }>;
}

export interface SheetPreviewPayload {
    windowMonths: number | null;
    windowFromUtc: string | null;
    windowToUtc: string;
    previewHash: string;
    items: PreviewItemPayload[];
    totalSampleRows: number;
}

export interface SheetSummaryRow {
    id: number;
    sheetNo: string;
    status: SheetStatus;
    currentRevision: number;
    isSaveComplete: boolean;
    incompleteSave: boolean;
    incompleteAgeMinutes: number | null;
    windowMonths: number | null;
    windowFromUtc: string | null;
    windowToUtc: string;
    itemCount: number;
    remarks: string | null;
    postingRef: string | null;
    revisedFromSnapshotId: number | null;
    reversesSnapshotId: number | null;
    createdBy: number;
    createdByName: string;
    createdAtUtc: string;
    approvedBy: number | null;
    approvedByName: string | null;
    approvedAtUtc: string | null;
    postedBy: number | null;
    postedByName: string | null;
    postedAtUtc: string | null;
    finalizedBy: number | null;
    finalizedByName: string | null;
    finalizedAtUtc: string | null;
    sameUserApproved: boolean;
}

export interface SheetDetailItem {
    id: number;
    revisionNo: number;
    productId: number;
    productCode: string;
    productName: string;
    productTypeId: number;
    productTypeName: string;
    uom: string;
    sampleCount: number;
    totalQuantity: string | null;
    minLandedUnitCost: string | null;
    maxLandedUnitCost: string | null;
    medianLandedUnitCost: string | null;
    medianPurchaseUnitCost: string | null;
    weightedAvgLandedUnitCost: string | null;
    latestLandedUnitCost: string | null;
    previousSnapshotId: number | null;
    previousMedianLandedUnitCost: string | null;
    changeVsSavedPreviousPct: string | null;
    liveReferenceLandedUnitCost: string | null;
    changeVsLiveReferencePct: string | null;
    samples: Array<{
        id: number;
        allocationId: number;
        computationId: number;
        purchaseOrderId: number;
        purchaseOrderNo: string;
        eligibleQuantity: string | null;
        purchaseUnitCost: string | null;
        landedUnitCost: string | null;
        finalizedAtUtc: string | null;
        excludedAfterSave: boolean;
        excludedAfterSaveNote: string | null;
    }>;
}

export interface SheetAttachmentItem {
    id: number;
    directusFileId: string;
    fileName: string;
    mimeType: string | null;
    fileSize: number | null;
    uploadedBy: number;
    uploadedByName: string;
    uploadedAtUtc: string;
}

export interface SheetHistoryItem {
    id: number;
    revisionNo: number;
    eventType: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    actorId: number;
    actorName: string;
    createdAtUtc: string;
}

export interface SheetDetailPayload {
    sheet: SheetSummaryRow & {
        submittedBy: number | null;
        submittedByName: string | null;
        submittedAtUtc: string | null;
        reviewedBy: number | null;
        reviewedByName: string | null;
        reviewedAtUtc: string | null;
        rejectedBy: number | null;
        rejectedByName: string | null;
        rejectedAtUtc: string | null;
        rejectionReason: string | null;
        reversedBy: number | null;
        reversedByName: string | null;
        reversedAtUtc: string | null;
        reversalReason: string | null;
        cancelledBy: number | null;
        cancelledByName: string | null;
        cancelledAtUtc: string | null;
        cancelReason: string | null;
    };
    items: SheetDetailItem[];
    attachments: SheetAttachmentItem[];
    history: SheetHistoryItem[];
    sheetAgeHours: number | null;
    newerFinalizedCount: number;
    excludedAfterSaveCount: number;
}

export interface ComponentAnalysisRow {
    expenseType: string;
    totalAmountPhp: string;
    poCount: number;
    avgPerPoPhp: string;
    shareOfAdditionalCostPct: string | null;
    pctOfPoPurchaseValue: string | null;
}

export interface ComponentAnalysisPayload {
    windowMonths: number | null;
    windowFromUtc: string | null;
    windowToUtc: string;
    totalPoCount: number;
    dedupedPoPurchaseValuePhp: string;
    totalAdditionalCostPhp: string;
    overallPctOfPoPurchaseValue: string | null;
    rows: ComponentAnalysisRow[];
}

export interface ExclusionRecordRow {
    id: number;
    allocationId: number;
    status: "ACTIVE" | "RESTORED";
    reason: string;
    excludedBy: number;
    excludedByName: string;
    excludedAtUtc: string;
    restoredBy: number | null;
    restoredByName: string | null;
    restoredAtUtc: string | null;
    restoreReason: string | null;
}
