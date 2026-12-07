export type QuarantineSourceType =
  | "PURCHASE_RECEIVING_QA"
  | "PRODUCTION_JOB_ORDER_QA"
  | "WAREHOUSE_INSPECTION"
  | "CUSTOMER_RETURN_COMPLAINT"
  | "RECALL_QUALITY_ALERT"
  | "MANUAL_QUALITY_HOLD";

export type QuarantineItemType =
  | "FINISHED_GOODS"
  | "RAW_MATERIALS"
  | "PACKAGING_MATERIALS"
  | "SEMI_FINISHED_GOODS";

export type DefectSeverity = "CRITICAL" | "MAJOR" | "MINOR";

export type StockCondition =
  | "DAMAGED"
  | "CONTAMINATED"
  | "EXPIRED"
  | "SUSPECT"
  | "WRONG_SPECIFICATION"
  | "LABELING_DEFECT"
  | "PACKAGING_DEFECT"
  | "OTHER";

export type DispositionType =
  | "RELEASE"
  | "CONTINUE_HOLD"
  | "REWORK"
  | "RETURN_TO_SUPPLIER"
  | "DOWNGRADE_ALTERNATE_USE"
  | "SCRAP_DISPOSE";

export type QuarantineStatus =
  | "DRAFT"
  | "QUARANTINED"
  | "UNDER_INSPECTION"
  | "AWAITING_RESULTS"
  | "FOR_DISPOSITION_APPROVAL"
  | "APPROVED_FOR_RELEASE"
  | "APPROVED_FOR_REWORK"
  | "APPROVED_FOR_RETURN"
  | "APPROVED_FOR_DOWNGRADE"
  | "APPROVED_FOR_DISPOSAL"
  | "PARTIALLY_DISPOSED"
  | "CLOSED"
  | "CANCELLED";

export type InspectionPassFail = "PASS" | "FAIL" | "PENDING" | "INCONCLUSIVE";

export type DispositionExecutionStatus =
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "PARTIALLY_EXECUTED"
  | "EXECUTED"
  | "REJECTED";

export type ApprovalActionType =
  | "SUBMIT"
  | "REVIEW"
  | "APPROVE"
  | "REJECT"
  | "REQUEST_TESTING"
  | "REOPEN"
  | "REVERSE";

export type AttachmentType =
  | "PHOTO"
  | "LAB_REPORT"
  | "COA"
  | "DISPOSAL_CERTIFICATE"
  | "NCR_CAPA"
  | "OTHER";

export interface RawMaterialMetadata {
  po_no?: string | null;
  receipt_no?: string | null;
  coa_reference?: string | null;
  material_spec?: string | null;
  receiving_sample_ref?: string | null;
  bom_impact?: string | null;
  supplier_corrective_action_ref?: string | null;
}

export interface PackagingMaterialMetadata {
  packaging_component_type?: string | null;
  artwork_version?: string | null;
  label_text?: string | null;
  barcode_spec?: string | null;
  dimensions?: string | null;
  seal_integrity?: string | null;
  regulatory_info?: string | null;
  affected_finished_goods_lots?: string[];
}

export interface FinishedGoodsMetadata {
  job_order_no?: string | null;
  production_date?: string | null;
  line?: string | null;
  machine?: string | null;
  shift?: string | null;
  operator_or_team?: string | null;
  finished_goods_lot?: string | null;
  affected_customer_orders?: string[];
  recall_scope?: string | null;
  rework_feasibility?: string | null;
}

export type ItemTypeMetadata = RawMaterialMetadata &
  PackagingMaterialMetadata &
  FinishedGoodsMetadata;

export interface QuarantineCaseRow {
  id: number;
  case_no: string;
  source_type: QuarantineSourceType;
  source_reference: string | null;
  source_record_id: number | null;
  item_type: QuarantineItemType;
  company_id: number | null;
  branch_id: number;
  warehouse_id: number | null;
  quarantine_location: string | null;
  supplier_id: number | null;
  job_order_id: number | null;
  defect_reason_id: number | null;
  defect_code: string;
  severity: DefectSeverity;
  description: string | null;
  owner_id: number;
  target_decision_date: string;
  status: QuarantineStatus;
  item_type_metadata: ItemTypeMetadata | null;
  detected_by: number;
  detected_at: string;
  hold_posted_at: string | null;
  closed_at: string | null;
  created_by: number | null;
  updated_by: number | null;
  created_at: string;
  updated_at: string | null;
}

export interface QuarantineStockItemRow {
  id: number;
  case_id: number;
  product_id: number;
  inventory_lot_id: number | null;
  lot_no: string | null;
  batch_no: string | null;
  serial_no: string | null;
  barcode: string | null;
  uom_id: number | null;
  qty_identified: number;
  qty_sampled: number;
  qty_affected: number;
  qty_accepted: number;
  qty_rejected: number;
  qty_remaining_hold: number;
  manufacture_date: string | null;
  expiry_date: string | null;
  source_location: string | null;
  quarantine_location: string | null;
  unit_cost: number;
  exposure_value: number;
  stock_condition: StockCondition;
  related_lots: string[] | null;
  is_active_hold: number | boolean;
  created_at: string;
  updated_at: string | null;
  // Hydrated display fields
  product_code?: string | null;
  product_name?: string | null;
  uom_name?: string | null;
}

export interface QuarantineInspectionRow {
  id: number;
  case_id: number;
  sampling_method: string | null;
  sample_size: number | null;
  test_method: string | null;
  specification: string | null;
  tolerance: string | null;
  inspector_id: number;
  test_date: string;
  measured_value: string | null;
  pass_fail: InspectionPassFail;
  observation: string | null;
  lab_reference: string | null;
  conclusion: string | null;
  cause_category: string | null;
  detailed_root_cause: string | null;
  responsible_source: string | null;
  capa_reference: string | null;
  created_at: string;
  updated_at: string | null;
  inspector_name?: string | null;
}

