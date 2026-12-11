import type { CanonicalJobOrderStatus } from "./job-order-status";

export type InventoryPolicy = "FEFO" | "FIFO";

export interface BranchOption {
    id: number;
    branch_name: string;
    branch_code?: string | null;
}

export interface SalesOrderLink {
    jo_id?: string;
    order_id?: number;
    sales_order_detail_id?: number | null;
    order_no: string;
    customer_code?: string | null;
    customer_name?: string | null;
    quantity?: number;
}

export interface BreakdownTicketInfo {
    id: number;
    ticketNo: string;
    assetId: number;
    workCenterId: number | null;
    stage: string;
    category: string;
    severity: string;
    description: string;
    productionStopped: boolean;
    reportedByName: string;
    technicianName: string | null;
    actionTaken: string | null;
    sfeYieldAtHalt: number | null;
    sfeRouteCode: string | null;
    sfeSourceHistoryId: number | null;
    reportedAt: string;
    resolvedAt: string | null;
    isOpen: boolean;
}

export interface ActiveRunningOperator {
    routeOperatorId: number;
    taskId: number;
    operatorId: number;
    startedAt: string;
    jobOrderId: number | null;
    jobOrderNo: string | null;
    stepName: string | null;
}

export interface WorkCenterAssetInfo {
    id?: number;
    asset_type?: string | null;
    barcode?: string | null;
    rfid_code?: string | null;
    serial?: string | null;
    item_name?: string | null;
    item_image?: string | { id?: string | number } | null;
    condition?: string | null;
    is_active?: boolean | number | string | null;
    item_id?: { id?: number; item_name?: string | null } | null;
}

export interface ProductionLineInfo {
    production_line_id: number;
    line_name: string;
}

export interface WorkCenterInfo {
    work_center_id: number;
    work_center_name: string;
    asset_id?: number | null;
    department_id?: number | null;
    production_line_id?: number | null;
    production_line?: ProductionLineInfo | null;
    is_active?: boolean;
    barcode?: string | null;
    rfid_code?: string | null;
    serial?: string | null;
    asset?: WorkCenterAssetInfo | null;
    department?: { department_id?: number; department_name?: string } | null;
}

export interface QueueRouteSummary {
    id: number;
    jo_route_id: number;
    jo_id: string;
    routing_id: number | null;
    name: string;
    sequence_order: number;
    status: string;
    planned_setup_hours: number;
    planned_run_hours: number;
    duration_hours: number;
    step_batch_size: number;
    work_center_id: number | null;
    work_center_name: string | null;
    work_center: { work_center_id: number; work_center_name: string } | null;
    required_crew?: number;
    assigned_crew_count?: number;
    open_breakdown_count?: number;
}

export interface QueueJobOrderItem {
    jo_id: string;
    order_id: number;
    job_order_id: number;
    order_no: string;
    job_order_no: string;
    product_id: number;
    product_description: string | null;
    product_code?: string | null;
    uom_shortcut?: string | null;
    quantity: number;
    target_quantity: number;
    completed_quantity: number;
    producedQty: number;
    productionOutputQuantity?: number;
    due_date: string | null;
    created_at?: string | null;
    status: CanonicalJobOrderStatus | string;
    branch_id: number | null;
    version_id?: number | null;
    version_name?: string | null;
    primary_work_center_id?: number | null;
    primary_work_center_name?: string | null;
    parent_job_order_id?: number | null;
    parent_job_order_no?: string | null;
    routing_tasks: QueueRouteSummary[];
    sales_orders: SalesOrderLink[];
    crew_summary: {
        required: number;
        staffed: number;
        understaffedSteps: number;
    };
    open_breakdown_count: number;
    active_operator_count: number;
}

export interface QueueApiResponse {
    queue: QueueJobOrderItem[];
    branches: BranchOption[];
    activeOperatorCount: number;
}

