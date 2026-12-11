"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ExternalLink, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
    fetchAssignableWorkstations,
    fetchBreakdownEligibility,
    reportStepBreakdown,
    saveStepWorkstations,
} from "../../shared/services/terminal-api";
import { SearchableCombobox } from "../../shared/components/SearchableCombobox";
import { NumericQuantityInput } from "../../shared/components/NumericQuantityInput";
import { EvidenceCaptureInput } from "../../shared/components/EvidenceCaptureInput";
import { parseUtc } from "@/lib/datetime";
import { dash, TERMINAL_ROUTES, toDateTimeLocalInZone, zonedDateTimeLocalToUtcSql } from "../../shared/labels";
import type { JobOrderDetail, ProductionStep, WorkCenterInfo } from "../../shared/types";

const UNAVAILABLE_CONDITIONS = new Set(["under maintenance", "bad", "discontinued"]);

/* --- 1. Assign Workstations per Step Modal (sm:max-w-4xl) --- */
export function AssignWorkstationsModal({
    open,
    onOpenChange,
    jobOrder,
    steps,
    focusStep = null,
    runningTimerStepIds,
    onSaved,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    jobOrder: JobOrderDetail;
    steps: ProductionStep[];
    focusStep?: ProductionStep | null;
    runningTimerStepIds?: Set<number>;
    onSaved: () => void;
}) {
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [workCenters, setWorkCenters] = useState<WorkCenterInfo[]>([]);
    const [productionLines, setProductionLines] = useState<Array<{ production_line_id: number; line_name: string }>>([]);
    const [selectedLineId, setSelectedLineId] = useState<string>("ALL");
    const [selections, setSelections] = useState<Record<number, string>>({});

    const jobOrderId = jobOrder.job_order_id || jobOrder.order_id || 0;

    useEffect(() => {
        if (!open || !jobOrderId) return;
        const controller = new AbortController();
        setLoading(true);
        const initial: Record<number, string> = {};
        steps.forEach((s) => {
            if (s.work_center_id) initial[s.id] = String(s.work_center_id);
        });
        setSelections(initial);

        fetchAssignableWorkstations(jobOrderId, controller.signal)
            .then((res) => {
                if (controller.signal.aborted) return;
                const wcs = res.data || [];
                const lines = res.productionLines || [];
                setWorkCenters(wcs);
                setProductionLines(lines);

                // Pre-filter by the focused step's production line if available
                let initialLine = "ALL";
                if (focusStep) {
                    const directLineId = focusStep.work_center?.production_line_id;
                    if (directLineId && lines.some((l) => l.production_line_id === directLineId)) {
                        initialLine = String(directLineId);
                    } else if (focusStep.work_center_id) {
                        const matchedWc = wcs.find((w) => w.work_center_id === focusStep.work_center_id);
                        if (matchedWc?.production_line_id && lines.some((l) => l.production_line_id === matchedWc.production_line_id)) {
                            initialLine = String(matchedWc.production_line_id);
                        }
                    }
                    if (initialLine === "ALL" && focusStep.name) {
                        const byName = lines.find(
                            (l) => l.line_name.trim().toLowerCase() === focusStep.name.trim().toLowerCase()
                        );
                        if (byName) initialLine = String(byName.production_line_id);
                    }
                }
                setSelectedLineId(initialLine);
            })
            .catch((err) => {
                if (!controller.signal.aborted) {
                    toast.error(err instanceof Error ? err.message : "Unable to load workstations.");
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [open, jobOrderId, steps, focusStep]);

    const productionLineOptions = useMemo(
        () => [
            { value: "ALL", label: "All Production Lines" },
            ...productionLines.map((pl) => ({
                value: String(pl.production_line_id),
                label: pl.line_name,
            })),
        ],
        [productionLines]
    );

    const buildOptionsForStep = (stepCurrentValue: string) => {
        const lineIdNum = selectedLineId !== "ALL" ? Number(selectedLineId) : null;
        const filtered = lineIdNum
            ? workCenters.filter(
                (wc) =>
                    Number(wc.production_line_id || 0) === lineIdNum ||
                    String(wc.work_center_id) === stepCurrentValue
            )
            : workCenters;

        return filtered.map((wc) => {
            const cond = String(wc.asset?.condition || "").trim();
            const isDown = UNAVAILABLE_CONDITIONS.has(cond.toLowerCase()) || wc.asset?.is_active === false;
            return {
                value: String(wc.work_center_id),
                label: wc.work_center_name,
                sublabel: [
                    wc.production_line?.line_name ? `Line: ${wc.production_line.line_name}` : null,
                    wc.asset?.item_name || wc.asset?.item_id?.item_name,
                    cond ? `Condition: ${cond}` : null,
                    isDown ? "Unavailable" : null,
                ]
                    .filter(Boolean)
                    .join(" · "),
                disabled: wc.is_active === false || isDown,
            };
        });
    };

    const handleSave = async () => {
        const editableSteps = steps.filter((s) => {
            const isDone = ["completed", "done", "closed"].includes(String(s.status || "").trim().toLowerCase());
            const hasTimer = Boolean(runningTimerStepIds?.has(s.id));
            return !isDone && !hasTimer;
        });

        const assignments = editableSteps
            .map((s) => ({
                joRouteId: s.jo_route_id || s.id,
                workCenterId: Number(selections[s.id] || 0),
                previousWorkCenterId: Number(s.work_center_id || 0),
            }))
            .filter((a) => a.workCenterId > 0 && a.workCenterId !== a.previousWorkCenterId)
            .map(({ joRouteId, workCenterId }) => ({ joRouteId, workCenterId }));

        if (assignments.length === 0) {
            toast.warning("Select a different workstation on at least one step to save.");
            return;
        }

        setSaving(true);
        try {
            await saveStepWorkstations(jobOrderId, assignments);
            toast.success("Workstation assignments updated.");
            onSaved();
            onOpenChange(false);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Unable to save workstation assignments.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
            <DialogContent className="w-[96vw] sm:max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
                <DialogHeader className="border-b border-border/70 bg-muted/20 px-5 py-4">
                    <DialogTitle className="text-base font-bold sm:text-lg">Assign / Change Workstations</DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Choose or switch the machine for any open step on Order{" "}
                        <strong className="text-foreground">{dash(jobOrder.job_order_no || jobOrder.jo_id)}</strong> (for example, after a machine breakdown). Completed steps and steps with running timers stay locked.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
                    {!loading && productionLines.length > 0 ? (
                        <div className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <p className="text-xs font-bold text-foreground">Filter Machines by Production Line</p>
                                <p className="text-[11px] text-muted-foreground">
                                    Narrow available workstations to a specific production line.
                                </p>
                            </div>
                            <div className="w-full sm:w-64">
                                <SearchableCombobox
                                    options={productionLineOptions}
                                    value={selectedLineId}
                                    onValueChange={(val) => setSelectedLineId(val || "ALL")}
                                    placeholder="All Production Lines"
                                    searchPlaceholder="Search production line..."
                                    ariaLabel="Filter workstations by production line"
                                />
                            </div>
                        </div>
                    ) : null}

                    {loading ? (
                        <div className="space-y-3">
                            {Array.from({ length: 4 }).map((_, i) => (
                                <Skeleton key={i} className="h-16 w-full rounded-xl" />
                            ))}
                        </div>
                    ) : (
                        steps.map((step) => {
                            const isCompleted = ["completed", "done", "closed"].includes(
                                String(step.status || "").trim().toLowerCase()
                            );
                            const hasRunningTimer = Boolean(runningTimerStepIds?.has(step.id));
                            const locked = isCompleted || hasRunningTimer;
                            const isFocused = Boolean(focusStep && focusStep.id === step.id);
                            const currentVal = selections[step.id] || "";
                            const stepOptions = buildOptionsForStep(currentVal);
                            const machineDown =
                                Boolean(step.open_breakdown) ||
                                UNAVAILABLE_CONDITIONS.has(String(step.work_center?.asset?.condition || "").trim().toLowerCase());

                            return (
                                <div
                                    key={step.id}
                                    className={cn(
                                        "grid grid-cols-1 items-center gap-3 rounded-xl border bg-card p-3.5 sm:grid-cols-[240px_minmax(0,1fr)]",
                                        isFocused
                                            ? "border-primary ring-2 ring-primary/15"
                                            : machineDown
                                                ? "border-destructive/40"
                                                : "border-border/80"
                                    )}
                                >
                                    <div>
                                        <p className="text-sm font-bold text-foreground">
                                            Step {step.sequence_order}: {dash(step.name)}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            Status: {dash(step.status)}
                                            {hasRunningTimer ? " · Stop timer to switch" : ""}
                                            {machineDown && !isCompleted ? " · Breakdown / Down" : ""}
                                        </p>
                                    </div>
                                    <SearchableCombobox
                                        options={stepOptions}
                                        value={currentVal}
                                        onValueChange={(val) => setSelections((prev) => ({ ...prev, [step.id]: val }))}
                                        placeholder="Select workstation..."
                                        searchPlaceholder="Search workstation, line, or machine..."
                                        disabled={locked || saving}
                                    />
                                </div>
                            );
                        })
                    )}
                </div>

                <DialogFooter className="border-t border-border/70 bg-muted/20 px-5 py-3.5 gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={saving}
                        onClick={() => onOpenChange(false)}
                        className="px-4 text-xs font-semibold"
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={loading || saving}
                        onClick={() => void handleSave()}
                        className="px-5 text-xs font-semibold"
                    >
                        {saving ? "Saving..." : "Save Workstations"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/* --- 2. Operator Roster Change Modal (Swap / Edit Times / Remove) --- */
export interface RosterModalTarget {
    mode: "swap" | "remove" | "edit-times";
    step: ProductionStep;
    operatorUserId: number;
    operatorName: string;
    routeOperatorId?: number;
    startedAt?: string | null;
    stoppedAt?: string | null;
}

export function OperatorRosterModal({
    target,
    timeZone,
    onClose,
    replacementOptions,
    submitting,
    onSubmit,
}: {
    target: RosterModalTarget | null;
    timeZone: string | null;
    onClose: () => void;
    replacementOptions: Array<{ value: string; label: string; sublabel?: string; disabled?: boolean }>;
    submitting: boolean;
    onSubmit: (payload: {
        replacementUserId?: number;
        startedAt?: string;
        stoppedAt?: string;
        changeReason: string;
    }) => Promise<boolean>;
}) {
    if (!target) return null;

    const modalKey = `${target.mode}-${target.step.id}-${target.operatorUserId}-${target.routeOperatorId ?? ""}-${timeZone ?? ""}`;
    return (
        <OperatorRosterModalInner
            key={modalKey}
            target={target}
            timeZone={timeZone}
            onClose={onClose}
            replacementOptions={replacementOptions}
            submitting={submitting}
            onSubmit={onSubmit}
        />
    );
}

function OperatorRosterModalInner({
    target,
    timeZone,
    onClose,
    replacementOptions,
    submitting,
    onSubmit,
}: {
    target: RosterModalTarget;
    timeZone: string | null;
    onClose: () => void;
    replacementOptions: Array<{ value: string; label: string; sublabel?: string; disabled?: boolean }>;
    submitting: boolean;
    onSubmit: (payload: {
        replacementUserId?: number;
        startedAt?: string;
        stoppedAt?: string;
        changeReason: string;
    }) => Promise<boolean>;
}) {
    const [replacementId, setReplacementId] = useState("");
    const [startedAt, setStartedAt] = useState(() =>
        target.startedAt ? toDateTimeLocalInZone(target.startedAt, timeZone) : ""
    );
    const [stoppedAt, setStoppedAt] = useState(() =>
        target.stoppedAt ? toDateTimeLocalInZone(target.stoppedAt, timeZone) : ""
    );
    const [reason, setReason] = useState("");
    const [reasonError, setReasonError] = useState(false);
    const [fieldError, setFieldError] = useState(false);

    const title =
        target.mode === "swap"
            ? `Swap Operator — ${target.operatorName}`
            : target.mode === "edit-times"
                ? `Edit Shift Times — ${target.operatorName}`
                : `Remove Operator — ${target.operatorName}`;

    const handleConfirm = async () => {
        const trimmedReason = reason.trim();
        const missingReason = trimmedReason.length === 0;
        const missingSwap = target.mode === "swap" && !replacementId;
        const missingTimes = target.mode === "edit-times" && (!startedAt || !stoppedAt);

        setReasonError(missingReason);
        setFieldError(missingSwap || missingTimes);

        if (missingSwap) {
            toast.error("Please select a replacement operator.");
            return;
        }
        if (missingTimes) {
            toast.error("Please enter both start time and stop time.");
            return;
        }

        let utcStartedAt: string | undefined;
        let utcStoppedAt: string | undefined;
        if (target.mode === "edit-times") {
            utcStartedAt = zonedDateTimeLocalToUtcSql(startedAt, timeZone);
            utcStoppedAt = zonedDateTimeLocalToUtcSql(stoppedAt, timeZone);
            if (!utcStartedAt || !utcStoppedAt) {
                setFieldError(true);
                toast.error("Unable to convert shift times using the configured system time zone. Refresh and try again.");
                return;
            }
            const startMs = parseUtc(utcStartedAt)?.getTime() ?? 0;
            const stopMs = parseUtc(utcStoppedAt)?.getTime() ?? 0;
            if (stopMs <= startMs) {
                setFieldError(true);
                toast.error("Time Out must be later than Time In.");
                return;
            }
        }

        if (missingReason) {
            toast.error("Please enter a reason for this roster update.");
            return;
        }

        const ok = await onSubmit({
            replacementUserId: replacementId ? Number(replacementId) : undefined,
            startedAt: utcStartedAt,
            stoppedAt: utcStoppedAt,
            changeReason: trimmedReason,
        });
        if (ok) onClose();
    };

    return (
        <Dialog open={Boolean(target)} onOpenChange={(next) => !next && !submitting && onClose()}>
            <DialogContent className="w-[95vw] sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="text-base font-bold">{title}</DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Step {target.step.sequence_order}: {dash(target.step.name)}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    {target.mode === "swap" ? (
                        <div className="space-y-1.5">
                            <Label className="text-sm font-semibold">
                                Replacement Operator <span className="text-destructive">*</span>
                            </Label>
                            <SearchableCombobox
                                options={replacementOptions}
                                value={replacementId}
                                onValueChange={(v) => {
                                    setReplacementId(v);
                                    setFieldError(false);
                                }}
                                placeholder="Choose replacement operator..."
                                searchPlaceholder="Search available operators..."
                                validationState={fieldError ? "error" : null}
                            />
                        </div>
                    ) : null}

                    {target.mode === "edit-times" ? (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="op-edit-start" className="text-sm font-semibold">
                                    Time In <span className="text-destructive">*</span>
                                </Label>
                                <Input
                                    id="op-edit-start"
                                    type="datetime-local"
                                    value={startedAt}
                                    onChange={(e) => {
                                        setStartedAt(e.target.value);
                                        setFieldError(false);
                                    }}
                                    className={cn(fieldError && !startedAt && "border-destructive ring-2 ring-destructive/20")}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="op-edit-stop" className="text-sm font-semibold">
                                    Time Out <span className="text-destructive">*</span>
                                </Label>
                                <Input
                                    id="op-edit-stop"
                                    type="datetime-local"
                                    value={stoppedAt}
                                    onChange={(e) => {
                                        setStoppedAt(e.target.value);
                                        setFieldError(false);
                                    }}
                                    className={cn(fieldError && !stoppedAt && "border-destructive ring-2 ring-destructive/20")}
                                />
                            </div>
                        </div>
                    ) : null}

                    <div className="space-y-1.5">
                        <Label htmlFor="op-change-reason" className="text-sm font-semibold">
                            Reason for Change <span className="text-destructive">*</span>
                        </Label>
                        <Textarea
                            id="op-change-reason"
                            rows={3}
                            value={reason}
                            onChange={(e) => {
                                setReason(e.target.value);
                                if (reasonError && e.target.value.trim()) setReasonError(false);
                            }}
                            placeholder="Explain why this operator change is being recorded..."
                            className={cn(
                                "text-sm",
                                reasonError && "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
                            )}
                        />
                    </div>
                </div>

                <DialogFooter className="gap-2">
                    <Button type="button" variant="outline" disabled={submitting} onClick={onClose} className="px-4 text-xs font-semibold">
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleConfirm()}
                        className={cn(
                            "px-5 text-xs font-semibold",
                            target.mode === "remove" && "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        )}
                    >
                        {submitting ? "Saving..." : target.mode === "remove" ? "Remove Operator" : "Save Change"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/* --- 3. Machine Breakdown Report Modal (sm:max-w-lg) --- */
export function MachineBreakdownModal({
    open,
    onOpenChange,
    jobOrderId,
    step,
    onSaved,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    jobOrderId: number;
    step: ProductionStep | null;
    onSaved: () => void;
}) {
    const [checking, setChecking] = useState(false);
    const [eligible, setEligible] = useState(true);
    const [eligibilityMessage, setEligibilityMessage] = useState<string | null>(null);
    const [reportedYield, setReportedYield] = useState("0");
    const [reason, setReason] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [reasonError, setReasonError] = useState(false);
    const [filesError, setFilesError] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!open || !step || !jobOrderId) return;
        setChecking(true);
        setEligibilityMessage(null);
        setReportedYield("0");
        setReason("");
        setFiles([]);
        setReasonError(false);
        setFilesError(false);

        fetchBreakdownEligibility(jobOrderId, step.jo_route_id || step.id)
            .then((res) => {
                setEligible(res.eligible !== false);
                setEligibilityMessage(res.eligible === false ? res.message || "Breakdown reporting is currently unavailable." : null);
            })
            .catch((err) => {
                setEligible(false);
                setEligibilityMessage(err instanceof Error ? err.message : "Unable to verify machine status.");
            })
            .finally(() => setChecking(false));
    }, [open, step, jobOrderId]);

    if (!step) return null;

    const handleSubmit = async () => {
        const trimmed = reason.trim();
        const missingReason = trimmed.length === 0;
        const missingFile = files.length === 0;
        setReasonError(missingReason);
        setFilesError(missingFile);

        if (missingReason) {
            toast.error("Please describe what happened to the machine.");
            return;
        }
        if (missingFile) {
            toast.error("Please attach at least one photo or video of the breakdown.");
            return;
        }

        setSubmitting(true);
        try {
            await reportStepBreakdown({
                jobOrderId,
                joRouteId: step.jo_route_id || step.id,
                reason: trimmed,
                reportedYieldQuantity: Number(reportedYield) || 0,
                files,
            });
            toast.success("Machine breakdown reported. Ticket synced to Machine Breakdown Tracker.");
            onSaved();
            onOpenChange(false);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Unable to submit breakdown report.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
            <DialogContent className="w-[95vw] sm:max-w-lg max-h-[90vh] flex flex-col p-0 overflow-hidden">
                <DialogHeader className="border-b border-border/70 bg-destructive/[0.04] px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base font-bold text-destructive">
                        <Wrench className="h-5 w-5" aria-hidden="true" />
                        Report Machine Breakdown
                    </DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Step {step.sequence_order}: {dash(step.name)} ·{" "}
                        {dash(step.work_center?.work_center_name || step.work_center_name)}
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    {checking ? (
                        <Skeleton className="h-24 w-full rounded-xl" />
                    ) : !eligible ? (
                        <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
                            <div className="flex items-start gap-2 font-semibold">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                <span>{eligibilityMessage}</span>
                            </div>
                            <Button asChild variant="outline" size="sm" className="min-h-10 gap-1.5 bg-background">
                                <Link href={TERMINAL_ROUTES.breakdownTracker}>
                                    Open Machine Breakdown Tracker
                                    <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                            </Button>
                        </div>
                    ) : (
                        <>
                            <div className="space-y-1.5">
                                <Label htmlFor="bd-yield" className="text-sm font-semibold">
                                    Output Produced Before Stop
                                </Label>
                                <NumericQuantityInput
                                    id="bd-yield"
                                    value={reportedYield}
                                    onChange={setReportedYield}
                                    min={0}
                                    ariaLabel="Output produced before breakdown"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="bd-reason" className="text-sm font-semibold">
                                    What Happened <span className="text-destructive">*</span>
                                </Label>
                                <Textarea
                                    id="bd-reason"
                                    rows={3}
                                    value={reason}
                                    onChange={(e) => {
                                        setReason(e.target.value);
                                        if (reasonError && e.target.value.trim()) setReasonError(false);
                                    }}
                                    placeholder="Describe the machine fault or symptoms..."
                                    className={cn(
                                        "text-sm",
                                        reasonError && "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
                                    )}
                                />
                            </div>

                            <EvidenceCaptureInput
                                files={files}
                                onChange={(next) => {
                                    setFiles(next);
                                    if (filesError && next.length > 0) setFilesError(false);
                                }}
                                required
                                hasError={filesError}
                                disabled={submitting}
                                label="Breakdown Photos or Video"
                            />

                            <p className="text-xs text-muted-foreground">
                                Repair dispatch, technician restoration, and spare parts are managed in{" "}
                                <Link href={TERMINAL_ROUTES.breakdownTracker} className="font-semibold text-primary underline underline-offset-2">
                                    Machine Breakdown Tracker
                                </Link>
                                .
                            </p>
                        </>
                    )}
                </div>

                <DialogFooter className="border-t border-border/70 bg-muted/20 px-5 py-3.5 gap-2">
                    <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)} className="px-4 text-xs font-semibold">
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={checking || !eligible || submitting}
                        onClick={() => void handleSubmit()}
                        className="bg-destructive px-5 text-xs font-semibold text-destructive-foreground hover:bg-destructive/90"
                    >
                        {submitting ? "Reporting..." : "Submit Breakdown"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/* --- 4. Complete Step Confirmation Modal (sm:max-w-md) --- */
export function CompleteStepConfirmModal({
    step,
    submitting,
    onClose,
    onConfirm,
}: {
    step: ProductionStep | null;
    submitting: boolean;
    onClose: () => void;
    onConfirm: () => Promise<void>;
}) {
    return (
        <Dialog open={Boolean(step)} onOpenChange={(next) => !next && !submitting && onClose()}>
            <DialogContent className="w-[95vw] sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base font-bold">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                        Complete Production Step?
                    </DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Confirm that this step is finished. All operator timers are stopped and no breakdowns are open.
                    </DialogDescription>
                </DialogHeader>
                {step ? (
                    <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-sm">
                        <p className="font-bold text-foreground">
                            Step {step.sequence_order}: {dash(step.name)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Workstation: {dash(step.work_center?.work_center_name || step.work_center_name)}
                        </p>
                    </div>
                ) : null}
                <DialogFooter className="gap-2">
                    <Button type="button" variant="outline" disabled={submitting} onClick={onClose} className="px-4 text-xs font-semibold">
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={submitting}
                        onClick={() => void onConfirm()}
                        className="bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                        {submitting ? "Completing..." : "Complete Step"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
