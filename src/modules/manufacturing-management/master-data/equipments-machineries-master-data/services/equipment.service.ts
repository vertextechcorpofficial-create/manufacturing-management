import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import {
    CRITICAL_REVISION_FIELDS,
    DEFAULT_EQUIPMENT_CLASSES,
    PRODUCTION_ALLOWED_STATUSES,
    STATUS_TRANSITIONS,
    type EquipmentStatus,
    type LifecycleEventType,
} from "../types/equipment.constants";
import type {
    CreateDocumentInput,
    CreateEquipmentInput,
    CreateMeterReadingInput,
    CreateTransferInput,
    EquipmentClass,
    EquipmentDashboardSummary,
    EquipmentDocumentRecord,
    EquipmentLifecycleEventRecord,
    EquipmentLookups,
    EquipmentMeterReadingRecord,
    EquipmentRecord,
    EquipmentTransferRecord,
    StatusTransitionInput,
    UpdateEquipmentInput,
} from "../types/equipment.schema";

export class EquipmentServiceError extends Error {
    statusCode: number;
    constructor(message: string, statusCode = 400) {
        super(message);
        this.name = "EquipmentServiceError";
        this.statusCode = statusCode;
    }
}

const FIELD_LABELS: Record<string, string> = {
    equipment_code: "Equipment Code",
    equipment_name: "Equipment Name",
    asset_tag_qr: "Asset Tag / QR Code",
    class_id: "Equipment Class",
    category_id: "Category",
    subcategory_id: "Subcategory",
    serial_number: "Serial Number",
    parent_equipment_id: "Parent Equipment",
    asset_id: "Linked Asset Record",
    criticality: "Criticality",
    ownership_type: "Ownership Type",
    rated_capacity: "Rated Capacity",
    actual_capacity: "Actual Capacity",
    capacity_unit_id: "Capacity Unit",
    output_per_hour: "Output per Hour",
    cycle_time_seconds: "Cycle Time",
    branch_id: "Branch",
    department_id: "Department",
    work_center_id: "Work Center",
    custodian_user_id: "Custodian",
    supplier_id: "Supplier",
    acquisition_cost: "Acquisition Cost",
    additional_cap_cost: "Additional Capitalization Cost",
    asset_account_id: "Asset GL Account",
    machine_hour_rate: "Machine Hour Rate",
    warranty_end_date: "Warranty End Date",
    insurance_expiry_date: "Insurance Expiry Date",
    effective_date: "Effective Date",
    reason: "Reason",
    title: "Document Title",
    file_id: "File Reference",
    reading_value: "Reading Value",
    reading_unit: "Reading Unit",
};

export function formatFieldLabel(field: string): string {
    return FIELD_LABELS[field] || field.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDirectusError(rawMessage: string, status: number): string {
    if (status === 401 || status === 403) {
        return "You do not have permission to perform this action.";
    }
    if (status === 404) {
        return "The requested equipment record could not be found.";
    }

    const fieldMatch = rawMessage.match(/field\s+"([^"]+)"/i);
    const fieldLabel = fieldMatch ? formatFieldLabel(fieldMatch[1]) : null;

    if (/can't be null|cannot be null|must not be null/i.test(rawMessage)) {
        return fieldLabel
            ? `${fieldLabel} is required. Please enter a value.`
            : "A required field is missing. Please complete all required fields.";
    }
    if (/has to be unique|duplicate entry/i.test(rawMessage)) {
        return fieldLabel
            ? `This ${fieldLabel} is already in use. Please enter a different value.`
            : "A unique identifier is already in use. Please check Equipment Code, Asset Tag, and Serial Number.";
    }
    if (/foreign key|invalid foreign/i.test(rawMessage)) {
        return fieldLabel
            ? `The selected ${fieldLabel} is no longer valid. Please choose another option.`
            : "One of the selected reference items is invalid. Please re-select and try again.";
    }
    if (status >= 500) {
        return "Something went wrong on the server while saving. Please try again in a moment.";
    }
    return "Unable to save your changes. Please review your entries and try again.";
}

