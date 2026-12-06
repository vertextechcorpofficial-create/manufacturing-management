import { z } from "zod";
import {
    EQUIPMENT_CRITICALITIES,
    EQUIPMENT_DOC_TYPES,
    EQUIPMENT_STATUSES,
    LIFECYCLE_EVENT_TYPES,
    METER_SOURCES,
    METER_TYPES,
    OWNERSHIP_TYPES,
    TRANSFER_STATUSES,
} from "./equipment.constants";

const nullableString = z.string().trim().nullish().transform((v) => (v && v.length > 0 ? v : null));
const nullableNumber = z.union([z.number(), z.string(), z.null(), z.undefined()]).transform((v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
});
const nullableInt = z.union([z.number(), z.string(), z.null(), z.undefined()]).transform((v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isInteger(n) ? n : Number.isFinite(n) ? Math.trunc(n) : null;
});

export const equipmentClassSchema = z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    level: z.enum(["Class", "Category", "Subcategory"]).default("Class"),
    parent_id: z.number().nullable().optional(),
    spec_template_json: z.record(z.string(), z.unknown()).nullable().optional(),
    required_docs_json: z.array(z.string()).nullable().optional(),
    is_active: z.union([z.boolean(), z.number()]).optional(),
});

export type EquipmentClass = z.infer<typeof equipmentClassSchema>;

export const createEquipmentSchema = z.object({
    asset_id: nullableInt.optional(),
    equipment_code: z.string().trim().min(1, "Equipment code is required").max(100),
    equipment_name: z.string().trim().min(1, "Equipment name is required").max(255),
    asset_tag_qr: nullableString.optional(),
    class_id: z.coerce.number().int().positive("Equipment class is required"),
    category_id: nullableInt.optional(),
    subcategory_id: nullableInt.optional(),
    brand: nullableString.optional(),
    manufacturer: nullableString.optional(),
    model: nullableString.optional(),
    serial_number: nullableString.optional(),
    parent_equipment_id: nullableInt.optional(),
    criticality: z.enum(EQUIPMENT_CRITICALITIES).default("Medium"),
    ownership_type: z.enum(OWNERSHIP_TYPES).default("Owned"),

    // Technical & Operating Specifications
    rated_capacity: nullableNumber.optional(),
    actual_capacity: nullableNumber.optional(),
    capacity_unit_id: nullableInt.optional(),
    output_per_hour: nullableNumber.optional(),
    cycle_time_seconds: nullableNumber.optional(),
    utilization_target_pct: nullableNumber.optional(),
    efficiency_target_pct: nullableNumber.optional(),
    dimensions: nullableString.optional(),
    net_weight_kg: nullableNumber.optional(),
    gross_weight_kg: nullableNumber.optional(),
    power_rating: nullableString.optional(),
    voltage_phase_freq: nullableString.optional(),
    class_specs_json: z.record(z.string(), z.unknown()).nullable().optional(),

    // Maintenance & Calibration
    maintenance_class: nullableString.optional(),
    pm_frequency_days: nullableInt.optional(),
    last_maintenance_date: nullableString.optional(),
    next_maintenance_due: nullableString.optional(),
    calibration_required: z.union([z.boolean(), z.number()]).optional().transform((v) => (v ? 1 : 0)),
    calibration_frequency_days: nullableInt.optional(),
    calibration_tolerance: nullableString.optional(),
    last_calibration_date: nullableString.optional(),
    next_calibration_due: nullableString.optional(),

    // Location & Assignment
    company_id: nullableInt.optional(),
    branch_id: nullableInt.optional(),
    plant_id: nullableInt.optional(),
    warehouse_id: nullableInt.optional(),
    building: nullableString.optional(),
    floor: nullableString.optional(),
    zone: nullableString.optional(),
    department_id: nullableInt.optional(),
    production_line_id: nullableInt.optional(),
    work_center_id: nullableInt.optional(),
    physical_location_notes: nullableString.optional(),
    responsible_department_id: nullableInt.optional(),
    custodian_user_id: nullableInt.optional(),
    production_supervisor_id: nullableInt.optional(),
    operator_group: nullableString.optional(),
    assignment_effective_date: nullableString.optional(),

    // Acquisition, Financial, Warranty, Insurance & Disposal
    supplier_id: nullableInt.optional(),
    purchase_order_ref: nullableString.optional(),
    invoice_ref: nullableString.optional(),
    acquisition_date: nullableString.optional(),
    delivery_date: nullableString.optional(),
    installation_date: nullableString.optional(),
    commissioning_date: nullableString.optional(),
    acquisition_cost: nullableNumber.optional(),
    additional_cap_cost: z
        .union([z.number(), z.string(), z.null(), z.undefined()])
        .optional()
        .transform((v) => {
            if (v === null || v === undefined || v === "") return 0;
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
        }),
    asset_account_id: nullableInt.optional(),
    cost_center_id: nullableInt.optional(),
    machine_hour_rate: nullableNumber.optional(),
    warranty_start_date: nullableString.optional(),
    warranty_end_date: nullableString.optional(),
    warranty_terms: nullableString.optional(),
    insurance_policy_no: nullableString.optional(),
    insurer: nullableString.optional(),
    insurance_coverage: nullableNumber.optional(),
    insurance_expiry_date: nullableString.optional(),
    disposal_date: nullableString.optional(),
    disposal_ref: nullableString.optional(),
});

