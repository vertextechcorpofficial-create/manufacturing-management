export type ReadinessStatus = "Needs review" | "Ready to close" | "Closed";

export type BlockerCode =
    | "QA_YIELD_REQUIRED"
    | "QA_OUTCOME_INCOMPLETE"
    | "YIELD_ALLOCATIONS_UNAVAILABLE"
    | "QA_DISPOSITIONS_UNRESOLVED"
    | "MATERIAL_WIP_UNRESOLVED"
    | "INVALID_LIFECYCLE_STATUS";

export interface ClosureBlocker {
    code: BlockerCode;
    title: string;
    message: string;
    remediation: string;
    canInlineReturn?: boolean;
}

export interface ProgressStageSummary {
    key: "planning" | "allocation" | "shop_floor" | "qa" | "costing";
    label: string;
    status: "completed" | "active" | "blocked" | "pending";
    summary: string;
}

export interface CostElementLine {
    element: "Direct Materials" | "Direct Labor" | "Manufacturing Overhead";
    standardBasis: string;
    actualBasis: string;
    standardCost: number | null;
    actualCost: number | null;
    variance: number | null;
    variancePct: number | null;
    isComplete: boolean;
    missingInputs: string[];
}

export interface SpoilageReview {
    producedUnits: number;
    rejectedUnits: number;
    normalLossAllowancePct: number;
    normalLossAllowanceUnits: number;
    abnormalSpoilageUnits: number;
    note: string;
}

export interface DowntimeReview {
    postedBreakdownMinutes: number;
    stationHourlyRate: number | null;
    estimatedIdleCapacityExpense: number | null;
    incidentsCount: number;
    note: string;
}

export interface JobCostCardData {
    targetQuantity: number;
    producedUnits: number;
    releasedUnits: number;
    rejectedUnits: number;
    openWipQuantity: number;
    actualCostPerGoodUnit: number | null;
    totalStandardCost: number | null;
    totalActualCost: number | null;
    totalVariance: number | null;
    totalVariancePct: number | null;
    isCostComplete: boolean;
    missingInputs: string[];
    elements: CostElementLine[];
    spoilage: SpoilageReview;
    downtime: DowntimeReview;
}

export interface MaterialReservationWipRow {
    reservationId: number;
    joMaterialId: number | null;
    productId: number;
    productName: string;
    productCode: string;
    batchNo: string;
    uomName: string;
    issuedQuantity: number;
    consumedQuantity: number;
    returnedQuantity: number;
    remainingWipQuantity: number;
    isBalanced: boolean;
    needsReturn: boolean;
    branchId: number | null;
    branchName: string;
    inventoryLotId: number | null;
    mmLotId: number | null;
}

export interface CloseReadinessData {
    readiness: ReadinessStatus;
    canClose: boolean;
    isShortClose: boolean;
    shortfallUnits: number;
    gates: Array<{
        key: string;
        label: string;
        passed: boolean;
        detail: string;
    }>;
    blockers: ClosureBlocker[];
    wipRows: MaterialReservationWipRow[];
}

export interface BatchProfitabilityRow {
    salesOrderId: number;
    salesOrderNo: string;
    salesOrderDetailId: number;
    allocatedUnits: number;
    unitSellingPrice: number;
    allocatedNetRevenue: number;
    allocatedCogs: number | null;
    grossMargin: number | null;
}

export interface BatchProfitabilityData {
    acceptedOutputUnits: number;
    rejectedUnits: number;
    allocatedUnits: number;
    unallocatedUnits: number;
    batchCogs: number | null;
    allocatedCogs: number | null;
    unallocatedCogs: number | null;
    allocatedNetSalesRevenue: number;
    grossMargin: number | null;
    grossMarginPct: number | null;
    isCostComplete: boolean;
    allocations: BatchProfitabilityRow[];
}

export interface CloseHistoryEntry {
    historyId: number;
    oldStatus: string | null;
    newStatus: string;
    workflowAction: string | null;
    changedBy: number | null;
    changedByName: string;
    changedAt: string | null;
    remarks: string | null;
}

export interface JobCostRegisterItem {
    jobOrderId: number;
    jobOrderNo: string;
    productId: number;
    productName: string;
    productCode: string;
    uomName: string;
    status: string;
    readiness: ReadinessStatus;
    targetQuantity: number;
    releasedQuantity: number;
    openWipQuantity: number;
    blockerCount: number;
    isShortClose: boolean;
    startDate: string | null;
    endDate: string | null;
    closedAt: string | null;
}

export interface JobCostDetailResponse {
    timeZone: string;
    job: JobCostRegisterItem;
    progressStrip: ProgressStageSummary[];
    costCard: JobCostCardData;
    closeReadiness: CloseReadinessData;
    batchProfitability: BatchProfitabilityData;
    closeHistory: CloseHistoryEntry[];
}