export interface StepBomItem {
    product_id: number;
    product_description: string | null;
    qty_per_unit: number;
    total_needed: number;
    unit_shortcut: string | null;
    lot_no?: string | null;
    available_stock?: number;
}

export interface ProductionStep {
    id: number;
    jo_route_id?: number;
    jo_id: string;
    routing_id: number | null;
    name: string;
    sequence_order: number;
    status: string;
    planned_setup_hours: number;
    planned_run_hours: number;
    actual_setup_hours: number;
    actual_run_hours: number;
    work_center_id?: number | null;
    work_center_name?: string | null;
    work_center?: WorkCenterInfo | null;
    completed_at: string | null;
    requires_qa?: number;
    qa_status?: string | null;
    required_crew: number;
    open_breakdown: BreakdownTicketInfo | null;
    breakdown_tickets: BreakdownTicketInfo[];
    bom_items?: StepBomItem[];
}

export interface OperatorUser {
    user_id: number;
    id: number;
    first_name?: string;
    last_name?: string;
    user_fname?: string;
    user_lname?: string;
    user_position?: string;
    position?: string;
    hourly_rate?: number;
    rate?: number;
}

export interface StepOperatorRecord {
    id: number;
    jo_id: string;
    routing_id: number;
    task_id: number;
    user_id: number;
    started_at: string | null;
    stopped_at: string | null;
    actual_hours: number;
    hourly_rate: number;
    labor_cost: number;
    is_active?: boolean;
    is_placeholder?: boolean;
    user_name?: string;
    user_position?: string;
}

export interface FinishedGoodsProgressLine {
    orderNo: string;
    targetQuantity: number;
    good: number;
    nad: number;
    totalProduced: number;
    remaining: number;
}

export interface RawMaterialProgressLot {
    mmLotId: number | null;
    lotName: string | null;
    storageLocation?: string | null;
    batchNo: string | null;
    status: string | null;
    allocated: number;
    additional: number;
    consumed: number;
    remaining: number;
}

export interface RawMaterialProgressLine {
    materialId: number;
    productId?: number | null;
    productDescription: string | null;
    unitShortcut: string | null;
    reserved: number;
    additional: number;
    consumed: number;
    remaining: number;
    lots?: RawMaterialProgressLot[];
}

export interface JobOrderProgressData {
    jobOrder?: {
        jobOrderId?: number;
        jobOrderNo?: string;
        targetQuantity?: number;
        producedQuantity?: number;
        nadQuantity?: number;
        totalProducedQuantity?: number;
        remainingQuantity?: number;
    };
    rawMaterials?: {
        lines?: RawMaterialProgressLine[];
        total?: {
            unitShortcut: string;
            reserved: number;
            additional: number;
            consumed: number;
            remaining: number;
        } | null;
    } | null;
    finishedGoods?: {
        salesOrders?: FinishedGoodsProgressLine[];
        bufferStock?: FinishedGoodsProgressLine[];
        totals?: {
            targetQuantity: number;
            goodQuantity: number;
            nadQuantity: number;
            totalProducedQuantity: number;
            remainingQuantity: number;
            overrunQuantity: number;
        };
    } | null;
}

export interface JobOrderDetail {
    jo_id: string;
    order_id?: number;
    job_order_id?: number;
    order_no?: string;
    job_order_no?: string;
    product_id: number;
    product_description: string | null;
    product_code?: string | null;
    quantity: number;
    target_quantity?: number;
    completed_quantity?: number;
    rejected_quantity?: number;
    producedQty?: number;
    productionOutputQuantity?: number;
    due_date: string | null;
    created_at?: string | null;
    status: CanonicalJobOrderStatus | string;
    branch_id: number;
    uom_shortcut?: string | null;
    parent_job_order_no?: string | null;
    version_id?: number | null;
    version_name?: string | null;
    remarks?: string | null;
    termination_image_url?: string | null;
    termination_image_file_name?: string | null;
    termination_image_mime_type?: string | null;
    cancellation_image_url?: string | null;
    routing_tasks: ProductionStep[];
    assigned_personnel?: Record<string, number[]> | null;
}