async function directusFetch<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${DIRECTUS_URL}${path}`, {
        ...init,
        headers: {
            ...headers,
            ...(init?.headers || {}),
        },
        cache: "no-store",
    });

    const text = await res.text();
    let json: { data?: T; errors?: Array<{ message?: string }> } = {};
    try {
        json = text ? JSON.parse(text) : {};
    } catch {
        // non-JSON response
    }

    if (!res.ok) {
        const rawMsg = json.errors?.[0]?.message || `Directus request failed (${res.status})`;
        console.error(`[EquipmentService] Directus ${res.status} on ${path}:`, rawMsg);
        throw new EquipmentServiceError(formatDirectusError(rawMsg, res.status), res.status);
    }

    return json.data as T;
}

function nowSql(): string {
    return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function isWithinDays(dateStr: string | null | undefined, days: number): boolean {
    if (!dateStr) return false;
    const target = new Date(dateStr).getTime();
    if (Number.isNaN(target)) return false;
    const now = Date.now();
    const diffDays = (target - now) / (1000 * 60 * 60 * 24);
    return diffDays <= days;
}

export async function logLifecycleEvent(params: {
    equipment_id: number;
    event_type: LifecycleEventType;
    from_status?: string | null;
    to_status?: string | null;
    reference_no?: string | null;
    reason?: string | null;
    metadata_json?: Record<string, unknown> | null;
    performed_by?: number | null;
}): Promise<EquipmentLifecycleEventRecord> {
    return directusFetch<EquipmentLifecycleEventRecord>("/items/mm_equipment_lifecycle_events", {
        method: "POST",
        body: JSON.stringify({
            equipment_id: params.equipment_id,
            event_type: params.event_type,
            from_status: params.from_status ?? null,
            to_status: params.to_status ?? null,
            reference_no: params.reference_no ?? null,
            reason: params.reason ?? null,
            metadata_json: params.metadata_json ?? null,
            performed_by: params.performed_by ?? null,
            performed_at: nowSql(),
        }),
    });
}

async function assertUniqueIdentifiers(
    data: { equipment_code?: string | null; asset_tag_qr?: string | null; serial_number?: string | null },
    excludeId?: number
): Promise<void> {
    const checks: Array<{ field: string; label: string; value: string | null | undefined }> = [
        { field: "equipment_code", label: "Equipment Code", value: data.equipment_code },
        { field: "asset_tag_qr", label: "Asset Tag / QR Code", value: data.asset_tag_qr },
        { field: "serial_number", label: "Serial Number", value: data.serial_number },
    ];

    for (const check of checks) {
        if (!check.value) continue;
        const params = new URLSearchParams({
            limit: "1",
            fields: "id",
            [`filter[${check.field}][_eq]`]: check.value,
        });
        if (excludeId) {
            params.set("filter[id][_neq]", String(excludeId));
        }
        const existing = await directusFetch<Array<{ id: number }>>(`/items/mm_equipment?${params.toString()}`);
        if (existing && existing.length > 0) {
            throw new EquipmentServiceError(`${check.label} "${check.value}" already exists.`, 409);
        }
    }
}

async function assertNonCircularParent(equipmentId: number | null, parentId: number | null | undefined): Promise<void> {
    if (!parentId) return;
    if (equipmentId && equipmentId === parentId) {
        throw new EquipmentServiceError("An equipment unit cannot be its own parent.", 400);
    }

    const visited = new Set<number>();
    if (equipmentId) visited.add(equipmentId);

    let currentId: number | null = parentId;
    let depth = 0;
    while (currentId && depth < 20) {
        if (visited.has(currentId)) {
            throw new EquipmentServiceError("Circular parent-child equipment relationship is not allowed.", 400);
        }
        visited.add(currentId);
        const parent: Pick<EquipmentRecord, "id" | "parent_equipment_id"> | null = await directusFetch<
            Pick<EquipmentRecord, "id" | "parent_equipment_id">
        >(`/items/mm_equipment/${currentId}?fields=id,parent_equipment_id`);
        currentId = parent?.parent_equipment_id ?? null;
        depth += 1;
    }
}

export async function fetchEquipmentList(filters?: {
    search?: string;
    class_id?: string;
    status?: string;
    criticality?: string;
    branch_id?: string;
    department_id?: string;
    work_center_id?: string;
    available_only?: boolean;
}): Promise<EquipmentRecord[]> {
    const params = new URLSearchParams({
        limit: "-1",
        sort: "-id",
        fields: "*",
    });

    if (filters?.class_id) params.set("filter[class_id][_eq]", filters.class_id);
    if (filters?.status) params.set("filter[status][_eq]", filters.status);
    if (filters?.criticality) params.set("filter[criticality][_eq]", filters.criticality);
    if (filters?.branch_id) params.set("filter[branch_id][_eq]", filters.branch_id);
    if (filters?.department_id) params.set("filter[department_id][_eq]", filters.department_id);
    if (filters?.work_center_id) params.set("filter[work_center_id][_eq]", filters.work_center_id);
    if (filters?.available_only) params.set("filter[is_available_for_production][_eq]", "1");

    const rows = (await directusFetch<EquipmentRecord[]>(`/items/mm_equipment?${params.toString()}`)) || [];

    if (!filters?.search?.trim()) return rows;
    const q = filters.search.trim().toLowerCase();
    return rows.filter((r) =>
        [r.equipment_code, r.equipment_name, r.asset_tag_qr, r.brand, r.manufacturer, r.model, r.serial_number]
            .filter(Boolean)
            .some((val) => String(val).toLowerCase().includes(q))
    );
}

export async function fetchEquipmentProfile(id: number): Promise<{
    equipment: EquipmentRecord;
    transfers: EquipmentTransferRecord[];
    documents: EquipmentDocumentRecord[];
    meters: EquipmentMeterReadingRecord[];
    events: EquipmentLifecycleEventRecord[];
}> {
    const [equipment, transfers, documents, meters, events] = await Promise.all([
        directusFetch<EquipmentRecord>(`/items/mm_equipment/${id}?fields=*`),
        directusFetch<EquipmentTransferRecord[]>(
            `/items/mm_equipment_transfers?filter[equipment_id][_eq]=${id}&sort=-effective_date,-id&limit=-1`
        ).catch(() => []),
        directusFetch<EquipmentDocumentRecord[]>(
            `/items/mm_equipment_documents?filter[equipment_id][_eq]=${id}&filter[is_active][_eq]=1&sort=-id&limit=-1`
        ).catch(() => []),
        directusFetch<EquipmentMeterReadingRecord[]>(
            `/items/mm_equipment_meter_readings?filter[equipment_id][_eq]=${id}&sort=-reading_date,-id&limit=-1`
        ).catch(() => []),
        directusFetch<EquipmentLifecycleEventRecord[]>(
            `/items/mm_equipment_lifecycle_events?filter[equipment_id][_eq]=${id}&sort=-performed_at,-id&limit=-1`
        ).catch(() => []),
    ]);

    return {
        equipment,
        transfers: transfers || [],
        documents: documents || [],
        meters: meters || [],
        events: events || [],
    };
}

export async function createEquipment(
    input: CreateEquipmentInput,
    userId: number | null
): Promise<EquipmentRecord> {
    await assertUniqueIdentifiers({
        equipment_code: input.equipment_code,
        asset_tag_qr: input.asset_tag_qr,
        serial_number: input.serial_number,
    });
    await assertNonCircularParent(null, input.parent_equipment_id);

    const payload = {
        ...input,
        status: "Draft" as EquipmentStatus,
        is_available_for_production: 0,
        revision_no: 1,
        created_by: userId,
    };

    const created = await directusFetch<EquipmentRecord>("/items/mm_equipment", {
        method: "POST",
        body: JSON.stringify(payload),
    });

    await logLifecycleEvent({
        equipment_id: created.id,
        event_type: "Created",
        to_status: "Draft",
        reason: "Initial draft equipment record created",
        performed_by: userId,
    });

    return created;
}

export async function updateEquipment(
    id: number,
    input: UpdateEquipmentInput,
    userId: number | null
): Promise<EquipmentRecord> {
    const existing = await directusFetch<EquipmentRecord>(`/items/mm_equipment/${id}?fields=*`);
    if (!existing) throw new EquipmentServiceError("Equipment record not found.", 404);
    if (existing.status === "Disposed") {
        throw new EquipmentServiceError("Disposed equipment records are archived and cannot be edited.", 400);
    }

    await assertUniqueIdentifiers(
        {
            equipment_code: input.equipment_code,
            asset_tag_qr: input.asset_tag_qr,
            serial_number: input.serial_number,
        },
        id
    );

    if (input.parent_equipment_id !== undefined) {
        await assertNonCircularParent(id, input.parent_equipment_id);
    }

    const { revision_reason, ...updateFields } = input;
    const changedCritical: Record<string, { before: unknown; after: unknown }> = {};

    for (const field of CRITICAL_REVISION_FIELDS) {
        if (field in updateFields) {
            const beforeVal = existing[field as keyof EquipmentRecord];
            const afterVal = updateFields[field as keyof typeof updateFields];
            if (String(beforeVal ?? "") !== String(afterVal ?? "")) {
                changedCritical[field] = { before: beforeVal ?? null, after: afterVal ?? null };
            }
        }
    }

    const isPostApproval = !["Draft", "For Approval"].includes(existing.status);
    const hasCriticalChanges = Object.keys(changedCritical).length > 0;
    const nextRevision = isPostApproval && hasCriticalChanges ? (existing.revision_no || 1) + 1 : existing.revision_no || 1;

    const updated = await directusFetch<EquipmentRecord>(`/items/mm_equipment/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
            ...updateFields,
            revision_no: nextRevision,
        }),
    });

    if (isPostApproval && hasCriticalChanges) {
        await logLifecycleEvent({
            equipment_id: id,
            event_type: "Critical Field Revision",
            from_status: existing.status,
            to_status: existing.status,
            reason: revision_reason || "Controlled revision of critical equipment fields",
            metadata_json: {
                revision_no: nextRevision,
                changes: changedCritical,
            },
            performed_by: userId,
        });
    }

    return updated;
}