export interface QuarantineDispositionRow {
  id: number;
  case_id: number;
  stock_item_id: number | null;
  disposition_type: DispositionType;
  quantity: number;
  executed_quantity: number;
  responsible_department_id: number | null;
  destination_location: string | null;
  rework_job_order_ref: string | null;
  rtv_reference: string | null;
  downgrade_product_id: number | null;
  disposal_method: string | null;
  witness_id: number | null;
  disposal_certificate_ref: string | null;
  new_lot_no: string | null;
  review_date: string | null;
  execution_status: DispositionExecutionStatus;
  posting_date: string | null;
  posting_reference: string | null;
  idempotency_key: string | null;
  rework_cost: number;
  write_off_value: number;
  supplier_recovery: number;
  debit_note_ref: string | null;
  replacement_ref: string | null;
  insurance_ref: string | null;
  remarks: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string | null;
  // Hydrated display fields
  department_name?: string | null;
  witness_name?: string | null;
  downgrade_product_name?: string | null;
}

export interface QuarantineApprovalRow {
  id: number;
  case_id: number;
  disposition_id: number | null;
  action_type: ApprovalActionType;
  authority_level: string | null;
  requested_by: number | null;
  acted_by: number;
  comments: string | null;
  created_at: string;
  acted_by_name?: string | null;
  requested_by_name?: string | null;
}

export interface QuarantineAttachmentRow {
  id: number;
  case_id: number;
  inspection_id: number | null;
  disposition_id: number | null;
  file_id: string;
  file_name: string | null;
  attachment_type: AttachmentType;
  uploaded_by: number;
  uploaded_at: string;
  uploaded_by_name?: string | null;
}

export interface QuarantineRegisterItem extends QuarantineCaseRow {
  branch_name: string | null;
  owner_name: string | null;
  detected_by_name: string | null;
  supplier_name: string | null;
  primary_product_code: string | null;
  primary_product_name: string | null;
  primary_lot_no: string | null;
  total_affected_qty: number;
  total_remaining_hold_qty: number;
  total_exposure_value: number;
  aging_days: number;
  is_overdue: boolean;
  stock_items_count: number;
}

export interface QuarantineCaseDetail extends QuarantineRegisterItem {
  stock_items: QuarantineStockItemRow[];
  inspections: QuarantineInspectionRow[];
  dispositions: QuarantineDispositionRow[];
  approvals: QuarantineApprovalRow[];
  attachments: QuarantineAttachmentRow[];
}

export interface QuarantineKpis {
  open_cases: number;
  quarantined_qty: number;
  total_exposure_value: number;
  overdue_cases: number;
  critical_open_cases: number;
  pending_approval_cases: number;
}

export interface QuarantineRegisterFilters {
  search?: string;
  source_type?: QuarantineSourceType | "ALL";
  item_type?: QuarantineItemType | "ALL";
  severity?: DefectSeverity | "ALL";
  status?: QuarantineStatus | "ALL" | "OPEN";
  branch_id?: string;
  aging_bucket?: "ALL" | "0_7" | "8_15" | "16_30" | "OVER_30" | "OVERDUE";
  page?: number;
  limit?: number;
}

export interface QuarantineLookupData {
  time_zone: string;
  branches: Array<{ id: number; name: string }>;
  users: Array<{ id: number; name: string; email: string }>;
  departments: Array<{ id: number; name: string }>;
  suppliers: Array<{ id: number; name: string }>;
  defect_reasons: Array<{ id: number; code: string; name: string; severity?: string | null }>;
  products: Array<{
    product_id: number;
    product_code: string | null;
    product_name: string;
    barcode: string | null;
    unit_of_measurement: number | null;
    cost_per_unit: number;
    is_serialized: boolean;
  }>;
  onhand_lots: Array<{
    branch_id: number;
    product_id: number;
    inventory_lot_id: number | null;
    lot_no: string | null;
    batch_no: string | null;
    onhand_qty: number;
    manufacture_date: string | null;
    expiry_date: string | null;
  }>;
}

export interface QuarantineReportSummary {
  aging_buckets: Array<{ bucket: string; case_count: number; qty: number; exposure_value: number }>;
  defect_pareto: Array<{ defect_code: string; case_count: number; qty: number; exposure_value: number }>;
  disposition_summary: Array<{
    disposition_type: DispositionType;
    line_count: number;
    planned_qty: number;
    executed_qty: number;
  }>;
  financial_summary: {
    total_exposure_value: number;
    total_rework_cost: number;
    total_write_off_value: number;
    total_supplier_recovery: number;
    net_quality_cost: number;
  };
  supplier_summary: Array<{
    supplier_id: number;
    supplier_name: string;
    case_count: number;
    total_qty: number;
    write_off_value: number;
    supplier_recovery: number;
  }>;
  production_summary: Array<{
    item_name: string;
    job_order_no: string;
    case_count: number;
    total_qty: number;
    root_cause: string;
  }>;
  packaging_summary: Array<{
    product_name: string;
    artwork_version: string;
    case_count: number;
    total_qty: number;
  }>;
  overdue_items: Array<{
    id: number;
    case_no: string;
    status: QuarantineStatus;
    severity: DefectSeverity;
    owner_name: string;
    target_decision_date: string;
    overdue_days: number;
    exposure_value: number;
  }>;
  recall_traceability: Array<{
    case_no: string;
    source_type: QuarantineSourceType;
    product_name: string;
    lot_no: string;
    related_lots: string[];
    status: QuarantineStatus;
  }>;
}
