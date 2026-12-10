"use client";

import React, { useMemo, useState } from "react";
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    CheckCircle2,
    PackagePlus,
    RotateCcw,
    Save,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { MotionCollapsible, MotionTabPanel } from "../../shared/components/MotionPrimitives";
import { SearchableCombobox } from "../../shared/components/SearchableCombobox";
import { NumericQuantityInput } from "../../shared/components/NumericQuantityInput";
import { EvidenceCaptureInput } from "../../shared/components/EvidenceCaptureInput";
import { SortablePaginatedTable, type TableColumnDef } from "../../shared/components/SortablePaginatedTable";
import { buildDocumentHtml, FLUID_PRINT_CSS } from "../../shared/utils/export-utils";
import { dash, formatQty } from "../../shared/labels";
import type {
    JobOrderDetail,
    OperatorUser,
    ProductionStep,
    RejectionReasonOption,
    ShiftReservationRow,
    StatusHistoryItem,
    StepOperatorRecord,
} from "../../shared/types";
import {
    buildShiftClosureSections,
    type ShiftClosureExportInput,
} from "../utils/shift-export";

const SHIFT_OPTIONS = [
    { value: "Shift 1 - Day", label: "Shift 1 - Day (06:00–14:00)" },
    { value: "Shift 2 - Mid", label: "Shift 2 - Mid (14:00–22:00)" },
    { value: "Shift 3 - Night", label: "Shift 3 - Night (22:00–06:00)" },
];

