import type {
    InspectionDisposition,
    ProductionStageCode,
    QueueStatusView,
} from "./constants";

export type DefectClass = "Critical" | "Major" | "Minor";
export type CheckKind = "Measured" | "Attribute";
export type SpecialCharacteristic = "" | "SC" | "CC";
export type ControlTag = "" | "CCP" | "OPRP";
export type SamplingMode = "iso_2859_1" | "fixed";
export type SamplingLevel = "I" | "II" | "III";
export type SamplingVerdict = "Accept" | "Reject";
export type LineVerdict = "OK" | "NG";

export type JobOrderInspectionState =
    | "not_started"
    | "in_progress"
    | "attention"
    | "ready_for_closing"
    | "for_closing"
    | "closed";

export interface QASamplingConfig {
    sampling_mode: SamplingMode;
    sampling_level: SamplingLevel;
    fixed_sample_size: number;
    aql_critical: string;
    aql_major: string;
    aql_minor: string;
}

export interface QARecordFields {
    rec_lot: boolean;
    rec_qty: boolean;
    rec_source_ref: boolean;
    rec_gauge: boolean;
    rec_inspector: boolean;
    rec_approver: boolean;
    rec_disposition: boolean;
    rec_ncr: boolean;
    rec_car: boolean;
    rec_special_char: boolean;
}

export interface FilterLookupOption {
    id: number;
    name: string;
}

export interface ApproverOption {
    user_id: number;
    full_name: string;
    role: string | null;
}

export interface JobOrderQueueRow {
    job_order_id: number;
    job_order_no: string;
    status: string;
    product_id: number;
    product_description: string;
    product_code: string;
    product_type_id: number | null;
    product_type_name: string;
    branch_id: number;
    branch_name: string;
    work_center_id: number | null;
    work_center_name: string;
    production_line_name: string | null;
    uom_shortcut: string;
    target_quantity: number;
    actual_quantity_produced: number;
    logged_shift_quantity: number;
    total_yield_rows: number;
    inspected_yield_rows: number;
    verified_good_qty: number;
    verified_bad_qty: number;
    start_date: string | null;
    end_date: string | null;
    is_overdue: boolean;
    inspection_count: number;
    initial_accepted_count: number;
    in_process_count: number;
    final_count: number;
    has_hold: boolean;
    has_rework: boolean;
    has_rejected: boolean;
    oldest_hold_at: string | null;
    all_final_complete: boolean;
    inspection_state: JobOrderInspectionState;
    inspection_state_label: string;
    created_at: string | null;
    modified_at: string | null;
}

export interface QueuePaginationMeta {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
}

export interface ProductionInspectionQueueResponse {
    statusView: QueueStatusView;
    jobOrders: JobOrderQueueRow[];
    workCenters: FilterLookupOption[];
    branches: FilterLookupOption[];
    productTypes: FilterLookupOption[];
    timeZone: string | null;
    todayInZone: string | null;
    pagination?: QueuePaginationMeta;
}

export interface JobOrderRouteItem {
    jo_route_id: number;
    sequence_order: number;
    operation_name: string;
    work_center_id: number | null;
    work_center_name: string;
    status: string;
    qa_template_id: number | null;
    qa_template_revision_id: number | null;
}

export interface ShiftOutputItem {
    ledger_id: number;
    shift_name: string;
    production_date: string | null;
    logged_at: string | null;
    yield_quantity: number;
    scrap_quantity: number;
    rejected_quantity: number;
    lot_number: string | null;
    work_center_name: string;
    latest_final_run_id: number | null;
    latest_final_record_no: string | null;
    latest_final_result: SamplingVerdict | null;
    latest_final_disposition: InspectionDisposition | null;
    latest_good_qty: number | null;
    latest_bad_qty: number | null;
    latest_inspected_at: string | null;
    status: "pending" | "accepted" | "rejected" | "hold" | "rework";
}

export interface TemplateParameterSnapshot {
    parameter_id: number | null;
    sequence_order: number;
    test_name: string;
    specification: string;
    measurement_method: string;
    defect_class: DefectClass;
    check_kind: CheckKind;
    special_characteristic: SpecialCharacteristic;
    control_tag: ControlTag;
    reaction_plan: string;
    min_value: number | null;
    max_value: number | null;
    uom_id: number | null;
    uom_shortcut: string;
}

export interface TemplateSectionSnapshot {
    section_id: number | null;
    section_title: string;
    sequence_order: number;
    parameters: TemplateParameterSnapshot[];
}

export interface EligibleTemplateCandidate {
    template_id: number;
    current_revision_id: number;
    document_no: string;
    revision: string;
    template_name: string;
    description: string | null;
    inspection_type: ProductionStageCode;
    effective_date: string | null;
    product_type_id: number | null;
    product_type_name: string;
    product_id: number | null;
    product_description: string | null;
    match_rank: "exact_product" | "parent_product" | "product_type";
    drawing_ref: string | null;
    control_plan_ref: string | null;
    retention_period: string | null;
    standards: string[];
    sampling: QASamplingConfig;
    record_fields: QARecordFields;
    sections: TemplateSectionSnapshot[];
}

