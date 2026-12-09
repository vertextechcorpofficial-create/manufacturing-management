"use client";

import React, { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Lock, Save } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { formatInZone, nowUtcSql } from "@/lib/datetime";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { KpiNumericInput } from "@/modules/shared/kpi/components/KpiNumericInput";
import type { KpiParametersJson, KpiTargetVersionRecord } from "@/modules/shared/kpi/types";
import type { SgaMergedKpiRow } from "../types";

interface TargetVersionModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    row: SgaMergedKpiRow | null;
    inspectVersion?: KpiTargetVersionRecord | null;
    submitting: boolean;
    onCreateDraft: (params: {
        kpiId: number;
        targetValue: number | null;
        warningThreshold: number | null;
        criticalThreshold: number | null;
        baselineValue: number | null;
        slaHours: number | null;
        parametersJson: KpiParametersJson | null;
        effectiveFrom: string;
        changeReason: string;
        isBackdatedOverride: boolean;
        backdateJustification: string | null;
    }) => Promise<boolean>;
}

export function TargetVersionModal({
    open,
    onOpenChange,
    row,
    inspectVersion = null,
    submitting,
    onCreateDraft,
}: TargetVersionModalProps) {
    const { timeZone } = useTimeZone();
    const todayYmd = useMemo(() => {
        const formatted = formatInZone(new Date(), timeZone);
        return formatted !== "-" ? formatted.slice(0, 10) : nowUtcSql().slice(0, 10);
    }, [timeZone]);

    if (!row || !row.definition) return null;
    const readOnly = inspectVersion !== null && inspectVersion.status !== "DRAFT";
    const formKey = `${row.registry.calculationKey}-${inspectVersion?.versionId ?? "new"}-${open ? "open" : "closed"}`;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[95vw] sm:max-w-4xl lg:max-w-5xl max-h-[90vh] flex flex-col overflow-hidden p-0">
                <DialogHeader className="border-b px-6 py-4">
                    <div className="flex items-center gap-2 flex-wrap">
                        <DialogTitle className="text-base font-bold">
                            {readOnly
                                ? `Inspect Target Version v${inspectVersion?.versionNo}: ${row.displayName}`
                                : `Create Target Version: ${row.displayName}`}
                        </DialogTitle>
                        {inspectVersion && (
                            <Badge variant="outline" className="text-[10px] font-semibold">
                                {inspectVersion.status}
                            </Badge>
                        )}
                        {readOnly && (
                            <Badge variant="secondary" className="text-[10px] gap-1">
                                <Lock className="h-2.5 w-2.5" />
                                Read-Only Snapshot
                            </Badge>
                        )}
                    </div>
                    <DialogDescription className="text-xs">
                        {readOnly
                            ? "Approved, pending, rejected, and superseded target versions are immutable for historical auditability."
                            : "New versions are saved as Draft, submitted for approval, and activated upon approval."}
                    </DialogDescription>
                </DialogHeader>

                <TargetVersionForm
                    key={formKey}
                    row={row}
                    inspectVersion={inspectVersion}
                    readOnly={readOnly}
                    todayYmd={todayYmd}
                    submitting={submitting}
                    onClose={() => onOpenChange(false)}
                    onCreateDraft={onCreateDraft}
                />
            </DialogContent>
        </Dialog>
    );
}

interface TargetVersionFormProps {
    row: SgaMergedKpiRow;
    inspectVersion: KpiTargetVersionRecord | null;
    readOnly: boolean;
    todayYmd: string;
    submitting: boolean;
    onClose: () => void;
    onCreateDraft: TargetVersionModalProps["onCreateDraft"];
}

