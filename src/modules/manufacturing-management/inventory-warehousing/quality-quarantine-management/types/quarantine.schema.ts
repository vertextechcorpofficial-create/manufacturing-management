import { z } from "zod";

export const quarantineSourceTypeSchema = z.enum([
  "PURCHASE_RECEIVING_QA",
  "PRODUCTION_JOB_ORDER_QA",
  "WAREHOUSE_INSPECTION",
  "CUSTOMER_RETURN_COMPLAINT",
  "RECALL_QUALITY_ALERT",
  "MANUAL_QUALITY_HOLD",
]);

export const quarantineItemTypeSchema = z.enum([
  "FINISHED_GOODS",
  "RAW_MATERIALS",
  "PACKAGING_MATERIALS",
  "SEMI_FINISHED_GOODS",
]);

export const defectSeveritySchema = z.enum(["CRITICAL", "MAJOR", "MINOR"]);

export const stockConditionSchema = z.enum([
  "DAMAGED",
  "CONTAMINATED",
  "EXPIRED",
  "SUSPECT",
  "WRONG_SPECIFICATION",
  "LABELING_DEFECT",
  "PACKAGING_DEFECT",
  "OTHER",
]);

export const dispositionTypeSchema = z.enum([
  "RELEASE",
  "CONTINUE_HOLD",
  "REWORK",
  "RETURN_TO_SUPPLIER",
  "DOWNGRADE_ALTERNATE_USE",
  "SCRAP_DISPOSE",
]);

export const inspectionPassFailSchema = z.enum([
  "PASS",
  "FAIL",
  "PENDING",
  "INCONCLUSIVE",
]);

export const attachmentTypeSchema = z.enum([
  "PHOTO",
  "LAB_REPORT",
  "COA",
  "DISPOSAL_CERTIFICATE",
  "NCR_CAPA",
  "OTHER",
]);

export const itemTypeMetadataSchema = z
  .object({
    po_no: z.string().nullable().optional(),
    receipt_no: z.string().nullable().optional(),
    coa_reference: z.string().nullable().optional(),
    material_spec: z.string().nullable().optional(),
    receiving_sample_ref: z.string().nullable().optional(),
    bom_impact: z.string().nullable().optional(),
    supplier_corrective_action_ref: z.string().nullable().optional(),
    packaging_component_type: z.string().nullable().optional(),
    artwork_version: z.string().nullable().optional(),
    label_text: z.string().nullable().optional(),
    barcode_spec: z.string().nullable().optional(),
    dimensions: z.string().nullable().optional(),
    seal_integrity: z.string().nullable().optional(),
    regulatory_info: z.string().nullable().optional(),
    affected_finished_goods_lots: z.array(z.string()).optional(),
    job_order_no: z.string().nullable().optional(),
    production_date: z.string().nullable().optional(),
    line: z.string().nullable().optional(),
    machine: z.string().nullable().optional(),
    shift: z.string().nullable().optional(),
    operator_or_team: z.string().nullable().optional(),
    finished_goods_lot: z.string().nullable().optional(),
    affected_customer_orders: z.array(z.string()).optional(),
    recall_scope: z.string().nullable().optional(),
    rework_feasibility: z.string().nullable().optional(),
  })
  .optional()
  .nullable();

export const createStockItemSchema = z.object({
  product_id: z.coerce.number().int().positive("Product is required"),
  inventory_lot_id: z.coerce.number().int().positive().nullable().optional(),
  lot_no: z.string().trim().max(100).nullable().optional(),
  batch_no: z.string().trim().max(100).nullable().optional(),
  serial_no: z.string().trim().max(100).nullable().optional(),
  barcode: z.string().trim().max(255).nullable().optional(),
  uom_id: z.coerce.number().int().positive().nullable().optional(),
  qty_identified: z.coerce.number().positive("Identified quantity must be greater than 0"),
  qty_affected: z.coerce.number().positive("Affected quantity must be greater than 0"),
  manufacture_date: z.string().nullable().optional(),
  expiry_date: z.string().nullable().optional(),
  source_location: z.string().trim().max(100).nullable().optional(),
  quarantine_location: z.string().trim().max(100).nullable().optional(),
  unit_cost: z.coerce.number().min(0).default(0),
  stock_condition: stockConditionSchema.default("SUSPECT"),
  related_lots: z.array(z.string().trim().min(1)).optional(),
});

export const createQuarantineCaseSchema = z.object({
  source_type: quarantineSourceTypeSchema,
  source_reference: z.string().trim().max(100).nullable().optional(),
  source_record_id: z.coerce.number().int().positive().nullable().optional(),
  item_type: quarantineItemTypeSchema,
  company_id: z.coerce.number().int().positive().nullable().optional(),
  branch_id: z.coerce.number().int().positive("Branch / Warehouse is required"),
  warehouse_id: z.coerce.number().int().positive().nullable().optional(),
  quarantine_location: z.string().trim().max(100).nullable().optional(),
  supplier_id: z.coerce.number().int().positive().nullable().optional(),
  job_order_id: z.coerce.number().int().positive().nullable().optional(),
  defect_reason_id: z.coerce.number().int().positive().nullable().optional(),
  defect_code: z.string().trim().min(1, "Defect code / reason is required").max(100),
  severity: defectSeveritySchema.default("MAJOR"),
  description: z.string().trim().max(2000).nullable().optional(),
  owner_id: z.coerce.number().int().positive("Responsible QA owner is required"),
  target_decision_date: z.string().min(1, "Target decision date is required"),
  post_hold_immediately: z.boolean().default(false),
  item_type_metadata: itemTypeMetadataSchema,
  stock_items: z
    .array(createStockItemSchema)
    .min(1, "At least one affected stock item is required"),
});

