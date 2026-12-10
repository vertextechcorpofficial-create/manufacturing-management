"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertTriangle,
    ArrowLeft,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    FileSpreadsheet,
    FileText,
    Info,
    Loader2,
    Lock,
    Printer,
    ShieldAlert,
    XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { formatInZone } from "@/lib/datetime";
import {
    CLOSED_JOB_ORDER_STATUS,
    DEVIATION_REASON_OPTIONS,
    DISPOSITION_OPTIONS,
    STAGE_LABEL_MAP,
    type InspectionDisposition,
} from "../constants";
import type {
    ApproverOption,
    InspectionRunRecord,
    JobOrderQueueRow,
    LiveRunDraft,
    LiveRunLineDraft,
    SubmitInspectionRunPayload,
} from "../types";
import { ComboboxOption, SearchableCombobox } from "../ui/searchable-combobox";
import {
    buildInspectionReportHtml,
    exportInspectionRecordExcel,
    exportInspectionRecordWord,
    openConfigurablePrintWindow,
    PRINT_REPORT_CSS,
} from "../utils/export-builders";
import {
    calculateSamplingPlan,
    computeRunVerdict,
    DEFECT_CLASSES,
    evaluateLineVerdict,
    formatCount,
    formatQuantity,
    getSampleLockReason,
    isFixedSamplingMode,
    quantitiesMatchTotal,
} from "../utils/iso2859";

interface InspectionRunViewProps {
    jobOrder: JobOrderQueueRow;
    approvers: ApproverOption[];
    currentUser: {
        user_id: number;
        full_name: string;
        can_void: boolean;
    };
    timeZone: string | null;
    todayInZone: string | null;
    draft: LiveRunDraft | null;
    persistedRun: InspectionRunRecord | null;
    submitting: boolean;
    onDraftChange: (updater: (prev: LiveRunDraft) => LiveRunDraft) => void;
    onSubmit: (payload: SubmitInspectionRunPayload) => Promise<void>;
    onRequestLeave: () => void;
    onOpenVoidModal: (run: InspectionRunRecord) => void;
}

function parseOptionalNumber(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
}

function parseOptionalNonNegInt(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0) return null;
    return n;
}

function defectClassPillClass(cls: "Critical" | "Major" | "Minor"): string {
    if (cls === "Critical") return "border-destructive/40 bg-destructive/10 text-destructive";
    if (cls === "Major") return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
    return "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300";
}