function TargetVersionForm({
    row,
    inspectVersion,
    readOnly,
    todayYmd,
    submitting,
    onClose,
    onCreateDraft,
}: TargetVersionFormProps) {
    // Do not auto-fill numeric inputs on fresh draft
    const [targetValue, setTargetValue] = useState<number | null>(
        () => inspectVersion?.targetValue ?? null
    );
    const [warningThreshold, setWarningThreshold] = useState<number | null>(
        () => inspectVersion?.warningThreshold ?? null
    );
    const [criticalThreshold, setCriticalThreshold] = useState<number | null>(
        () => inspectVersion?.criticalThreshold ?? null
    );
    const [baselineValue, setBaselineValue] = useState<number | null>(
        () => inspectVersion?.baselineValue ?? null
    );
    const [slaHours, setSlaHours] = useState<number | null>(
        () => inspectVersion?.slaHours ?? null
    );
    const [stockAdjSla, setStockAdjSla] = useState<number | null>(
        () => inspectVersion?.parametersJson?.stock_adjustment_sla_hours ?? null
    );
    const [lotTransferSla, setLotTransferSla] = useState<number | null>(
        () => inspectVersion?.parametersJson?.lot_transfer_sla_hours ?? null
    );
    const [piSla, setPiSla] = useState<number | null>(
        () => inspectVersion?.parametersJson?.physical_inventory_sla_hours ?? null
    );
    const [minRecurrence, setMinRecurrence] = useState<number | null>(
        () => inspectVersion?.parametersJson?.min_recurrence_count ?? null
    );
    const [effectiveFrom, setEffectiveFrom] = useState<string>(
        () => inspectVersion?.effectiveFrom ?? todayYmd
    );
    const [changeReason, setChangeReason] = useState<string>(
        () => inspectVersion?.changeReason ?? ""
    );
    const [backdateJustification, setBackdateJustification] = useState<string>(
        () => inspectVersion?.backdateJustification || ""
    );

    const isBackdated = effectiveFrom.trim() !== "" && effectiveFrom < todayYmd;

    // Live modal revalidation whenever any value changes
    const validationError = useMemo(() => {
        if (!row || readOnly) return null;
        if (!effectiveFrom) return "Effective date is required.";
        if (changeReason.trim().length < 3) return "Enter a brief reason for this target version.";

        const refTarget =
            row.registry.targetType === "COMPLIANCE_100"
                ? (targetValue ?? 100)
                : (targetValue ?? baselineValue);

        if (refTarget === null) {
            return "Enter a Target Value (or Baseline Value for baseline/trend KPIs).";
        }
        if (warningThreshold !== null) {
            if (row.registry.direction === "HIGHER_IS_BETTER" && warningThreshold > refTarget) {
                return "Warning threshold cannot be higher than Target Value.";
            }
            if (row.registry.direction === "LOWER_IS_BETTER" && warningThreshold < refTarget) {
                return "Warning threshold cannot be lower than Target Value.";
            }
        }
        if (row.registry.requiresSlaHours && (slaHours === null || slaHours <= 0)) {
            return "Positive wall-clock SLA Hours is required for this KPI.";
        }
        if (row.registry.requiresRecurrenceRule) {
            if (minRecurrence === null || !Number.isInteger(minRecurrence) || minRecurrence < 2) {
                return "Minimum Recurrence Count must be an integer >= 2.";
            }
        }
        if (row.registry.requiresPerDocSla) {
            const anyPos =
                (stockAdjSla !== null && stockAdjSla > 0) ||
                (lotTransferSla !== null && lotTransferSla > 0) ||
                (piSla !== null && piSla > 0);
            if (!anyPos) {
                return "Enter at least one positive per-document SLA Hours threshold.";
            }
        }
        return null;
    }, [
        row,
        readOnly,
        effectiveFrom,
        changeReason,
        targetValue,
        baselineValue,
        warningThreshold,
        slaHours,
        minRecurrence,
        stockAdjSla,
        lotTransferSla,
        piSla,
    ]);

    if (!row || !row.definition) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (readOnly || validationError || !row.definition) return;

        let parametersJson: KpiParametersJson | null = null;
        if (row.registry.requiresPerDocSla) {
            parametersJson = {
                stock_adjustment_sla_hours: stockAdjSla,
                lot_transfer_sla_hours: lotTransferSla,
                physical_inventory_sla_hours: piSla,
            };
        } else if (row.registry.requiresRecurrenceRule) {
            parametersJson = {
                min_recurrence_count: minRecurrence,
            };
        }

        const ok = await onCreateDraft({
            kpiId: row.definition.kpiId,
            targetValue,
            warningThreshold,
            criticalThreshold,
            baselineValue,
            slaHours,
            parametersJson,
            effectiveFrom,
            changeReason: changeReason.trim(),
            isBackdatedOverride: isBackdated,
            backdateJustification:
                isBackdated && backdateJustification.trim() ? backdateJustification.trim() : null,
        });
        if (ok) onClose();
    };

    return (
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
                    {readOnly && (
                        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            <span>
                                This version is locked ({inspectVersion?.status}). To change targets, create a new Draft version for the new effective date.
                            </span>
                        </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label className="text-xs">Effective From (YYYY-MM-DD)</Label>
                            <Input
                                type="date"
                                value={effectiveFrom}
                                disabled={readOnly}
                                onChange={(e) => setEffectiveFrom(e.target.value)}
                                className="h-9 text-xs"
                            />
                            <p className="text-[10px] text-muted-foreground">
                                Effective end date is derived automatically as the day before the next approved version.
                            </p>
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Target Value ({row.registry.unit})</Label>
                            <KpiNumericInput
                                value={targetValue}
                                onChange={setTargetValue}
                                disabled={readOnly}
                                placeholder="Enter target value"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Warning Threshold ({row.registry.unit})</Label>
                            <KpiNumericInput
                                value={warningThreshold}
                                onChange={setWarningThreshold}
                                disabled={readOnly}
                                placeholder="Optional warning level"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Critical Threshold ({row.registry.unit})</Label>
                            <KpiNumericInput
                                value={criticalThreshold}
                                onChange={setCriticalThreshold}
                                disabled={readOnly}
                                placeholder="Optional critical level"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Approved Baseline ({row.registry.unit})</Label>
                            <KpiNumericInput
                                value={baselineValue}
                                onChange={setBaselineValue}
                                disabled={readOnly}
                                placeholder="Optional baseline value"
                            />
                        </div>
                        {row.registry.requiresSlaHours && (
                            <div className="space-y-1.5">
                                <Label className="text-xs">Wall-Clock SLA (Hours)</Label>
                                <KpiNumericInput
                                    value={slaHours}
                                    onChange={setSlaHours}
                                    disabled={readOnly}
                                    min={0.5}
                                    placeholder="e.g. 24"
                                />
                            </div>
                        )}
                    </div>

                    {row.registry.requiresPerDocSla && (
                        <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
                            <p className="text-xs font-semibold">
                                Per-Document Wall-Clock Posting SLA (Hours)
                            </p>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <div className="space-y-1">
                                    <Label className="text-[11px]">Stock Adjustments (hrs)</Label>
                                    <KpiNumericInput
                                        value={stockAdjSla}
                                        onChange={setStockAdjSla}
                                        disabled={readOnly}
                                        min={0.5}
                                        placeholder="e.g. 24"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-[11px]">Lot Transfers (hrs)</Label>
                                    <KpiNumericInput
                                        value={lotTransferSla}
                                        onChange={setLotTransferSla}
                                        disabled={readOnly}
                                        min={0.5}
                                        placeholder="e.g. 24"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-[11px]">Physical Inventory (hrs)</Label>
                                    <KpiNumericInput
                                        value={piSla}
                                        onChange={setPiSla}
                                        disabled={readOnly}
                                        min={0.5}
                                        placeholder="e.g. 48"
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {row.registry.requiresRecurrenceRule && (
                        <div className="rounded-xl border bg-muted/30 p-4 space-y-2">
                            <Label className="text-xs font-semibold">
                                Approved Recurrence Rule (Minimum Occurrences in Period)
                            </Label>
                            <KpiNumericInput
                                value={minRecurrence}
                                onChange={setMinRecurrence}
                                disabled={readOnly}
                                min={2}
                                step="1"
                                placeholder="Enter integer >= 2"
                            />
                        </div>
                    )}

                    <div className="space-y-1.5">
                        <Label className="text-xs">Change Reason</Label>
                        <Textarea
                            value={changeReason}
                            disabled={readOnly}
                            onChange={(e) => setChangeReason(e.target.value)}
                            placeholder="Explain why this target/threshold is being set or changed..."
                            className="min-h-[72px] text-xs"
                        />
                    </div>

                    {isBackdated && !readOnly && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                            <div className="flex items-start gap-2">
                                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                <div>
                                    <p className="font-semibold">
                                        Backdated Effective Date Warning ({effectiveFrom} is prior to today {todayYmd})
                                    </p>
                                    <p className="mt-0.5 text-[11px] opacity-90">
                                        Approving a past effective date will change how historical periods evaluate. You may still proceed; add an optional note below for audit context.
                                    </p>
                                </div>
                            </div>
                            <Textarea
                                value={backdateJustification}
                                onChange={(e) => setBackdateJustification(e.target.value)}
                                placeholder="Optional note for backdating this target..."
                                className="min-h-[56px] text-xs bg-background text-foreground"
                            />
                        </div>
                    )}

                    {!readOnly && (
                        <div
                            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                                validationError
                                    ? "border-amber-300 bg-amber-50/70 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                                    : "border-emerald-200 bg-emerald-50/60 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
                            }`}
                        >
                            {validationError ? (
                                <>
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                    <span>{validationError}</span>
                                </>
                            ) : (
                                <>
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                    <span>Ready to save as Draft. Submit and approve when ready to activate.</span>
                                </>
                            )}
                        </div>
                    )}

                    <DialogFooter className="border-t pt-4">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onClose}
                            disabled={submitting}
                        >
                            Close
                        </Button>
                        {!readOnly && (
                            <Button
                                type="submit"
                                size="sm"
                                disabled={submitting || Boolean(validationError)}
                                className="gap-1.5"
                            >
                                <Save className="h-3.5 w-3.5" />
                                {submitting ? "Saving Draft..." : "Save Target Draft"}
                            </Button>
                        )}
                    </DialogFooter>
                </form>
    );
}
