export type BadOrderSourceType = "PURCHASE_ORDER" | "JOB_ORDER" | "SALES_RETURN";

export type DispositionAction = "REWORK" | "REJECT" | "APPROVE";

export type DispositionQueueStatus = "Pending" | "Partial" | "Completed";

export interface BomVersionOption {
    versionId: number;
    versionName: string;
    isPrimary: boolean;
}

export interface ProductRouteOption {
    routeId: number;
    versionId: number;
    versionName: string;
    sequenceOrder: number;
    workCenterId: number;
    workCenterName: string;
    productionLineId: number | null;
    productionLineName: string | null;
    operationId: number;
    operationName: string;
    bomIngredientCount: number;
}

export interface ReworkRouteSnapshot {
    route_id: number;
    work_center_id: number | null;
    work_center_name: string | null;
    production_line_id: number | null;
    production_line_name: string | null;
    sequence_order: number;
}

export interface RejectionReasonOption {
    id: number;
    reasonCode: string;
    reasonName: string;
    category: string | null;
}

export interface BranchOption {
    id: number;
    branchName: string;
    branchCode: string;
    isBadStock: boolean;
    badStockBranchId: number | null;
}

export interface LotOption {
    lotId: number;
    lotName: string;
    branchId: number;
    unitId: number;
    unitLabel: string;
    maxBatchCapacity: number;
    currentStock: number;
}

export interface DispositionLotAllocationInput {
    targetMmLotId?: number | null;
    quantity: number;
    targetBatchNo?: string | null;
    targetManufacturingDate?: string | null;
    targetExpiryDate?: string | null;
}

export interface ProductFilterOption {
    productId: number;
    productCode: string;
    productName: string;
    versionId?: number | null;
}

export interface BadOrderQueueItem {
    key: string;
    sourceType: BadOrderSourceType;
    sourceReferenceId: number;
    sourceDetailId: number;
    sourceReferenceNo: string;
    productId: number;
    productCode: string;
    productName: string;
    versionId?: number | null;
    unitId: number | null;
    uomLabel: string;
    branchId: number;
    branchName: string;
    mmLotId: number | null;
    inventoryLotId: number | null;
    batchNo: string | null;
    manufacturingDate: string | null;
    expiryDate: string | null;
    unitCost: number;
    originalQuantity: number;
    disposedQuantity: number;
    remainingQuantity: number;
    dispositionStatus: DispositionQueueStatus;
    sourceReason: string | null;
    sourceDate: string | null;
}

export interface DispositionHistoryItem {
    dispositionId: number;
    dispositionNo: string;
    action: DispositionAction;
    quantity: number;
    targetBranchId: number | null;
    targetBranchName: string | null;
    targetLotId: number | null;
    targetLotName: string | null;
    reworkRoutes: ReworkRouteSnapshot[];
    reworkJobOrderId: number | null;
    reworkJobOrderNo: string | null;
    reasonId: number | null;
    reasonName: string | null;
    remarks: string | null;
    status: string;
    createdById: number;
    createdByName: string;
    createdAt: string | null;
}

export interface BadOrderDetailResponse {
    item: BadOrderQueueItem;
    history: DispositionHistoryItem[];
    activeVersionId: number | null;
    availableVersions: BomVersionOption[];
    productRoutes: ProductRouteOption[];
    rejectionReasons: RejectionReasonOption[];
    branches: BranchOption[];
    lots: LotOption[];
}

export interface QueueFilterMeta {
    products: ProductFilterOption[];
    branches: BranchOption[];
}
