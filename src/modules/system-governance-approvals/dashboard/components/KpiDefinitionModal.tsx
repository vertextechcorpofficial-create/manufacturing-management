"use client";

import React, { useMemo, useState } from "react";
import { Lock, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KpiComboboxFilter } from "@/modules/shared/kpi/components/KpiComboboxFilter";
import { KpiNumericInput } from "@/modules/shared/kpi/components/KpiNumericInput";
import type { ComboboxOption } from "@/modules/shared/kpi/types";
import type { SgaMergedKpiRow } from "../types";

const STATUS_OPTIONS: ComboboxOption[] = [
    { value: "DRAFT", label: "Draft" },
    { value: "ACTIVE", label: "Active" },
    { value: "ARCHIVED", label: "Archived (Soft Delete)" },
];

interface KpiDefinitionModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    row: SgaMergedKpiRow | null;
    users: ComboboxOption[];
    submitting: boolean;
    onSave: (params: {
        kpiId: number | null;
        calculationKey: string;
        kpiCode: string;
        fullName: string | null;
        frequency: string | null;
        ownerUserId: number | null;
        stewardUserId: number | null;
        displayOrder: number;
        status: "DRAFT" | "ACTIVE" | "ARCHIVED";
    }) => Promise<boolean>;
}

export function KpiDefinitionModal({
    open,
    onOpenChange,
    row,
    users,
    submitting,
    onSave,
}: KpiDefinitionModalProps) {
    if (!row) return null;
    const isEdit = row.definition !== null;
    const formKey = `${row.registry.calculationKey}-${row.definition?.kpiId ?? "new"}-${open ? "open" : "closed"}`;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[95vw] sm:max-w-4xl lg:max-w-5xl max-h-[90vh] flex flex-col overflow-hidden p-0">
                <DialogHeader className="border-b px-6 py-4">
                    <DialogTitle className="text-base font-bold">
                        {isEdit ? `Edit KPI Governance: ${row.displayName}` : `Register KPI: ${row.registry.defaultName}`}
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                        Structural calculation properties are locked by the system registry so formulas and direction cannot drift without code verification.
                    </DialogDescription>
                </DialogHeader>

                <KpiDefinitionForm
                    key={formKey}
                    row={row}
                    isEdit={isEdit}
                    users={users}
                    submitting={submitting}
                    onClose={() => onOpenChange(false)}
                    onSave={onSave}
                />
            </DialogContent>
        </Dialog>
    );
}

interface KpiDefinitionFormProps {
    row: SgaMergedKpiRow;
    isEdit: boolean;
    users: ComboboxOption[];
    submitting: boolean;
    onClose: () => void;
    onSave: KpiDefinitionModalProps["onSave"];
}