export function ShiftRecordSteps({
    detail,
    steps,
    operators,
    users,
    statusHistory,
    timeZone,
    sessionKey,
    shiftName,
    setShiftName,
    productionDay,
    productionDate,
    setProductionDate,
    goodQty,
    setGoodQty,
    rejectedQty,
    setRejectedQty,
    rejectionReasons,
    selectedReasonId,
    setSelectedReasonId,
    rejectionRemarks,
    setRejectionRemarks,
    sessionRemarks,
    setSessionRemarks,
    varianceReason,
    setVarianceReason,
    approveVariance,
    setApproveVariance,
    evidenceFiles,
    setEvidenceFiles,
    reservationRows,
    expectedByKey,
    actualQtyMap,
    materialDiagnostics,
    setMaterialActualQty,
    resetMaterialToExpected,
    savingDraft,
    submittingShift,
    submittedSuccess,
    onSaveDraft,
    onSubmitShift,
    onStartNewShift,
    onOpenTopUp,
}: {
    detail: JobOrderDetail;
    steps: ProductionStep[];
    operators: StepOperatorRecord[];
    users: OperatorUser[];
    statusHistory: StatusHistoryItem[];
    timeZone: string | null;
    sessionKey: string;
    shiftName: string;
    setShiftName: (v: string) => void;
    productionDay: string;
    productionDate: string;
    setProductionDate: (v: string) => void;
    goodQty: string;
    setGoodQty: (v: string) => void;
    rejectedQty: string;
    setRejectedQty: (v: string) => void;
    rejectionReasons: RejectionReasonOption[];
    selectedReasonId: string;
    setSelectedReasonId: (v: string) => void;
    rejectionRemarks: string;
    setRejectionRemarks: (v: string) => void;
    sessionRemarks: string;
    setSessionRemarks: (v: string) => void;
    varianceReason: string;
    setVarianceReason: (v: string) => void;
    approveVariance: boolean;
    setApproveVariance: (v: boolean) => void;
    evidenceFiles: File[];
    setEvidenceFiles: (v: File[]) => void;
    reservationRows: ShiftReservationRow[];
    expectedByKey: Record<string, number>;
    actualQtyMap: Record<string, string>;
    materialDiagnostics: {
        overStockKeys: Set<string>;
        varianceExceededKeys: Set<string>;
        hasOverStock: boolean;
        hasVarianceBreach: boolean;
    };
    setMaterialActualQty: (key: string, val: string) => void;
    resetMaterialToExpected: (key: string) => void;
    savingDraft: boolean;
    submittingShift: boolean;
    submittedSuccess: boolean;
    onSaveDraft: () => void;
    onSubmitShift: () => Promise<boolean>;
    onStartNewShift: () => void;
    onOpenTopUp: (row: ShiftReservationRow) => void;
}) {
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [step1Errors, setStep1Errors] = useState<{
        good?: boolean;
        reason?: boolean;
        evidence?: boolean;
    }>({});
    const [varianceError, setVarianceError] = useState(false);
    const [showReportPreview, setShowReportPreview] = useState(false);

    const unit = detail.uom_shortcut || "";
    const goodNum = Number(goodQty || 0);
    const rejNum = Number(rejectedQty || 0);
    const hasRejected = rejNum > 0;

    const reasonOptions = useMemo(
        () =>
            rejectionReasons.map((r) => ({
                value: String(r.id ?? r.reason_id),
                label: r.reason_name,
                sublabel: r.category || r.code,
            })),
        [rejectionReasons]
    );

    const selectedReasonLabel = useMemo(() => {
        if (!hasRejected || !selectedReasonId) return "";
        return reasonOptions.find((o) => o.value === selectedReasonId)?.label || "";
    }, [hasRejected, selectedReasonId, reasonOptions]);

    const validateStep1 = (): boolean => {
        const errs: { good?: boolean; reason?: boolean; evidence?: boolean } = {};
        if (goodQty.trim() === "" || !Number.isFinite(goodNum) || goodNum < 0 || goodNum + rejNum <= 0) {
            errs.good = true;
        }
        if (hasRejected && !selectedReasonId) {
            errs.reason = true;
        }
        if (evidenceFiles.length === 0) {
            errs.evidence = true;
        }
        setStep1Errors(errs);

        if (errs.good) {
            toast.error("Enter Good Output (or Rejected Output) greater than zero before continuing.");
            return false;
        }
        if (errs.reason) {
            toast.error("Select a Rejection Reason when rejected units are greater than zero.");
            return false;
        }
        if (errs.evidence) {
            toast.error("Attach at least one shift photo or video before continuing.");
            return false;
        }
        return true;
    };

    const validateStep2 = (): boolean => {
        if (materialDiagnostics.hasOverStock) {
            toast.error("One or more materials exceed Remaining Floor Stock. Reduce the quantity or issue additional stock.");
            return false;
        }
        if (materialDiagnostics.hasVarianceBreach && (!varianceReason.trim() || !approveVariance)) {
            setVarianceError(true);
            toast.error("Material usage exceeds standard tolerance. Provide a reason and confirm supervisor approval.");
            return false;
        }
        setVarianceError(false);
        return true;
    };

    const goToStep = (target: 1 | 2 | 3) => {
        if (target > 1 && !validateStep1()) return;
        if (target === 3 && !validateStep2()) return;
        setStep(target);
    };

    const closureInput = useMemo<ShiftClosureExportInput>(
        () => ({
            detail,
            sessionKey,
            productionDay,
            shiftName,
            productionDate,
            goodQty: goodNum,
            rejectedQty: rejNum,
            rejectionReasonLabel: selectedReasonLabel,
            rejectionRemarks,
            sessionRemarks,
            varianceReason,
            evidenceFileNames: evidenceFiles.map((f) => f.name),
            steps,
            operators,
            users,
            reservations: reservationRows,
            expectedByKey,
            actualQtyMap,
            statusHistory,
            timeZone,
        }),
        [
            detail,
            sessionKey,
            productionDay,
            shiftName,
            productionDate,
            goodNum,
            rejNum,
            selectedReasonLabel,
            rejectionRemarks,
            sessionRemarks,
            varianceReason,
            evidenceFiles,
            steps,
            operators,
            users,
            reservationRows,
            expectedByKey,
            actualQtyMap,
            statusHistory,
            timeZone,
        ]
    );

    const previewHtml = useMemo(() => {
        if (!showReportPreview) return "";
        const built = buildShiftClosureSections(closureInput);
        return buildDocumentHtml({
            title: `Shift Closure Report — ${dash(detail.job_order_no || detail.jo_id)}`,
            subtitle: dash(detail.product_description),
            meta: built.meta,
            sectionsHtml: built.sectionsHtml,
            timeZone,
            showSignatures: true,
        });
    }, [showReportPreview, closureInput, detail, timeZone]);

    const materialColumns = useMemo<TableColumnDef<ShiftReservationRow>[]>(
        () => [
            {
                id: "material",
                header: "Material",
                width: "28%",
                sortable: true,
                sortValue: (r) => r.product_description || "",
                searchValue: (r) => `${r.product_description || ""} ${r.batch_no || ""} ${r.mm_lot_name || ""}`,
                render: (r) => (
                    <div>
                        <p className="font-semibold text-foreground">{dash(r.product_description)}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span>Lot: {dash(r.mm_lot_name)}</span>
                            <span>·</span>
                            <span className="font-mono">Batch: {dash(r.batch_no)}</span>
                            <Badge variant="outline" className="text-[10px]">
                                {r.inventory_policy}
                            </Badge>
                        </div>
                    </div>
                ),
            },
            {
                id: "remaining",
                header: "Remaining Floor Stock",
                width: "15%",
                sortable: true,
                align: "right",
                sortValue: (r) => r.remaining_wip_quantity,
                render: (r) => (
                    <span className="whitespace-nowrap font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatQty(r.remaining_wip_quantity)} {r.unit_shortcut}
                    </span>
                ),
            },
            {
                id: "expected",
                header: "Expected Usage",
                width: "13%",
                sortable: true,
                align: "right",
                sortValue: (r) => expectedByKey[r.key] ?? 0,
                render: (r) => (
                    <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                        {formatQty(expectedByKey[r.key] ?? 0)} {r.unit_shortcut}
                    </span>
                ),
            },
            {
                id: "actual",
                header: "Actual Used",
                width: "19%",
                align: "right",
                render: (r) => {
                    const val = actualQtyMap[r.key] ?? String(expectedByKey[r.key] ?? 0);
                    const isOver = materialDiagnostics.overStockKeys.has(r.key);
                    const isVar = materialDiagnostics.varianceExceededKeys.has(r.key);
                    return (
                        <div className="ml-auto flex items-center justify-end gap-1.5">
                            <div className="w-28">
                                <NumericQuantityInput
                                    value={val}
                                    disabled={submittedSuccess}
                                    onChange={(next) => {
                                        setMaterialActualQty(r.key, next);
                                        const parsed = Number(next || 0);
                                        if (parsed > r.remaining_wip_quantity + 0.000001) {
                                            toast.error(
                                                `${dash(r.product_description)} exceeds Remaining Floor Stock (${formatQty(r.remaining_wip_quantity)} ${r.unit_shortcut}). Issue additional stock or adjust the quantity.`
                                            );
                                        }
                                    }}
                                    min={0}
                                    max={r.remaining_wip_quantity}
                                    validationState={isOver ? "error" : isVar ? "warning" : null}
                                    ariaLabel={`Actual used for ${dash(r.product_description)}`}
                                />
                            </div>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={submittedSuccess}
                                title="Reset to expected recipe amount"
                                onClick={() => resetMaterialToExpected(r.key)}
                                className="min-h-10 min-w-10 text-muted-foreground"
                            >
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    );
                },
            },
            {
                id: "variance",
                header: "Difference",
                width: "13%",
                sortable: true,
                align: "right",
                sortValue: (r) => Number(actualQtyMap[r.key] ?? expectedByKey[r.key] ?? 0) - (expectedByKey[r.key] ?? 0),
                render: (r) => {
                    const expected = expectedByKey[r.key] ?? 0;
                    const actual = Number(actualQtyMap[r.key] ?? expected);
                    const diff = Math.round((actual - expected) * 1_000_000) / 1_000_000;
                    const isOver = materialDiagnostics.overStockKeys.has(r.key);
                    const isVar = materialDiagnostics.varianceExceededKeys.has(r.key);
                    return (
                        <div className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                            <span
                                className={cn(
                                    "font-semibold",
                                    isOver
                                        ? "text-destructive"
                                        : isVar
                                            ? "text-amber-700 dark:text-amber-400"
                                            : "text-muted-foreground"
                                )}
                            >
                                {diff > 0 ? `+${formatQty(diff)}` : formatQty(diff)} {r.unit_shortcut}
                            </span>
                            {isOver ? <p className="font-sans text-[10px] font-bold text-destructive">Exceeds floor stock</p> : null}
                        </div>
                    );
                },
            },
            {
                id: "topUp",
                header: "Stock",
                width: "12%",
                align: "right",
                render: (r) => (
                    <Button
                        type="button"
                        variant={materialDiagnostics.overStockKeys.has(r.key) ? "destructive" : "outline"}
                        size="sm"
                        disabled={submittedSuccess}
                        onClick={() => onOpenTopUp(r)}
                        className="min-h-10 gap-1 px-2.5 text-xs font-semibold"
                    >
                        <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                        Add Stock
                    </Button>
                ),
            },
        ],
        [
            expectedByKey,
            actualQtyMap,
            materialDiagnostics,
            submittedSuccess,
            setMaterialActualQty,
            resetMaterialToExpected,
            onOpenTopUp,
        ]
    );

    return (
        <div className="space-y-4">
            {/* Calm 3-Step Indicator */}
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-border/80 bg-card p-3 sm:grid-cols-3">
                {[
                    { num: 1 as const, label: "Step 1 · Output & Photos", sub: "Shift details, counts & evidence" },
                    { num: 2 as const, label: "Step 2 · Floor Material Usage", sub: "Confirm actual batch usage" },
                    { num: 3 as const, label: "Step 3 · Review & Submit", sub: "Verify summary & submit shift" },
                ].map((s) => {
                    const active = step === s.num;
                    const done = step > s.num || submittedSuccess;
                    return (
                        <button
                            key={s.num}
                            type="button"
                            onClick={() => goToStep(s.num)}
                            className={cn(
                                "flex min-h-12 flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                active
                                    ? "border-primary bg-primary/[0.08]"
                                    : done
                                        ? "border-emerald-500/40 bg-emerald-500/[0.04]"
                                        : "border-border/70 bg-background hover:bg-muted/40"
                            )}
                        >
                            <span
                                className={cn(
                                    "text-xs font-bold",
                                    active ? "text-primary" : done ? "text-emerald-700 dark:text-emerald-400" : "text-foreground"
                                )}
                            >
                                {s.label}
                            </span>
                            <span className="text-[11px] text-muted-foreground">{s.sub}</span>
                        </button>
                    );
                })}
            </div>

            {submittedSuccess ? (
                <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 sm:flex-row sm:items-center">
                    <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <div>
                            <p className="text-sm font-bold text-foreground">Shift Submitted &amp; Locked</p>
                            <p className="text-xs text-muted-foreground">
                                Output and material usage have been saved. You can print or export the Shift Closure Report below, or start a new shift entry.
                            </p>
                        </div>
                    </div>
                    <Button type="button" onClick={onStartNewShift} className="shrink-0 px-4 text-xs font-semibold">
                        Start New Shift Entry
                    </Button>
                </div>
            ) : null}

            <MotionTabPanel tabKey={`shift-step-${step}`}>
                {step === 1 ? (
                    <div className="space-y-5 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-6">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div className="space-y-1.5">
                                <Label className="text-sm font-semibold">Shift</Label>
                                <SearchableCombobox
                                    options={SHIFT_OPTIONS}
                                    value={shiftName}
                                    onValueChange={setShiftName}
                                    disabled={submittedSuccess}
                                    placeholder="Select shift..."
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="shift-date" className="text-sm font-semibold">Production Date</Label>
                                <Input
                                    id="shift-date"
                                    type="date"
                                    value={productionDate}
                                    disabled={submittedSuccess}
                                    onChange={(e) => setProductionDate(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="shift-day" className="text-sm font-semibold">Production Day</Label>
                                <Input id="shift-day" value={`Day ${productionDay}`} disabled className="bg-muted/40" />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="shift-good-qty" className="text-sm font-semibold">
                                    Good Output ({unit || "units"}) <span className="text-destructive">*</span>
                                </Label>
                                <NumericQuantityInput
                                    id="shift-good-qty"
                                    value={goodQty}
                                    disabled={submittedSuccess}
                                    onChange={(v) => {
                                        setGoodQty(v);
                                        if (step1Errors.good) setStep1Errors((prev) => ({ ...prev, good: false }));
                                    }}
                                    min={0}
                                    allowEmptyOnBlur
                                    placeholder="Enter good units made"
                                    validationState={step1Errors.good ? "error" : null}
                                    ariaLabel="Good output quantity"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="shift-rej-qty" className="text-sm font-semibold">
                                    Rejected / Defective ({unit || "units"})
                                </Label>
                                <NumericQuantityInput
                                    id="shift-rej-qty"
                                    value={rejectedQty}
                                    disabled={submittedSuccess}
                                    onChange={(v) => {
                                        setRejectedQty(v);
                                        if (step1Errors.good) setStep1Errors((prev) => ({ ...prev, good: false }));
                                    }}
                                    min={0}
                                    placeholder="0"
                                    ariaLabel="Rejected output quantity"
                                />
                            </div>
                        </div>

                        {/* Smoothly revealed Rejection Reason only when rejected > 0 */}
                        <MotionCollapsible open={hasRejected}>
                            <div className="grid grid-cols-1 gap-4 rounded-xl border border-destructive/30 bg-destructive/[0.03] p-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <Label className="text-sm font-semibold">
                                        Rejection Reason <span className="text-destructive">*</span>
                                    </Label>
                                    <SearchableCombobox
                                        options={reasonOptions}
                                        value={selectedReasonId}
                                        disabled={submittedSuccess}
                                        onValueChange={(v) => {
                                            setSelectedReasonId(v);
                                            setStep1Errors((prev) => ({ ...prev, reason: false }));
                                        }}
                                        placeholder="Select defect reason..."
                                        searchPlaceholder="Search rejection reasons..."
                                        validationState={step1Errors.reason ? "error" : null}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="shift-rej-notes" className="text-sm font-semibold">
                                        Defect Notes (Optional)
                                    </Label>
                                    <Input
                                        id="shift-rej-notes"
                                        value={rejectionRemarks}
                                        disabled={submittedSuccess}
                                        onChange={(e) => setRejectionRemarks(e.target.value)}
                                        placeholder="Additional defect details..."
                                    />
                                </div>
                            </div>
                        </MotionCollapsible>

                        <div className="space-y-1.5">
                            <Label htmlFor="shift-remarks" className="text-sm font-semibold">
                                Shift Notes (Optional)
                            </Label>
                            <Textarea
                                id="shift-remarks"
                                rows={3}
                                value={sessionRemarks}
                                disabled={submittedSuccess}
                                onChange={(e) => setSessionRemarks(e.target.value)}
                                placeholder="Add production notes, handover context, or observations..."
                            />
                        </div>

                        <EvidenceCaptureInput
                            files={evidenceFiles}
                            onChange={(next) => {
                                setEvidenceFiles(next);
                                if (next.length > 0) setStep1Errors((prev) => ({ ...prev, evidence: false }));
                            }}
                            required
                            hasError={Boolean(step1Errors.evidence)}
                            disabled={submittedSuccess}
                            label="Shift Evidence Photos or Video"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={savingDraft || submittedSuccess}
                                    onClick={onSaveDraft}
                                    className="gap-2 px-4 text-xs font-semibold"
                                >
                                    <Save className="h-4 w-4" aria-hidden="true" />
                                    {savingDraft ? "Saving Draft..." : "Save Draft"}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    disabled={savingDraft || submittedSuccess}
                                    onClick={() => {
                                        onStartNewShift();
                                        setStep1Errors({});
                                    }}
                                    className="gap-1.5 px-3 text-xs font-semibold text-muted-foreground hover:text-foreground"
                                >
                                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                    Clear Form
                                </Button>
                            </div>
                            <Button
                                type="button"
                                onClick={() => goToStep(2)}
                                className="gap-2 px-5 text-xs font-semibold"
                            >
                                Next: Floor Material Usage
                                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </Button>
                        </div>
                    </div>
                ) : step === 2 ? (
                    <div className="space-y-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-6">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <h3 className="text-base font-bold text-foreground">Confirm Floor Material Usage</h3>
                                <p className="text-xs text-muted-foreground">
                                    Expected quantities are auto-filled from the recipe for{" "}
                                    <strong className="text-foreground">
                                        {formatQty(goodNum + rejNum)} {unit}
                                    </strong>
                                    . Edit only where actual usage differed.
                                </p>
                            </div>
                        </div>

                        {materialDiagnostics.hasOverStock ? (
                            <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs font-semibold text-destructive">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                <span>
                                    Some entered quantities exceed Remaining Floor Stock. Click <strong>Add Stock</strong> on those rows to issue more from the warehouse (FEFO/FIFO), or reduce the quantity.
                                </span>
                            </div>
                        ) : null}

                        <SortablePaginatedTable
                            data={reservationRows}
                            columns={materialColumns}
                            getRowKey={(r) => r.key}
                            searchPlaceholder="Search material description, batch, or storage location..."
                            defaultPageSize={10}
                            minHeightClass="min-h-[320px]"
                            tableMinWidthClass="min-w-[900px]"
                            emptyTitle="No floor material lots found"
                            emptyDescription="Ensure materials are staged on the floor for this production order."
                        />

                        {/* Smoothly revealed Variance Reason & Approval when usage exceeds tolerance */}
                        <MotionCollapsible open={materialDiagnostics.hasVarianceBreach}>
                            <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/[0.06] p-4">
                                <div className="flex items-start gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>
                                        Material usage exceeds standard tolerance on {materialDiagnostics.varianceExceededKeys.size} line(s). Provide a reason and confirm supervisor approval before submitting.
                                    </span>
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="shift-var-reason" className="text-sm font-semibold">
                                        Material Variance Reason <span className="text-destructive">*</span>
                                    </Label>
                                    <Textarea
                                        id="shift-var-reason"
                                        rows={2}
                                        disabled={submittedSuccess}
                                        value={varianceReason}
                                        onChange={(e) => {
                                            setVarianceReason(e.target.value);
                                            if (varianceError && e.target.value.trim()) setVarianceError(false);
                                        }}
                                        placeholder="Explain why actual material usage differed from the recipe..."
                                        className={cn(
                                            "bg-background text-sm",
                                            varianceError && !varianceReason.trim() && "border-destructive ring-2 ring-destructive/20"
                                        )}
                                    />
                                </div>
                                <label className="flex cursor-pointer items-center gap-2.5 py-1 text-xs font-semibold text-foreground">
                                    <Checkbox
                                        checked={approveVariance}
                                        disabled={submittedSuccess}
                                        onCheckedChange={(checked) => {
                                            setApproveVariance(checked === true);
                                            setVarianceError(false);
                                        }}
                                    />
                                    <span>I confirm this material usage variance has been reviewed and approved.</span>
                                </label>
                            </div>
                        </MotionCollapsible>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setStep(1)}
                                className="gap-2 px-4 text-xs font-semibold"
                            >
                                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                Back to Output
                            </Button>
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={savingDraft || submittedSuccess}
                                    onClick={onSaveDraft}
                                    className="gap-2 px-4 text-xs font-semibold"
                                >
                                    <Save className="h-4 w-4" aria-hidden="true" />
                                    Save Draft
                                </Button>
                                <Button
                                    type="button"
                                    onClick={() => goToStep(3)}
                                    className="gap-2 px-5 text-xs font-semibold"
                                >
                                    Next: Review &amp; Submit
                                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                </Button>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-5 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-6">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <h3 className="text-base font-bold text-foreground">Review &amp; Submit Shift</h3>
                                <p className="text-xs text-muted-foreground">
                                    Verify the summary below before submitting this shift run.
                                </p>
                            </div>
                        </div>

                        {/* Review Summary Cards */}
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            <div className="rounded-xl border border-border bg-muted/20 p-3.5">
                                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Shift &amp; Date</p>
                                <p className="mt-1 text-sm font-bold text-foreground">{dash(shiftName)}</p>
                                <p className="text-xs text-muted-foreground">Day {productionDay} · {dash(productionDate)}</p>
                            </div>
                            <div className="rounded-xl border border-border bg-muted/20 p-3.5">
                                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Good Output</p>
                                <p className="mt-1 font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400">
                                    {formatQty(goodNum)} <span className="text-xs font-normal">{unit}</span>
                                </p>
                            </div>
                            <div className="rounded-xl border border-border bg-muted/20 p-3.5">
                                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Rejected Output</p>
                                <p className="mt-1 font-mono text-xl font-bold text-destructive">
                                    {formatQty(rejNum)} <span className="text-xs font-normal">{unit}</span>
                                </p>
                                {selectedReasonLabel ? (
                                    <p className="truncate text-xs text-muted-foreground">{selectedReasonLabel}</p>
                                ) : null}
                            </div>
                            <div className="rounded-xl border border-border bg-muted/20 p-3.5">
                                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Evidence Files</p>
                                <p className="mt-1 font-mono text-xl font-bold text-foreground">{evidenceFiles.length}</p>
                                <p className="text-xs text-muted-foreground">{reservationRows.length} material lot(s)</p>
                            </div>
                        </div>

                        {/* Toggle Live Printable Preview */}
                        <div className="space-y-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setShowReportPreview((p) => !p)}
                                className="px-4 text-xs font-semibold"
                            >
                                {showReportPreview ? "Hide Shift Closure Report Preview" : "Preview Printable Shift Closure Report"}
                            </Button>
                            <MotionCollapsible open={showReportPreview}>
                                <div className="overflow-x-auto rounded-xl border border-border bg-white p-5 text-neutral-900 shadow-xs">
                                    <style>{FLUID_PRINT_CSS}</style>
                                    <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
                                </div>
                            </MotionCollapsible>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
                            <Button
                                type="button"
                                variant="outline"
                                disabled={submittingShift}
                                onClick={() => setStep(2)}
                                className="gap-2 px-4 text-xs font-semibold"
                            >
                                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                Back to Material Usage
                            </Button>
                            {!submittedSuccess ? (
                                <Button
                                    type="button"
                                    disabled={submittingShift}
                                    onClick={() => void onSubmitShift()}
                                    className="gap-2 bg-emerald-600 px-6 text-xs font-semibold text-white hover:bg-emerald-500"
                                >
                                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                    {submittingShift ? "Submitting Shift..." : "Confirm & Submit Shift"}
                                </Button>
                            ) : (
                                <Button type="button" onClick={onStartNewShift} className="px-5 text-xs font-semibold">
                                    Start New Shift Entry
                                </Button>
                            )}
                        </div>
                    </div>
                )}
            </MotionTabPanel>
        </div>
    );
}
