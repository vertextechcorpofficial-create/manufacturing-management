"use client";

import React, { useEffect, useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchableSelect } from "./SearchableSelect";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useEquipmentContext } from "../providers/EquipmentProvider";
import {
    EQUIPMENT_CRITICALITIES,
    OWNERSHIP_TYPES,
} from "../types/equipment.constants";
import type { EquipmentRecord } from "../types/equipment.schema";

interface EquipmentFormDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    editingRecord?: EquipmentRecord | null;
}

const EMPTY_FORM = {
    equipment_code: "",
    equipment_name: "",
    asset_tag_qr: "",
    asset_id: "",
    class_id: "",
    brand: "",
    manufacturer: "",
    model: "",
    serial_number: "",
    parent_equipment_id: "",
    criticality: "Medium",
    ownership_type: "Owned",
    rated_capacity: "",
    actual_capacity: "",
    capacity_unit_id: "",
    output_per_hour: "",
    cycle_time_seconds: "",
    utilization_target_pct: "",
    efficiency_target_pct: "",
    dimensions: "",
    net_weight_kg: "",
    gross_weight_kg: "",
    power_rating: "",
    voltage_phase_freq: "",
    maintenance_class: "",
    pm_frequency_days: "",
    next_maintenance_due: "",
    calibration_required: false,
    calibration_frequency_days: "",
    calibration_tolerance: "",
    next_calibration_due: "",
    branch_id: "",
    building: "",
    floor: "",
    zone: "",
    department_id: "",
    work_center_id: "",
    custodian_user_id: "",
    production_supervisor_id: "",
    operator_group: "",
    physical_location_notes: "",
    supplier_id: "",
    purchase_order_ref: "",
    invoice_ref: "",
    acquisition_date: "",
    commissioning_date: "",
    acquisition_cost: "",
    additional_cap_cost: "",
    asset_account_id: "",
    machine_hour_rate: "",
    warranty_start_date: "",
    warranty_end_date: "",
    warranty_terms: "",
    insurance_policy_no: "",
    insurer: "",
    insurance_coverage: "",
    insurance_expiry_date: "",
    revision_reason: "",
};