function KpiDefinitionForm({
    row,
    isEdit,
    users,
    submitting,
    onClose,
    onSave,
}: KpiDefinitionFormProps) {
    const [kpiCode, setKpiCode] = useState(() => row.definition?.kpiCode || row.registry.defaultCode);
    const [fullName, setFullName] = useState(() => row.definition?.fullName || "");
    const [frequency, setFrequency] = useState(
        () => row.definition?.frequency || row.registry.defaultFrequency
    );
    const [ownerId, setOwnerId] = useState(() =>
        row.definition?.ownerUserId ? String(row.definition.ownerUserId) : "none"
    );
    const [stewardId, setStewardId] = useState(() =>
        row.definition?.stewardUserId ? String(row.definition.stewardUserId) : "none"
    );
    const [displayOrder, setDisplayOrder] = useState<number | null>(
        () => row.definition?.displayOrder ?? row.registry.displayOrder
    );
    const [status, setStatus] = useState<"DRAFT" | "ACTIVE" | "ARCHIVED">(
        () => row.definition?.status ?? "DRAFT"
    );

    const userOptions = useMemo<ComboboxOption[]>(
        () => [{ value: "none", label: "Unassigned" }, ...users],
        [users]
    );

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const ok = await onSave({
            kpiId: row.definition?.kpiId ?? null,
            calculationKey: row.registry.calculationKey,
            kpiCode: kpiCode.trim() || row.registry.defaultCode,
            fullName: fullName.trim() || null,
            frequency: frequency.trim() || null,
            ownerUserId: ownerId !== "none" ? Number(ownerId) : null,
            stewardUserId: stewardId !== "none" ? Number(stewardId) : null,
            displayOrder: displayOrder ?? row.registry.displayOrder,
            status,
        });
        if (ok) onClose();
    };

    return (
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                    {/* Locked Registry Metadata */}
                    <div className="rounded-xl border bg-muted/35 p-4 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                                <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                                Locked Registry Attributes
                            </span>
                            <Badge variant="outline" className="text-[10px]">
                                {row.registry.dashboardType} • {row.registry.departmentGroup}
                            </Badge>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-4 pt-1">
                            <div>
                                <span className="text-[10px] text-muted-foreground block">Calculator Key</span>
                                <span className="font-mono text-[11px] font-medium">
                                    {row.registry.calculationKey}
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] text-muted-foreground block">Unit</span>
                                <span className="font-medium">{row.registry.unit}</span>
                            </div>
                            <div>
                                <span className="text-[10px] text-muted-foreground block">Direction</span>
                                <span className="font-medium">{row.registry.direction}</span>
                            </div>
                            <div>
                                <span className="text-[10px] text-muted-foreground block">Target Type</span>
                                <span className="font-medium">{row.registry.targetType}</span>
                            </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground pt-1 leading-relaxed">
                            <strong className="text-foreground">Formula:</strong> {row.registry.formulaDisplay}
                        </p>
                    </div>

                    {/* Editable Governance Fields */}
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label className="text-xs">KPI Code</Label>
                            <Input
                                value={kpiCode}
                                onChange={(e) => setKpiCode(e.target.value)}
                                disabled={isEdit}
                                className="h-9 text-xs"
                                placeholder="e.g. PPPA"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">
                                Approved Full Name (optional — leave blank to use default)
                            </Label>
                            <Input
                                value={fullName}
                                onChange={(e) => setFullName(e.target.value)}
                                className="h-9 text-xs"
                                placeholder={row.registry.defaultName}
                            />
                        </div>
                        <KpiComboboxFilter
                            label="KPI Owner"
                            value={ownerId}
                            onChange={setOwnerId}
                            options={userOptions}
                            searchPlaceholder="Search owner..."
                            popoverWidthClass="w-[300px]"
                        />
                        <KpiComboboxFilter
                            label="Data Steward"
                            value={stewardId}
                            onChange={setStewardId}
                            options={userOptions}
                            searchPlaceholder="Search steward..."
                            popoverWidthClass="w-[300px]"
                        />
                        <div className="space-y-1.5">
                            <Label className="text-xs">Reporting Frequency</Label>
                            <Input
                                value={frequency}
                                onChange={(e) => setFrequency(e.target.value)}
                                className="h-9 text-xs"
                                placeholder="e.g. Daily / Monthly"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label className="text-xs">Display Order</Label>
                                <KpiNumericInput
                                    value={displayOrder}
                                    onChange={setDisplayOrder}
                                    allowEmpty={false}
                                    min={0}
                                    step="1"
                                />
                            </div>
                            <KpiComboboxFilter
                                label="Lifecycle Status"
                                value={status}
                                onChange={(v) => setStatus(v as "DRAFT" | "ACTIVE" | "ARCHIVED")}
                                options={STATUS_OPTIONS}
                                searchPlaceholder="Select status..."
                                popoverWidthClass="w-[220px]"
                            />
                        </div>
                    </div>

                    <DialogFooter className="border-t pt-4">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onClose}
                            disabled={submitting}
                        >
                            Cancel
                        </Button>
                        <Button type="submit" size="sm" disabled={submitting} className="gap-1.5">
                            <Save className="h-3.5 w-3.5" />
                            {submitting ? "Saving..." : isEdit ? "Save Changes" : "Register KPI"}
                        </Button>
                    </DialogFooter>
                </form>
    );
}
