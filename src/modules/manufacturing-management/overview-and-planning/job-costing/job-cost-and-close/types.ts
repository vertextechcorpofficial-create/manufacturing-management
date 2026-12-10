export type {
    ReadinessStatus,
    BlockerCode,
    ClosureBlocker,
    ProgressStageSummary,
    CostElementLine,
    SpoilageReview,
    DowntimeReview,
    JobCostCardData,
    MaterialReservationWipRow,
    CloseReadinessData,
    BatchProfitabilityRow,
    BatchProfitabilityData,
    CloseHistoryEntry,
    JobCostRegisterItem,
    JobCostDetailResponse,
} from "@/app/api/manufacturing/overview-and-planning/job-costing/job-cost-and-close/_types";

export interface MaterialReturnPreviewData {
    jobOrderId: number;
    jobOrderNo: string;
    returnDestination: string;
    lines: Array<{
        reservationId: number;
        productName: string;
        productCode: string;
        batchNo: string;
        uomName: string;
        returnQuantity: number;
        branchName: string;
    }>;
}
