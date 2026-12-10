"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertTriangle,
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    ArrowUpDown,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    ExternalLink,
    History,
    Loader2,
    Play,
    RefreshCw,
    RotateCcw,
    Search,
    Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { formatInZone } from "@/lib/datetime";
import {
    ACTIVE_QA_JOB_ORDER_STATUS,
    DEFAULT_PAGE_SIZE,
    POST_INSPECTION_JOB_ORDER_STATUS,
    PRODUCTION_STAGES,
    QA_TEMPLATE_CREATION_ROUTE,
    SHIFT_OPTIONS,
    STAGE_LABEL_MAP,
    type ProductionStageCode,
} from "../constants";
import type {
    EligibleTemplateCandidate,
    InspectionRunRecord,
    JobOrderHubResponse,
    ShiftOutputItem,
} from "../types";
import { ComboboxOption, SearchableCombobox } from "../ui/searchable-combobox";
import {
    calculateSamplingPlan,
    DEFECT_CLASSES,
    formatCount,
    formatQuantity,
    isFixedSamplingMode,
} from "../utils/iso2859";

interface StartInspectionConfig {
    stage: ProductionStageCode;
    template: EligibleTemplateCandidate;
    yieldLedgerId: number | null;
    joRouteId: number | null;
    shiftLabel: string;
    inspectedLotQty: number;
    isManualQty: boolean;
    manualQtyReason: string;
    reinspectionOfRunId: number | null;
}

interface JobOrderHubViewProps {
    hub: JobOrderHubResponse;
    refreshing: boolean;
    reconciling: boolean;
    onBackToQueue: () => void;
    onRefresh: () => void;
    onReconcileStatus: () => Promise<void>;
    onStartInspection: (config: StartInspectionConfig) => void;
    onOpenRunRecord: (run: InspectionRunRecord) => void;
}

type HistorySortCol = "record_no" | "date" | "stage" | "qty" | "verdict" | "disposition";

const HUB_TABLE_BODY_VARIANTS = {
    hidden: {},
    visible: {
        transition: {
            staggerChildren: 0.035,
        },
    },
};

const HUB_TABLE_ROW_VARIANTS = {
    hidden: { opacity: 0, x: -24, y: -6 },
    visible: {
        opacity: 1,
        x: 0,
        y: 0,
        transition: {
            duration: 0.26,
            ease: [0.22, 1, 0.36, 1] as const,
        },
    },
};

function shiftStatusBadge(status: ShiftOutputItem["status"]): { label: string; cls: string } {
    switch (status) {
        case "accepted":
            return {
                label: "Accepted",
                cls: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
            };
        case "rejected":
            return {
                label: "Rejected",
                cls: "border-destructive/40 bg-destructive/10 text-destructive",
            };
        case "hold":
            return {
                label: "On Hold",
                cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
            };
        case "rework":
            return {
                label: "Needs Rework",
                cls: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300",
            };
        default:
            return {
                label: "Pending Check",
                cls: "border-muted-foreground/30 bg-muted text-muted-foreground",
            };
    }
}