export interface InspectionRunLineRecord {
    run_line_id: number;
    run_id: number;
    parameter_id: number | null;
    section_title: string;
    sequence_order: number;
    characteristic_name: string;
    specification: string;
    measurement_method: string;
    defect_class: DefectClass;
    check_kind: CheckKind;
    special_characteristic: SpecialCharacteristic;
    control_tag: ControlTag;
    reaction_plan: string;
    uom_id: number | null;
    uom_shortcut: string;
    min_limit: number | null;
    max_limit: number | null;
    code_letter: string | null;
    planned_sample_size: number;
    actual_sample_size: number;
    ac_limit: number;
    re_limit: number;
    defective_qty: number;
    reading_min: number | null;
    reading_max: number | null;
    gauge_id: string | null;
    gauge_cal_due: string | null;
    line_result: LineVerdict;
}

export interface InspectionRunRecord {
    run_id: number;
    record_no: string;
    inspection_category: string;
    inspection_type: ProductionStageCode;
    template_id: number;
    template_revision_id: number;
    template_doc_no: string;
    template_revision_code: string;
    template_name_snapshot: string;
    job_order_id: number;
    yield_ledger_id: number | null;
    jo_route_id: number | null;
    product_id: number;
    branch_id: number;
    work_center_id: number | null;
    shift_label: string | null;
    inspected_lot_qty: number;
    is_manual_qty: boolean;
    manual_qty_reason: string | null;
    good_qty: number | null;
    bad_qty: number | null;
    inspection_date: string;
    is_reinspection: boolean;
    reinspection_of_run_id: number | null;
    superseded_by_run_id: number | null;
    sampling_mode: SamplingMode;
    sampling_level: SamplingLevel | null;
    fixed_sample_size: number | null;
    aql_critical: string | null;
    aql_major: string | null;
    aql_minor: string | null;
    sampling_result: SamplingVerdict;
    disposition: InspectionDisposition;
    ncr_no: string | null;
    car_no: string | null;
    has_sample_deviation: boolean;
    deviation_reason: string | null;
    notes: string | null;
    inspector_id: number;
    inspector_name: string;
    approver_id: number | null;
    approver_name: string | null;
    voided_at: string | null;
    voided_by: number | null;
    voided_by_name: string | null;
    void_reason: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string | null;
    lines: InspectionRunLineRecord[];
}

export interface JobOrderHubResponse {
    jobOrder: JobOrderQueueRow;
    routes: JobOrderRouteItem[];
    shiftOutputs: ShiftOutputItem[];
    templatesByStage: Record<ProductionStageCode, EligibleTemplateCandidate[]>;
    runs: InspectionRunRecord[];
    approvers: ApproverOption[];
    currentUser: {
        user_id: number;
        full_name: string;
        can_void: boolean;
    };
    timeZone: string | null;
    todayInZone: string | null;
    isReadOnly: boolean;
    canReconcileStatus: boolean;
}

export interface LiveRunLineDraft {
    key: string;
    parameter_id: number | null;
    section_title: string;
    sequence_order: number;
    characteristic_name: string;
    specification: string;
    measurement_method: string;
    defect_class: DefectClass;
    check_kind: CheckKind;
    special_characteristic: SpecialCharacteristic;
    control_tag: ControlTag;
    reaction_plan: string;
    uom_id: number | null;
    uom_shortcut: string;
    min_limit: number | null;
    max_limit: number | null;
    actual_sample_input: string;
    defective_input: string;
    reading_min_input: string;
    reading_max_input: string;
    gauge_id: string;
    gauge_cal_due: string;
}

export interface LiveRunDraft {
    job_order_id: number;
    stage: ProductionStageCode;
    template: EligibleTemplateCandidate;
    yield_ledger_id: number | null;
    jo_route_id: number | null;
    shift_label: string;
    inspected_lot_qty: number;
    is_manual_qty: boolean;
    manual_qty_reason: string;
    reinspection_of_run_id: number | null;
    good_qty_input: string;
    bad_qty_input: string;
    disposition: InspectionDisposition | "";
    ncr_no: string;
    car_no: string;
    deviation_reason: string;
    approver_id: number | null;
    notes: string;
    lines: LiveRunLineDraft[];
}

export interface SubmitInspectionRunPayload {
    inspection_type: ProductionStageCode;
    template_id: number;
    template_revision_id: number;
    yield_ledger_id: number | null;
    jo_route_id: number | null;
    shift_label: string | null;
    is_manual_qty: boolean;
    manual_qty: number | null;
    manual_qty_reason: string | null;
    reinspection_of_run_id: number | null;
    good_qty: number | null;
    bad_qty: number | null;
    disposition: InspectionDisposition;
    ncr_no: string | null;
    car_no: string | null;
    deviation_reason: string | null;
    approver_id: number | null;
    notes: string | null;
    lines: Array<{
        parameter_id: number | null;
        sequence_order: number;
        actual_sample_size: number;
        defective_qty: number;
        reading_min: number | null;
        reading_max: number | null;
        gauge_id: string | null;
        gauge_cal_due: string | null;
    }>;
}

export interface SubmitInspectionRunResponse {
    run: InspectionRunRecord;
    jobOrderStatus: string;
    transitionedToForClosing: boolean;
    transitionPending: boolean;
    transitionWarning: string | null;
    templateRevisionNotice: string | null;
}