export async function transitionEquipmentStatus(
    id: number,
    input: StatusTransitionInput,
    userId: number | null
): Promise<EquipmentRecord> {
    const existing = await directusFetch<EquipmentRecord>(`/items/mm_equipment/${id}?fields=*`);
    if (!existing) throw new EquipmentServiceError("Equipment record not found.", 404);

    const allowedTargets = STATUS_TRANSITIONS[existing.status] || [];
    if (!allowedTargets.includes(input.to_status)) {
        throw new EquipmentServiceError(
            `Invalid status transition from "${existing.status}" to "${input.to_status}".`,
            400
        );
    }

    const patch: Record<string, unknown> = {
        status: input.to_status,
        is_available_for_production: PRODUCTION_ALLOWED_STATUSES.includes(input.to_status) ? 1 : 0,
    };

    let eventType: LifecycleEventType = "Status Change";

    if (existing.status === "Draft" && input.to_status === "For Approval") {
        eventType = "Submitted";
    } else if (existing.status === "For Approval" && input.to_status === "Approved") {
        eventType = "Approved";
        patch.approved_by = userId;
        patch.approved_at = nowSql();
    } else if (input.to_status === "Draft" && existing.status === "For Approval") {
        eventType = "Returned";
    } else if (existing.status === "Approved" && input.to_status === "Active or Available") {
        if (!existing.branch_id && !existing.department_id && !existing.work_center_id) {
            throw new EquipmentServiceError(
                "Commissioning requires a valid location assignment (branch, department, or work center).",
                400
            );
        }
        if (input.safety_checks_completed === false) {
            throw new EquipmentServiceError(
                "Commissioning requires completion of configured safety and acceptance checks.",
                400
            );
        }
        eventType = "Commissioned";
        patch.commissioned_by = userId;
        patch.commissioning_date = existing.commissioning_date || new Date().toISOString().slice(0, 10);
    } else if (input.to_status === "Calibration Hold") {
        eventType = "Calibration Hold";
    } else if (input.to_status === "Decommissioned") {
        eventType = "Decommissioned";
    } else if (input.to_status === "Disposed") {
        if (existing.status !== "Decommissioned") {
            throw new EquipmentServiceError("Equipment must be Decommissioned before Disposal.", 400);
        }
        if (input.open_work_cleared === false) {
            throw new EquipmentServiceError(
                "Disposal requires clearance of open job orders and maintenance work.",
                400
            );
        }
        const disposalRef = input.disposal_ref || input.reference_no;
        if (!disposalRef) {
            throw new EquipmentServiceError("Disposal requires a disposal reference number.", 400);
        }
        eventType = "Disposed";
        patch.disposal_ref = disposalRef;
        patch.disposal_date = input.disposal_date || new Date().toISOString().slice(0, 10);
        patch.disposal_approved_by = userId;
    }

    const updated = await directusFetch<EquipmentRecord>(`/items/mm_equipment/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
    });

    await logLifecycleEvent({
        equipment_id: id,
        event_type: eventType,
        from_status: existing.status,
        to_status: input.to_status,
        reference_no: input.reference_no || input.disposal_ref || null,
        reason: input.reason || null,
        performed_by: userId,
    });

    return updated;
}

export async function createEquipmentTransfer(
    id: number,
    input: CreateTransferInput,
    userId: number | null
): Promise<EquipmentTransferRecord> {
    const existing = await directusFetch<EquipmentRecord>(`/items/mm_equipment/${id}?fields=*`);
    if (!existing) throw new EquipmentServiceError("Equipment record not found.", 404);
    if (existing.status === "Disposed") {
        throw new EquipmentServiceError("Cannot transfer disposed equipment.", 400);
    }

    const fromSnapshot = {
        branch_id: existing.branch_id,
        plant_id: existing.plant_id,
        warehouse_id: existing.warehouse_id,
        building: existing.building,
        floor: existing.floor,
        zone: existing.zone,
        department_id: existing.department_id,
        production_line_id: existing.production_line_id,
        work_center_id: existing.work_center_id,
        custodian_user_id: existing.custodian_user_id,
        production_supervisor_id: existing.production_supervisor_id,
        operator_group: existing.operator_group,
    };

    const toSnapshot = {
        branch_id: input.to_branch_id ?? existing.branch_id,
        plant_id: input.to_plant_id ?? existing.plant_id,
        warehouse_id: input.to_warehouse_id ?? existing.warehouse_id,
        building: input.to_building ?? existing.building,
        floor: input.to_floor ?? existing.floor,
        zone: input.to_zone ?? existing.zone,
        department_id: input.to_department_id ?? existing.department_id,
        production_line_id: input.to_production_line_id ?? existing.production_line_id,
        work_center_id: input.to_work_center_id ?? existing.work_center_id,
        custodian_user_id: input.to_custodian_user_id ?? existing.custodian_user_id,
        production_supervisor_id: input.to_production_supervisor_id ?? existing.production_supervisor_id,
        operator_group: input.to_operator_group ?? existing.operator_group,
    };

    const transferNo = `EQT-${Date.now().toString().slice(-8)}`;
    const approved = Boolean(input.auto_approve);

    const transfer = await directusFetch<EquipmentTransferRecord>("/items/mm_equipment_transfers", {
        method: "POST",
        body: JSON.stringify({
            equipment_id: id,
            transfer_no: transferNo,
            from_location_json: fromSnapshot,
            to_location_json: toSnapshot,
            effective_date: input.effective_date,
            reason: input.reason,
            status: approved ? "Approved" : "Pending",
            requested_by: userId,
            approved_by: approved ? userId : null,
            approved_at: approved ? nowSql() : null,
        }),
    });

    if (approved) {
        await directusFetch<EquipmentRecord>(`/items/mm_equipment/${id}`, {
            method: "PATCH",
            body: JSON.stringify({
                ...toSnapshot,
                assignment_effective_date: input.effective_date,
            }),
        });

        await logLifecycleEvent({
            equipment_id: id,
            event_type: "Transfer",
            from_status: existing.status,
            to_status: existing.status,
            reference_no: transferNo,
            reason: input.reason,
            metadata_json: { from: fromSnapshot, to: toSnapshot, effective_date: input.effective_date },
            performed_by: userId,
        });
    }

    return transfer;
}

export async function addEquipmentDocument(
    id: number,
    input: CreateDocumentInput,
    userId: number | null
): Promise<EquipmentDocumentRecord> {
    return directusFetch<EquipmentDocumentRecord>("/items/mm_equipment_documents", {
        method: "POST",
        body: JSON.stringify({
            equipment_id: id,
            doc_type: input.doc_type,
            title: input.title,
            file_id: input.file_id,
            revision_no: input.revision_no || "1.0",
            issue_date: input.issue_date ?? null,
            expiry_date: input.expiry_date ?? null,
            reminder_days_before: input.reminder_days_before ?? 30,
            is_mandatory: input.is_mandatory ? 1 : 0,
            is_active: 1,
            uploaded_by: userId,
        }),
    });
}

export async function addEquipmentMeterReading(
    id: number,
    input: CreateMeterReadingInput,
    userId: number | null
): Promise<EquipmentMeterReadingRecord> {
    return directusFetch<EquipmentMeterReadingRecord>("/items/mm_equipment_meter_readings", {
        method: "POST",
        body: JSON.stringify({
            equipment_id: id,
            meter_type: input.meter_type,
            reading_value: input.reading_value,
            reading_unit: input.reading_unit,
            reading_date: input.reading_date.replace("T", " ").slice(0, 19),
            source: input.source || "Manual",
            notes: input.notes ?? null,
            recorded_by: userId,
        }),
    });
}

export async function fetchEquipmentLookups(): Promise<EquipmentLookups> {
    const [classesRaw, branches, departments, workCenters, usersRaw, suppliers, units, accounts, assets] =
        await Promise.all([
            directusFetch<EquipmentClass[]>("/items/mm_equipment_classes?limit=-1&sort=name").catch(() => []),
            directusFetch<Array<{ id: number; branch_name: string; branch_code: string }>>(
                "/items/branches?limit=-1&fields=id,branch_name,branch_code&sort=branch_name"
            ).catch(() => []),
            directusFetch<Array<{ department_id: number; department_name: string }>>(
                "/items/department?limit=-1&fields=department_id,department_name&sort=department_name"
            ).catch(() => []),
            directusFetch<Array<{ work_center_id: number; work_center_name: string; production_line_id?: number | null }>>(
                "/items/manufacturing_work_centers?limit=-1&fields=work_center_id,work_center_name,production_line_id&sort=work_center_name"
            ).catch(() => []),
            directusFetch<Array<{ user_id: number; user_fname?: string; user_lname?: string; user_position?: string | null }>>(
                "/items/user?limit=-1&fields=user_id,user_fname,user_lname,user_position&sort=user_fname"
            ).catch(() => []),
            directusFetch<Array<{ id: number; supplier_name: string }>>(
                "/items/suppliers?limit=-1&fields=id,supplier_name&sort=supplier_name"
            ).catch(() => []),
            directusFetch<Array<{ unit_id: number; unit_name: string; unit_shortcut?: string | null }>>(
                "/items/units?limit=-1&fields=unit_id,unit_name,unit_shortcut&sort=unit_name"
            ).catch(() => []),
            directusFetch<Array<{ coa_id: number; gl_code: string | null; account_title: string | null }>>(
                "/items/chart_of_accounts?limit=-1&fields=coa_id,gl_code,account_title&sort=gl_code"
            ).catch(() => []),
            directusFetch<Array<{ id: number; serial: string | null; barcode: string | null; rfid_code: string | null; acquisition_cost: number | null }>>(
                "/items/assets_and_equipment?limit=-1&fields=id,serial,barcode,rfid_code,acquisition_cost&sort=-id"
            ).catch(() => []),
        ]);

    const classes: EquipmentClass[] =
        classesRaw && classesRaw.length > 0
            ? classesRaw
            : DEFAULT_EQUIPMENT_CLASSES.map((c, idx) => ({
                  id: idx + 1,
                  code: c.code,
                  name: c.name,
                  level: "Class" as const,
                  parent_id: null,
                  spec_template_json: { specialTracking: c.specialTracking, examples: c.examples },
                  required_docs_json: ["Manual", "Photo"],
                  is_active: 1,
              }));

    const users = (usersRaw || []).map((u) => ({
        user_id: u.user_id,
        full_name: [u.user_fname, u.user_lname].filter(Boolean).join(" ").trim() || `User #${u.user_id}`,
        user_position: u.user_position ?? null,
    }));

    return {
        classes,
        branches: branches || [],
        departments: departments || [],
        workCenters: workCenters || [],
        users,
        suppliers: suppliers || [],
        units: units || [],
        accounts: accounts || [],
        assets: assets || [],
    };
}

