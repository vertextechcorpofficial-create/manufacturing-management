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

/* --- 1. Assign Workstations per Step Modal (sm:max-w-4xl) --- */
export function AssignWorkstationsModal({
    open,
    onOpenChange,
    jobOrder,
    steps,
    onSaved,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    jobOrder: JobOrderDetail;
    steps: ProductionStep[];
    onSaved: () => void;
}) {
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [workCenters, setWorkCenters] = useState<WorkCenterInfo[]>([]);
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
                if (!controller.signal.aborted) setWorkCenters(res.data || []);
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
    }, [open, jobOrderId, steps]);

    const wcOptions = useMemo(
        () =>
            workCenters.map((wc) => ({
                value: String(wc.work_center_id),
                label: wc.work_center_name,
                sublabel: [
                    wc.asset?.item_name || wc.asset?.item_id?.item_name,
                    wc.asset?.condition ? `Condition: ${wc.asset.condition}` : null,
                ]
                    .filter(Boolean)
                    .join(" · "),
                disabled: wc.is_active === false,
            })),
        [workCenters]
    );

    const handleSave = async () => {
        const editableSteps = steps.filter(
            (s) => !["completed", "done", "closed", "ongoing", "in progress"].includes(String(s.status || "").trim().toLowerCase())
        );
        const assignments = editableSteps
            .map((s) => ({
                joRouteId: s.jo_route_id || s.id,
                workCenterId: Number(selections[s.id] || 0),
            }))
            .filter((a) => a.workCenterId > 0);

        if (assignments.length === 0) {
            toast.warning("Select at least one workstation to save.");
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
                    <DialogTitle className="text-base font-bold sm:text-lg">Assign Workstations per Step</DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Choose which workstation runs each pending step for Order{" "}
                        <strong className="text-foreground">{dash(jobOrder.job_order_no || jobOrder.jo_id)}</strong>. Completed or active steps stay locked.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
                    {loading ? (
                        <div className="space-y-3">
                            {Array.from({ length: 4 }).map((_, i) => (
                                <Skeleton key={i} className="h-16 w-full rounded-xl" />
                            ))}
                        </div>
                    ) : (
                        steps.map((step) => {
                            const locked = ["completed", "done", "closed", "ongoing", "in progress"].includes(
                                String(step.status || "").trim().toLowerCase()
                            );
                            return (
                                <div
                                    key={step.id}
                                    className="grid grid-cols-1 items-center gap-3 rounded-xl border border-border/80 bg-card p-3.5 sm:grid-cols-[220px_minmax(0,1fr)]"
                                >
                                    <div>
                                        <p className="text-sm font-bold text-foreground">
                                            Step {step.sequence_order}: {dash(step.name)}
                                        </p>
                                        <p className="text-xs text-muted-foreground">Status: {dash(step.status)}</p>
                                    </div>
                                    <SearchableCombobox
                                        options={wcOptions}
                                        value={selections[step.id] || ""}
                                        onValueChange={(val) => setSelections((prev) => ({ ...prev, [step.id]: val }))}
                                        placeholder="Select workstation..."
                                        searchPlaceholder="Search workstation or machine..."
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
                        className="min-h-11 px-4 text-xs font-semibold"
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={loading || saving}
                        onClick={() => void handleSave()}
                        className="min-h-11 px-5 text-xs font-semibold"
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
                                    className={cn("min-h-11", fieldError && !startedAt && "border-destructive ring-2 ring-destructive/20")}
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
                                    className={cn("min-h-11", fieldError && !stoppedAt && "border-destructive ring-2 ring-destructive/20")}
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
                    <Button type="button" variant="outline" disabled={submitting} onClick={onClose} className="min-h-11 px-4 text-xs font-semibold">
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleConfirm()}
                        className={cn(
                            "min-h-11 px-5 text-xs font-semibold",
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
                    <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)} className="min-h-11 px-4 text-xs font-semibold">
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={checking || !eligible || submitting}
                        onClick={() => void handleSubmit()}
                        className="min-h-11 bg-destructive px-5 text-xs font-semibold text-destructive-foreground hover:bg-destructive/90"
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
                    <Button type="button" variant="outline" disabled={submitting} onClick={onClose} className="min-h-11 px-4 text-xs font-semibold">
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        disabled={submitting}
                        onClick={() => void onConfirm()}
                        className="min-h-11 bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                        {submitting ? "Completing..." : "Complete Step"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
