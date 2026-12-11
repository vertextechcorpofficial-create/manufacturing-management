export type CloseReadinessState = "live_cost" | "needs_review" | "ready_to_close" | "closed";

export type CloseBlockerCode =
    | "INVALID_LIFECYCLE_STATUS"
    | "ROUTES_INCOMPLETE"
    | "OPEN_TIMERS_OR_BREAKDOWNS"
    | "QA_INSPECTION_INCOMPLETE"
    | "QA_HOLD_OR_REWORK_OPEN"
    | "MATERIAL_WIP_UNRESOLVED"
    | "FG_ALLOCATION_MISMATCH"
    | "SHORT_CLOSE_REASON_REQUIRED";

export interface CloseChecklistItem {
    key: string;
    label: string;
    passed: boolean;
    warningOnly?: boolean;
    detail: string;
}

export interface CloseBlocker {
    code: CloseBlockerCode;
    title: string;
    message: string;
    remediation: string;
    canInlineReturn?: boolean;
}

export interface FilterLookupOption {
    id: number;
    name: string;
}

export interface MaterialVarianceSplit {
    priceVariance: number | null;
    usageVariance: number | null;
    yieldVariance: number | null;
}

export interface CostCardElement {
    key: "materials" | "labor" | "overhead";
    label: string;
    subtitle: string;
    standardCost: number | null;
    actualCost: number | null;
    variance: number | null;
    variancePct: number | null;
    isComplete: boolean;
    missingInputs: string[];
    subBreakdown?: MaterialVarianceSplit;
}

export interface SpoilageBreakdown {
    expectedYieldPct: number;
    normalLossAllowancePct: number;
    normalLossAllowanceQty: number;
    shiftScrapQty: number;
    qaBadQty: number;
    totalSpoilageQty: number;
    abnormalSpoilageQty: number;
    abnormalSpoilageCost: number;
}

export interface DowntimeBreakdown {
    postedBreakdownMinutes: number;
    openBreakdownsCount: number;
    incidentsCount: number;
    stationHourlyRate: number | null;
    idleCapacityCost: number;
}

export interface Pas2JobCostCard {
    targetQty: number;
    producedQty: number;
    verifiedGoodQty: number;
    verifiedBadQty: number;
    allocatedGoodQty: number;
    standardCostPerUnit: number | null;
    actualCostPerGoodUnit: number | null;
    openWipBalance: number;
    idleCapacityExpensed: number;
    capitalizedFgCost: number;
    totalStandardCost: number | null;
    totalActualCost: number | null;
    totalVariance: number | null;
    totalVariancePct: number | null;
    isCostComplete: boolean;
    missingInputs: string[];
    elements: CostCardElement[];
    spoilage: SpoilageBreakdown;
    downtime: DowntimeBreakdown;
}

export interface MaterialWipRow {
    reservationId: number;
    joMaterialId: number | null;
    productId: number;
    productDescription: string;
    productCode: string;
    batchNo: string;
    uomShortcut: string;
    issuedQty: number;
    consumedQty: number;
    returnedQty: number;
    remainingWipQty: number;
    unitCost: number;
    remainingWipValue: number;
    isBalanced: boolean;
    needsReturn: boolean;
    branchId: number | null;
    branchName: string;
}

export interface InspectionRunSummary {
    runId: number;
    recordNo: string;
    stageCode: string;
    yieldLedgerId: number | null;
    shiftLabel: string;
    inspectedQty: number;
    goodQty: number;
    badQty: number;
    samplingResult: string;
    disposition: string;
    ncrNo: string | null;
    isManualQty: boolean;
    inspectorName: string;
    inspectionDate: string;
    createdAt: string;
}

export interface InspectionEvidenceItem {
    evidenceId: number;
    source: "yield" | "status_history";
    ledgerId: number | null;
    shiftName: string;
    evidenceType: string;
    fileId: string;
    fileUrl: string;
    uploadedAt: string | null;
    fileSize: number | null;
}

export interface AvailableLotOption {
    lotId: number;
    lotName: string;
    branchId: number;
    unitId: number;
    unitName: string;
    maxBatchCapacity: number;
    activeBatchCount: number;
    remainingCapacity: number;
    description: string | null;
}

export interface OutputAllocationRow {
    allocationId?: number;
    mmLotId: number;
    lotNo: string;
    inventoryLotId?: number | null;
    batchNo: string;
    manufacturingDate: string;
    expiryDate: string | null;
    quantity: number;
    unitCost: number;
    totalCost: number;
    yieldLedgerId?: number | null;
    remarks?: string | null;
    postedAt?: string | null;
}

export interface OutputAllocationDraft {
    key: string;
    mmLotId: number | null;
    lotNo: string;
    batchNo: string;
    manufacturingDate: string;
    expiryDate: string;
    quantityInput: string;
    remarks: string;
}