export const postHoldSchema = z.object({
  quarantine_location: z.string().trim().min(1, "Quarantine location is required before posting"),
  comments: z.string().trim().max(1000).optional(),
});

export const recordInspectionSchema = z.object({
  sampling_method: z.string().trim().max(100).nullable().optional(),
  sample_size: z.coerce.number().min(0).nullable().optional(),
  test_method: z.string().trim().max(150).nullable().optional(),
  specification: z.string().trim().max(255).nullable().optional(),
  tolerance: z.string().trim().max(100).nullable().optional(),
  inspector_id: z.coerce.number().int().positive("Inspector is required"),
  test_date: z.string().optional(),
  measured_value: z.string().trim().max(255).nullable().optional(),
  pass_fail: inspectionPassFailSchema.default("PENDING"),
  observation: z.string().trim().max(2000).nullable().optional(),
  lab_reference: z.string().trim().max(100).nullable().optional(),
  conclusion: z.string().trim().max(2000).nullable().optional(),
  cause_category: z.string().trim().max(100).nullable().optional(),
  detailed_root_cause: z.string().trim().max(2000).nullable().optional(),
  responsible_source: z.string().trim().max(150).nullable().optional(),
  capa_reference: z.string().trim().max(100).nullable().optional(),
  awaiting_external_results: z.boolean().default(false),
});

export const dispositionLineInputSchema = z.object({
  stock_item_id: z.coerce.number().int().positive().nullable().optional(),
  disposition_type: dispositionTypeSchema,
  quantity: z.coerce.number().positive("Disposition quantity must be greater than 0"),
  responsible_department_id: z.coerce.number().int().positive().nullable().optional(),
  destination_location: z.string().trim().max(100).nullable().optional(),
  rework_job_order_ref: z.string().trim().max(100).nullable().optional(),
  rtv_reference: z.string().trim().max(100).nullable().optional(),
  downgrade_product_id: z.coerce.number().int().positive().nullable().optional(),
  disposal_method: z.string().trim().max(150).nullable().optional(),
  witness_id: z.coerce.number().int().positive().nullable().optional(),
  disposal_certificate_ref: z.string().trim().max(100).nullable().optional(),
  new_lot_no: z.string().trim().max(100).nullable().optional(),
  review_date: z.string().nullable().optional(),
  rework_cost: z.coerce.number().min(0).default(0),
  write_off_value: z.coerce.number().min(0).default(0),
  supplier_recovery: z.coerce.number().min(0).default(0),
  debit_note_ref: z.string().trim().max(100).nullable().optional(),
  replacement_ref: z.string().trim().max(100).nullable().optional(),
  insurance_ref: z.string().trim().max(100).nullable().optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
});

export const submitDispositionSchema = z.object({
  dispositions: z
    .array(dispositionLineInputSchema)
    .min(1, "At least one disposition line is required"),
  comments: z.string().trim().max(1000).optional(),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT", "REQUEST_TESTING"]),
  authority_level: z.string().trim().max(100).default("QA_APPROVER"),
  comments: z.string().trim().max(1000).optional(),
});

export const executePostingSchema = z.object({
  disposition_id: z.coerce.number().int().positive("Disposition ID is required"),
  execute_quantity: z.coerce.number().positive("Execute quantity must be greater than 0"),
  idempotency_key: z.string().trim().min(8, "Idempotency key is required").max(100),
  destination_location: z.string().trim().max(100).nullable().optional(),
  rework_job_order_ref: z.string().trim().max(100).nullable().optional(),
  rtv_reference: z.string().trim().max(100).nullable().optional(),
  disposal_method: z.string().trim().max(150).nullable().optional(),
  witness_id: z.coerce.number().int().positive().nullable().optional(),
  disposal_certificate_ref: z.string().trim().max(100).nullable().optional(),
  new_lot_no: z.string().trim().max(100).nullable().optional(),
  posting_reference: z.string().trim().max(100).nullable().optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
});

export const reopenCaseSchema = z.object({
  reason: z.string().trim().min(5, "A detailed reason is required to reopen a closed case").max(1000),
  authority_level: z.string().trim().max(100).default("QA_MANAGER"),
});

export const expandRelatedLotsSchema = z.object({
  stock_items: z.array(createStockItemSchema).min(1),
});

export const addAttachmentSchema = z.object({
  inspection_id: z.coerce.number().int().positive().nullable().optional(),
  disposition_id: z.coerce.number().int().positive().nullable().optional(),
  file_id: z.string().trim().min(1, "File reference is required").max(100),
  file_name: z.string().trim().max(255).nullable().optional(),
  attachment_type: attachmentTypeSchema.default("PHOTO"),
});

export type CreateQuarantineCaseInput = z.infer<typeof createQuarantineCaseSchema>;
export type PostHoldInput = z.infer<typeof postHoldSchema>;
export type RecordInspectionInput = z.infer<typeof recordInspectionSchema>;
export type SubmitDispositionInput = z.infer<typeof submitDispositionSchema>;
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;
export type ExecutePostingInput = z.infer<typeof executePostingSchema>;
export type ReopenCaseInput = z.infer<typeof reopenCaseSchema>;
export type ExpandRelatedLotsInput = z.infer<typeof expandRelatedLotsSchema>;
export type AddAttachmentInput = z.infer<typeof addAttachmentSchema>;