export type CreateEquipmentInput = z.infer<typeof createEquipmentSchema>;
export type CreateEquipmentPayload = z.input<typeof createEquipmentSchema>;

export const updateEquipmentSchema = createEquipmentSchema.partial().extend({
    revision_reason: nullableString.optional(),
});
export type UpdateEquipmentInput = z.infer<typeof updateEquipmentSchema>;
export type UpdateEquipmentPayload = z.input<typeof updateEquipmentSchema>;

export const statusTransitionSchema = z.object({
    to_status: z.enum(EQUIPMENT_STATUSES),
    reason: nullableString.optional(),
    reference_no: nullableString.optional(),
    safety_checks_completed: z.boolean().optional(),
    open_work_cleared: z.boolean().optional(),
    disposal_ref: nullableString.optional(),
    disposal_date: nullableString.optional(),
});
export type StatusTransitionInput = z.infer<typeof statusTransitionSchema>;

export const createTransferSchema = z.object({
    to_branch_id: nullableInt.optional(),
    to_plant_id: nullableInt.optional(),
    to_warehouse_id: nullableInt.optional(),
    to_building: nullableString.optional(),
    to_floor: nullableString.optional(),
    to_zone: nullableString.optional(),
    to_department_id: nullableInt.optional(),
    to_production_line_id: nullableInt.optional(),
    to_work_center_id: nullableInt.optional(),
    to_custodian_user_id: nullableInt.optional(),
    to_production_supervisor_id: nullableInt.optional(),
    to_operator_group: nullableString.optional(),
    effective_date: z.string().trim().min(1, "Effective date is required"),
    reason: z.string().trim().min(1, "Transfer reason is required"),
    auto_approve: z.boolean().optional(),
});
export type CreateTransferInput = z.infer<typeof createTransferSchema>;

export const createDocumentSchema = z.object({
    doc_type: z.enum(EQUIPMENT_DOC_TYPES),
    title: z.string().trim().min(1, "Document title is required").max(255),
    file_id: z.string().trim().min(1, "File reference is required").max(100),
    revision_no: z.string().trim().max(50).optional().default("1.0"),
    issue_date: nullableString.optional(),
    expiry_date: nullableString.optional(),
    reminder_days_before: z.coerce.number().int().min(0).max(365).optional().default(30),
    is_mandatory: z.boolean().optional().default(false),
});
export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;

export const createMeterReadingSchema = z.object({
    meter_type: z.enum(METER_TYPES),
    reading_value: z.coerce.number().min(0, "Reading value must be non-negative"),
    reading_unit: z.string().trim().min(1, "Reading unit is required").max(50),
    reading_date: z.string().trim().min(1, "Reading date is required"),
    source: z.enum(METER_SOURCES).optional().default("Manual"),
    notes: nullableString.optional(),
});
export type CreateMeterReadingInput = z.infer<typeof createMeterReadingSchema>;