export interface JournalLinePreview {
    lineNo: number;
    lineCode: string;
    costCategory: "INVENTORY" | "WIP" | "EXPENSE";
    accountId: number | null;
    glCode: string | null;
    accountLabel: string;
    debit: number;
    credit: number;
    remarks: string;
}

export interface JobCloseRunRecord {
    closeRunId: number;
    closeNo: string;
    jobOrderId: number;
    jobOrderNo: string;
    productId: number;
    productDescription: string;
    productCode: string;
    uomShortcut: string;
    branchId: number;
    branchName: string;
    status: "POSTING" | "POSTED" | "FAILED" | "REVERSED";
    targetQty: number;
    producedQty: number;
    verifiedGoodQty: number;
    verifiedBadQty: number;
    allocatedGoodQty: number;
    isShortClose: boolean;
    shortCloseReason: string | null;
    standardCostPerUnit: number;
    actualCostPerGoodUnit: number;
    totalStandardCost: number;
    totalActualCost: number;
    capitalizedFgCost: number;
    abnormalSpoilageQty: number;
    abnormalSpoilageCost: number;
    idleCapacityCost: number;
    postingDate: string;
    remarks: string | null;
    closedByName: string;
    closedAt: string;
    reversedByName: string | null;
    reversedAt: string | null;
    reversalReason: string | null;
}

export interface JobCloseOutRegisterRow {
    jobOrderId: number;
    jobOrderNo: string;
    status: string;
    productId: number;
    productDescription: string;
    productCode: string;
    branchId: number;
    branchName: string;
    uomId?: number | null;
    uomShortcut: string;
    productType?: number | string | null;
    targetQty: number;
    producedQty: number;
    verifiedGoodQty: number;
    verifiedBadQty: number;
    allocatedGoodQty: number;
    openWipQty: number;
    openWipValue: number;
    readinessState: CloseReadinessState;
    readinessLabel: string;
    blockerCount: number;
    isShortClose: boolean;
    latestCloseNo: string | null;
    startDate: string | null;
    endDate: string | null;
    closedAt: string | null;
    createdAt: string | null;
}

export interface JobCloseOutRegisterResponse {
    jobOrders: JobCloseOutRegisterRow[];
    branches: FilterLookupOption[];
    timeZone: string | null;
    todayInZone: string | null;
}

export interface JobCloseOutDetailResponse {
    job: JobCloseOutRegisterRow;
    costCard: Pas2JobCostCard;
    wipRows: MaterialWipRow[];
    inspectionRuns: InspectionRunSummary[];
    evidence: InspectionEvidenceItem[];
    availableLots: AvailableLotOption[];
    postedAllocations: OutputAllocationRow[];
    journalPreview: JournalLinePreview[];
    activeCloseRun: JobCloseRunRecord | null;
    checklist: CloseChecklistItem[];
    blockers: CloseBlocker[];
    canClose: boolean;
    isShortClose: boolean;
    shortfallQty: number;
    canReverse: boolean;
    currentUser: {
        userId: number;
        fullName: string;
        canReverse: boolean;
    };
    timeZone: string | null;
    todayInZone: string | null;
}

export interface CloseJobOrderPayload {
    idempotencyKey: string;
    shortCloseReason: string | null;
    remarks: string | null;
    allocations: Array<{
        mmLotId: number;
        batchNo: string;
        manufacturingDate: string;
        expiryDate: string | null;
        quantity: number;
        remarks: string | null;
    }>;
}

export interface CostingJournalEntryRecord {
    entryId: number;
    entryNo: string;
    closeRunId: number;
    closeNo: string;
    jobOrderId: number;
    jobOrderNo: string;
    productDescription: string;
    branchName: string;
    entryType: "ORIGINAL" | "REVERSAL";
    status: "POSTED" | "REVERSED";
    reversalOfEntryId: number | null;
    postingDate: string;
    totalDebit: number;
    totalCredit: number;
    remarks: string | null;
    postedByName: string;
    postedAt: string;
    lines: JournalLinePreview[];
}

export interface CostingJournalResponse {
    entries: CostingJournalEntryRecord[];
    canReverse: boolean;
    timeZone: string | null;
    todayInZone: string | null;
}

export interface CloseAuditEventRecord {
    eventId: number;
    source: "close_event" | "status_history";
    closeRunId: number | null;
    closeNo: string | null;
    jobOrderId: number;
    jobOrderNo: string;
    eventType: string;
    actorName: string;
    occurredAt: string;
    remarks: string | null;
}

export interface CloseOutHistoryResponse {
    closedRuns: JobCloseRunRecord[];
    auditEvents: CloseAuditEventRecord[];
    branches: FilterLookupOption[];
    timeZone: string | null;
    todayInZone: string | null;
}