export const InspectionRunView: React.FC<InspectionRunViewProps> = ({
    jobOrder,
    approvers,
    currentUser,
    timeZone,
    todayInZone,
    draft,
    persistedRun,
    submitting,
    onDraftChange,
    onSubmit,
    onRequestLeave,
    onOpenVoidModal,
}) => {
    const isLive = Boolean(draft && !persistedRun);
    const [activeTab, setActiveTab] = useState<"details" | "printable">("details");
    const [summaryExpanded, setSummaryExpanded] = useState(true);
    const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
    const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());
    const [exportingExcel, setExportingExcel] = useState(false);

    const clearInvalid = (key: string) => {
        setInvalidFields((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
        });
    };

    const toggleSection = (title: string) => {
        setCollapsedSections((prev) => ({ ...prev, [title]: !prev[title] }));
    };

    // Active stage & sampling config
    const stageCode = isLive ? draft!.stage : persistedRun!.inspection_type;
    const stageLabel = STAGE_LABEL_MAP[stageCode] || stageCode.toUpperCase();
    const inspectedQty = isLive ? draft!.inspected_lot_qty : persistedRun!.inspected_lot_qty;
    const uomLabel = jobOrder.uom_shortcut !== "-" ? jobOrder.uom_shortcut : "";

    const samplingConfig = useMemo(() => {
        if (draft && !persistedRun) {
            return draft.template.sampling;
        }
        const r = persistedRun!;
        return {
            sampling_mode: r.sampling_mode,
            sampling_level: r.sampling_level || "II",
            fixed_sample_size: r.fixed_sample_size || 5,
            aql_critical: r.aql_critical || "100",
            aql_major: r.aql_major || "1.0",
            aql_minor: r.aql_minor || "2.5",
        };
    }, [draft, persistedRun]);

    const isFixed = isFixedSamplingMode(samplingConfig.sampling_mode, stageCode);

    // Live verdict & section grouping
    const liveEvaluation = useMemo(() => {
        if (!draft || persistedRun) return null;
        return computeRunVerdict(
            draft.template.sampling,
            draft.stage,
            draft.inspected_lot_qty,
            draft.lines.map((l) => ({
                defectClass: l.defect_class,
                checkKind: l.check_kind,
                defectiveQty: parseOptionalNonNegInt(l.defective_input),
                readingMin: parseOptionalNumber(l.reading_min_input),
                readingMax: parseOptionalNumber(l.reading_max_input),
                minLimit: l.min_limit,
                maxLimit: l.max_limit,
            }))
        );
    }, [draft, persistedRun]);

    const liveLineMeta = useMemo(() => {
        if (!draft || persistedRun) return new Map<string, { plannedN: number; lockReason: string }>();
        const map = new Map<string, { plannedN: number; lockReason: string }>();
        for (const l of draft.lines) {
            const plan = calculateSamplingPlan(
                draft.template.sampling,
                l.defect_class,
                draft.inspected_lot_qty,
                draft.stage
            );
            const lockReason = getSampleLockReason(
                draft.template.sampling,
                draft.stage,
                l.defect_class,
                l.control_tag,
                draft.inspected_lot_qty
            );
            map.set(l.key, { plannedN: plan.sampleSize, lockReason });
        }
        return map;
    }, [draft, persistedRun]);

    const hasSampleDeviation = useMemo(() => {
        if (!draft || persistedRun) return Boolean(persistedRun?.has_sample_deviation);
        return draft.lines.some((l) => {
            const meta = liveLineMeta.get(l.key);
            if (!meta || meta.lockReason) return false;
            const actual = parseOptionalNonNegInt(l.actual_sample_input);
            return actual !== null && actual > 0 && actual < meta.plannedN;
        });
    }, [draft, persistedRun, liveLineMeta]);

    const liveSections = useMemo(() => {
        if (!draft || persistedRun) return [];
        const groups: Array<{ title: string; lines: LiveRunLineDraft[] }> = [];
        for (const l of draft.lines) {
            const last = groups[groups.length - 1];
            if (!last || last.title !== l.section_title) {
                groups.push({ title: l.section_title, lines: [l] });
            } else {
                last.lines.push(l);
            }
        }
        return groups;
    }, [draft, persistedRun]);

    const persistedSections = useMemo(() => {
        if (!persistedRun) return [];
        const groups: Array<{ title: string; lines: typeof persistedRun.lines }> = [];
        for (const l of persistedRun.lines) {
            const last = groups[groups.length - 1];
            if (!last || last.title !== l.section_title) {
                groups.push({ title: l.section_title, lines: [l] });
            } else {
                last.lines.push(l);
            }
        }
        return groups;
    }, [persistedRun]);

    const persistedEvaluation = useMemo(() => {
        if (!persistedRun) return null;
        return computeRunVerdict(
            samplingConfig,
            persistedRun.inspection_type,
            persistedRun.inspected_lot_qty,
            persistedRun.lines.map((l) => ({
                defectClass: l.defect_class,
                checkKind: l.check_kind,
                defectiveQty: l.defective_qty,
                readingMin: l.reading_min,
                readingMax: l.reading_max,
                minLimit: l.min_limit,
                maxLimit: l.max_limit,
            }))
        );
    }, [persistedRun, samplingConfig]);

    const evaluation = isLive ? liveEvaluation! : persistedEvaluation!;

    // Derived live warnings & requirements
    const isConcession =
        isLive && evaluation.verdict === "Reject" && draft!.disposition === "Accept";
    const needsNcr =
        isLive && (draft!.disposition === "Hold" || draft!.disposition === "Rework and re-inspect");
    const needsApprover = isLive && (hasSampleDeviation || isConcession);
    const needsNotes =
        isLive &&
        (isConcession ||
            (hasSampleDeviation && draft!.deviation_reason.trim().toLowerCase().startsWith("other")));
    const approverMatchesInspector =
        isLive && draft!.approver_id !== null && draft!.approver_id === currentUser.user_id;
    const rejectMissingNcrWarning =
        isLive && draft!.disposition === "Reject" && !draft!.ncr_no.trim();

    const overdueGaugeCount = useMemo(() => {
        if (!draft || persistedRun || !todayInZone) return 0;
        return draft.lines.filter((l) => l.gauge_cal_due.trim() && l.gauge_cal_due.trim() < todayInZone).length;
    }, [draft, persistedRun, todayInZone]);

    // Quantity verification state for Final Check
    const fqcQtyStatus = useMemo(() => {
        if (!draft || persistedRun || draft.stage !== "fqc") return null;
        const good = parseOptionalNumber(draft.good_qty_input);
        const bad = parseOptionalNumber(draft.bad_qty_input);
        if (good === null || bad === null) {
            return { complete: false, valid: false, sum: (good ?? 0) + (bad ?? 0) };
        }
        return {
            complete: true,
            valid: quantitiesMatchTotal(good, bad, draft.inspected_lot_qty),
            sum: good + bad,
        };
    }, [draft, persistedRun]);

    const dispositionOptions = useMemo<ComboboxOption[]>(
        () => DISPOSITION_OPTIONS.map((d) => ({ value: d, label: d })),
        []
    );

    const deviationOptions = useMemo<ComboboxOption[]>(
        () => DEVIATION_REASON_OPTIONS.map((r) => ({ value: r, label: r })),
        []
    );

    const approverOptions = useMemo<ComboboxOption[]>(
        () =>
            approvers.map((a) => ({
                value: String(a.user_id),
                label: a.full_name,
                description: a.role || undefined,
            })),
        [approvers]
    );

    const updateLine = (key: string, patch: Partial<LiveRunLineDraft>) => {
        onDraftChange((prev) => ({
            ...prev,
            lines: prev.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
        }));
    };

    const handleCompleteSubmit = async () => {
        if (!draft) return;

        const invalid = new Set<string>();
        const errors: string[] = [];

        const payloadLines: SubmitInspectionRunPayload["lines"] = [];

        for (const l of draft.lines) {
            const meta = liveLineMeta.get(l.key);
            const plannedN = meta?.plannedN ?? 1;
            const locked = Boolean(meta?.lockReason);

            const actualN = locked ? plannedN : parseOptionalNonNegInt(l.actual_sample_input);
            if (actualN === null || actualN < 1 || actualN > plannedN) {
                invalid.add(`sample:${l.key}`);
                errors.push(`Check #${l.sequence_order} (${l.characteristic_name}): enter a valid sample count (1 to ${plannedN}).`);
            }

            const defQty = parseOptionalNonNegInt(l.defective_input);
            if (defQty === null) {
                invalid.add(`def:${l.key}`);
                errors.push(`Check #${l.sequence_order} (${l.characteristic_name}): enter the number of defective units (enter 0 if none).`);
            } else if (actualN !== null && defQty > actualN) {
                invalid.add(`def:${l.key}`);
                errors.push(`Check #${l.sequence_order} (${l.characteristic_name}): defective count cannot exceed sample count (${actualN}).`);
            }

            let readingMin: number | null = null;
            let readingMax: number | null = null;
            if (l.check_kind === "Measured") {
                if (l.reading_min_input.trim()) {
                    readingMin = parseOptionalNumber(l.reading_min_input);
                    if (readingMin === null) {
                        invalid.add(`rmin:${l.key}`);
                        errors.push(`Check #${l.sequence_order}: lowest reading must be a valid number.`);
                    }
                }
                if (l.reading_max_input.trim()) {
                    readingMax = parseOptionalNumber(l.reading_max_input);
                    if (readingMax === null) {
                        invalid.add(`rmax:${l.key}`);
                        errors.push(`Check #${l.sequence_order}: highest reading must be a valid number.`);
                    }
                }
                if (readingMin !== null && readingMax !== null && readingMin > readingMax) {
                    invalid.add(`rmin:${l.key}`);
                    invalid.add(`rmax:${l.key}`);
                    errors.push(`Check #${l.sequence_order}: lowest reading cannot be greater than highest reading.`);
                }
            }

            payloadLines.push({
                parameter_id: l.parameter_id,
                sequence_order: l.sequence_order,
                actual_sample_size: actualN ?? plannedN,
                defective_qty: defQty ?? 0,
                reading_min: readingMin,
                reading_max: readingMax,
                gauge_id: l.gauge_id.trim() || null,
                gauge_cal_due: l.gauge_cal_due.trim() || null,
            });
        }

        let goodQty: number | null = null;
        let badQty: number | null = null;
        if (draft.stage === "fqc") {
            goodQty = parseOptionalNumber(draft.good_qty_input);
            badQty = parseOptionalNumber(draft.bad_qty_input);
            if (goodQty === null || goodQty < 0) {
                invalid.add("good_qty");
                errors.push("Enter a valid non-negative Good Quantity.");
            }
            if (badQty === null || badQty < 0) {
                invalid.add("bad_qty");
                errors.push("Enter a valid non-negative Bad Quantity.");
            }
            if (
                goodQty !== null &&
                badQty !== null &&
                goodQty >= 0 &&
                badQty >= 0 &&
                !quantitiesMatchTotal(goodQty, badQty, draft.inspected_lot_qty)
            ) {
                invalid.add("good_qty");
                invalid.add("bad_qty");
                errors.push(
                    `Good Quantity + Bad Quantity (${formatQuantity(goodQty + badQty)}) must equal Inspected Quantity (${formatQuantity(draft.inspected_lot_qty)}).`
                );
            }
        }

        if (!draft.disposition) {
            invalid.add("disposition");
            errors.push("Select an Inspection Disposition.");
        }

        if (needsNcr && !draft.ncr_no.trim()) {
            invalid.add("ncr_no");
            errors.push(`Enter an NCR Reference when Disposition is "${draft.disposition}".`);
        }

        if (hasSampleDeviation && !draft.deviation_reason.trim()) {
            invalid.add("deviation_reason");
            errors.push("Select a Deviation Reason for the reduced sample count.");
        }

        if (needsApprover && !draft.approver_id) {
            invalid.add("approver_id");
            errors.push(
                isConcession
                    ? "Select an Approver to authorize accepting a lot with a Reject verdict."
                    : "Select an Approver to authorize the reduced sample count."
            );
        }

        if (needsNotes && !draft.notes.trim()) {
            invalid.add("notes");
            errors.push("Add notes explaining the override or reduced sampling reason.");
        }

        if (invalid.size > 0) {
            setInvalidFields(invalid);
            // Expand any collapsed section that contains an invalid line
            const sectionsToOpen: Record<string, boolean> = {};
            for (const l of draft.lines) {
                if (
                    invalid.has(`sample:${l.key}`) ||
                    invalid.has(`def:${l.key}`) ||
                    invalid.has(`rmin:${l.key}`) ||
                    invalid.has(`rmax:${l.key}`)
                ) {
                    sectionsToOpen[l.section_title] = false;
                }
            }
            if (Object.keys(sectionsToOpen).length > 0) {
                setCollapsedSections((prev) => ({ ...prev, ...sectionsToOpen }));
            }

            toast.error(errors[0] || "Please fix the highlighted fields before completing the inspection.", {
                description: errors.length > 1 ? `${errors.length - 1} more field(s) need attention.` : undefined,
            });

            // Focus first invalid field
            const firstKey = Array.from(invalid)[0];
            requestAnimationFrame(() => {
                const el = document.querySelector<HTMLElement>(`[data-field-key="${CSS.escape(firstKey)}"]`);
                if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "center" });
                    el.focus();
                }
            });
            return;
        }

        setInvalidFields(new Set());

        const payload: SubmitInspectionRunPayload = {
            inspection_type: draft.stage,
            template_id: draft.template.template_id,
            template_revision_id: draft.template.current_revision_id,
            yield_ledger_id: draft.yield_ledger_id,
            jo_route_id: draft.jo_route_id,
            shift_label: draft.shift_label.trim() || null,
            is_manual_qty: draft.is_manual_qty,
            manual_qty: draft.is_manual_qty ? draft.inspected_lot_qty : null,
            manual_qty_reason: draft.is_manual_qty ? draft.manual_qty_reason.trim() || null : null,
            reinspection_of_run_id: draft.reinspection_of_run_id,
            good_qty: draft.stage === "fqc" ? goodQty : null,
            bad_qty: draft.stage === "fqc" ? badQty : null,
            disposition: draft.disposition as InspectionDisposition,
            ncr_no: draft.ncr_no.trim() || null,
            car_no: draft.car_no.trim() || null,
            deviation_reason: hasSampleDeviation ? draft.deviation_reason.trim() || null : null,
            approver_id: draft.approver_id,
            notes: draft.notes.trim() || null,
            lines: payloadLines,
        };

        await onSubmit(payload);
    };

    const handlePrint = () => {
        if (!persistedRun) return;
        const ok = openConfigurablePrintWindow(persistedRun, jobOrder, timeZone);
        if (!ok) {
            toast.error("Pop-up blocked. Allow pop-ups for this site to open the print dialog.");
        }
    };

    const handleExportWord = () => {
        if (!persistedRun) return;
        try {
            const filename = exportInspectionRecordWord(persistedRun, jobOrder, timeZone);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Word report.");
        }
    };

    const handleExportExcel = async () => {
        if (!persistedRun) return;
        setExportingExcel(true);
        try {
            const filename = await exportInspectionRecordExcel(persistedRun, jobOrder, timeZone);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel workbook.");
        } finally {
            setExportingExcel(false);
        }
    };

    const reportHtml = useMemo(() => {
        if (!persistedRun) return "";
        return buildInspectionReportHtml(persistedRun, jobOrder, timeZone);
    }, [persistedRun, jobOrder, timeZone]);

    const showGaugeColumn = isLive
        ? draft!.template.record_fields.rec_gauge
        : persistedRun!.lines.some((l) => l.gauge_id || l.gauge_cal_due);

    const canVoidThisRun =
        !isLive &&
        Boolean(persistedRun) &&
        currentUser.can_void &&
        !persistedRun!.voided_at &&
        jobOrder.status !== CLOSED_JOB_ORDER_STATUS;

    const verdictBannerStyle =
        evaluation.verdict === "Accept"
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
            : evaluation.verdict === "Reject"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-border bg-muted/40 text-foreground";

    return (
        <motion.div
            key={isLive ? `live-${draft!.job_order_id}-${draft!.stage}` : `run-${persistedRun!.run_id}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-4"
        >
            {/* Voided Banner */}
            {!isLive && persistedRun?.voided_at && (
                <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                        <p className="font-bold">This inspection record has been voided.</p>
                        <p className="mt-0.5">
                            Reason: {persistedRun.void_reason || "-"} · Voided by{" "}
                            {persistedRun.voided_by_name || "-"} on{" "}
                            {formatInZone(persistedRun.voided_at, timeZone)}
                        </p>
                    </div>
                </div>
            )}

            {/* Top Header & Collapsible Summary Card */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <button
                            type="button"
                            onClick={onRequestLeave}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted transition cursor-pointer shrink-0"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to {jobOrder.job_order_no}
                        </button>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                                    {isLive
                                        ? `${stageLabel} — ${draft!.template.template_name}`
                                        : `${persistedRun!.record_no} · ${stageLabel}`}
                                </h1>
                                <span className="inline-flex items-center rounded-full border bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                                    {isLive ? "Live Entry" : "Saved Record"}
                                </span>
                                {(isLive ? draft!.is_manual_qty : persistedRun!.is_manual_qty) && (
                                    <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                        Manual Qty
                                    </span>
                                )}
                                {(isLive ? Boolean(draft!.reinspection_of_run_id) : persistedRun!.is_reinspection) && (
                                    <span className="inline-flex items-center rounded-full border border-blue-500/40 bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                                        Re-Inspection
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-muted-foreground truncate">
                                {jobOrder.product_description} ·{" "}
                                {isLive
                                    ? `${draft!.template.document_no} · Rev ${draft!.template.revision}`
                                    : `${persistedRun!.template_doc_no} · Rev ${persistedRun!.template_revision_code}`}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setSummaryExpanded((v) => !v)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border bg-background px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                        >
                            {summaryExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            Details
                        </button>
                    </div>
                </div>

                <AnimatePresence initial={false}>
                    {summaryExpanded && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.18 }}
                            className="overflow-hidden"
                        >
                            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/35 p-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                                <div>
                                    <dt className="text-[11px] text-muted-foreground">Job Order</dt>
                                    <dd className="font-semibold text-foreground">{jobOrder.job_order_no}</dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] text-muted-foreground">Work Center / Line</dt>
                                    <dd className="font-semibold text-foreground">
                                        {jobOrder.work_center_name}
                                        {jobOrder.production_line_name ? ` (${jobOrder.production_line_name})` : ""}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] text-muted-foreground">Shift</dt>
                                    <dd className="font-semibold text-foreground">
                                        {(isLive ? draft!.shift_label : persistedRun!.shift_label) || "-"}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] text-muted-foreground">Inspected Quantity</dt>
                                    <dd className="font-semibold tabular-nums text-foreground">
                                        {formatQuantity(inspectedQty)} {uomLabel}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] text-muted-foreground">Sampling Plan</dt>
                                    <dd className="font-semibold text-foreground">
                                        {isFixed
                                            ? `Fixed (${formatCount(samplingConfig.fixed_sample_size)} pcs)`
                                            : `ISO 2859-1 · Level ${samplingConfig.sampling_level}`}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] text-muted-foreground">
                                        {isLive ? "Inspector" : "Recorded At"}
                                    </dt>
                                    <dd className="font-semibold text-foreground">
                                        {isLive
                                            ? currentUser.full_name
                                            : formatInZone(persistedRun!.created_at, timeZone)}
                                    </dd>
                                </div>
                            </dl>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Mode Tabs (Read-only persisted records have Inspection Record + Printable Report) */}
            {!isLive && persistedRun && (
                <div className="flex items-center gap-1 border-b">
                    <button
                        type="button"
                        onClick={() => setActiveTab("details")}
                        className={`relative px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                            activeTab === "details"
                                ? "text-foreground"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        Inspection Record
                        {activeTab === "details" && (
                            <motion.div
                                layoutId="run-tab-indicator"
                                className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                            />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab("printable")}
                        className={`relative inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                            activeTab === "printable"
                                ? "text-foreground"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        <Printer className="h-3.5 w-3.5" />
                        Printable Report
                        {activeTab === "printable" && (
                            <motion.div
                                layoutId="run-tab-indicator"
                                className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                            />
                        )}
                    </button>
                </div>
            )}

            <AnimatePresence mode="wait">
                {!isLive && persistedRun && activeTab === "printable" ? (
                    <motion.div
                        key="run-tab-printable"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16 }}
                        className="space-y-4"
                    >
                        {/* Export Action Bar (Zero duplicate buttons) */}
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3.5 shadow-2xs">
                            <p className="text-xs text-muted-foreground">
                                Paper size, orientation, and margins can be adjusted freely inside your print dialog.
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handlePrint}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                                >
                                    <Printer className="h-3.5 w-3.5" />
                                    Print / Save PDF
                                </button>
                                <button
                                    type="button"
                                    onClick={handleExportWord}
                                    className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer"
                                >
                                    <FileText className="h-3.5 w-3.5" />
                                    Export Word
                                </button>
                                <button
                                    type="button"
                                    disabled={exportingExcel}
                                    onClick={handleExportExcel}
                                    className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                                >
                                    {exportingExcel ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <FileSpreadsheet className="h-3.5 w-3.5" />
                                    )}
                                    Export Excel
                                </button>
                            </div>
                        </div>

                        {/* Fluid Printable Preview Sheet */}
                        <div className="rounded-xl border bg-white p-5 text-black shadow-2xs overflow-x-auto">
                            <style dangerouslySetInnerHTML={{ __html: PRINT_REPORT_CSS }} />
                            <div dangerouslySetInnerHTML={{ __html: reportHtml }} />
                        </div>
                    </motion.div>
                ) : (
                    <motion.div
                        key="run-tab-details"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16 }}
                        className="space-y-4"
                    >
                        {/* Sticky Live Sampling Verdict Banner + Per-Class Table */}
                        <div className={`rounded-xl border p-4 shadow-2xs space-y-3 ${verdictBannerStyle}`}>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                    {evaluation.verdict === "Accept" ? (
                                        <CheckCircle2 className="h-5 w-5 shrink-0" />
                                    ) : evaluation.verdict === "Reject" ? (
                                        <XCircle className="h-5 w-5 shrink-0" />
                                    ) : (
                                        <Info className="h-5 w-5 shrink-0 text-muted-foreground" />
                                    )}
                                    <div>
                                        <p className="text-sm font-bold">
                                            Sampling Verdict:{" "}
                                            {evaluation.verdict ? evaluation.verdict.toUpperCase() : "IN PROGRESS"}
                                        </p>
                                        <p className="text-xs opacity-85">
                                            {evaluation.recordedLines} of {evaluation.totalLines} checks recorded
                                            {evaluation.outOfRangeLines > 0
                                                ? ` · ${evaluation.outOfRangeLines} reading(s) outside template range`
                                                : ""}
                                        </p>
                                    </div>
                                </div>
                                <span className="text-[11px] font-medium opacity-80">
                                    Total Defects adds up defective entries across every check in each class.
                                </span>
                            </div>

                            <div className="overflow-x-auto rounded-lg border border-current/15 bg-card text-foreground">
                                <table className="w-full border-collapse text-xs">
                                    <thead>
                                        <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <th className="px-3 py-2">Defect Class</th>
                                            <th className="px-3 py-2 text-center">Code</th>
                                            <th className="px-3 py-2 text-right">Sample / Check</th>
                                            <th className="px-3 py-2 text-right">Max Allowed Defects</th>
                                            <th className="px-3 py-2 text-right">Fails At (Defects)</th>
                                            <th className="px-3 py-2 text-right">Total Defects (All Checks)</th>
                                            <th className="px-3 py-2 text-center">Class Result</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {DEFECT_CLASSES.map((cls) => {
                                            const summary = evaluation.byClass[cls];
                                            if (summary.lineCount === 0) return null;
                                            return (
                                                <tr key={cls}>
                                                    <td className="px-3 py-2 font-semibold">
                                                        <span
                                                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${defectClassPillClass(
                                                                cls
                                                            )}`}
                                                        >
                                                            {cls}
                                                        </span>
                                                        <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                                                            ({summary.recordedCount}/{summary.lineCount} checks)
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2 text-center font-mono">
                                                        {summary.plan.codeLetter}
                                                    </td>
                                                    <td className="px-3 py-2 text-right tabular-nums">
                                                        <div className="font-medium">
                                                            {summary.plan.isFullLot
                                                                ? `All (${formatCount(summary.plan.sampleSize)})`
                                                                : formatCount(summary.plan.sampleSize)}{" "}
                                                            <span className="font-normal text-muted-foreground">/ check</span>
                                                        </div>
                                                        <div className="text-[10px] text-muted-foreground">
                                                            &times; {summary.lineCount} check{summary.lineCount === 1 ? "" : "s"}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2 text-right tabular-nums">
                                                        {summary.plan.ac}
                                                    </td>
                                                    <td className="px-3 py-2 text-right tabular-nums">
                                                        {summary.plan.re}+
                                                    </td>
                                                    <td className="px-3 py-2 text-right tabular-nums">
                                                        <div className="font-bold">{summary.totalDefectives}</div>
                                                        <div className="text-[10px] text-muted-foreground">
                                                            {summary.failedLineCount > 0
                                                                ? `${summary.failedLineCount} of ${summary.lineCount} checks failed`
                                                                : `0 of ${summary.lineCount} checks failed`}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2 text-center">
                                                        <span
                                                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                                                summary.status === "Reject"
                                                                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                                                                    : summary.status === "Accept"
                                                                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                      : "border-muted-foreground/30 bg-muted text-muted-foreground"
                                                            }`}
                                                        >
                                                            {summary.status}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Non-blocking Warnings Bar */}
                        {isLive && (overdueGaugeCount > 0 || evaluation.outOfRangeLines > 0) && (
                            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                <div className="space-y-0.5">
                                    {evaluation.outOfRangeLines > 0 && (
                                        <p>
                                            {evaluation.outOfRangeLines} measured check(s) have readings outside template
                                            limits and were automatically flagged <strong>NG</strong>. Verify defective
                                            counts before submitting.
                                        </p>
                                    )}
                                    {overdueGaugeCount > 0 && (
                                        <p>
                                            {overdueGaugeCount} line(s) reference a gauge whose calibration due date is
                                            past today ({todayInZone}).
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Checklist Sections */}
                        <div className="space-y-3">
                            {isLive
                                ? liveSections.map((sec) => {
                                      const isCollapsed = Boolean(collapsedSections[sec.title]);
                                      return (
                                          <div
                                              key={sec.title}
                                              className="rounded-xl border bg-card shadow-2xs overflow-hidden"
                                          >
                                              <button
                                                  type="button"
                                                  onClick={() => toggleSection(sec.title)}
                                                  className="flex w-full items-center justify-between bg-muted/40 px-4 py-2.5 text-left hover:bg-muted/60 transition cursor-pointer"
                                              >
                                                  <div className="flex items-center gap-2">
                                                      {isCollapsed ? (
                                                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                                      ) : (
                                                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                                      )}
                                                      <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                                                          {sec.title}
                                                      </span>
                                                  </div>
                                                  <span className="text-[11px] font-medium text-muted-foreground">
                                                      {sec.lines.length} check{sec.lines.length === 1 ? "" : "s"}
                                                  </span>
                                              </button>

                                              <AnimatePresence initial={false}>
                                                  {!isCollapsed && (
                                                      <motion.div
                                                          initial={{ height: 0, opacity: 0 }}
                                                          animate={{ height: "auto", opacity: 1 }}
                                                          exit={{ height: 0, opacity: 0 }}
                                                          transition={{ duration: 0.18 }}
                                                          className="overflow-hidden divide-y"
                                                      >
                                                          {sec.lines.map((line) => {
                                                              const meta = liveLineMeta.get(line.key) ?? {
                                                                  plannedN: 1,
                                                                  lockReason: "",
                                                              };
                                                              const defQty = parseOptionalNonNegInt(
                                                                  line.defective_input
                                                              );
                                                              const rMin = parseOptionalNumber(line.reading_min_input);
                                                              const rMax = parseOptionalNumber(line.reading_max_input);
                                                              const lineEval = evaluateLineVerdict({
                                                                  checkKind: line.check_kind,
                                                                  defectiveQty: defQty,
                                                                  readingMin: rMin,
                                                                  readingMax: rMax,
                                                                  minLimit: line.min_limit,
                                                                  maxLimit: line.max_limit,
                                                              });
                                                              const rangeInverted =
                                                                  rMin !== null && rMax !== null && rMin > rMax;
                                                              const gaugeOverdue = Boolean(
                                                                  todayInZone &&
                                                                      line.gauge_cal_due.trim() &&
                                                                      line.gauge_cal_due.trim() < todayInZone
                                                              );
                                                              const showReaction =
                                                                  lineEval.verdict === "NG" &&
                                                                  Boolean(line.reaction_plan.trim());

                                                              return (
                                                                  <div
                                                                      key={line.key}
                                                                      className={`p-3.5 space-y-2.5 transition-colors ${
                                                                          lineEval.verdict === "NG"
                                                                              ? "bg-destructive/5"
                                                                              : ""
                                                                      }`}
                                                                  >
                                                                      <div className="flex flex-wrap items-start justify-between gap-2">
                                                                          <div className="space-y-0.5 min-w-0">
                                                                              <div className="flex flex-wrap items-center gap-1.5">
                                                                                  <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-muted text-[11px] font-bold text-muted-foreground">
                                                                                      {line.sequence_order}
                                                                                  </span>
                                                                                  <span className="text-xs font-bold text-foreground">
                                                                                      {line.characteristic_name}
                                                                                  </span>
                                                                                  <span
                                                                                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${defectClassPillClass(
                                                                                          line.defect_class
                                                                                      )}`}
                                                                                  >
                                                                                      {line.defect_class}
                                                                                  </span>
                                                                                  {line.control_tag && (
                                                                                      <span className="inline-flex items-center rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-bold text-destructive">
                                                                                          {line.control_tag}
                                                                                      </span>
                                                                                  )}
                                                                                  {line.special_characteristic && (
                                                                                      <span className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                                                                          {line.special_characteristic}
                                                                                      </span>
                                                                                  )}
                                                                              </div>
                                                                              <p className="text-xs text-muted-foreground">
                                                                                  <strong className="text-foreground font-medium">
                                                                                      Spec:
                                                                                  </strong>{" "}
                                                                                  {line.specification}
                                                                                  {line.check_kind === "Measured" &&
                                                                                      (line.min_limit !== null ||
                                                                                          line.max_limit !== null) && (
                                                                                          <span className="ml-1.5 font-mono text-[11px] text-foreground">
                                                                                              [
                                                                                              {line.min_limit ?? "-"} to{" "}
                                                                                              {line.max_limit ?? "-"}
                                                                                              {line.uom_shortcut
                                                                                                  ? ` ${line.uom_shortcut}`
                                                                                                  : ""}
                                                                                              ]
                                                                                          </span>
                                                                                      )}
                                                                                  {line.measurement_method && (
                                                                                      <span className="ml-2">
                                                                                          · Method:{" "}
                                                                                          {line.measurement_method}
                                                                                      </span>
                                                                                  )}
                                                                              </p>
                                                                          </div>

                                                                          {/* Line Status Pill */}
                                                                          <div className="flex items-center gap-1.5 shrink-0">
                                                                              {lineEval.autoFlaggedNg && (
                                                                                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                                                      Out of Range
                                                                                  </span>
                                                                              )}
                                                                              <span
                                                                                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                                                                      lineEval.verdict === "NG"
                                                                                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                                                                                          : lineEval.verdict === "OK"
                                                                                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                                            : "border-muted-foreground/30 bg-muted text-muted-foreground"
                                                                                  }`}
                                                                              >
                                                                                  {lineEval.verdict ?? "Not Recorded"}
                                                                              </span>
                                                                          </div>
                                                                      </div>

                                                                      {/* Line Inputs Grid */}
                                                                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                                                                          {/* Sample Size */}
                                                                          <div className="space-y-1">
                                                                              <label className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                                                                  Sample Count (Plan{" "}
                                                                                  {formatCount(meta.plannedN)})
                                                                                  {meta.lockReason && (
                                                                                      <Lock className="h-3 w-3 opacity-70" />
                                                                                  )}
                                                                              </label>
                                                                              <input
                                                                                  type="number"
                                                                                  min={1}
                                                                                  max={meta.plannedN}
                                                                                  step={1}
                                                                                  disabled={Boolean(meta.lockReason)}
                                                                                  data-field-key={`sample:${line.key}`}
                                                                                  value={
                                                                                      meta.lockReason
                                                                                          ? String(meta.plannedN)
                                                                                          : line.actual_sample_input
                                                                                  }
                                                                                  onFocus={(e) => e.target.select()}
                                                                                  onClick={(e) =>
                                                                                      (e.target as HTMLInputElement).select()
                                                                                  }
                                                                                  onChange={(e) => {
                                                                                      updateLine(line.key, {
                                                                                          actual_sample_input:
                                                                                              e.target.value,
                                                                                      });
                                                                                      clearInvalid(
                                                                                          `sample:${line.key}`
                                                                                      );
                                                                                  }}
                                                                                  onBlur={() => {
                                                                                      if (meta.lockReason) return;
                                                                                      const n = parseOptionalNonNegInt(
                                                                                          line.actual_sample_input
                                                                                      );
                                                                                      if (
                                                                                          n === null ||
                                                                                          n < 1 ||
                                                                                          n > meta.plannedN
                                                                                      ) {
                                                                                          updateLine(line.key, {
                                                                                              actual_sample_input:
                                                                                                  String(meta.plannedN),
                                                                                          });
                                                                                      }
                                                                                  }}
                                                                                  className={`h-8 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-muted/50 disabled:text-muted-foreground ${
                                                                                      invalidFields.has(
                                                                                          `sample:${line.key}`
                                                                                      )
                                                                                          ? "border-destructive ring-1 ring-destructive"
                                                                                          : ""
                                                                                  }`}
                                                                              />
                                                                              {meta.lockReason && (
                                                                                  <span className="block text-[10px] text-muted-foreground">
                                                                                      {meta.lockReason}
                                                                                  </span>
                                                                              )}
                                                                          </div>

                                                                          {/* Defective Units */}
                                                                          <div className="space-y-1">
                                                                              <label className="block text-[11px] font-medium text-muted-foreground">
                                                                                  Defective Units{" "}
                                                                                  <span className="text-destructive">
                                                                                      *
                                                                                  </span>
                                                                              </label>
                                                                              <input
                                                                                  type="number"
                                                                                  min={0}
                                                                                  step={1}
                                                                                  data-field-key={`def:${line.key}`}
                                                                                  value={line.defective_input}
                                                                                  onFocus={(e) => e.target.select()}
                                                                                  onClick={(e) =>
                                                                                      (e.target as HTMLInputElement).select()
                                                                                  }
                                                                                  onChange={(e) => {
                                                                                      updateLine(line.key, {
                                                                                          defective_input:
                                                                                              e.target.value,
                                                                                      });
                                                                                      clearInvalid(`def:${line.key}`);
                                                                                  }}
                                                                                  onBlur={() => {
                                                                                      if (
                                                                                          !line.defective_input.trim()
                                                                                      ) {
                                                                                          return;
                                                                                      }
                                                                                      const n = parseOptionalNonNegInt(
                                                                                          line.defective_input
                                                                                      );
                                                                                      if (n === null) {
                                                                                          updateLine(line.key, {
                                                                                              defective_input: "0",
                                                                                          });
                                                                                      }
                                                                                  }}
                                                                                  placeholder="0"
                                                                                  className={`h-8 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                                                      invalidFields.has(
                                                                                          `def:${line.key}`
                                                                                      )
                                                                                          ? "border-destructive ring-1 ring-destructive"
                                                                                          : ""
                                                                                  }`}
                                                                              />
                                                                          </div>

                                                                          {/* Measured Readings */}
                                                                          {line.check_kind === "Measured" && (
                                                                              <>
                                                                                  <div className="space-y-1">
                                                                                      <label className="block text-[11px] font-medium text-muted-foreground">
                                                                                          Lowest Reading
                                                                                          {line.uom_shortcut
                                                                                              ? ` (${line.uom_shortcut})`
                                                                                              : ""}
                                                                                      </label>
                                                                                      <input
                                                                                          type="number"
                                                                                          step="any"
                                                                                          data-field-key={`rmin:${line.key}`}
                                                                                          value={line.reading_min_input}
                                                                                          onFocus={(e) =>
                                                                                              e.target.select()
                                                                                          }
                                                                                          onClick={(e) =>
                                                                                              (
                                                                                                  e.target as HTMLInputElement
                                                                                              ).select()
                                                                                          }
                                                                                          onChange={(e) => {
                                                                                              updateLine(line.key, {
                                                                                                  reading_min_input:
                                                                                                      e.target.value,
                                                                                              });
                                                                                              clearInvalid(
                                                                                                  `rmin:${line.key}`
                                                                                              );
                                                                                          }}
                                                                                          placeholder="Min"
                                                                                          className={`h-8 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                                                              invalidFields.has(
                                                                                                  `rmin:${line.key}`
                                                                                              ) || rangeInverted
                                                                                                  ? "border-destructive ring-1 ring-destructive"
                                                                                                  : lineEval.outOfRange
                                                                                                    ? "border-amber-500 ring-1 ring-amber-500"
                                                                                                    : ""
                                                                                          }`}
                                                                                      />
                                                                                  </div>

                                                                                  <div className="space-y-1">
                                                                                      <label className="block text-[11px] font-medium text-muted-foreground">
                                                                                          Highest Reading
                                                                                          {line.uom_shortcut
                                                                                              ? ` (${line.uom_shortcut})`
                                                                                              : ""}
                                                                                      </label>
                                                                                      <input
                                                                                          type="number"
                                                                                          step="any"
                                                                                          data-field-key={`rmax:${line.key}`}
                                                                                          value={line.reading_max_input}
                                                                                          onFocus={(e) =>
                                                                                              e.target.select()
                                                                                          }
                                                                                          onClick={(e) =>
                                                                                              (
                                                                                                  e.target as HTMLInputElement
                                                                                              ).select()
                                                                                          }
                                                                                          onChange={(e) => {
                                                                                              updateLine(line.key, {
                                                                                                  reading_max_input:
                                                                                                      e.target.value,
                                                                                              });
                                                                                              clearInvalid(
                                                                                                  `rmax:${line.key}`
                                                                                              );
                                                                                          }}
                                                                                          placeholder="Max"
                                                                                          className={`h-8 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                                                              invalidFields.has(
                                                                                                  `rmax:${line.key}`
                                                                                              ) || rangeInverted
                                                                                                  ? "border-destructive ring-1 ring-destructive"
                                                                                                  : lineEval.outOfRange
                                                                                                    ? "border-amber-500 ring-1 ring-amber-500"
                                                                                                    : ""
                                                                                          }`}
                                                                                      />
                                                                                  </div>
                                                                              </>
                                                                          )}

                                                                          {/* Optional Gauge Fields */}
                                                                          {showGaugeColumn && (
                                                                              <>
                                                                                  <div className="space-y-1">
                                                                                      <label className="block text-[11px] font-medium text-muted-foreground">
                                                                                          Gauge ID
                                                                                      </label>
                                                                                      <input
                                                                                          type="text"
                                                                                          value={line.gauge_id}
                                                                                          onChange={(e) =>
                                                                                              updateLine(line.key, {
                                                                                                  gauge_id:
                                                                                                      e.target.value,
                                                                                              })
                                                                                          }
                                                                                          placeholder="e.g. CAL-01"
                                                                                          className="h-8 w-full rounded-lg border bg-background px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                                                                                      />
                                                                                  </div>
                                                                                  <div className="space-y-1">
                                                                                      <label className="block text-[11px] font-medium text-muted-foreground">
                                                                                          Calibration Due
                                                                                      </label>
                                                                                      <input
                                                                                          type="date"
                                                                                          value={line.gauge_cal_due}
                                                                                          onChange={(e) =>
                                                                                              updateLine(line.key, {
                                                                                                  gauge_cal_due:
                                                                                                      e.target.value,
                                                                                              })
                                                                                          }
                                                                                          className={`h-8 w-full rounded-lg border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                                                              gaugeOverdue
                                                                                                  ? "border-amber-500 ring-1 ring-amber-500"
                                                                                                  : ""
                                                                                          }`}
                                                                                      />
                                                                                      {gaugeOverdue && (
                                                                                          <span className="block text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                                                              Calibration overdue
                                                                                          </span>
                                                                                      )}
                                                                                  </div>
                                                                              </>
                                                                          )}
                                                                      </div>

                                                                      {/* Slide-down Reaction Plan */}
                                                                      <AnimatePresence initial={false}>
                                                                          {showReaction && (
                                                                              <motion.div
                                                                                  initial={{ height: 0, opacity: 0 }}
                                                                                  animate={{ height: "auto", opacity: 1 }}
                                                                                  exit={{ height: 0, opacity: 0 }}
                                                                                  transition={{ duration: 0.16 }}
                                                                                  className="overflow-hidden"
                                                                              >
                                                                                  <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                                                                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                                                                      <span>
                                                                                          <strong>
                                                                                              Required Action:
                                                                                          </strong>{" "}
                                                                                          {line.reaction_plan}
                                                                                      </span>
                                                                                  </div>
                                                                              </motion.div>
                                                                          )}
                                                                      </AnimatePresence>
                                                                  </div>
                                                              );
                                                          })}
                                                      </motion.div>
                                                  )}
                                              </AnimatePresence>
                                          </div>
                                      );
                                  })
                                : persistedSections.map((sec) => {
                                      const isCollapsed = Boolean(collapsedSections[sec.title]);
                                      return (
                                          <div
                                              key={sec.title}
                                              className="rounded-xl border bg-card shadow-2xs overflow-hidden"
                                          >
                                              <button
                                                  type="button"
                                                  onClick={() => toggleSection(sec.title)}
                                                  className="flex w-full items-center justify-between bg-muted/40 px-4 py-2.5 text-left hover:bg-muted/60 transition cursor-pointer"
                                              >
                                                  <div className="flex items-center gap-2">
                                                      {isCollapsed ? (
                                                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                                      ) : (
                                                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                                      )}
                                                      <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                                                          {sec.title}
                                                      </span>
                                                  </div>
                                                  <span className="text-[11px] font-medium text-muted-foreground">
                                                      {sec.lines.length} check{sec.lines.length === 1 ? "" : "s"}
                                                  </span>
                                              </button>

                                              <AnimatePresence initial={false}>
                                                  {!isCollapsed && (
                                                      <motion.div
                                                          initial={{ height: 0, opacity: 0 }}
                                                          animate={{ height: "auto", opacity: 1 }}
                                                          exit={{ height: 0, opacity: 0 }}
                                                          transition={{ duration: 0.18 }}
                                                          className="overflow-x-auto"
                                                      >
                                                          <table className="w-full border-collapse text-xs">
                                                              <thead>
                                                                  <tr className="border-b bg-muted/20 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                                      <th className="px-3 py-2">#</th>
                                                                      <th className="px-3 py-2">Characteristic</th>
                                                                      <th className="px-3 py-2">Specification</th>
                                                                      <th className="px-3 py-2">Class</th>
                                                                      <th className="px-3 py-2 text-right">Sample</th>
                                                                      <th className="px-3 py-2 text-right">Defective</th>
                                                                      <th className="px-3 py-2">Readings</th>
                                                                      {showGaugeColumn && (
                                                                          <th className="px-3 py-2">Gauge</th>
                                                                      )}
                                                                      <th className="px-3 py-2 text-center">Status</th>
                                                                  </tr>
                                                              </thead>
                                                              <tbody className="divide-y">
                                                                  {sec.lines.map((l) => (
                                                                      <tr
                                                                          key={l.run_line_id}
                                                                          className={
                                                                              l.line_result === "NG"
                                                                                  ? "bg-destructive/5"
                                                                                  : ""
                                                                          }
                                                                      >
                                                                          <td className="px-3 py-2.5 text-muted-foreground">
                                                                              {l.sequence_order}
                                                                          </td>
                                                                          <td className="px-3 py-2.5 font-semibold text-foreground">
                                                                              {l.characteristic_name}
                                                                              {l.line_result === "NG" &&
                                                                                  l.reaction_plan && (
                                                                                      <span className="mt-1 block text-[11px] font-normal text-destructive">
                                                                                          Action: {l.reaction_plan}
                                                                                      </span>
                                                                                  )}
                                                                          </td>
                                                                          <td className="px-3 py-2.5 text-muted-foreground">
                                                                              {l.specification}
                                                                              {l.measurement_method && (
                                                                                  <span className="block text-[11px]">
                                                                                      Method: {l.measurement_method}
                                                                                  </span>
                                                                              )}
                                                                          </td>
                                                                          <td className="px-3 py-2.5">
                                                                              <span
                                                                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${defectClassPillClass(
                                                                                      l.defect_class
                                                                                  )}`}
                                                                              >
                                                                                  {l.defect_class}
                                                                              </span>
                                                                          </td>
                                                                          <td className="px-3 py-2.5 text-right tabular-nums">
                                                                              {formatCount(l.actual_sample_size)}
                                                                              {l.actual_sample_size !==
                                                                                  l.planned_sample_size && (
                                                                                  <span className="block text-[10px] text-amber-700 dark:text-amber-300">
                                                                                      Plan{" "}
                                                                                      {formatCount(
                                                                                          l.planned_sample_size
                                                                                      )}
                                                                                  </span>
                                                                              )}
                                                                          </td>
                                                                          <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                                                                              {l.defective_qty}
                                                                          </td>
                                                                          <td className="px-3 py-2.5 tabular-nums text-muted-foreground">
                                                                              {l.check_kind === "Measured" &&
                                                                              (l.reading_min !== null ||
                                                                                  l.reading_max !== null)
                                                                                  ? `${l.reading_min ?? "-"} to ${l.reading_max ?? "-"}${l.uom_shortcut ? ` ${l.uom_shortcut}` : ""}`
                                                                                  : "-"}
                                                                          </td>
                                                                          {showGaugeColumn && (
                                                                              <td className="px-3 py-2.5 text-muted-foreground">
                                                                                  {l.gauge_id
                                                                                      ? `${l.gauge_id}${l.gauge_cal_due ? ` (${l.gauge_cal_due})` : ""}`
                                                                                      : "-"}
                                                                              </td>
                                                                          )}
                                                                          <td className="px-3 py-2.5 text-center">
                                                                              <span
                                                                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                                                                                      l.line_result === "NG"
                                                                                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                                                                                          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                                  }`}
                                                                              >
                                                                                  {l.line_result}
                                                                              </span>
                                                                          </td>
                                                                      </tr>
                                                                  ))}
                                                              </tbody>
                                                          </table>
                                                      </motion.div>
                                                  )}
                                              </AnimatePresence>
                                          </div>
                                      );
                                  })}
                        </div>

                        {/* Reduced Sample Deviation Panel */}
                        <AnimatePresence initial={false}>
                            {hasSampleDeviation && (
                                <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: "auto", opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.18 }}
                                    className="overflow-hidden"
                                >
                                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
                                        <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                                            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                            <div className="text-xs">
                                                <p className="font-bold">Reduced Sample Count Detected</p>
                                                <p className="opacity-90">
                                                    One or more characteristics use a smaller sample than planned. The
                                                    planned Accept/Reject thresholds still apply.
                                                </p>
                                            </div>
                                        </div>

                                        {isLive ? (
                                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                                <div className="space-y-1">
                                                    <label className="block text-xs font-semibold text-foreground">
                                                        Deviation Reason <span className="text-destructive">*</span>
                                                    </label>
                                                    <div data-field-key="deviation_reason">
                                                        <SearchableCombobox
                                                            value={draft!.deviation_reason}
                                                            options={deviationOptions}
                                                            placeholder="Select reason for reduced sample..."
                                                            searchPlaceholder="Search reason..."
                                                            invalid={invalidFields.has("deviation_reason")}
                                                            onChange={(val) => {
                                                                onDraftChange((prev) => ({
                                                                    ...prev,
                                                                    deviation_reason: val,
                                                                }));
                                                                clearInvalid("deviation_reason");
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <p className="text-xs text-foreground">
                                                <strong>Reason:</strong> {persistedRun!.deviation_reason || "-"} ·{" "}
                                                <strong>Approver:</strong> {persistedRun!.approver_name || "-"}
                                            </p>
                                        )}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Disposition, Quantities & Sign-Off Card */}
                        <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-4">
                            <h2 className="text-sm font-bold text-foreground">
                                {stageCode === "fqc" ? "Verified Quantities & Sign-Off" : "Disposition & Sign-Off"}
                            </h2>

                            {isLive ? (
                                <>
                                    {/* Final Check Good / Bad Quantities */}
                                    {draft!.stage === "fqc" && (
                                        <div className="rounded-lg border bg-muted/25 p-3.5 space-y-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                <span className="font-semibold text-foreground">
                                                    Inspected Lot Quantity:{" "}
                                                    <span className="tabular-nums">
                                                        {formatQuantity(draft!.inspected_lot_qty)} {uomLabel}
                                                    </span>
                                                </span>
                                                {fqcQtyStatus && (
                                                    <span
                                                        className={`font-semibold tabular-nums ${
                                                            fqcQtyStatus.valid
                                                                ? "text-emerald-600 dark:text-emerald-400"
                                                                : fqcQtyStatus.complete
                                                                  ? "text-destructive"
                                                                  : "text-muted-foreground"
                                                        }`}
                                                    >
                                                        {fqcQtyStatus.valid
                                                            ? "Totals match inspected quantity"
                                                            : fqcQtyStatus.complete
                                                              ? `Total entered: ${formatQuantity(fqcQtyStatus.sum)} (must equal ${formatQuantity(draft!.inspected_lot_qty)})`
                                                              : "Enter Good and Bad quantities"}
                                                    </span>
                                                )}
                                            </div>

                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                <div className="space-y-1">
                                                    <label className="block text-xs font-medium text-muted-foreground">
                                                        Verified Good Quantity{" "}
                                                        <span className="text-destructive">*</span>
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step="any"
                                                        data-field-key="good_qty"
                                                        value={draft!.good_qty_input}
                                                        onFocus={(e) => e.target.select()}
                                                        onClick={(e) => (e.target as HTMLInputElement).select()}
                                                        onChange={(e) => {
                                                            onDraftChange((prev) => ({
                                                                ...prev,
                                                                good_qty_input: e.target.value,
                                                            }));
                                                            clearInvalid("good_qty");
                                                            clearInvalid("bad_qty");
                                                        }}
                                                        placeholder={`0 to ${formatQuantity(draft!.inspected_lot_qty)}`}
                                                        className={`h-9 w-full rounded-lg border bg-background px-3 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidFields.has("good_qty") ||
                                                            (fqcQtyStatus?.complete && !fqcQtyStatus.valid)
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>

                                                <div className="space-y-1">
                                                    <label className="block text-xs font-medium text-muted-foreground">
                                                        Verified Bad Quantity{" "}
                                                        <span className="text-destructive">*</span>
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step="any"
                                                        data-field-key="bad_qty"
                                                        value={draft!.bad_qty_input}
                                                        onFocus={(e) => e.target.select()}
                                                        onClick={(e) => (e.target as HTMLInputElement).select()}
                                                        onChange={(e) => {
                                                            onDraftChange((prev) => ({
                                                                ...prev,
                                                                bad_qty_input: e.target.value,
                                                            }));
                                                            clearInvalid("good_qty");
                                                            clearInvalid("bad_qty");
                                                        }}
                                                        placeholder="0"
                                                        className={`h-9 w-full rounded-lg border bg-background px-3 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidFields.has("bad_qty") ||
                                                            (fqcQtyStatus?.complete && !fqcQtyStatus.valid)
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                                        {/* Disposition */}
                                        <div className="space-y-1">
                                            <label className="block text-xs font-medium text-muted-foreground">
                                                Disposition <span className="text-destructive">*</span>
                                            </label>
                                            <div data-field-key="disposition">
                                                <SearchableCombobox
                                                    value={draft!.disposition}
                                                    options={dispositionOptions}
                                                    placeholder="Select disposition..."
                                                    searchPlaceholder="Search disposition..."
                                                    invalid={invalidFields.has("disposition")}
                                                    onChange={(val) => {
                                                        onDraftChange((prev) => ({
                                                            ...prev,
                                                            disposition: val as InspectionDisposition | "",
                                                        }));
                                                        clearInvalid("disposition");
                                                        clearInvalid("ncr_no");
                                                        clearInvalid("approver_id");
                                                        clearInvalid("notes");
                                                    }}
                                                />
                                            </div>
                                        </div>

                                        {/* NCR Reference */}
                                        <div className="space-y-1">
                                            <label className="block text-xs font-medium text-muted-foreground">
                                                NCR Reference{" "}
                                                {needsNcr && <span className="text-destructive">*</span>}
                                            </label>
                                            <input
                                                type="text"
                                                data-field-key="ncr_no"
                                                value={draft!.ncr_no}
                                                onChange={(e) => {
                                                    onDraftChange((prev) => ({ ...prev, ncr_no: e.target.value }));
                                                    clearInvalid("ncr_no");
                                                }}
                                                placeholder={needsNcr ? "Required for Hold / Rework" : "Optional reference"}
                                                className={`h-9 w-full rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                    invalidFields.has("ncr_no")
                                                        ? "border-destructive ring-1 ring-destructive"
                                                        : rejectMissingNcrWarning
                                                          ? "border-amber-500"
                                                          : ""
                                                }`}
                                            />
                                            {rejectMissingNcrWarning && (
                                                <span className="block text-[10px] text-amber-700 dark:text-amber-300">
                                                    Recommended when rejecting a lot.
                                                </span>
                                            )}
                                        </div>

                                        {/* Approver */}
                                        <div className="space-y-1">
                                            <label className="block text-xs font-medium text-muted-foreground">
                                                Approver{" "}
                                                {needsApprover && <span className="text-destructive">*</span>}
                                            </label>
                                            <div data-field-key="approver_id">
                                                <SearchableCombobox
                                                    value={draft!.approver_id ? String(draft!.approver_id) : ""}
                                                    options={approverOptions}
                                                    placeholder="Select approver..."
                                                    searchPlaceholder="Search QA / Admin user..."
                                                    invalid={invalidFields.has("approver_id")}
                                                    onChange={(val) => {
                                                        onDraftChange((prev) => ({
                                                            ...prev,
                                                            approver_id: val ? Number(val) : null,
                                                        }));
                                                        clearInvalid("approver_id");
                                                    }}
                                                />
                                            </div>
                                            {approverMatchesInspector && (
                                                <span className="block text-[10px] text-amber-700 dark:text-amber-300">
                                                    Approver matches the current inspector.
                                                </span>
                                            )}
                                        </div>

                                        {/* Optional CAR Reference */}
                                        {draft!.template.record_fields.rec_car && (
                                            <div className="space-y-1">
                                                <label className="block text-xs font-medium text-muted-foreground">
                                                    CAR Reference
                                                </label>
                                                <input
                                                    type="text"
                                                    value={draft!.car_no}
                                                    onChange={(e) =>
                                                        onDraftChange((prev) => ({ ...prev, car_no: e.target.value }))
                                                    }
                                                    placeholder="Optional corrective action ref"
                                                    className="h-9 w-full rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {isConcession && (
                                        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                                            <AlertTriangle className="h-4 w-4 shrink-0" />
                                            <span>
                                                Concession override: accepting a lot with a <strong>Reject</strong>{" "}
                                                sampling verdict requires an Approver and written notes.
                                            </span>
                                        </div>
                                    )}

                                    {/* Notes */}
                                    <div className="space-y-1">
                                        <label className="block text-xs font-medium text-muted-foreground">
                                            Notes &amp; Observations{" "}
                                            {needsNotes && <span className="text-destructive">*</span>}
                                        </label>
                                        <textarea
                                            rows={3}
                                            data-field-key="notes"
                                            value={draft!.notes}
                                            onChange={(e) => {
                                                onDraftChange((prev) => ({ ...prev, notes: e.target.value }));
                                                clearInvalid("notes");
                                            }}
                                            placeholder="Record observations, defect locations, or authorization remarks..."
                                            className={`w-full rounded-lg border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                invalidFields.has("notes")
                                                    ? "border-destructive ring-1 ring-destructive"
                                                    : ""
                                            }`}
                                        />
                                    </div>

                                    {/* Live Action Bar */}
                                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
                                        <span className="text-xs text-muted-foreground">
                                            Draft is automatically saved in this browser tab until submitted.
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                disabled={submitting}
                                                onClick={onRequestLeave}
                                                className="inline-flex items-center rounded-lg border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                type="button"
                                                disabled={submitting}
                                                onClick={handleCompleteSubmit}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                                            >
                                                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                                Complete Inspection
                                            </button>
                                        </div>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/35 p-3.5 text-xs sm:grid-cols-3 lg:grid-cols-5">
                                        {persistedRun!.inspection_type === "fqc" && (
                                            <div>
                                                <dt className="text-[11px] text-muted-foreground">
                                                    Verified Good / Bad
                                                </dt>
                                                <dd className="font-semibold tabular-nums">
                                                    <span className="text-emerald-600 dark:text-emerald-400">
                                                        {formatQuantity(persistedRun!.good_qty)}
                                                    </span>{" "}
                                                    /{" "}
                                                    <span className="text-destructive">
                                                        {formatQuantity(persistedRun!.bad_qty)}
                                                    </span>{" "}
                                                    {uomLabel}
                                                </dd>
                                            </div>
                                        )}
                                        <div>
                                            <dt className="text-[11px] text-muted-foreground">Disposition</dt>
                                            <dd className="font-semibold text-foreground">
                                                {persistedRun!.disposition}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[11px] text-muted-foreground">NCR Reference</dt>
                                            <dd className="font-semibold text-foreground">
                                                {persistedRun!.ncr_no || "-"}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[11px] text-muted-foreground">CAR Reference</dt>
                                            <dd className="font-semibold text-foreground">
                                                {persistedRun!.car_no || "-"}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[11px] text-muted-foreground">Approver</dt>
                                            <dd className="font-semibold text-foreground">
                                                {persistedRun!.approver_name || "-"}
                                            </dd>
                                        </div>
                                    </dl>

                                    <div className="rounded-lg border bg-background p-3 text-xs">
                                        <span className="block text-[11px] font-medium text-muted-foreground mb-1">
                                            Notes &amp; Observations
                                        </span>
                                        <p className="text-foreground whitespace-pre-wrap">
                                            {persistedRun!.notes || "-"}
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
                                        <span className="text-xs text-muted-foreground">
                                            Inspected by <strong className="text-foreground">{persistedRun!.inspector_name}</strong>{" "}
                                            on {formatInZone(persistedRun!.created_at, timeZone)}
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={onRequestLeave}
                                                className="inline-flex items-center rounded-lg border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
                                            >
                                                Back to Job Order
                                            </button>
                                            {canVoidThisRun && (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenVoidModal(persistedRun!)}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive/10 transition cursor-pointer"
                                                >
                                                    <ShieldAlert className="h-3.5 w-3.5" />
                                                    Void Record
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
};