export interface JobOrderMaterialReservationSummary {
    reservation_id: number | null;
    batch_no: string | null;
    reservation_status: string | null;
    reserved_quantity: number;
    staged_quantity: number;
    issued_to_wip_quantity: number;
    remaining_wip_quantity: number;
}

export interface JobOrderMaterialSummary {
    jo_material_id?: number;
    product_id: number;
    product_description: string | null;
    unit_shortcut: string | null;
    policy: InventoryPolicy;
    required_quantity?: number;
    reservations: JobOrderMaterialReservationSummary[];
}

export interface TimelineShiftSession {
    ledgerId: number;
    sessionKey: string;
    shiftName: string;
    productionDate: string | null;
    loggedAt: string | null;
    goodQuantity: number;
    rejectedQuantity: number;
    qaStatus: string;
}

export interface JobOrderDetailApiResponse {
    jobOrder: JobOrderDetail;
    progress: JobOrderProgressData | null;
    materials: JobOrderMaterialSummary[];
    operators: {
        data: StepOperatorRecord[];
        activeOperatorCount?: number;
        assignedPersonnel?: Record<string, number[]> | null;
        assignmentState?: { assignedPersonnel: Record<string, number[]> } | null;
        summary: { total_hours: number; total_labor_cost: number };
    };
    users: OperatorUser[];
    activeRunningOperators: ActiveRunningOperator[];
    breakdownTickets: BreakdownTicketInfo[];
    shiftSessions: TimelineShiftSession[];
}

export interface CancellationReturnLine {
    joMaterialId: number;
    productId: number;
    productDescription: string | null;
    uomId: number;
    uomShortcut: string;
    branchId: number;
    mmLotId: number;
    batchNo: string;
    sourceBin: string;
    targetBin: string;
    stagedQuantity: number;
    consumedQuantity: number;
    returnableQuantity: number;
    reservationIds: number[];
    releaseOnly: boolean;
}

export interface CancellationPreviewData {
    jobOrderId: number;
    jobOrderNo: string;
    productId: number;
    productDescription: string | null;
    branchId: number;
    status: string;
    cancellationImageId: string | null;
    cancellationImageUrl: string | null;
    cancellable: boolean;
    canReturnMaterials: boolean;
    blockedReason: string | null;
    lines: CancellationReturnLine[];
    totals: {
        stagedQuantity: number;
        consumedQuantity: number;
        returnableQuantity: number;
    };
}

export interface CandidateStockLot {
    receipt_id: number | null;
    receipt_no?: string | null;
    source_type?: "RAW_MATERIAL" | "MANUFACTURING" | string | null;
    storage_lot_name?: string | null;
    mm_lot_id?: number | null;
    inventory_lot_id?: number | null;
    lot_no: string;
    available: number;
    expiry_date?: string | null;
    manufacturing_date?: string | null;
    qa_status?: string | null;
}

export interface ShiftMaterialLine {
    jo_material_id: number;
    product_id: number;
    product_description: string | null;
    product_code?: string | null;
    product_type_name?: string | null;
    inventory_policy: InventoryPolicy;
    uom_id: number | null;
    unit_shortcut?: string | null;
    allocated_quantity?: number;
    required_quantity?: number;
    material_consumption_variance_tolerance_pct?: number | string | null;
    reservations?: Array<Record<string, unknown>>;
    candidate_lots?: CandidateStockLot[];
}

export interface ShiftReservationRow {
    key: string;
    jo_material_id: number;
    reservation_id: number | null;
    product_id: number;
    product_description: string | null;
    inventory_policy: InventoryPolicy;
    uom_id: number | null;
    unit_shortcut: string;
    mm_lot_id: number | null;
    mm_lot_name: string | null;
    inventory_lot_id: number | null;
    batch_no: string | null;
    reservation_status: string | null;
    allocated_quantity: number;
    reserved_quantity: number;
    issued_to_wip_quantity: number;
    actual_used_quantity: number;
    remaining_wip_quantity: number;
    tolerance_pct: number | null;
    actual_qty: string;
    candidate_lots: CandidateStockLot[];
}