export function EquipmentFormDialog({
    open,
    onOpenChange,
    editingRecord,
}: EquipmentFormDialogProps) {
    const { lookups, records, createRecord, updateRecord } = useEquipmentContext();
    const [form, setForm] = useState(EMPTY_FORM);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setError(null);
        if (editingRecord) {
            setForm({
                equipment_code: editingRecord.equipment_code || "",
                equipment_name: editingRecord.equipment_name || "",
                asset_tag_qr: editingRecord.asset_tag_qr || "",
                asset_id: editingRecord.asset_id ? String(editingRecord.asset_id) : "",
                class_id: editingRecord.class_id ? String(editingRecord.class_id) : "",
                brand: editingRecord.brand || "",
                manufacturer: editingRecord.manufacturer || "",
                model: editingRecord.model || "",
                serial_number: editingRecord.serial_number || "",
                parent_equipment_id: editingRecord.parent_equipment_id ? String(editingRecord.parent_equipment_id) : "",
                criticality: editingRecord.criticality || "Medium",
                ownership_type: editingRecord.ownership_type || "Owned",
                rated_capacity: editingRecord.rated_capacity != null ? String(editingRecord.rated_capacity) : "",
                actual_capacity: editingRecord.actual_capacity != null ? String(editingRecord.actual_capacity) : "",
                capacity_unit_id: editingRecord.capacity_unit_id ? String(editingRecord.capacity_unit_id) : "",
                output_per_hour: editingRecord.output_per_hour != null ? String(editingRecord.output_per_hour) : "",
                cycle_time_seconds: editingRecord.cycle_time_seconds != null ? String(editingRecord.cycle_time_seconds) : "",
                utilization_target_pct: editingRecord.utilization_target_pct != null ? String(editingRecord.utilization_target_pct) : "",
                efficiency_target_pct: editingRecord.efficiency_target_pct != null ? String(editingRecord.efficiency_target_pct) : "",
                dimensions: editingRecord.dimensions || "",
                net_weight_kg: editingRecord.net_weight_kg != null ? String(editingRecord.net_weight_kg) : "",
                gross_weight_kg: editingRecord.gross_weight_kg != null ? String(editingRecord.gross_weight_kg) : "",
                power_rating: editingRecord.power_rating || "",
                voltage_phase_freq: editingRecord.voltage_phase_freq || "",
                maintenance_class: editingRecord.maintenance_class || "",
                pm_frequency_days: editingRecord.pm_frequency_days != null ? String(editingRecord.pm_frequency_days) : "",
                next_maintenance_due: editingRecord.next_maintenance_due || "",
                calibration_required: Boolean(editingRecord.calibration_required),
                calibration_frequency_days: editingRecord.calibration_frequency_days != null ? String(editingRecord.calibration_frequency_days) : "",
                calibration_tolerance: editingRecord.calibration_tolerance || "",
                next_calibration_due: editingRecord.next_calibration_due || "",
                branch_id: editingRecord.branch_id ? String(editingRecord.branch_id) : "",
                building: editingRecord.building || "",
                floor: editingRecord.floor || "",
                zone: editingRecord.zone || "",
                department_id: editingRecord.department_id ? String(editingRecord.department_id) : "",
                work_center_id: editingRecord.work_center_id ? String(editingRecord.work_center_id) : "",
                custodian_user_id: editingRecord.custodian_user_id ? String(editingRecord.custodian_user_id) : "",
                production_supervisor_id: editingRecord.production_supervisor_id ? String(editingRecord.production_supervisor_id) : "",
                operator_group: editingRecord.operator_group || "",
                physical_location_notes: editingRecord.physical_location_notes || "",
                supplier_id: editingRecord.supplier_id ? String(editingRecord.supplier_id) : "",
                purchase_order_ref: editingRecord.purchase_order_ref || "",
                invoice_ref: editingRecord.invoice_ref || "",
                acquisition_date: editingRecord.acquisition_date || "",
                commissioning_date: editingRecord.commissioning_date || "",
                acquisition_cost: editingRecord.acquisition_cost != null ? String(editingRecord.acquisition_cost) : "",
                additional_cap_cost: editingRecord.additional_cap_cost != null ? String(editingRecord.additional_cap_cost) : "",
                asset_account_id: editingRecord.asset_account_id ? String(editingRecord.asset_account_id) : "",
                machine_hour_rate: editingRecord.machine_hour_rate != null ? String(editingRecord.machine_hour_rate) : "",
                warranty_start_date: editingRecord.warranty_start_date || "",
                warranty_end_date: editingRecord.warranty_end_date || "",
                warranty_terms: editingRecord.warranty_terms || "",
                insurance_policy_no: editingRecord.insurance_policy_no || "",
                insurer: editingRecord.insurer || "",
                insurance_coverage: editingRecord.insurance_coverage != null ? String(editingRecord.insurance_coverage) : "",
                insurance_expiry_date: editingRecord.insurance_expiry_date || "",
                revision_reason: "",
            });
        } else {
            const defaultClassId = lookups?.classes?.[0]?.id ? String(lookups.classes[0].id) : "";
            setForm({ ...EMPTY_FORM, class_id: defaultClassId });
        }
    }, [open, editingRecord, lookups]);

    const setField = (key: keyof typeof EMPTY_FORM, value: string | boolean) => {
        setForm((prev) => ({ ...prev, [key]: value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);
        setError(null);
        try {
            const payload = {
                ...form,
                class_id: Number(form.class_id),
                criticality: form.criticality as (typeof EQUIPMENT_CRITICALITIES)[number],
                ownership_type: form.ownership_type as (typeof OWNERSHIP_TYPES)[number],
            };
            if (editingRecord) {
                await updateRecord(editingRecord.id, payload);
            } else {
                await createRecord(payload);
            }
            onOpenChange(false);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to save equipment record");
        } finally {
            setSubmitting(false);
        }
    };

    const parentCandidates = records.filter((r) => !editingRecord || r.id !== editingRecord.id);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[95vw] sm:max-w-4xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>
                        {editingRecord ? `Edit Equipment: ${editingRecord.equipment_code}` : "Create Equipment Master Record"}
                    </DialogTitle>
                    <DialogDescription>
                        {editingRecord
                            ? "Update master details. Changes to critical fields after approval are logged as a controlled revision."
                            : "Create a draft equipment record using class-specific templates and unique controlled identifiers."}
                    </DialogDescription>
                </DialogHeader>

                {error && (
                    <Alert variant="destructive">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <Tabs defaultValue="identity" className="w-full">
                        <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 h-auto gap-1">
                            <TabsTrigger value="identity" className="text-xs sm:text-sm">Identity &amp; Class</TabsTrigger>
                            <TabsTrigger value="specs" className="text-xs sm:text-sm">Technical &amp; Maint.</TabsTrigger>
                            <TabsTrigger value="location" className="text-xs sm:text-sm">Location</TabsTrigger>
                            <TabsTrigger value="finance" className="text-xs sm:text-sm">Finance &amp; Warranty</TabsTrigger>
                        </TabsList>

                        <TabsContent value="identity" className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
                            <div className="space-y-1.5">
                                <Label>Equipment Code *</Label>
                                <Input
                                    required
                                    placeholder="e.g. EQ-MIX-001"
                                    value={form.equipment_code}
                                    onChange={(e) => setField("equipment_code", e.target.value)}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Equipment Name *</Label>
                                <Input
                                    required
                                    placeholder="e.g. High-Shear Mixer #1"
                                    value={form.equipment_name}
                                    onChange={(e) => setField("equipment_name", e.target.value)}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Equipment Class *</Label>
                                <SearchableSelect
                                    value={form.class_id}
                                    onValueChange={(v) => setField("class_id", v)}
                                    placeholder="Select class"
                                    searchPlaceholder="Search equipment class..."
                                    options={(lookups?.classes || []).map((c) => ({
                                        value: String(c.id),
                                        label: `${c.name} (${c.code})`,
                                    }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Asset Tag / QR Code</Label>
                                <Input
                                    placeholder="Scannable tag or QR"
                                    value={form.asset_tag_qr}
                                    onChange={(e) => setField("asset_tag_qr", e.target.value)}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Criticality *</Label>
                                <SearchableSelect
                                    value={form.criticality}
                                    onValueChange={(v) => setField("criticality", v)}
                                    searchPlaceholder="Search criticality..."
                                    options={EQUIPMENT_CRITICALITIES.map((c) => ({ value: c, label: c }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Ownership Type *</Label>
                                <SearchableSelect
                                    value={form.ownership_type}
                                    onValueChange={(v) => setField("ownership_type", v)}
                                    searchPlaceholder="Search ownership..."
                                    options={OWNERSHIP_TYPES.map((o) => ({ value: o, label: o }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Brand</Label>
                                <Input value={form.brand} onChange={(e) => setField("brand", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Manufacturer</Label>
                                <Input value={form.manufacturer} onChange={(e) => setField("manufacturer", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Model</Label>
                                <Input value={form.model} onChange={(e) => setField("model", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Serial Number</Label>
                                <Input value={form.serial_number} onChange={(e) => setField("serial_number", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Parent Equipment (Optional)</Label>
                                <SearchableSelect
                                    value={form.parent_equipment_id || "__none__"}
                                    onValueChange={(v) => setField("parent_equipment_id", v === "__none__" ? "" : v)}
                                    placeholder="None (Primary Unit)"
                                    searchPlaceholder="Search parent equipment..."
                                    options={[
                                        { value: "__none__", label: "None (Primary Unit)" },
                                        ...parentCandidates.map((p) => ({
                                            value: String(p.id),
                                            label: `${p.equipment_code} — ${p.equipment_name}`,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Linked Asset Record (Optional)</Label>
                                <SearchableSelect
                                    value={form.asset_id || "__none__"}
                                    onValueChange={(v) => setField("asset_id", v === "__none__" ? "" : v)}
                                    placeholder="None"
                                    searchPlaceholder="Search asset ID, serial, barcode..."
                                    options={[
                                        { value: "__none__", label: "None" },
                                        ...(lookups?.assets || []).map((a) => ({
                                            value: String(a.id),
                                            label: `Asset #${a.id}${a.serial ? ` (${a.serial})` : a.barcode ? ` (${a.barcode})` : ""}`,
                                            keywords: [a.serial, a.barcode, a.rfid_code].filter(Boolean).join(" "),
                                        })),
                                    ]}
                                />
                            </div>
                        </TabsContent>

                        <TabsContent value="specs" className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3">
                            <div className="space-y-1.5">
                                <Label>Rated Capacity</Label>
                                <Input type="number" step="any" value={form.rated_capacity} onChange={(e) => setField("rated_capacity", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Actual Capacity</Label>
                                <Input type="number" step="any" value={form.actual_capacity} onChange={(e) => setField("actual_capacity", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Capacity Unit</Label>
                                <SearchableSelect
                                    value={form.capacity_unit_id || "__none__"}
                                    onValueChange={(v) => setField("capacity_unit_id", v === "__none__" ? "" : v)}
                                    placeholder="Select unit"
                                    searchPlaceholder="Search unit..."
                                    options={[
                                        { value: "__none__", label: "None" },
                                        ...(lookups?.units || []).map((u) => ({
                                            value: String(u.unit_id),
                                            label: `${u.unit_name}${u.unit_shortcut ? ` (${u.unit_shortcut})` : ""}`,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Output / Hour</Label>
                                <Input type="number" step="any" value={form.output_per_hour} onChange={(e) => setField("output_per_hour", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Cycle Time (sec)</Label>
                                <Input type="number" step="any" value={form.cycle_time_seconds} onChange={(e) => setField("cycle_time_seconds", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Power Rating</Label>
                                <Input placeholder="e.g. 15 kW" value={form.power_rating} onChange={(e) => setField("power_rating", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Voltage / Phase / Freq</Label>
                                <Input placeholder="e.g. 380V / 3Ph / 60Hz" value={form.voltage_phase_freq} onChange={(e) => setField("voltage_phase_freq", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Dimensions</Label>
                                <Input placeholder="L x W x H" value={form.dimensions} onChange={(e) => setField("dimensions", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Net Weight (kg)</Label>
                                <Input type="number" step="any" value={form.net_weight_kg} onChange={(e) => setField("net_weight_kg", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Maintenance Class</Label>
                                <Input placeholder="e.g. Class A - Preventive" value={form.maintenance_class} onChange={(e) => setField("maintenance_class", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>PM Frequency (Days)</Label>
                                <Input type="number" value={form.pm_frequency_days} onChange={(e) => setField("pm_frequency_days", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Next Maintenance Due</Label>
                                <Input type="date" value={form.next_maintenance_due} onChange={(e) => setField("next_maintenance_due", e.target.value)} />
                            </div>
                            <div className="flex items-center space-x-2 md:col-span-3 pt-1">
                                <Checkbox
                                    id="calibration_required"
                                    checked={form.calibration_required}
                                    onCheckedChange={(checked) => setField("calibration_required", Boolean(checked))}
                                />
                                <Label htmlFor="calibration_required">Calibration Required</Label>
                            </div>
                            {form.calibration_required && (
                                <>
                                    <div className="space-y-1.5">
                                        <Label>Calibration Frequency (Days)</Label>
                                        <Input type="number" value={form.calibration_frequency_days} onChange={(e) => setField("calibration_frequency_days", e.target.value)} />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Tolerance</Label>
                                        <Input placeholder="e.g. +/- 0.05 g" value={form.calibration_tolerance} onChange={(e) => setField("calibration_tolerance", e.target.value)} />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Next Calibration Due</Label>
                                        <Input type="date" value={form.next_calibration_due} onChange={(e) => setField("next_calibration_due", e.target.value)} />
                                    </div>
                                </>
                            )}
                        </TabsContent>

                        <TabsContent value="location" className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
                            <div className="space-y-1.5">
                                <Label>Branch</Label>
                                <SearchableSelect
                                    value={form.branch_id || "__none__"}
                                    onValueChange={(v) => setField("branch_id", v === "__none__" ? "" : v)}
                                    placeholder="Select branch"
                                    searchPlaceholder="Search branch..."
                                    options={[
                                        { value: "__none__", label: "Unassigned" },
                                        ...(lookups?.branches || []).map((b) => ({
                                            value: String(b.id),
                                            label: `${b.branch_name} (${b.branch_code})`,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Department</Label>
                                <SearchableSelect
                                    value={form.department_id || "__none__"}
                                    onValueChange={(v) => setField("department_id", v === "__none__" ? "" : v)}
                                    placeholder="Select department"
                                    searchPlaceholder="Search department..."
                                    options={[
                                        { value: "__none__", label: "Unassigned" },
                                        ...(lookups?.departments || []).map((d) => ({
                                            value: String(d.department_id),
                                            label: d.department_name,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Work Center</Label>
                                <SearchableSelect
                                    value={form.work_center_id || "__none__"}
                                    onValueChange={(v) => setField("work_center_id", v === "__none__" ? "" : v)}
                                    placeholder="Select work center"
                                    searchPlaceholder="Search work center..."
                                    options={[
                                        { value: "__none__", label: "Unassigned" },
                                        ...(lookups?.workCenters || []).map((wc) => ({
                                            value: String(wc.work_center_id),
                                            label: wc.work_center_name,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Custodian</Label>
                                <SearchableSelect
                                    value={form.custodian_user_id || "__none__"}
                                    onValueChange={(v) => setField("custodian_user_id", v === "__none__" ? "" : v)}
                                    placeholder="Select custodian"
                                    searchPlaceholder="Search custodian..."
                                    options={[
                                        { value: "__none__", label: "Unassigned" },
                                        ...(lookups?.users || []).map((u) => ({
                                            value: String(u.user_id),
                                            label: u.full_name,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Building / Floor / Zone</Label>
                                <div className="grid grid-cols-3 gap-2">
                                    <Input placeholder="Bldg" value={form.building} onChange={(e) => setField("building", e.target.value)} />
                                    <Input placeholder="Floor" value={form.floor} onChange={(e) => setField("floor", e.target.value)} />
                                    <Input placeholder="Zone" value={form.zone} onChange={(e) => setField("zone", e.target.value)} />
                                </div>
                            </div>
                            <div className="space-y-1.5">
                                <Label>Operator Group</Label>
                                <Input value={form.operator_group} onChange={(e) => setField("operator_group", e.target.value)} />
                            </div>
                            <div className="space-y-1.5 md:col-span-2">
                                <Label>Physical Location Notes</Label>
                                <Textarea
                                    rows={2}
                                    value={form.physical_location_notes}
                                    onChange={(e) => setField("physical_location_notes", e.target.value)}
                                />
                            </div>
                        </TabsContent>

                        <TabsContent value="finance" className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
                            <div className="space-y-1.5">
                                <Label>Supplier</Label>
                                <SearchableSelect
                                    value={form.supplier_id || "__none__"}
                                    onValueChange={(v) => setField("supplier_id", v === "__none__" ? "" : v)}
                                    placeholder="Select supplier"
                                    searchPlaceholder="Search supplier..."
                                    options={[
                                        { value: "__none__", label: "None" },
                                        ...(lookups?.suppliers || []).map((s) => ({
                                            value: String(s.id),
                                            label: s.supplier_name,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Asset GL Account</Label>
                                <SearchableSelect
                                    value={form.asset_account_id || "__none__"}
                                    onValueChange={(v) => setField("asset_account_id", v === "__none__" ? "" : v)}
                                    placeholder="Select account"
                                    searchPlaceholder="Search GL code or title..."
                                    options={[
                                        { value: "__none__", label: "None" },
                                        ...(lookups?.accounts || []).map((acc) => ({
                                            value: String(acc.coa_id),
                                            label: `${acc.gl_code ? `${acc.gl_code} — ` : ""}${acc.account_title || `COA #${acc.coa_id}`}`,
                                        })),
                                    ]}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>PO Reference</Label>
                                <Input value={form.purchase_order_ref} onChange={(e) => setField("purchase_order_ref", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Invoice Reference</Label>
                                <Input value={form.invoice_ref} onChange={(e) => setField("invoice_ref", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Acquisition Date</Label>
                                <Input type="date" value={form.acquisition_date} onChange={(e) => setField("acquisition_date", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Acquisition Cost</Label>
                                <Input type="number" step="0.01" value={form.acquisition_cost} onChange={(e) => setField("acquisition_cost", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Machine Hour Rate</Label>
                                <Input type="number" step="0.01" value={form.machine_hour_rate} onChange={(e) => setField("machine_hour_rate", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Warranty End Date</Label>
                                <Input type="date" value={form.warranty_end_date} onChange={(e) => setField("warranty_end_date", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Insurance Policy No.</Label>
                                <Input value={form.insurance_policy_no} onChange={(e) => setField("insurance_policy_no", e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Insurance Expiry Date</Label>
                                <Input type="date" value={form.insurance_expiry_date} onChange={(e) => setField("insurance_expiry_date", e.target.value)} />
                            </div>
                            {editingRecord && (
                                <div className="space-y-1.5 md:col-span-2">
                                    <Label>Revision Reason (if changing critical fields)</Label>
                                    <Input
                                        placeholder="Reason for controlled revision..."
                                        value={form.revision_reason}
                                        onChange={(e) => setField("revision_reason", e.target.value)}
                                    />
                                </div>
                            )}
                        </TabsContent>
                    </Tabs>

                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={submitting}>
                            {submitting ? "Saving..." : editingRecord ? "Save Changes" : "Create Draft"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
