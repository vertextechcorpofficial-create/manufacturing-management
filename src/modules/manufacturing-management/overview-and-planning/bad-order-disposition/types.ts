export type {
    BadOrderDetailResponse,
    BadOrderQueueItem,
    BadOrderSourceType,
    BranchOption,
    DispositionAction,
    DispositionHistoryItem,
    DispositionLotAllocationInput,
    DispositionQueueStatus,
    LotOption,
    ProductFilterOption,
    ProductRouteOption,
    QueueFilterMeta,
    RejectionReasonOption,
    ReworkRouteSnapshot,
} from "@/app/api/manufacturing/overview-and-planning/bad-order-disposition/_types";

export interface QueueFilters {
    search: string;
    sourceType: string;
    productId: string;
    branchId: string;
    status: string;
    dateFrom: string;
}

export interface SelectedTarget {
    sourceType: "PURCHASE_ORDER" | "JOB_ORDER" | "SALES_RETURN";
    sourceDetailId: number;
}

export interface ActionFeedback {
    type: "success" | "error";
    message: string;
}