export interface RejectionReasonOption {
    id: number | string;
    reason_id?: number | string;
    code?: string;
    reason_name: string;
    description?: string;
    category?: string;
}

export interface SavedShiftDraftData {
    sessionKey: string;
    revision: number;
    savedAt: string;
    payload: {
        shiftName: string;
        productionDay: string;
        productionDate: string;
        good: string;
        rejected: string;
        reasonId: string;
        rejectionRemarks: string;
        remarks: string;
        varianceReason: string;
        quantities: Record<string, string>;
    };
}

export interface RecoverableShiftData {
    ledgerId: number;
    jobOrderId: number;
    sessionKey: string;
    shiftName: string;
    productionDate: string;
    goodQuantity: number;
    rejectedQuantity: number;
    scrapQuantity: number;
    loggedAt: string | null;
    canResume: boolean;
    recoveryState?: string;
    canDiscard?: boolean;
    recoveryError: { code?: string; message?: string } | null;
}

export interface SubmittedShiftEvidence {
    fileId: string;
    fileName: string | null;
    mimeType: string | null;
    fileSize: number | null;
    url: string;
}

export interface SubmittedShiftRecord {
    ledgerId: number;
    sessionKey: string;
    shiftName: string;
    productionDate: string | null;
    loggedAt: string | null;
    recordedBy: string | null;
    goodQuantity: number;
    rejectedQuantity: number;
    scrapQuantity: number;
    lotNumber: string | null;
    qaStatus: string;
    remarks: string | null;
    evidenceCount: number;
    evidenceFiles: SubmittedShiftEvidence[];
}

export interface ShiftWorkspaceApiResponse {
    materials: ShiftMaterialLine[];
    rejectionReasons: RejectionReasonOption[];
    draft: SavedShiftDraftData | null;
    recoverableSessions: RecoverableShiftData[];
    submittedShifts: SubmittedShiftRecord[];
    statusHistory: StatusHistoryItem[];
    workCenters: WorkCenterInfo[];
}

export interface TraceabilityBatchRecord {
    genealogy_id?: number;
    id?: number;
    job_order_id: number | string;
    job_order_no?: string;
    finished_batch_no?: string | null;
    raw_product_id: number;
    raw_product_description: string | null;
    raw_batch_no?: string | null;
    quantity_consumed: number;
    unit_shortcut: string | null;
    created_at: string;
    created_by_name?: string | null;
}

export interface StockMovementRecord {
    id?: number;
    movement_id?: number;
    product_id?: number;
    product_description: string | null;
    batch_no?: string | null;
    transaction_type?: string | null;
    movement_type?: string | null;
    quantity?: number;
    unit_shortcut: string | null;
    remarks?: string | null;
    created_at?: string | null;
    created_by_name?: string | null;
}

export interface StatusHistoryEvidence {
    evidence_id?: number | null;
    directus_file_id: string;
    file_name?: string | null;
    mime_type?: string | null;
    file_size?: number | null;
    url?: string | null;
}

export interface StatusHistoryItem {
    history_id?: number;
    id?: number;
    job_order_id: number | string;
    jo_route_id?: number | null;
    reported_yield_quantity?: number | null;
    work_center_name?: string | null;
    work_center_names?: string[];
    previous_status?: string | null;
    status: string;
    changed_by_name?: string | null;
    changed_at: string;
    workflow_action?: string | null;
    remarks?: string | null;
    evidence_files?: StatusHistoryEvidence[];
}

export interface TraceabilityHistoryApiResponse {
    genealogy: TraceabilityBatchRecord[];
    movements: StockMovementRecord[];
    statusHistory: StatusHistoryItem[];
    warnings?: {
        genealogyError: string | null;
        historyError: string | null;
    };
}