export async function buildDashboardSummary(
    records: EquipmentRecord[],
    classes: EquipmentClass[]
): Promise<EquipmentDashboardSummary> {
    const docs = await directusFetch<EquipmentDocumentRecord[]>(
        "/items/mm_equipment_documents?filter[is_active][_eq]=1&limit=-1&fields=id,expiry_date,reminder_days_before"
    ).catch(() => []);

    const byStatus: Record<string, number> = {};
    const classCounts = new Map<number, number>();

    let availableForProduction = 0;
    let underMaintenanceOrBreakdown = 0;
    let calibrationHold = 0;
    let criticalAssets = 0;
    let pendingApproval = 0;
    let maintenanceDueSoon = 0;
    let calibrationDueSoon = 0;

    for (const r of records) {
        byStatus[r.status] = (byStatus[r.status] || 0) + 1;
        classCounts.set(r.class_id, (classCounts.get(r.class_id) || 0) + 1);

        if (r.is_available_for_production) availableForProduction += 1;
        if (r.status === "Under Maintenance" || r.status === "Breakdown") underMaintenanceOrBreakdown += 1;
        if (r.status === "Calibration Hold") calibrationHold += 1;
        if (r.criticality === "Critical") criticalAssets += 1;
        if (r.status === "For Approval") pendingApproval += 1;
        if (isWithinDays(r.next_maintenance_due, 30)) maintenanceDueSoon += 1;
        if (isWithinDays(r.next_calibration_due, 30)) calibrationDueSoon += 1;
    }

    const expiringDocumentsSoon = (docs || []).filter((d) =>
        isWithinDays(d.expiry_date, d.reminder_days_before || 30)
    ).length;

    const classMap = new Map(classes.map((c) => [c.id, c.name]));
    const byClass = Array.from(classCounts.entries()).map(([class_id, count]) => ({
        class_id,
        class_name: classMap.get(class_id) || `Class #${class_id}`,
        count,
    }));

    return {
        total: records.length,
        availableForProduction,
        underMaintenanceOrBreakdown,
        calibrationHold,
        criticalAssets,
        pendingApproval,
        maintenanceDueSoon,
        calibrationDueSoon,
        expiringDocumentsSoon,
        byStatus,
        byClass,
    };
}