export interface EquipmentRecord {
    id: number;
    asset_id: number | null;
    equipment_code: string;
    equipment_name: string;
    asset_tag_qr: string | null;
    class_id: number;
    category_id: number | null;
    subcategory_id: number | null;
    brand: string | null;
    manufacturer: string | null;
    model: string | null;
    serial_number: string | null;
    parent_equipment_id: number | null;
    criticality: (typeof EQUIPMENT_CRITICALITIES)[number];
    ownership_type: (typeof OWNERSHIP_TYPES)[number];
    status: (typeof EQUIPMENT_STATUSES)[number];
    is_available_for_production: number | boolean;
    rated_capacity: number | null;
    actual_capacity: number | null;
    capacity_unit_id: number | null;
    output_per_hour: number | null;
    cycle_time_seconds: number | null;
    utilization_target_pct: number | null;
    efficiency_target_pct: number | null;
    dimensions: string | null;
    net_weight_kg: number | null;
    gross_weight_kg: number | null;
    power_rating: string | null;
    voltage_phase_freq: string | null;
    class_specs_json: Record<string, unknown> | null;
    maintenance_class: string | null;
    pm_frequency_days: number | null;
    last_maintenance_date: string | null;
    next_maintenance_due: string | null;
    calibration_required: number | boolean;
    calibration_frequency_days: number | null;
    calibration_tolerance: string | null;
    last_calibration_date: string | null;
    next_calibration_due: string | null;
    company_id: number | null;
    branch_id: number | null;
    plant_id: number | null;
    warehouse_id: number | null;
    building: string | null;
    floor: string | null;
    zone: string | null;
    department_id: number | null;
    production_line_id: number | null;
    work_center_id: number | null;
    physical_location_notes: string | null;
    responsible_department_id: number | null;
    custodian_user_id: number | null;
    production_supervisor_id: number | null;
    operator_group: string | null;
    assignment_effective_date: string | null;
    supplier_id: number | null;
    purchase_order_ref: string | null;
    invoice_ref: string | null;
    acquisition_date: string | null;
    delivery_date: string | null;
    installation_date: string | null;
    commissioning_date: string | null;
    acquisition_cost: number | null;
    additional_cap_cost: number | null;
    asset_account_id: number | null;
    cost_center_id: number | null;
    machine_hour_rate: number | null;
    warranty_start_date: string | null;
    warranty_end_date: string | null;
    warranty_terms: string | null;
    insurance_policy_no: string | null;
    insurer: string | null;
    insurance_coverage: number | null;
    insurance_expiry_date: string | null;
    disposal_date: string | null;
    disposal_ref: string | null;
    disposal_approved_by: number | null;
    revision_no: number;
    created_by: number | null;
    approved_by: number | null;
    approved_at: string | null;
    commissioned_by: number | null;
    date_created: string | null;
    date_updated: string | null;
}

export interface EquipmentTransferRecord {
    id: number;
    equipment_id: number;
    transfer_no: string;
    from_location_json: Record<string, unknown>;
    to_location_json: Record<string, unknown>;
    effective_date: string;
    reason: string;
    status: (typeof TRANSFER_STATUSES)[number];
    requested_by: number | null;
    approved_by: number | null;
    approved_at: string | null;
    custodian_acknowledged_by: number | null;
    custodian_acknowledged_at: string | null;
    date_created: string | null;
}

export interface EquipmentDocumentRecord {
    id: number;
    equipment_id: number;
    doc_type: (typeof EQUIPMENT_DOC_TYPES)[number];
    title: string;
    file_id: string;
    revision_no: string | null;
    issue_date: string | null;
    expiry_date: string | null;
    reminder_days_before: number;
    is_mandatory: number | boolean;
    is_active: number | boolean;
    uploaded_by: number | null;
    date_created: string | null;
}

export interface EquipmentMeterReadingRecord {
    id: number;
    equipment_id: number;
    meter_type: (typeof METER_TYPES)[number];
    reading_value: number;
    reading_unit: string;
    reading_date: string;
    source: (typeof METER_SOURCES)[number];
    notes: string | null;
    recorded_by: number | null;
    date_created: string | null;
}

export interface EquipmentLifecycleEventRecord {
    id: number;
    equipment_id: number;
    event_type: (typeof LIFECYCLE_EVENT_TYPES)[number];
    from_status: string | null;
    to_status: string | null;
    reference_no: string | null;
    reason: string | null;
    metadata_json: Record<string, unknown> | null;
    performed_by: number | null;
    performed_at: string;
}

export interface EquipmentLookups {
    classes: EquipmentClass[];
    branches: Array<{ id: number; branch_name: string; branch_code: string }>;
    departments: Array<{ department_id: number; department_name: string }>;
    workCenters: Array<{ work_center_id: number; work_center_name: string; production_line_id?: number | null }>;
    users: Array<{ user_id: number; full_name: string; user_position?: string | null }>;
    suppliers: Array<{ id: number; supplier_name: string }>;
    units: Array<{ unit_id: number; unit_name: string; unit_shortcut?: string | null }>;
    accounts: Array<{ coa_id: number; gl_code: string | null; account_title: string | null }>;
    assets: Array<{ id: number; serial: string | null; barcode: string | null; rfid_code: string | null; acquisition_cost: number | null }>;
}

export interface EquipmentDashboardSummary {
    total: number;
    availableForProduction: number;
    underMaintenanceOrBreakdown: number;
    calibrationHold: number;
    criticalAssets: number;
    pendingApproval: number;
    maintenanceDueSoon: number;
    calibrationDueSoon: number;
    expiringDocumentsSoon: number;
    byStatus: Record<string, number>;
    byClass: Array<{ class_id: number; class_name: string; count: number }>;
}