export const JobOrderHubView: React.FC<JobOrderHubViewProps> = ({
    hub,
    refreshing,
    reconciling,
    onBackToQueue,
    onRefresh,
    onReconcileStatus,
    onStartInspection,
    onOpenRunRecord,
}) => {
    const { jobOrder, shiftOutputs, templatesByStage, runs, routes, timeZone, isReadOnly, canReconcileStatus } = hub;

    const defaultStage: ProductionStageCode = useMemo(() => {
        if (jobOrder.initial_accepted_count === 0) return "ini";
        if (shiftOutputs.some((s) => s.status !== "accepted" && s.status !== "rejected")) return "fqc";
        return "ipqc";
    }, [jobOrder.initial_accepted_count, shiftOutputs]);

    const [activeTab, setActiveTab] = useState<"inspect" | "history">(isReadOnly ? "history" : "inspect");
    const [stage, setStage] = useState<ProductionStageCode>(defaultStage);
    const [selectedYieldId, setSelectedYieldId] = useState<number | null>(() => {
        const pending = shiftOutputs.find((s) => s.status !== "accepted");
        return pending?.ledger_id ?? shiftOutputs[0]?.ledger_id ?? null;
    });
    const [selectedRouteId, setSelectedRouteId] = useState<string>("");
    const [selectedShift, setSelectedShift] = useState<string>("");
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
    const [manualQtyInput, setManualQtyInput] = useState<string>("");
    const [manualQtyReason, setManualQtyReason] = useState<string>("");
    const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());

    // History table state
    const [histSearch, setHistSearch] = useState("");
    const [histStageFilter, setHistStageFilter] = useState("");
    const [histSortCol, setHistSortCol] = useState<HistorySortCol>("date");
    const [histSortDir, setHistSortDir] = useState<"asc" | "desc">("desc");
    const [histPage, setHistPage] = useState(1);

    const clearInvalid = (key: string) => {
        setInvalidFields((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
        });
    };

    const stageTemplates = useMemo(() => templatesByStage[stage] || [], [templatesByStage, stage]);

    const effectiveTemplate = useMemo(() => {
        if (selectedTemplateId) {
            const matched = stageTemplates.find((t) => String(t.template_id) === selectedTemplateId);
            if (matched) return matched;
        }
        return stageTemplates.length === 1 ? stageTemplates[0] : null;
    }, [stageTemplates, selectedTemplateId]);

    const selectedShiftOutput = useMemo(
        () => shiftOutputs.find((s) => s.ledger_id === selectedYieldId) || null,
        [shiftOutputs, selectedYieldId]
    );

    const needsManualQty =
        stage === "fqc" && shiftOutputs.length === 0 && jobOrder.actual_quantity_produced <= 0;

    const effectivePreviewQty = useMemo(() => {
        if (stage === "fqc") {
            if (selectedShiftOutput) return selectedShiftOutput.yield_quantity;
            if (needsManualQty) return Number(manualQtyInput) || 0;
            return jobOrder.actual_quantity_produced;
        }
        return (
            jobOrder.logged_shift_quantity ||
            jobOrder.actual_quantity_produced ||
            jobOrder.target_quantity ||
            5
        );
    }, [stage, selectedShiftOutput, needsManualQty, manualQtyInput, jobOrder]);

    const templateOptions = useMemo<ComboboxOption[]>(
        () =>
            stageTemplates.map((t) => ({
                value: String(t.template_id),
                label: `${t.document_no} · Rev ${t.revision} — ${t.template_name}`,
                description:
                    t.match_rank === "exact_product"
                        ? "Exact product template"
                        : t.match_rank === "parent_product"
                          ? "Parent product template"
                          : `Product type template (${t.product_type_name})`,
            })),
        [stageTemplates]
    );

    const shiftOptions = useMemo<ComboboxOption[]>(() => {
        const set = new Set<string>(SHIFT_OPTIONS);
        for (const s of shiftOutputs) {
            if (s.shift_name && s.shift_name !== "-") set.add(s.shift_name);
        }
        return [...set].map((label) => ({ value: label, label }));
    }, [shiftOutputs]);

    const routeOptions = useMemo<ComboboxOption[]>(
        () => [
            { value: "", label: "General (No specific route step)" },
            ...routes.map((r) => ({
                value: String(r.jo_route_id),
                label: `Step ${r.sequence_order}: ${r.operation_name}`,
                description: r.work_center_name,
            })),
        ],
        [routes]
    );

    const samplingPreviewSummary = useMemo(() => {
        if (!effectiveTemplate || effectivePreviewQty <= 0) return null;
        const isFixed = isFixedSamplingMode(effectiveTemplate.sampling.sampling_mode, stage);
        if (isFixed) {
            const p = calculateSamplingPlan(effectiveTemplate.sampling, "Major", effectivePreviewQty, stage);
            return `Fixed check: inspect ${formatCount(p.sampleSize)} piece${p.sampleSize === 1 ? "" : "s"} across every characteristic (zero defects allowed).`;
        }
        const allParams = effectiveTemplate.sections.flatMap((s) => s.parameters);
        const parts = DEFECT_CLASSES.filter((cls) => allParams.some((p) => p.defect_class === cls)).map((cls) => {
            const p = calculateSamplingPlan(effectiveTemplate.sampling, cls, effectivePreviewQty, stage);
            return `${cls}: ${p.isFullLot ? `All (${formatCount(p.sampleSize)})` : formatCount(p.sampleSize)} units (max ${p.ac} defect${p.ac === 1 ? "" : "s"} allowed)`;
        });
        return parts.length > 0 ? parts.join(" · ") : "No characteristics defined on this template.";
    }, [effectiveTemplate, effectivePreviewQty, stage]);

    const handleStageSelect = (nextStage: ProductionStageCode) => {
        setStage(nextStage);
        setSelectedTemplateId("");
        setInvalidFields(new Set());
    };

    const handleQuickInspectShift = (item: ShiftOutputItem) => {
        setStage("fqc");
        setSelectedYieldId(item.ledger_id);
        setSelectedShift(item.shift_name !== "-" ? item.shift_name : "");
        setActiveTab("inspect");
        setInvalidFields(new Set());
    };

    const handleStart = () => {
        const missing = new Set<string>();
        if (!effectiveTemplate) missing.add("template");

        let qty = effectivePreviewQty;
        let reinspectionOfRunId: number | null = null;
        let resolvedShift = selectedShift.trim();

        if (stage === "fqc") {
            if (shiftOutputs.length > 0) {
                if (!selectedShiftOutput) {
                    missing.add("shift_output");
                } else {
                    if (selectedShiftOutput.status === "accepted") {
                        toast.error(
                            "This shift output already has an accepted Final Check. Void it from Inspection History first if a correction is needed."
                        );
                        return;
                    }
                    qty = selectedShiftOutput.yield_quantity;
                    resolvedShift = selectedShiftOutput.shift_name !== "-" ? selectedShiftOutput.shift_name : "";
                    if (selectedShiftOutput.latest_final_run_id) {
                        reinspectionOfRunId = selectedShiftOutput.latest_final_run_id;
                    }
                }
            } else if (needsManualQty) {
                const parsed = Number(manualQtyInput);
                if (!manualQtyInput.trim() || !Number.isFinite(parsed) || parsed <= 0) {
                    missing.add("manual_qty");
                }
                if (!manualQtyReason.trim()) {
                    missing.add("manual_qty_reason");
                }
                qty = parsed;
            }
        } else {
            if (!resolvedShift) missing.add("shift");
        }

        if (missing.size > 0) {
            setInvalidFields(missing);
            toast.error("Please complete the highlighted required fields before starting the inspection.");
            return;
        }

        if (!effectiveTemplate) return;

        onStartInspection({
            stage,
            template: effectiveTemplate,
            yieldLedgerId: stage === "fqc" ? selectedShiftOutput?.ledger_id ?? null : null,
            joRouteId: selectedRouteId ? Number(selectedRouteId) : null,
            shiftLabel: resolvedShift,
            inspectedLotQty: qty,
            isManualQty: needsManualQty,
            manualQtyReason: needsManualQty ? manualQtyReason.trim() : "",
            reinspectionOfRunId,
        });
    };

    // Inspection History filtering & sorting
    const filteredHistory = useMemo(() => {
        const q = histSearch.trim().toLowerCase();
        const list = runs.filter((r) => {
            if (histStageFilter && r.inspection_type !== histStageFilter) return false;
            if (!q) return true;
            const hay = [
                r.record_no,
                r.template_doc_no,
                r.template_name_snapshot,
                r.disposition,
                r.ncr_no || "",
                r.inspector_name,
                r.shift_label || "",
            ]
                .join(" ")
                .toLowerCase();
            return hay.includes(q);
        });

        const dir = histSortDir === "asc" ? 1 : -1;
        return [...list].sort((a, b) => {
            switch (histSortCol) {
                case "record_no":
                    return dir * a.record_no.localeCompare(b.record_no, undefined, { numeric: true });
                case "date":
                    return dir * (a.created_at || "").localeCompare(b.created_at || "");
                case "stage":
                    return dir * a.inspection_type.localeCompare(b.inspection_type);
                case "qty":
                    return dir * (a.inspected_lot_qty - b.inspected_lot_qty);
                case "verdict":
                    return dir * a.sampling_result.localeCompare(b.sampling_result);
                case "disposition":
                    return dir * a.disposition.localeCompare(b.disposition);
            }
        });
    }, [runs, histSearch, histStageFilter, histSortCol, histSortDir]);

    const histTotalPages = Math.max(1, Math.ceil(filteredHistory.length / DEFAULT_PAGE_SIZE));
    const histSafePage = Math.min(histPage, histTotalPages);
    const histPageRows = useMemo(() => {
        const start = (histSafePage - 1) * DEFAULT_PAGE_SIZE;
        return filteredHistory.slice(start, start + DEFAULT_PAGE_SIZE);
    }, [filteredHistory, histSafePage]);

    const toggleHistSort = (col: HistorySortCol) => {
        if (histSortCol === col) setHistSortDir((d) => (d === "asc" ? "desc" : "asc"));
        else {
            setHistSortCol(col);
            setHistSortDir("desc");
        }
        setHistPage(1);
    };

    const renderHistSortIcon = (col: HistorySortCol) => {
        if (histSortCol !== col) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
        return histSortDir === "asc" ? (
            <ArrowUp className="h-3 w-3 text-primary" />
        ) : (
            <ArrowDown className="h-3 w-3 text-primary" />
        );
    };

    const totalInspectedQty = jobOrder.verified_good_qty + jobOrder.verified_bad_qty;
    const qtyMismatchWarning =
        jobOrder.actual_quantity_produced > 0 &&
        totalInspectedQty > 0 &&
        Math.abs(totalInspectedQty - jobOrder.actual_quantity_produced) > 0.0001;

    const uomLabel = jobOrder.uom_shortcut !== "-" ? jobOrder.uom_shortcut : "";

    return (
        <motion.div
            key={`hub-${jobOrder.job_order_id}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-4"
        >
            {/* Top Navigation & Summary Header */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <button
                            type="button"
                            onClick={onBackToQueue}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted transition cursor-pointer shrink-0"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            All Job Orders
                        </button>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-lg font-bold tracking-tight text-foreground">
                                    {jobOrder.job_order_no}
                                </h1>
                                <span className="inline-flex items-center rounded-full border bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                                    {jobOrder.status}
                                </span>
                                {isReadOnly && (
                                    <span className="inline-flex items-center rounded-full border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                        Read-Only View
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-muted-foreground truncate">
                                {jobOrder.product_description} · {jobOrder.product_type_name}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        disabled={refreshing}
                        onClick={onRefresh}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                </div>

                {/* Metadata Grid */}
                <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/35 p-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                    <div>
                        <dt className="text-[11px] font-medium text-muted-foreground">Branch</dt>
                        <dd className="font-semibold text-foreground">{jobOrder.branch_name}</dd>
                    </div>
                    <div>
                        <dt className="text-[11px] font-medium text-muted-foreground">Work Center / Line</dt>
                        <dd className="font-semibold text-foreground">
                            {jobOrder.work_center_name}
                            {jobOrder.production_line_name ? ` (${jobOrder.production_line_name})` : ""}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[11px] font-medium text-muted-foreground">Target Quantity</dt>
                        <dd className="font-semibold tabular-nums text-foreground">
                            {formatQuantity(jobOrder.target_quantity)} {uomLabel}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[11px] font-medium text-muted-foreground">Logged Shift Output</dt>
                        <dd className="font-semibold tabular-nums text-foreground">
                            {formatQuantity(jobOrder.logged_shift_quantity)} {uomLabel}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[11px] font-medium text-muted-foreground">Verified Good / Bad</dt>
                        <dd className="font-semibold tabular-nums text-foreground">
                            <span className="text-emerald-600 dark:text-emerald-400">
                                {formatQuantity(jobOrder.verified_good_qty)}
                            </span>{" "}
                            /{" "}
                            <span className="text-destructive">{formatQuantity(jobOrder.verified_bad_qty)}</span>{" "}
                            {uomLabel}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[11px] font-medium text-muted-foreground">Start · Due</dt>
                        <dd className="font-semibold tabular-nums text-foreground">
                            {jobOrder.start_date || "-"} ·{" "}
                            <span className={jobOrder.is_overdue ? "text-destructive" : ""}>
                                {jobOrder.end_date || "-"}
                            </span>
                        </dd>
                    </div>
                </dl>

                {/* Warning & Reconcile Banners */}
                {!isReadOnly && jobOrder.status !== ACTIVE_QA_JOB_ORDER_STATUS && (
                    <div className="flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-300">
                        <Sparkles className="h-4 w-4 shrink-0" />
                        <span>
                            This Job Order is currently <strong>{jobOrder.status}</strong>. You can run Initial,
                            In-Process, and Final checks now; status will move to{" "}
                            <strong>{POST_INSPECTION_JOB_ORDER_STATUS}</strong> automatically once it reaches{" "}
                            <strong>{ACTIVE_QA_JOB_ORDER_STATUS}</strong>.
                        </span>
                    </div>
                )}

                {qtyMismatchWarning && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                            Verified inspected quantity ({formatQuantity(totalInspectedQty)} {uomLabel}) differs from
                            recorded produced quantity ({formatQuantity(jobOrder.actual_quantity_produced)} {uomLabel}).
                            Review shift outputs before downstream allocation.
                        </span>
                    </div>
                )}

                {canReconcileStatus && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
                        <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>
                                All Final Checks are complete. Status update to{" "}
                                <strong>{POST_INSPECTION_JOB_ORDER_STATUS}</strong> is pending.
                            </span>
                        </div>
                        <button
                            type="button"
                            disabled={reconciling}
                            onClick={onReconcileStatus}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer"
                        >
                            {reconciling ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            Retry Status Update
                        </button>
                    </div>
                )}
            </div>

            {/* Sub-Tabs */}
            <div className="flex items-center gap-1 border-b">
                {!isReadOnly && (
                    <button
                        type="button"
                        onClick={() => setActiveTab("inspect")}
                        className={`relative px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                            activeTab === "inspect"
                                ? "text-foreground"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        Run Inspection
                        {activeTab === "inspect" && (
                            <motion.div
                                layoutId="hub-tab-indicator"
                                className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                            />
                        )}
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={`relative inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                        activeTab === "history"
                            ? "text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                    <History className="h-3.5 w-3.5" />
                    Inspection History ({runs.length})
                    {activeTab === "history" && (
                        <motion.div
                            layoutId="hub-tab-indicator"
                            className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                        />
                    )}
                </button>
            </div>

            {/* Tab Content */}
            <AnimatePresence mode="wait">
                {activeTab === "inspect" && !isReadOnly ? (
                    <motion.div
                        key="hub-tab-inspect"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16 }}
                        className="space-y-4"
                    >
                        {/* Shift Outputs Card */}
                        <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h2 className="text-sm font-bold text-foreground">
                                        Logged Shift Outputs
                                    </h2>
                                    <p className="text-xs text-muted-foreground">
                                        Final Check verifies good and bad quantities for each logged shift output.
                                    </p>
                                </div>
                                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                                    {jobOrder.inspected_yield_rows} of {shiftOutputs.length} checked
                                </span>
                            </div>

                            {shiftOutputs.length === 0 ? (
                                <div className="rounded-lg border border-dashed bg-muted/20 p-4 text-xs text-muted-foreground">
                                    No committed shift output rows were logged for this Job Order yet. You can run
                                    Initial or In-Process checks, or select <strong>Final Check</strong> below to enter
                                    a manual inspected quantity with a reason.
                                </div>
                            ) : (
                                <div className="overflow-x-auto rounded-lg border">
                                    <table className="w-full min-w-[820px] table-fixed border-collapse text-xs">
                                        <colgroup>
                                            <col className="w-[16%]" />
                                            <col className="w-[14%]" />
                                            <col className="w-[18%]" />
                                            <col className="w-[13%]" />
                                            <col className="w-[13%]" />
                                            <col className="w-[15%]" />
                                            <col className="w-[11%]" />
                                        </colgroup>
                                        <thead>
                                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                <th className="px-3 py-2">Shift</th>
                                                <th className="px-3 py-2">Production Date</th>
                                                <th className="px-3 py-2">Work Center</th>
                                                <th className="px-3 py-2 text-right">Logged Qty</th>
                                                <th className="px-3 py-2 text-right">Good / Bad</th>
                                                <th className="px-3 py-2">Final Check</th>
                                                <th className="px-3 py-2 text-right">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {shiftOutputs.map((item, idx) => {
                                                const badge = shiftStatusBadge(item.status);
                                                const isSelected =
                                                    stage === "fqc" && selectedYieldId === item.ledger_id;
                                                return (
                                                    <motion.tr
                                                        key={item.ledger_id}
                                                        initial={{ opacity: 0, x: -12, y: -6 }}
                                                        animate={{ opacity: 1, x: 0, y: 0 }}
                                                        transition={{
                                                            duration: 0.22,
                                                            ease: [0.22, 1, 0.36, 1],
                                                            delay: Math.min(idx * 0.028, 0.24),
                                                        }}
                                                        className={isSelected ? "bg-primary/5" : "hover:bg-muted/30"}
                                                    >
                                                        <td className="px-3 py-2.5 font-semibold text-foreground">
                                                            {item.shift_name}
                                                            {item.lot_number && (
                                                                <span className="block text-[11px] font-normal text-muted-foreground">
                                                                    Ref: {item.lot_number}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-2.5 tabular-nums text-muted-foreground">
                                                            {item.production_date ||
                                                                formatInZone(item.logged_at, timeZone)}
                                                        </td>
                                                        <td className="px-3 py-2.5 text-muted-foreground">
                                                            {item.work_center_name}
                                                        </td>
                                                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                                                            {formatQuantity(item.yield_quantity)} {uomLabel}
                                                        </td>
                                                        <td className="px-3 py-2.5 text-right tabular-nums">
                                                            {item.latest_good_qty !== null ? (
                                                                <>
                                                                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                                                        {formatQuantity(item.latest_good_qty)}
                                                                    </span>{" "}
                                                                    /{" "}
                                                                    <span className="font-semibold text-destructive">
                                                                        {formatQuantity(item.latest_bad_qty)}
                                                                    </span>
                                                                </>
                                                            ) : (
                                                                "-"
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-2.5">
                                                            <span
                                                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                                                            >
                                                                {badge.label}
                                                            </span>
                                                            {item.status === "hold" && item.latest_inspected_at && (
                                                                <span className="mt-0.5 flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-300">
                                                                    <Clock className="h-3 w-3" />
                                                                    Held since{" "}
                                                                    {formatInZone(item.latest_inspected_at, timeZone)}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-2.5 text-right">
                                                            {item.status === "accepted" ? (
                                                                <span className="text-[11px] text-muted-foreground">
                                                                    Completed
                                                                </span>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleQuickInspectShift(item)}
                                                                    className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/5 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
                                                                >
                                                                    {item.status === "pending"
                                                                        ? "Inspect"
                                                                        : "Re-inspect"}
                                                                </button>
                                                            )}
                                                        </td>
                                                    </motion.tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>

                        {/* Flexible 3-Stage Stepper & Setup */}
                        <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-4">
                            <div>
                                <h2 className="text-sm font-bold text-foreground">
                                    1. Choose Inspection Stage <span className="text-destructive">*</span>
                                </h2>
                                <p className="text-xs text-muted-foreground">
                                    Initial Check is recommended first, but you can run any stage directly as needed.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                                {PRODUCTION_STAGES.map((st) => {
                                    const active = stage === st.code;
                                    const stageCount =
                                        st.code === "ini"
                                            ? jobOrder.initial_accepted_count
                                            : st.code === "ipqc"
                                              ? jobOrder.in_process_count
                                              : jobOrder.final_count;
                                    const templateCount = (templatesByStage[st.code] || []).length;
                                    return (
                                        <button
                                            key={st.code}
                                            type="button"
                                            onClick={() => handleStageSelect(st.code)}
                                            className={`relative rounded-xl border p-3.5 text-left transition cursor-pointer ${
                                                active
                                                    ? "border-primary bg-primary/5 ring-1 ring-primary shadow-2xs"
                                                    : "bg-background hover:bg-muted/40"
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className={`flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold ${
                                                            active
                                                                ? "border-primary bg-primary text-primary-foreground"
                                                                : "border-muted-foreground/40 text-muted-foreground"
                                                        }`}
                                                    >
                                                        {st.stepNumber}
                                                    </span>
                                                    <span className="text-xs font-bold text-foreground">
                                                        {st.title}
                                                    </span>
                                                </div>
                                                {st.recommendedFirst && jobOrder.initial_accepted_count === 0 && (
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                        <Sparkles className="h-2.5 w-2.5" />
                                                        Suggested
                                                    </span>
                                                )}
                                            </div>
                                            <p className="mt-1.5 text-[11px] text-muted-foreground leading-relaxed">
                                                {st.description}
                                            </p>
                                            <div className="mt-2.5 flex items-center justify-between text-[11px] font-medium">
                                                <span className="text-foreground">
                                                    {st.code === "ini"
                                                        ? stageCount > 0
                                                            ? `${stageCount} accepted`
                                                            : "Not yet recorded"
                                                        : `${stageCount} recorded`}
                                                </span>
                                                <span className="text-muted-foreground">
                                                    {templateCount} template{templateCount === 1 ? "" : "s"}
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Stage Configuration Form */}
                            <div className="space-y-3 pt-2 border-t">
                                <h3 className="text-xs font-bold text-foreground">
                                    2. Configure Check Details
                                </h3>

                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                                    {stage === "fqc" ? (
                                        shiftOutputs.length > 0 ? (
                                            <div className="space-y-1">
                                                <label className="block text-xs font-medium text-muted-foreground">
                                                    Shift Output to Inspect <span className="text-destructive">*</span>
                                                </label>
                                                <SearchableCombobox
                                                    value={selectedYieldId ? String(selectedYieldId) : ""}
                                                    options={shiftOutputs
                                                        .filter((s) => s.status !== "accepted")
                                                        .map((s) => ({
                                                            value: String(s.ledger_id),
                                                            label: `${s.shift_name} · ${formatQuantity(s.yield_quantity)} ${uomLabel}`,
                                                            description: `${s.production_date || "-"} · ${shiftStatusBadge(s.status).label}`,
                                                        }))}
                                                    placeholder="Choose a shift output..."
                                                    searchPlaceholder="Search shift outputs..."
                                                    emptyText="All shift outputs are already accepted."
                                                    invalid={invalidFields.has("shift_output")}
                                                    onChange={(val) => {
                                                        setSelectedYieldId(val ? Number(val) : null);
                                                        clearInvalid("shift_output");
                                                    }}
                                                />
                                            </div>
                                        ) : needsManualQty ? (
                                            <>
                                                <div className="space-y-1">
                                                    <label className="block text-xs font-medium text-muted-foreground">
                                                        Manual Inspected Quantity ({uomLabel || "units"}){" "}
                                                        <span className="text-destructive">*</span>
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={0.0001}
                                                        step="any"
                                                        value={manualQtyInput}
                                                        onFocus={(e) => e.target.select()}
                                                        onClick={(e) => e.currentTarget.select()}
                                                        onChange={(e) => {
                                                            setManualQtyInput(e.target.value);
                                                            clearInvalid("manual_qty");
                                                        }}
                                                        placeholder="Enter quantity to inspect"
                                                        className={`h-9 w-full rounded-lg border bg-background px-3 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidFields.has("manual_qty")
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <label className="block text-xs font-medium text-muted-foreground">
                                                        Reason for Manual Quantity{" "}
                                                        <span className="text-destructive">*</span>
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={manualQtyReason}
                                                        onChange={(e) => {
                                                            setManualQtyReason(e.target.value);
                                                            clearInvalid("manual_qty_reason");
                                                        }}
                                                        placeholder="e.g. Shift log pending confirmation"
                                                        className={`h-9 w-full rounded-lg border bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                                            invalidFields.has("manual_qty_reason")
                                                                ? "border-destructive ring-1 ring-destructive"
                                                                : ""
                                                        }`}
                                                    />
                                                </div>
                                            </>
                                        ) : (
                                            <div className="space-y-1">
                                                <span className="block text-xs font-medium text-muted-foreground">
                                                    Produced Quantity
                                                </span>
                                                <div className="flex h-9 items-center rounded-lg border border-dashed bg-muted/40 px-3 text-xs font-bold tabular-nums">
                                                    {formatQuantity(jobOrder.actual_quantity_produced)} {uomLabel}
                                                </div>
                                            </div>
                                        )
                                    ) : (
                                        <div className="space-y-1">
                                            <label className="block text-xs font-medium text-muted-foreground">
                                                Shift <span className="text-destructive">*</span>
                                            </label>
                                            <SearchableCombobox
                                                value={selectedShift}
                                                options={shiftOptions}
                                                placeholder="Choose shift..."
                                                searchPlaceholder="Search shift..."
                                                invalid={invalidFields.has("shift")}
                                                onChange={(val) => {
                                                    setSelectedShift(val);
                                                    clearInvalid("shift");
                                                }}
                                            />
                                        </div>
                                    )}

                                    {routes.length > 0 && (
                                        <div className="space-y-1">
                                            <label className="block text-xs font-medium text-muted-foreground">
                                                Production Step (Optional)
                                            </label>
                                            <SearchableCombobox
                                                value={selectedRouteId}
                                                options={routeOptions}
                                                placeholder="General (No specific step)"
                                                searchPlaceholder="Search route steps..."
                                                onChange={setSelectedRouteId}
                                            />
                                        </div>
                                    )}

                                    <div className="space-y-1">
                                        <span className="block text-xs font-medium text-muted-foreground">
                                            Inspector (Signed-In User)
                                        </span>
                                        <div className="flex h-9 items-center rounded-lg border border-dashed bg-muted/35 px-3 text-xs font-semibold text-foreground">
                                            {hub.currentUser.full_name}
                                        </div>
                                    </div>
                                </div>

                                {/* Template Picker */}
                                {stageTemplates.length === 0 ? (
                                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-amber-500/50 bg-amber-500/5 p-3.5 text-xs">
                                        <div className="text-amber-800 dark:text-amber-300">
                                            No active <strong>{STAGE_LABEL_MAP[stage]}</strong> template found for{" "}
                                            <strong>{jobOrder.product_description}</strong> or product type{" "}
                                            <strong>{jobOrder.product_type_name}</strong>.
                                        </div>
                                        <Link
                                            href={QA_TEMPLATE_CREATION_ROUTE}
                                            className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 font-semibold text-foreground hover:bg-muted transition"
                                        >
                                            Create QA Template
                                            <ExternalLink className="h-3.5 w-3.5" />
                                        </Link>
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        <label className="block text-xs font-medium text-muted-foreground">
                                            QA Inspection Template <span className="text-destructive">*</span>
                                        </label>
                                        <SearchableCombobox
                                            value={effectiveTemplate ? String(effectiveTemplate.template_id) : ""}
                                            options={templateOptions}
                                            placeholder="Choose an inspection template..."
                                            searchPlaceholder="Search templates..."
                                            invalid={invalidFields.has("template")}
                                            contentClassName="w-[min(480px,90vw)]"
                                            onChange={(val) => {
                                                setSelectedTemplateId(val);
                                                clearInvalid("template");
                                            }}
                                        />
                                        {samplingPreviewSummary && (
                                            <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-foreground">
                                                <strong>Sampling preview:</strong> {samplingPreviewSummary}
                                            </div>
                                        )}
                                    </div>
                                )}

                                <div className="pt-2 flex items-center justify-end">
                                    <button
                                        type="button"
                                        disabled={stageTemplates.length === 0}
                                        onClick={handleStart}
                                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                                    >
                                        <Play className="h-3.5 w-3.5" />
                                        Start {STAGE_LABEL_MAP[stage]}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                ) : (
                    <motion.div
                        key="hub-tab-history"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16 }}
                        className="rounded-xl border bg-card shadow-2xs overflow-hidden"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b p-3.5">
                            <div className="relative flex-1 min-w-[220px]">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    type="search"
                                    value={histSearch}
                                    onChange={(e) => {
                                        setHistSearch(e.target.value);
                                        setHistPage(1);
                                    }}
                                    placeholder="Search record no., template, NCR, or inspector..."
                                    className="h-9 w-full rounded-lg border bg-background pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                                />
                            </div>
                            <div className="w-48">
                                <SearchableCombobox
                                    value={histStageFilter}
                                    options={[
                                        { value: "", label: "All Stages" },
                                        { value: "ini", label: "Initial Check" },
                                        { value: "ipqc", label: "In-Process Check" },
                                        { value: "fqc", label: "Final Check" },
                                    ]}
                                    placeholder="All Stages"
                                    onChange={(v) => {
                                        setHistStageFilter(v);
                                        setHistPage(1);
                                    }}
                                />
                            </div>
                        </div>

                        <div className="min-h-[340px] overflow-x-auto">
                            {histPageRows.length === 0 ? (
                                <div className="flex min-h-[340px] flex-col items-center justify-center gap-2 p-8 text-center">
                                    <History className="h-9 w-9 text-muted-foreground/40" />
                                    <h3 className="text-sm font-bold text-foreground">No inspection records yet</h3>
                                    <p className="text-xs text-muted-foreground">
                                        Completed Initial, In-Process, and Final checks appear here for review and
                                        printing.
                                    </p>
                                </div>
                            ) : (
                                <table className="w-full min-w-[960px] table-fixed border-collapse text-xs">
                                    <colgroup>
                                        <col className="w-[15%]" />
                                        <col className="w-[15%]" />
                                        <col className="w-[24%]" />
                                        <col className="w-[12%]" />
                                        <col className="w-[10%]" />
                                        <col className="w-[13%]" />
                                        <col className="w-[11%]" />
                                    </colgroup>
                                    <thead>
                                        <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleHistSort("record_no")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Record No. {renderHistSortIcon("record_no")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleHistSort("date")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Recorded At {renderHistSortIcon("date")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleHistSort("stage")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Stage &amp; Template {renderHistSortIcon("stage")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleHistSort("qty")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Qty (Good / Bad) {renderHistSortIcon("qty")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleHistSort("verdict")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Verdict {renderHistSortIcon("verdict")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleHistSort("disposition")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Disposition {renderHistSortIcon("disposition")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">Inspector</th>
                                        </tr>
                                    </thead>
                                    <motion.tbody
                                        key={`${histSafePage}|${histSortCol}|${histSortDir}|${histStageFilter}`}
                                        variants={HUB_TABLE_BODY_VARIANTS}
                                        initial="hidden"
                                        animate="visible"
                                        className="divide-y"
                                    >
                                        {histPageRows.map((run) => (
                                            <motion.tr
                                                key={`${histSortCol}-${histSortDir}-${histSafePage}-${run.run_id}`}
                                                variants={HUB_TABLE_ROW_VARIANTS}
                                                tabIndex={0}
                                                onClick={() => onOpenRunRecord(run)}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        onOpenRunRecord(run);
                                                    }
                                                }}
                                                className={`cursor-pointer hover:bg-muted/40 transition-colors ${
                                                    run.voided_at ? "opacity-65" : ""
                                                }`}
                                            >
                                                <td className="px-3.5 py-2.5 font-bold whitespace-nowrap">
                                                    <div>{run.record_no}</div>
                                                    <div className="flex flex-wrap gap-1 mt-0.5">
                                                        {run.voided_at && (
                                                            <span className="rounded bg-destructive/15 px-1.5 py-0.2 text-[10px] font-bold text-destructive">
                                                                Voided
                                                            </span>
                                                        )}
                                                        {run.superseded_by_run_id && !run.voided_at && (
                                                            <span className="rounded bg-muted px-1.5 py-0.2 text-[10px] font-semibold text-muted-foreground">
                                                                Superseded
                                                            </span>
                                                        )}
                                                        {run.is_manual_qty && (
                                                            <span className="rounded bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                                Manual Qty
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-2.5 tabular-nums text-muted-foreground whitespace-nowrap">
                                                    {formatInZone(run.created_at, timeZone)}
                                                </td>
                                                <td className="px-3.5 py-2.5">
                                                    <div className="font-semibold text-foreground">
                                                        {STAGE_LABEL_MAP[run.inspection_type]}
                                                        {run.shift_label ? ` · ${run.shift_label}` : ""}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground">
                                                        {run.template_doc_no} Rev {run.template_revision_code} ·{" "}
                                                        {run.template_name_snapshot}
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-2.5 text-right tabular-nums whitespace-nowrap">
                                                    <div className="font-semibold">
                                                        {formatQuantity(run.inspected_lot_qty)} {uomLabel}
                                                    </div>
                                                    {run.inspection_type === "fqc" && (
                                                        <div className="text-[11px] text-muted-foreground">
                                                            <span className="text-emerald-600 dark:text-emerald-400">
                                                                {formatQuantity(run.good_qty)}
                                                            </span>{" "}
                                                            /{" "}
                                                            <span className="text-destructive">
                                                                {formatQuantity(run.bad_qty)}
                                                            </span>
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                                    <span
                                                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                                            run.sampling_result === "Accept"
                                                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                : "border-destructive/40 bg-destructive/10 text-destructive"
                                                        }`}
                                                    >
                                                        {run.sampling_result}
                                                    </span>
                                                </td>
                                                <td className="px-3.5 py-2.5">
                                                    <div className="font-medium text-foreground">
                                                        {run.disposition}
                                                    </div>
                                                    {run.ncr_no && (
                                                        <div className="text-[11px] text-muted-foreground">
                                                            NCR: {run.ncr_no}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3.5 py-2.5 text-muted-foreground whitespace-nowrap">
                                                    {run.inspector_name}
                                                </td>
                                            </motion.tr>
                                        ))}
                                    </motion.tbody>
                                </table>
                            )}
                        </div>

                        {filteredHistory.length > DEFAULT_PAGE_SIZE && (
                            <div className="flex items-center justify-between border-t bg-muted/20 px-4 py-2 text-xs">
                                <span className="text-muted-foreground tabular-nums">
                                    Page {histSafePage} of {histTotalPages}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        disabled={histSafePage <= 1}
                                        onClick={() => setHistPage((p) => Math.max(1, p - 1))}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                                    >
                                        <ChevronLeft className="h-4 w-4" />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={histSafePage >= histTotalPages}
                                        onClick={() => setHistPage((p) => Math.min(histTotalPages, p + 1))}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                                    >
                                        <ChevronRight className="h-4 w-4" />
                                    </button>
                                </div>
                            </div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
};
