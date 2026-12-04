"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { useEquipmentContext } from "../providers/EquipmentProvider";
import type { EquipmentProfileData } from "../hooks/useEquipment";
import {
    CRITICALITY_BADGE_CLASSES,
    EQUIPMENT_DOC_TYPES,
    METER_SOURCES,
    METER_TYPES,
    STATUS_PRODUCTION_USE,
    STATUS_TRANSITIONS,
    type EquipmentStatus,
} from "../types/equipment.constants";
import { SearchableSelect } from "./SearchableSelect";

interface EquipmentProfileDialogProps {
    equipmentId: number | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex flex-col space-y-0.5">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className="text-sm font-medium text-foreground break-words">
                {value !== null && value !== undefined && value !== "" ? value : "—"}
            </span>
        </div>
    );
}

function formatDateTime(val: string | null | undefined): string {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return val;
    return d.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}

export function EquipmentProfileDialog({
    equipmentId,
    open,
    onOpenChange,
}: EquipmentProfileDialogProps) {
    const {
        lookups,
        fetchProfile,
        transitionStatus,
        transferEquipment,
        addDocument,
        addMeterReading,
    } = useEquipmentContext();

    const [profile, setProfile] = useState<EquipmentProfileData | null>(null);
    const [loading, setLoading] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    // Status transition state
    const [targetStatus, setTargetStatus] = useState<string>("");
    const [statusReason, setStatusReason] = useState("");
    const [disposalRef, setDisposalRef] = useState("");

    // Transfer state
    const [transferBranch, setTransferBranch] = useState("");
    const [transferDept, setTransferDept] = useState("");
    const [transferWc, setTransferWc] = useState("");
    const [transferCustodian, setTransferCustodian] = useState("");
    const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [transferReason, setTransferReason] = useState("");

    // Document state
    const [docType, setDocType] = useState<(typeof EQUIPMENT_DOC_TYPES)[number]>("Manual");
    const [docTitle, setDocTitle] = useState("");
    const [docFileId, setDocFileId] = useState("");
    const [docExpiry, setDocExpiry] = useState("");

    // Meter reading state
    const [meterType, setMeterType] = useState<(typeof METER_TYPES)[number]>("Hour Meter");
    const [meterValue, setMeterValue] = useState("");
    const [meterUnit, setMeterUnit] = useState("hrs");
    const [meterSource, setMeterSource] = useState<(typeof METER_SOURCES)[number]>("Manual");

    const classMap = useMemo(
        () => new Map((lookups?.classes || []).map((c) => [c.id, `${c.name} (${c.code})`])),
        [lookups]
    );
    const branchMap = useMemo(
        () => new Map((lookups?.branches || []).map((b) => [b.id, `${b.branch_name} (${b.branch_code})`])),
        [lookups]
    );
    const deptMap = useMemo(
        () => new Map((lookups?.departments || []).map((d) => [d.department_id, d.department_name])),
        [lookups]
    );
    const wcMap = useMemo(
        () => new Map((lookups?.workCenters || []).map((w) => [w.work_center_id, w.work_center_name])),
        [lookups]
    );
    const userMap = useMemo(
        () => new Map((lookups?.users || []).map((u) => [u.user_id, u.full_name])),
        [lookups]
    );
    const supplierMap = useMemo(
        () => new Map((lookups?.suppliers || []).map((s) => [s.id, s.supplier_name])),
        [lookups]
    );
    const unitMap = useMemo(
        () => new Map((lookups?.units || []).map((u) => [u.unit_id, u.unit_shortcut || u.unit_name])),
        [lookups]
    );

    const loadProfile = useCallback(async () => {
        if (!equipmentId) return;
        setLoading(true);
        setActionError(null);
        try {
            const data = await fetchProfile(equipmentId);
            setProfile(data);
            const nextOptions = STATUS_TRANSITIONS[data.equipment.status] || [];
            setTargetStatus(nextOptions[0] || "");
        } catch (err) {
            setActionError(err instanceof Error ? err.message : "Failed to load equipment profile");
        } finally {
            setLoading(false);
        }
    }, [equipmentId, fetchProfile]);

    useEffect(() => {
        if (open && equipmentId) {
            void loadProfile();
        }
    }, [open, equipmentId, loadProfile]);

    const handleStatusTransition = async () => {
        if (!equipmentId || !targetStatus) return;
        setBusy(true);
        setActionError(null);
        try {
            await transitionStatus(equipmentId, {
                to_status: targetStatus as EquipmentStatus,
                reason: statusReason || undefined,
                disposal_ref: disposalRef || undefined,
                safety_checks_completed: true,
                open_work_cleared: true,
            });
            setStatusReason("");
            setDisposalRef("");
            await loadProfile();
        } catch (err) {
            setActionError(err instanceof Error ? err.message : "Status transition failed");
        } finally {
            setBusy(false);
        }
    };

    const handleTransfer = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!equipmentId) return;
        setBusy(true);
        setActionError(null);
        try {
            await transferEquipment(equipmentId, {
                to_branch_id: transferBranch ? Number(transferBranch) : undefined,
                to_department_id: transferDept ? Number(transferDept) : undefined,
                to_work_center_id: transferWc ? Number(transferWc) : undefined,
                to_custodian_user_id: transferCustodian ? Number(transferCustodian) : undefined,
                effective_date: transferDate,
                reason: transferReason,
                auto_approve: true,
            });
            setTransferReason("");
            await loadProfile();
        } catch (err) {
            setActionError(err instanceof Error ? err.message : "Transfer failed");
        } finally {
            setBusy(false);
        }
    };

    const handleAddDoc = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!equipmentId) return;
        setBusy(true);
        setActionError(null);
        try {
            await addDocument(equipmentId, {
                doc_type: docType,
                title: docTitle,
                file_id: docFileId,
                revision_no: "1.0",
                expiry_date: docExpiry || undefined,
                reminder_days_before: 30,
                is_mandatory: false,
            });
            setDocTitle("");
            setDocFileId("");
            setDocExpiry("");
            await loadProfile();
        } catch (err) {
            setActionError(err instanceof Error ? err.message : "Failed to add document");
        } finally {
            setBusy(false);
        }
    };

    const handleAddMeter = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!equipmentId) return;
        setBusy(true);
        setActionError(null);
        try {
            await addMeterReading(equipmentId, {
                meter_type: meterType,
                reading_value: Number(meterValue),
                reading_unit: meterUnit,
                reading_date: new Date().toISOString().slice(0, 19),
                source: meterSource,
            });
            setMeterValue("");
            await loadProfile();
        } catch (err) {
            setActionError(err instanceof Error ? err.message : "Failed to record meter reading");
        } finally {
            setBusy(false);
        }
    };

    const eq = profile?.equipment;
    const statusMeta = eq ? STATUS_PRODUCTION_USE[eq.status] : null;
    const allowedNext = eq ? STATUS_TRANSITIONS[eq.status] || [] : [];
    const capUnit = eq?.capacity_unit_id ? unitMap.get(eq.capacity_unit_id) || "" : "";

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[95vw] sm:max-w-4xl max-h-[90vh] overflow-y-auto">
                <DialogHeader className="pr-8">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="space-y-1">
                            <DialogTitle className="text-lg">
                                {eq ? `${eq.equipment_code} — ${eq.equipment_name}` : "Equipment Profile"}
                            </DialogTitle>
                            <DialogDescription>
                                {eq
                                    ? `Revision ${eq.revision_no} • ${eq.ownership_type} • Criticality: ${eq.criticality}`
                                    : "Loading equipment master record..."}
                            </DialogDescription>
                        </div>
                        {eq && (
                            <div className="flex items-center gap-2 shrink-0">
                                <Badge variant="outline" className={statusMeta?.colorClass || ""}>{eq.status}</Badge>
                                <Badge variant="outline" className={CRITICALITY_BADGE_CLASSES[eq.criticality]}>
                                    {eq.criticality}
                                </Badge>
                            </div>
                        )}
                    </div>
                </DialogHeader>

                {actionError && (
                    <Alert variant="destructive">
                        <AlertDescription>{actionError}</AlertDescription>
                    </Alert>
                )}

                {loading || !eq ? (
                    <div className="min-h-[360px] flex items-center justify-center text-sm text-muted-foreground">
                        Loading equipment profile...
                    </div>
                ) : (
                    <Tabs defaultValue="overview" className="w-full">
                        <TabsList className="grid w-full grid-cols-3 sm:grid-cols-6 h-auto gap-1">
                            <TabsTrigger value="overview" className="text-xs sm:text-sm">Overview</TabsTrigger>
                            <TabsTrigger value="workflow" className="text-xs sm:text-sm">Workflow</TabsTrigger>
                            <TabsTrigger value="transfers" className="text-xs sm:text-sm">
                                Transfers ({profile.transfers.length})
                            </TabsTrigger>
                            <TabsTrigger value="documents" className="text-xs sm:text-sm">
                                Docs ({profile.documents.length})
                            </TabsTrigger>
                            <TabsTrigger value="meters" className="text-xs sm:text-sm">
                                Meters ({profile.meters.length})
                            </TabsTrigger>
                            <TabsTrigger value="history" className="text-xs sm:text-sm">
                                History ({profile.events.length})
                            </TabsTrigger>
                        </TabsList>

                        <div className="min-h-[380px] pt-4">
                            <TabsContent value="overview" className="mt-0 space-y-4">
                                <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
                                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                        Identification &amp; Classification
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                                        <DetailRow label="Equipment Code" value={eq.equipment_code} />
                                        <DetailRow label="Equipment Class" value={classMap.get(eq.class_id) || `Class #${eq.class_id}`} />
                                        <DetailRow label="Asset Tag / QR" value={eq.asset_tag_qr} />
                                        <DetailRow label="Brand / Manufacturer" value={[eq.brand, eq.manufacturer].filter(Boolean).join(" / ")} />
                                        <DetailRow label="Model" value={eq.model} />
                                        <DetailRow label="Serial Number" value={eq.serial_number} />
                                        <DetailRow label="Ownership Type" value={eq.ownership_type} />
                                        <DetailRow label="Production Use" value={statusMeta?.label} />
                                        <DetailRow label="Linked Asset ID" value={eq.asset_id ? `Asset #${eq.asset_id}` : null} />
                                    </div>
                                </div>

                                <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
                                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                        Location &amp; Assignment
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                                        <DetailRow label="Branch" value={eq.branch_id ? branchMap.get(eq.branch_id) || `Branch #${eq.branch_id}` : null} />
                                        <DetailRow label="Department" value={eq.department_id ? deptMap.get(eq.department_id) || `Dept #${eq.department_id}` : null} />
                                        <DetailRow label="Work Center" value={eq.work_center_id ? wcMap.get(eq.work_center_id) || `WC #${eq.work_center_id}` : null} />
                                        <DetailRow label="Custodian" value={eq.custodian_user_id ? userMap.get(eq.custodian_user_id) || `User #${eq.custodian_user_id}` : null} />
                                        <DetailRow label="Building / Floor / Zone" value={[eq.building, eq.floor, eq.zone].filter(Boolean).join(" / ")} />
                                        <DetailRow label="Operator Group" value={eq.operator_group} />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
                                        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                            Technical, Maintenance &amp; Calibration
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <DetailRow
                                                label="Rated / Actual Capacity"
                                                value={
                                                    eq.rated_capacity != null || eq.actual_capacity != null
                                                        ? `${eq.rated_capacity ?? "—"} / ${eq.actual_capacity ?? "—"} ${capUnit}`.trim()
                                                        : null
                                                }
                                            />
                                            <DetailRow label="Power / Voltage" value={[eq.power_rating, eq.voltage_phase_freq].filter(Boolean).join(" • ")} />
                                            <DetailRow label="Next PM Due" value={eq.next_maintenance_due} />
                                            <DetailRow label="Next Calibration Due" value={eq.next_calibration_due} />
                                        </div>
                                    </div>

                                    <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
                                        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                            Acquisition, Costing &amp; Coverage
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <DetailRow label="Supplier" value={eq.supplier_id ? supplierMap.get(eq.supplier_id) || `Supplier #${eq.supplier_id}` : null} />
                                            <DetailRow
                                                label="Acquisition Cost"
                                                value={eq.acquisition_cost != null ? Number(eq.acquisition_cost).toLocaleString(undefined, { minimumFractionDigits: 2 }) : null}
                                            />
                                            <DetailRow label="Machine Hour Rate" value={eq.machine_hour_rate != null ? `${eq.machine_hour_rate} / hr` : null} />
                                            <DetailRow label="Warranty End" value={eq.warranty_end_date} />
                                            <DetailRow label="Insurance Policy" value={eq.insurance_policy_no} />
                                            <DetailRow label="Insurance Expiry" value={eq.insurance_expiry_date} />
                                        </div>
                                    </div>
                                </div>
                            </TabsContent>

                            <TabsContent value="workflow" className="mt-0 space-y-4">
                                {allowedNext.length === 0 ? (
                                    <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                                        This equipment is in a terminal status ({eq.status}) and has no further workflow transitions.
                                    </div>
                                ) : (
                                    <div className="rounded-lg border p-4 space-y-4">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="space-y-1.5">
                                                <Label>Next Lifecycle Status</Label>
                                                <SearchableSelect
                                                    value={targetStatus}
                                                    onValueChange={setTargetStatus}
                                                    searchPlaceholder="Search status..."
                                                    options={allowedNext.map((s) => ({ value: s, label: s }))}
                                                />
                                            </div>
                                            {targetStatus === "Disposed" && (
                                                <div className="space-y-1.5">
                                                    <Label>Disposal Reference *</Label>
                                                    <Input
                                                        value={disposalRef}
                                                        onChange={(e) => setDisposalRef(e.target.value)}
                                                        placeholder="e.g. DISP-2026-001"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label>Reason / Remarks</Label>
                                            <Textarea
                                                rows={3}
                                                value={statusReason}
                                                onChange={(e) => setStatusReason(e.target.value)}
                                                placeholder="Enter approval, commissioning, maintenance, or retirement notes..."
                                            />
                                        </div>
                                        <Button onClick={handleStatusTransition} disabled={busy || !targetStatus}>
                                            {busy ? "Updating..." : `Transition to ${targetStatus}`}
                                        </Button>
                                    </div>
                                )}
                            </TabsContent>

                            <TabsContent value="transfers" className="mt-0 space-y-4">
                                <form onSubmit={handleTransfer} className="rounded-lg border p-4 space-y-3">
                                    <div className="font-semibold text-sm">Record Location / Custodian Transfer</div>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                        <div className="space-y-1">
                                            <Label>Target Branch</Label>
                                            <SearchableSelect
                                                value={transferBranch || "__keep__"}
                                                onValueChange={(v) => setTransferBranch(v === "__keep__" ? "" : v)}
                                                placeholder="Keep current"
                                                searchPlaceholder="Search branch..."
                                                options={[
                                                    { value: "__keep__", label: "Keep current" },
                                                    ...(lookups?.branches || []).map((b) => ({ value: String(b.id), label: b.branch_name })),
                                                ]}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label>Target Department</Label>
                                            <SearchableSelect
                                                value={transferDept || "__keep__"}
                                                onValueChange={(v) => setTransferDept(v === "__keep__" ? "" : v)}
                                                placeholder="Keep current"
                                                searchPlaceholder="Search department..."
                                                options={[
                                                    { value: "__keep__", label: "Keep current" },
                                                    ...(lookups?.departments || []).map((d) => ({ value: String(d.department_id), label: d.department_name })),
                                                ]}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label>Target Work Center</Label>
                                            <SearchableSelect
                                                value={transferWc || "__keep__"}
                                                onValueChange={(v) => setTransferWc(v === "__keep__" ? "" : v)}
                                                placeholder="Keep current"
                                                searchPlaceholder="Search work center..."
                                                options={[
                                                    { value: "__keep__", label: "Keep current" },
                                                    ...(lookups?.workCenters || []).map((wc) => ({ value: String(wc.work_center_id), label: wc.work_center_name })),
                                                ]}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label>Target Custodian</Label>
                                            <SearchableSelect
                                                value={transferCustodian || "__keep__"}
                                                onValueChange={(v) => setTransferCustodian(v === "__keep__" ? "" : v)}
                                                placeholder="Keep current"
                                                searchPlaceholder="Search custodian..."
                                                options={[
                                                    { value: "__keep__", label: "Keep current" },
                                                    ...(lookups?.users || []).map((u) => ({ value: String(u.user_id), label: u.full_name })),
                                                ]}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label>Effective Date *</Label>
                                            <Input type="date" required value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
                                        </div>
                                        <div className="space-y-1">
                                            <Label>Reason *</Label>
                                            <Input required value={transferReason} onChange={(e) => setTransferReason(e.target.value)} placeholder="Line reassignment, etc." />
                                        </div>
                                    </div>
                                    <Button type="submit" size="sm" disabled={busy}>Execute Transfer</Button>
                                </form>

                                {profile.transfers.length === 0 ? (
                                    <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                                        No transfers recorded for this equipment yet.
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {profile.transfers.map((t) => (
                                            <div key={t.id} className="rounded-lg border p-3 text-xs flex items-center justify-between">
                                                <div>
                                                    <div className="font-semibold">{t.transfer_no} • Effective {t.effective_date}</div>
                                                    <div className="text-muted-foreground">{t.reason}</div>
                                                </div>
                                                <Badge variant="secondary">{t.status}</Badge>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </TabsContent>

                            <TabsContent value="documents" className="mt-0 space-y-4">
                                <form onSubmit={handleAddDoc} className="rounded-lg border p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                                    <div className="space-y-1">
                                        <Label>Document Type</Label>
                                        <SearchableSelect
                                            value={docType}
                                            onValueChange={(v) => setDocType(v as (typeof EQUIPMENT_DOC_TYPES)[number])}
                                            searchPlaceholder="Search document type..."
                                            options={EQUIPMENT_DOC_TYPES.map((dt) => ({ value: dt, label: dt }))}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label>Title *</Label>
                                        <Input required value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="e.g. Calibration Cert 2026" />
                                    </div>
                                    <div className="space-y-1">
                                        <Label>File ID / Ref *</Label>
                                        <Input required value={docFileId} onChange={(e) => setDocFileId(e.target.value)} placeholder="Directus file UUID" />
                                    </div>
                                    <div className="space-y-1">
                                        <Label>Expiry Date</Label>
                                        <Input type="date" value={docExpiry} onChange={(e) => setDocExpiry(e.target.value)} />
                                    </div>
                                    <div className="md:col-span-4">
                                        <Button type="submit" size="sm" disabled={busy}>Add Document</Button>
                                    </div>
                                </form>

                                {profile.documents.length === 0 ? (
                                    <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                                        No documents attached to this equipment yet.
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {profile.documents.map((d) => (
                                            <div key={d.id} className="rounded-lg border p-3 text-xs flex items-center justify-between">
                                                <div>
                                                    <div className="font-semibold">{d.title} ({d.doc_type})</div>
                                                    <div className="text-muted-foreground">File: {d.file_id} • Rev {d.revision_no || "1.0"}</div>
                                                </div>
                                                <Badge variant="outline">
                                                    {d.expiry_date ? `Expires: ${d.expiry_date}` : "No expiry"}
                                                </Badge>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </TabsContent>

                            <TabsContent value="meters" className="mt-0 space-y-4">
                                <form onSubmit={handleAddMeter} className="rounded-lg border p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                                    <div className="space-y-1">
                                        <Label>Meter Type</Label>
                                        <SearchableSelect
                                            value={meterType}
                                            onValueChange={(v) => setMeterType(v as (typeof METER_TYPES)[number])}
                                            searchPlaceholder="Search meter type..."
                                            options={METER_TYPES.map((m) => ({ value: m, label: m }))}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label>Reading Value *</Label>
                                        <Input type="number" step="any" required value={meterValue} onChange={(e) => setMeterValue(e.target.value)} />
                                    </div>
                                    <div className="space-y-1">
                                        <Label>Unit *</Label>
                                        <Input required value={meterUnit} onChange={(e) => setMeterUnit(e.target.value)} placeholder="hrs / pcs / kWh" />
                                    </div>
                                    <div className="space-y-1">
                                        <Label>Source</Label>
                                        <SearchableSelect
                                            value={meterSource}
                                            onValueChange={(v) => setMeterSource(v as (typeof METER_SOURCES)[number])}
                                            searchPlaceholder="Search source..."
                                            options={METER_SOURCES.map((s) => ({ value: s, label: s }))}
                                        />
                                    </div>
                                    <div className="md:col-span-4">
                                        <Button type="submit" size="sm" disabled={busy}>Record Reading</Button>
                                    </div>
                                </form>

                                {profile.meters.length === 0 ? (
                                    <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                                        No meter readings recorded yet.
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {profile.meters.map((m) => (
                                            <div key={m.id} className="rounded-lg border p-3 text-xs flex items-center justify-between">
                                                <div>
                                                    <div className="font-semibold">{m.meter_type}: {m.reading_value} {m.reading_unit}</div>
                                                    <div className="text-muted-foreground">{formatDateTime(m.reading_date)} • Source: {m.source}</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </TabsContent>

                            <TabsContent value="history" className="mt-0 space-y-2">
                                {profile.events.length === 0 ? (
                                    <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                                        No lifecycle events recorded.
                                    </div>
                                ) : (
                                    profile.events.map((ev) => (
                                        <div key={ev.id} className="rounded-lg border bg-muted/15 p-3 text-xs space-y-1">
                                            <div className="flex items-center justify-between">
                                                <Badge variant="outline">{ev.event_type}</Badge>
                                                <span className="text-muted-foreground">{formatDateTime(ev.performed_at)}</span>
                                            </div>
                                            {(ev.from_status || ev.to_status) && (
                                                <div>
                                                    Status: <span className="font-medium">{ev.from_status || "—"}</span> →{" "}
                                                    <span className="font-medium">{ev.to_status || "—"}</span>
                                                </div>
                                            )}
                                            {ev.reason && <div className="text-muted-foreground">{ev.reason}</div>}
                                        </div>
                                    ))
                                )}
                            </TabsContent>
                        </div>
                    </Tabs>
                )}

                <Separator />
                <DialogFooter className="flex flex-row justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                        Close
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
