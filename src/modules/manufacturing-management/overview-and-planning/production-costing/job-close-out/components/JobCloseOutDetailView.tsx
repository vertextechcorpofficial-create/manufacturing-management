"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertTriangle,
    ArrowLeft,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    ExternalLink,
    FileSpreadsheet,
    FileText,
    Image as ImageIcon,
    Layers,
    Loader2,
    Printer,
    RefreshCw,
    RotateCcw,
    ShieldAlert,
    XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { formatInZone } from "@/lib/datetime";
import { PRODUCTION_STAGES } from "@/modules/manufacturing-management/shop-floor-and-quality/production-inspection/constants";
import {
    CLOSED_STATUS,
    FOR_CLOSING_STATUS,
} from "../../shared/constants";
import type {
    JobCloseOutDetailResponse,
    OutputAllocationDraft,
} from "../../shared/types";
import {
    allocationsMatchGoodQty,
    formatPeso,
    formatQty,
    round2,
    sumJournalTotals,
} from "../../shared/utils/costing-engine";
import {
    exportJobCostExcel,
    exportJobCostWord,
    openJobCostPrintWindow,
} from "../../shared/utils/export-builders";
import {
    LotBatchSelectionModal,
    type LotBatchSelectionResult,
} from "../lot-tracking/LotBatchSelectionModal";
import type { LotAllocationGroup } from "../lot-tracking/lot-tracking.types";
import { StrictReversalModal } from "./StrictReversalModal";

interface JobCloseOutDetailViewProps {
    detail: JobCloseOutDetailResponse;
    refreshing: boolean;
    closing: boolean;
    returningWip: boolean;
    reversing: boolean;
    onBack: () => void;
    onRefresh: () => void;
    onReturnWip: () => Promise<void>;
    onExecuteClose: (input: {
        shortCloseReason: string;
        remarks: string;
        allocations: OutputAllocationDraft[];
    }) => Promise<void>;
    onExecuteReverse: (confirmJobOrderNo: string, reason: string) => Promise<void>;
}

function renderVariancePill(variance: number | null) {
    if (variance === null) return <span className="text-muted-foreground">-</span>;
    if (variance === 0) return <span className="font-medium text-muted-foreground">{formatPeso(0)}</span>;
    if (variance > 0) {
        return (
            <span className="inline-flex items-center rounded bg-destructive/10 px-1.5 py-0.5 font-semibold text-destructive tabular-nums">
                U {formatPeso(variance)}
            </span>
        );
    }
    return (
        <span className="inline-flex items-center rounded bg-emerald-500/10 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
            F {formatPeso(Math.abs(variance))}
        </span>
    );
}

export const JobCloseOutDetailView: React.FC<JobCloseOutDetailViewProps> = ({
    detail,
    refreshing,
    closing,
    returningWip,
    reversing,
    onBack,
    onRefresh,
    onReturnWip,
    onExecuteClose,
    onExecuteReverse,
}) => {
    const {
        job,
        costCard,
        wipRows,
        inspectionRuns,
        evidence,
        postedAllocations,
        journalPreview,
        activeCloseRun,
        checklist,
        canClose,
        isShortClose,
        canReverse,
        timeZone,
    } = detail;

    const [allocModalOpen, setAllocModalOpen] = useState(false);
    const [reversalModalOpen, setReversalModalOpen] = useState(false);
    const [allocDrafts, setAllocDrafts] = useState<OutputAllocationDraft[]>([]);
    const [allocLotGroups, setAllocLotGroups] = useState<LotAllocationGroup[]>([]);
    const [shortCloseReason, setShortCloseReason] = useState("");
    const [closeRemarks, setCloseRemarks] = useState("");
    const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());
    const [exportingExcel, setExportingExcel] = useState(false);

    // Collapsible sections
    const [openSections, setOpenSections] = useState<Record<string, boolean>>({
        inspection: true,
        wip: wipRows.some((r) => r.needsReturn || !r.isBalanced),
        journal: true,
    });
    const toggleSection = (key: string) =>
        setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

    const isClosed = job.status === CLOSED_STATUS;
    const isForClosing = job.status === FOR_CLOSING_STATUS;
    const uom = job.uomShortcut !== "-" ? job.uomShortcut : "pcs";

    const draftedQtyList = useMemo(
        () => allocDrafts.map((d) => Number(d.quantityInput) || 0),
        [allocDrafts]
    );
    const draftedTotalQty = useMemo(
        () => draftedQtyList.reduce((s, q) => s + q, 0),
        [draftedQtyList]
    );
    const fgAllocReady = useMemo(
        () =>
            isClosed ||
            costCard.verifiedGoodQty === 0 ||
            allocationsMatchGoodQty(draftedQtyList, costCard.verifiedGoodQty),
        [isClosed, costCard.verifiedGoodQty, draftedQtyList]
    );

    const journalTotals = useMemo(() => sumJournalTotals(journalPreview), [journalPreview]);
    const unmappedJournalCount = useMemo(
        () => journalPreview.filter((l) => l.accountId === null).length,
        [journalPreview]
    );

    const handleCloseClick = async () => {
        if (!canClose) {
            toast.error("Resolve all close-out checklist blockers first.");
            return;
        }
        const bad = new Set<string>();
        if (costCard.verifiedGoodQty > 0 && !fgAllocReady) {
            bad.add("alloc");
            setInvalidFields(bad);
            toast.error("Allocate all verified good units to warehouse lots before closing.");
            setAllocModalOpen(true);
            return;
        }
        if (isShortClose && !shortCloseReason.trim()) {
            bad.add("short_close_reason");
            setInvalidFields(bad);
            toast.error("Enter a written short-close reason before closing.");
            return;
        }
        setInvalidFields(new Set());
        await onExecuteClose({
            shortCloseReason: shortCloseReason.trim(),
            remarks: closeRemarks.trim(),
            allocations: allocDrafts,
        });
    };

    const handlePrint = () => {
        if (!openJobCostPrintWindow(detail)) {
            toast.error("Pop-up blocked. Allow pop-ups to open the print dialog.");
        }
    };

    const handleWord = () => {
        try {
            const f = exportJobCostWord(detail);
            toast.success(`Exported ${f}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Word.");
        }
    };

    const handleExcel = async () => {
        setExportingExcel(true);
        try {
            const f = await exportJobCostExcel(detail);
            toast.success(`Exported ${f}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel.");
        } finally {
            setExportingExcel(false);
        }
    };

    const openWipRowsCount = wipRows.filter((r) => r.needsReturn).length;

    return (
        <motion.div
            key={`detail-${job.jobOrderId}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-4"
        >
            {/* Top Header Bar */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <button
                            type="button"
                            onClick={onBack}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted transition cursor-pointer shrink-0"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            All Job Orders
                        </button>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-lg font-bold tracking-tight text-foreground">{job.jobOrderNo}</h1>
                                <span
                                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                        isClosed
                                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                            : isForClosing
                                              ? "border-primary/40 bg-primary/10 text-primary"
                                              : "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                                    }`}
                                >
                                    {job.status}
                                </span>
                                {activeCloseRun && (
                                    <span className="inline-flex items-center rounded-full border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                                        {activeCloseRun.closeNo}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-muted-foreground truncate">
                                {job.productDescription} · {job.branchName} · PAS 2 / IAS 2 Inventories ¶10–16 Cost of Conversion
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            disabled={refreshing}
                            onClick={onRefresh}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                        >
                            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                            Refresh
                        </button>
                        <button
                            type="button"
                            onClick={handlePrint}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                        >
                            <Printer className="h-3.5 w-3.5" />
                            Print / PDF
                        </button>
                        <button
                            type="button"
                            onClick={handleWord}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted transition cursor-pointer"
                        >
                            <FileText className="h-3.5 w-3.5" />
                            Word
                        </button>
                        <button
                            type="button"
                            disabled={exportingExcel}
                            onClick={handleExcel}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                        >
                            {exportingExcel ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
                            Excel
                        </button>
                    </div>
                </div>

                {!isForClosing && !isClosed && (
                    <div className="flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-300">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                            Live Cost Preview (read-only): this Job Order is currently <strong>{job.status}</strong>.
                            Finish production and complete Final Check in <strong>Production Inspection</strong> to advance it to{" "}
                            <strong>{FOR_CLOSING_STATUS}</strong>.
                        </span>
                    </div>
                )}

                {isClosed && activeCloseRun && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                        <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>
                                Closed via <strong>{activeCloseRun.closeNo}</strong> by{" "}
                                <strong>{activeCloseRun.closedByName}</strong> on{" "}
                                {formatInZone(activeCloseRun.closedAt, timeZone)}.
                                {activeCloseRun.isShortClose && activeCloseRun.shortCloseReason
                                    ? ` Short-close reason: "${activeCloseRun.shortCloseReason}"`
                                    : ""}
                            </span>
                        </div>
                    </div>
                )}
            </div>

            {/* 6-Tile KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                    <div className="text-xl font-extrabold tabular-nums text-foreground">
                        {formatQty(costCard.producedQty)}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                        Units Produced (Good + Bad)
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                    <div className="text-xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatQty(costCard.verifiedGoodQty)}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                        Verified Good ({isClosed ? "Posted to FG" : "For FG"})
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                    <div className="text-xl font-extrabold tabular-nums text-foreground">
                        {formatPeso(costCard.standardCostPerUnit)}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                        Standard Cost / {uom}
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                    <div
                        className={`text-xl font-extrabold tabular-nums ${
                            costCard.actualCostPerGoodUnit !== null &&
                            costCard.standardCostPerUnit !== null &&
                            costCard.actualCostPerGoodUnit > costCard.standardCostPerUnit
                                ? "text-destructive"
                                : "text-foreground"
                        }`}
                    >
                        {formatPeso(costCard.actualCostPerGoodUnit)}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                        Actual Cost / Good {uom}
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                    <div className="text-xl font-extrabold tabular-nums text-foreground">
                        {formatPeso(costCard.openWipBalance)}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                        Open WIP Balance
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                    <div
                        className={`text-xl font-extrabold tabular-nums ${
                            costCard.idleCapacityExpensed > 0 ? "text-destructive" : "text-foreground"
                        }`}
                    >
                        {formatPeso(costCard.idleCapacityExpensed)}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                        Idle Capacity Expensed
                    </div>
                </div>
            </div>

            {/* PAS 2 / IAS 2 Job Cost Card */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-bold text-foreground">Job Cost Card (PAS 2 / IAS 2)</h2>
                        <p className="text-xs text-muted-foreground">
                            Actual cost per good unit is capitalized into Finished Goods inventory; standard cost is shown for variance analysis.
                        </p>
                    </div>
                    {!costCard.isCostComplete && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" />
                            {costCard.missingInputs.length} missing cost input(s)
                        </span>
                    )}
                </div>

                {costCard.missingInputs.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                        <p className="font-semibold">Incomplete cost inputs detected:</p>
                        <ul className="list-disc pl-5">
                            {costCard.missingInputs.slice(0, 5).map((m, idx) => (
                                <li key={idx}>{m}</li>
                            ))}
                        </ul>
                    </div>
                )}

                <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full min-w-[720px] table-fixed border-collapse text-xs">
                        <colgroup>
                            <col className="w-[46%]" />
                            <col className="w-[18%]" />
                            <col className="w-[18%]" />
                            <col className="w-[18%]" />
                        </colgroup>
                        <thead>
                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                <th className="px-3.5 py-2.5">Cost Element</th>
                                <th className="px-3.5 py-2.5 text-right">Standard for Good Output</th>
                                <th className="px-3.5 py-2.5 text-right">Actual</th>
                                <th className="px-3.5 py-2.5 text-right">Variance</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {costCard.elements.map((el) => (
                                <React.Fragment key={el.key}>
                                    <tr className="bg-background">
                                        <td className="px-3.5 py-2.5">
                                            <div className="font-bold text-foreground">{el.label}</div>
                                            <div className="text-[11px] text-muted-foreground">{el.subtitle}</div>
                                        </td>
                                        <td className="px-3.5 py-2.5 text-right tabular-nums font-medium">
                                            {formatPeso(el.standardCost)}
                                        </td>
                                        <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold">
                                            {formatPeso(el.actualCost)}
                                        </td>
                                        <td className="px-3.5 py-2.5 text-right">{renderVariancePill(el.variance)}</td>
                                    </tr>
                                    {el.subBreakdown && (
                                        <>
                                            <tr className="bg-muted/15 text-[11px]">
                                                <td className="py-1.5 pl-8 pr-3 text-muted-foreground">
                                                    of which price (actual lot cost vs standard BOM)
                                                </td>
                                                <td />
                                                <td />
                                                <td className="px-3.5 py-1.5 text-right">
                                                    {renderVariancePill(el.subBreakdown.priceVariance)}
                                                </td>
                                            </tr>
                                            <tr className="bg-muted/15 text-[11px]">
                                                <td className="py-1.5 pl-8 pr-3 text-muted-foreground">
                                                    of which usage (actual consumed vs theoretical BOM)
                                                </td>
                                                <td />
                                                <td />
                                                <td className="px-3.5 py-1.5 text-right">
                                                    {renderVariancePill(el.subBreakdown.usageVariance)}
                                                </td>
                                            </tr>
                                            <tr className="bg-muted/15 text-[11px]">
                                                <td className="py-1.5 pl-8 pr-3 text-muted-foreground">
                                                    of which yield (actual vs standard {costCard.spoilage.expectedYieldPct}% yield)
                                                </td>
                                                <td />
                                                <td />
                                                <td className="px-3.5 py-1.5 text-right">
                                                    {renderVariancePill(el.subBreakdown.yieldVariance)}
                                                </td>
                                            </tr>
                                        </>
                                    )}
                                </React.Fragment>
                            ))}
                            <tr className="bg-muted/40 font-bold">
                                <td className="px-3.5 py-3 text-foreground">Total Production Cost</td>
                                <td className="px-3.5 py-3 text-right tabular-nums">
                                    {formatPeso(costCard.totalStandardCost)}
                                </td>
                                <td className="px-3.5 py-3 text-right tabular-nums">
                                    {formatPeso(costCard.totalActualCost)}
                                </td>
                                <td className="px-3.5 py-3 text-right">{renderVariancePill(costCard.totalVariance)}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Spoilage & Downtime Cards */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                    <h3 className="text-sm font-bold text-foreground">Spoilage (IAS 2 ¶16)</h3>
                    <dl className="divide-y text-xs">
                        <div className="flex items-center justify-between py-2">
                            <dt className="text-muted-foreground">
                                Normal loss allowance ({costCard.spoilage.normalLossAllowancePct}%)
                            </dt>
                            <dd className="font-semibold tabular-nums">
                                {formatQty(costCard.spoilage.normalLossAllowanceQty)} {uom}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between py-2">
                            <dt className="text-muted-foreground">QA verified bad + shift scrap</dt>
                            <dd className="font-semibold tabular-nums">
                                {formatQty(costCard.spoilage.qaBadQty)} + {formatQty(costCard.spoilage.shiftScrapQty)} {uom}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between py-2">
                            <dt className="font-semibold text-foreground">Abnormal spoilage, expensed at close</dt>
                            <dd
                                className={`font-bold tabular-nums ${
                                    costCard.spoilage.abnormalSpoilageQty > 0 ? "text-destructive" : "text-foreground"
                                }`}
                            >
                                {formatQty(costCard.spoilage.abnormalSpoilageQty)} {uom} (
                                {formatPeso(costCard.spoilage.abnormalSpoilageCost)})
                            </dd>
                        </div>
                    </dl>
                    <p className="text-[11px] text-muted-foreground">
                        Normal spoilage stays in the cost of good units; abnormal waste is expensed at close. Bad units are handed off to the Bad Disposition module (not allocated to FG lots).
                    </p>
                </div>

                <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-3">
                    <h3 className="text-sm font-bold text-foreground">Downtime &amp; Idle Capacity (IAS 2 ¶13)</h3>
                    <dl className="divide-y text-xs">
                        <div className="flex items-center justify-between py-2">
                            <dt className="text-muted-foreground">Breakdown time posted ({costCard.downtime.incidentsCount} incident{costCard.downtime.incidentsCount === 1 ? "" : "s"})</dt>
                            <dd className="font-semibold tabular-nums">{costCard.downtime.postedBreakdownMinutes} min</dd>
                        </div>
                        <div className="flex items-center justify-between py-2">
                            <dt className="text-muted-foreground">Work center overhead rate</dt>
                            <dd className="font-semibold tabular-nums">
                                {costCard.downtime.stationHourlyRate !== null
                                    ? `${formatPeso(costCard.downtime.stationHourlyRate)} / hr`
                                    : "-"}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between py-2">
                            <dt className="font-semibold text-foreground">Idle capacity cost expensed</dt>
                            <dd
                                className={`font-bold tabular-nums ${
                                    costCard.downtime.idleCapacityCost > 0 ? "text-destructive" : "text-foreground"
                                }`}
                            >
                                {formatPeso(costCard.downtime.idleCapacityCost)}
                            </dd>
                        </div>
                    </dl>
                    <p className="text-[11px] text-muted-foreground">
                        Overhead not absorbed due to machine breakdowns is expensed in the period, not added to inventory cost.
                    </p>
                </div>
            </div>

            {/* Collapsible Production Inspection Results & Evidence */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <button
                    type="button"
                    onClick={() => toggleSection("inspection")}
                    className="flex w-full items-center justify-between bg-muted/35 px-4 py-3 text-left hover:bg-muted/55 transition cursor-pointer"
                >
                    <div className="flex items-center gap-2">
                        {openSections.inspection ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                            Production Inspection Results &amp; Evidence ({inspectionRuns.length} run{inspectionRuns.length === 1 ? "" : "s"} · {evidence.length} file{evidence.length === 1 ? "" : "s"})
                        </span>
                    </div>
                </button>
                <AnimatePresence initial={false}>
                    {openSections.inspection && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.18 }}
                            className="overflow-hidden p-4 space-y-4"
                        >
                            {inspectionRuns.length === 0 ? (
                                <p className="text-xs text-muted-foreground">
                                    No active Production Inspection runs recorded for this Job Order yet.
                                </p>
                            ) : (
                                <div className="overflow-x-auto rounded-lg border">
                                    <table className="w-full min-w-[780px] table-fixed border-collapse text-xs">
                                        <colgroup>
                                            <col className="w-[16%]" />
                                            <col className="w-[14%]" />
                                            <col className="w-[15%]" />
                                            <col className="w-[16%]" />
                                            <col className="w-[13%]" />
                                            <col className="w-[14%]" />
                                            <col className="w-[12%]" />
                                        </colgroup>
                                        <thead>
                                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                                <th className="px-3 py-2">Record No.</th>
                                                <th className="px-3 py-2">Stage</th>
                                                <th className="px-3 py-2">Shift</th>
                                                <th className="px-3 py-2 text-right">Good / Bad</th>
                                                <th className="px-3 py-2">Verdict</th>
                                                <th className="px-3 py-2">Disposition</th>
                                                <th className="px-3 py-2">Inspector</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {inspectionRuns.map((r) => (
                                                <tr key={r.runId}>
                                                    <td className="px-3 py-2 font-mono font-semibold">{r.recordNo}</td>
                                            <td className="px-3 py-2">
                                                {PRODUCTION_STAGES.find((stage) => stage.code === r.stageCode)?.title ?? (r.stageCode || "—")}
                                            </td>
                                                    <td className="px-3 py-2 truncate">{r.shiftLabel}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums">
                                                        {r.stageCode === "fqc" ? (
                                                            <>
                                                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                                                    {formatQty(r.goodQty)}
                                                                </span>{" "}
                                                                /{" "}
                                                                <span className="font-semibold text-destructive">
                                                                    {formatQty(r.badQty)}
                                                                </span>
                                                            </>
                                                        ) : (
                                                            "-"
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2 font-semibold">{r.samplingResult}</td>
                                                    <td className="px-3 py-2">{r.disposition}</td>
                                                    <td className="px-3 py-2 truncate text-muted-foreground">{r.inspectorName}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            {evidence.length > 0 && (
                                <div className="space-y-2">
                                    <h4 className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                                        <ImageIcon className="h-3.5 w-3.5 text-primary" />
                                        Shift &amp; QA Evidence Attachments
                                    </h4>
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                                        {evidence.map((ev) => (
                                            <a
                                                key={`${ev.source}-${ev.evidenceId}`}
                                                href={ev.fileUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="flex items-center justify-between gap-2 rounded-lg border bg-background p-2.5 text-xs hover:bg-muted/40 transition"
                                            >
                                                <div className="min-w-0">
                                                    <div className="truncate font-semibold text-foreground">
                                                        {ev.evidenceType}
                                                    </div>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {ev.shiftName}
                                                    </div>
                                                </div>
                                                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-primary" />
                                            </a>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Collapsible Raw Material WIP Reconciliation */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <button
                    type="button"
                    onClick={() => toggleSection("wip")}
                    className="flex w-full items-center justify-between bg-muted/35 px-4 py-3 text-left hover:bg-muted/55 transition cursor-pointer"
                >
                    <div className="flex items-center gap-2">
                        {openSections.wip ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                            Raw Material WIP Reconciliation ({wipRows.length} reservation{wipRows.length === 1 ? "" : "s"})
                        </span>
                    </div>
                    {openWipRowsCount > 0 && !isClosed && (
                        <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {openWipRowsCount} open WIP line{openWipRowsCount === 1 ? "" : "s"}
                        </span>
                    )}
                </button>
                <AnimatePresence initial={false}>
                    {openSections.wip && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.18 }}
                            className="overflow-hidden p-4 space-y-3"
                        >
                            {openWipRowsCount > 0 && !isClosed && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs">
                                    <span className="text-amber-800 dark:text-amber-300">
                                        {openWipRowsCount} material lot(s) still hold unused WIP ({formatPeso(costCard.openWipBalance)}). Return remaining quantities to Main Store to clear this blocker.
                                    </span>
                                    <button
                                        type="button"
                                        disabled={returningWip}
                                        onClick={onReturnWip}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 transition cursor-pointer"
                                    >
                                        {returningWip ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                                        Return Remaining WIP
                                    </button>
                                </div>
                            )}

                            {wipRows.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No material reservations logged on this Job Order.</p>
                            ) : (
                                <div className="overflow-x-auto rounded-lg border">
                                    <table className="w-full min-w-[780px] table-fixed border-collapse text-xs">
                                        <colgroup>
                                            <col className="w-[28%]" />
                                            <col className="w-[16%]" />
                                            <col className="w-[11%]" />
                                            <col className="w-[11%]" />
                                            <col className="w-[11%]" />
                                            <col className="w-[11%]" />
                                            <col className="w-[12%]" />
                                        </colgroup>
                                        <thead>
                                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                                <th className="px-3 py-2">Material</th>
                                                <th className="px-3 py-2">Batch No.</th>
                                                <th className="px-3 py-2 text-right">Issued</th>
                                                <th className="px-3 py-2 text-right">Consumed</th>
                                                <th className="px-3 py-2 text-right">Returned</th>
                                                <th className="px-3 py-2 text-right">Remaining</th>
                                                <th className="px-3 py-2 text-right">WIP Value</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {wipRows.map((w) => (
                                                <tr key={w.reservationId} className={w.needsReturn || !w.isBalanced ? "bg-amber-500/5" : ""}>
                                                    <td className="px-3 py-2 truncate font-medium">{w.productDescription}</td>
                                                    <td className="px-3 py-2 truncate font-mono text-[11px]">{w.batchNo}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums">{formatQty(w.issuedQty)}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums">{formatQty(w.consumedQty)}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums">{formatQty(w.returnedQty)}</td>
                                                    <td className={`px-3 py-2 text-right tabular-nums font-semibold ${w.needsReturn ? "text-amber-700 dark:text-amber-300" : ""}`}>
                                                        {formatQty(w.remainingWipQty)}
                                                    </td>
                                                    <td className="px-3 py-2 text-right tabular-nums">{formatPeso(w.remainingWipValue)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Finished Goods Lot & Batch Allocation Card */}
            <div
                className={`rounded-xl border bg-card p-4 shadow-2xs space-y-3 ${
                    invalidFields.has("alloc") ? "border-destructive ring-1 ring-destructive" : ""
                }`}
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                            <Layers className="h-4 w-4 text-primary" />
                            Finished Goods Lot &amp; Batch Allocation (Good Units Only)
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            Verified good output ({formatQty(costCard.verifiedGoodQty)} {uom}) is assigned to active warehouse lots with batch numbers and FEFO expiry dates.
                        </p>
                    </div>
                    {isForClosing && costCard.verifiedGoodQty > 0 && (
                        <button
                            type="button"
                            onClick={() => setAllocModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-primary bg-primary/5 px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
                        >
                            <Layers className="h-3.5 w-3.5" />
                            {allocDrafts.length > 0 ? "Edit Lot Allocation" : "Assign FG Lots & Batches"}
                        </button>
                    )}
                </div>

                {isClosed ? (
                    postedAllocations.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No FG lot allocations recorded for this closed run.</p>
                    ) : (
                        <div className="overflow-x-auto rounded-lg border">
                            <table className="w-full min-w-[740px] table-fixed border-collapse text-xs">
                                <colgroup>
                                    <col className="w-[18%]" />
                                    <col className="w-[20%]" />
                                    <col className="w-[13%]" />
                                    <col className="w-[13%]" />
                                    <col className="w-[12%]" />
                                    <col className="w-[12%]" />
                                    <col className="w-[12%]" />
                                </colgroup>
                                <thead>
                                    <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                        <th className="px-3 py-2">Lot</th>
                                        <th className="px-3 py-2">Batch No.</th>
                                        <th className="px-3 py-2">Mfg Date</th>
                                        <th className="px-3 py-2">Expiry Date</th>
                                        <th className="px-3 py-2 text-right">Quantity</th>
                                        <th className="px-3 py-2 text-right">Unit Cost</th>
                                        <th className="px-3 py-2 text-right">Total Cost</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {postedAllocations.map((a, idx) => (
                                        <tr key={a.allocationId ?? idx}>
                                            <td className="px-3 py-2 font-semibold">{a.lotNo}</td>
                                            <td className="px-3 py-2 font-mono">{a.batchNo}</td>
                                            <td className="px-3 py-2 tabular-nums">{a.manufacturingDate}</td>
                                            <td className="px-3 py-2 tabular-nums">{a.expiryDate || "-"}</td>
                                            <td className="px-3 py-2 text-right tabular-nums font-semibold">
                                                {formatQty(a.quantity)} {uom}
                                            </td>
                                            <td className="px-3 py-2 text-right tabular-nums">{formatPeso(a.unitCost, 4)}</td>
                                            <td className="px-3 py-2 text-right tabular-nums font-semibold">
                                                {formatPeso(a.totalCost)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )
                ) : allocDrafts.length === 0 ? (
                    <div className="rounded-lg border border-dashed bg-muted/20 p-4 text-xs text-muted-foreground">
                        {isForClosing
                            ? costCard.verifiedGoodQty > 0
                                ? `Click "Assign FG Lots & Batches" to allocate ${formatQty(costCard.verifiedGoodQty)} ${uom} before closing.`
                                : "Verified good output is 0 — no FG lot allocation is required."
                            : "FG lot allocation unlocks once the Job Order reaches For Closing."}
                    </div>
                ) : (
                    <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full min-w-[700px] table-fixed border-collapse text-xs">
                            <colgroup>
                                <col className="w-[20%]" />
                                <col className="w-[22%]" />
                                <col className="w-[14%]" />
                                <col className="w-[14%]" />
                                <col className="w-[15%]" />
                                <col className="w-[15%]" />
                            </colgroup>
                            <thead>
                                <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                    <th className="px-3 py-2">Lot</th>
                                    <th className="px-3 py-2">Batch No.</th>
                                    <th className="px-3 py-2">Mfg Date</th>
                                    <th className="px-3 py-2">Expiry Date</th>
                                    <th className="px-3 py-2 text-right">Quantity</th>
                                    <th className="px-3 py-2 text-right">Est. Value</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {allocDrafts.map((d) => {
                                    const q = Number(d.quantityInput) || 0;
                                    const est = round2(q * (costCard.actualCostPerGoodUnit ?? 0));
                                    return (
                                        <tr key={d.key}>
                                            <td className="px-3 py-2 font-semibold">{d.lotNo}</td>
                                            <td className="px-3 py-2 font-mono">{d.batchNo}</td>
                                            <td className="px-3 py-2 tabular-nums">{d.manufacturingDate}</td>
                                            <td className="px-3 py-2 tabular-nums">{d.expiryDate || "-"}</td>
                                            <td className="px-3 py-2 text-right tabular-nums font-semibold">
                                                {formatQty(q)} {uom}
                                            </td>
                                            <td className="px-3 py-2 text-right tabular-nums">{formatPeso(est)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Collapsible Costing Journal Preview */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <button
                    type="button"
                    onClick={() => toggleSection("journal")}
                    className="flex w-full items-center justify-between bg-muted/35 px-4 py-3 text-left hover:bg-muted/55 transition cursor-pointer"
                >
                    <div className="flex items-center gap-2">
                        {openSections.journal ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                            Costing Journal {isClosed ? "Snapshot" : "Preview"} ({journalPreview.length} lines · Balanced {formatPeso(journalTotals.totalDebit)})
                        </span>
                    </div>
                    {unmappedJournalCount > 0 && (
                        <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            {unmappedJournalCount} line(s) COA unmapped (non-blocking)
                        </span>
                    )}
                </button>
                <AnimatePresence initial={false}>
                    {openSections.journal && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.18 }}
                            className="overflow-hidden p-4"
                        >
                            {journalPreview.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No journal amounts computed yet.</p>
                            ) : (
                                <div className="overflow-x-auto rounded-lg border">
                                    <table className="w-full min-w-[700px] table-fixed border-collapse text-xs">
                                        <colgroup>
                                            <col className="w-[6%]" />
                                            <col className="w-[14%]" />
                                            <col className="w-[38%]" />
                                            <col className="w-[14%]" />
                                            <col className="w-[14%]" />
                                            <col className="w-[14%]" />
                                        </colgroup>
                                        <thead>
                                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                                <th className="px-3 py-2 text-center">#</th>
                                                <th className="px-3 py-2">GL Code</th>
                                                <th className="px-3 py-2">Account</th>
                                                <th className="px-3 py-2">Category</th>
                                                <th className="px-3 py-2 text-right">Debit</th>
                                                <th className="px-3 py-2 text-right">Credit</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {journalPreview.map((l) => (
                                                <tr key={l.lineNo}>
                                                    <td className="px-3 py-2 text-center text-muted-foreground">{l.lineNo}</td>
                                                    <td className="px-3 py-2 font-mono text-[11px]">
                                                        {l.glCode || <span className="text-muted-foreground">-</span>}
                                                    </td>
                                                    <td className="px-3 py-2 font-medium text-foreground">{l.accountLabel}</td>
                                                    <td className="px-3 py-2 text-[11px] text-muted-foreground">{l.costCategory}</td>
                                                    <td className="px-3 py-2 text-right tabular-nums font-semibold">
                                                        {l.debit > 0 ? formatPeso(l.debit) : "-"}
                                                    </td>
                                                    <td className="px-3 py-2 text-right tabular-nums font-semibold">
                                                        {l.credit > 0 ? formatPeso(l.credit) : "-"}
                                                    </td>
                                                </tr>
                                            ))}
                                            <tr className="bg-muted/35 font-bold">
                                                <td colSpan={4} className="px-3 py-2.5 text-foreground">
                                                    Journal Totals
                                                </td>
                                                <td className="px-3 py-2.5 text-right tabular-nums">
                                                    {formatPeso(journalTotals.totalDebit)}
                                                </td>
                                                <td className="px-3 py-2.5 text-right tabular-nums">
                                                    {formatPeso(journalTotals.totalCredit)}
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Close Job Order Checklist & Action Card */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs space-y-4">
                <h2 className="text-sm font-bold text-foreground">Close Job Order</h2>

                <ul className="space-y-2 text-xs">
                    {checklist.map((item) => (
                        <li key={item.key} className="flex items-start gap-2">
                            {item.passed ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                            ) : item.warningOnly ? (
                                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                            ) : (
                                <XCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
                            )}
                            <div>
                                <span
                                    className={
                                        item.passed
                                            ? "font-medium text-emerald-700 dark:text-emerald-300"
                                            : item.warningOnly
                                              ? "font-medium text-amber-700 dark:text-amber-300"
                                              : "font-medium text-destructive"
                                    }
                                >
                                    {item.label}
                                </span>
                                <span className="ml-2 text-muted-foreground">({item.detail})</span>
                            </div>
                        </li>
                    ))}
                    {!isClosed && costCard.verifiedGoodQty > 0 && (
                        <li className="flex items-start gap-2">
                            {fgAllocReady ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                            ) : (
                                <XCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
                            )}
                            <div>
                                <span
                                    className={
                                        fgAllocReady
                                            ? "font-medium text-emerald-700 dark:text-emerald-300"
                                            : "font-medium text-destructive"
                                    }
                                >
                                    Finished Goods lot allocation matches verified good output ({formatQty(draftedTotalQty)} /{" "}
                                    {formatQty(costCard.verifiedGoodQty)} {uom})
                                </span>
                            </div>
                        </li>
                    )}
                </ul>

                {isForClosing && (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 pt-2 border-t">
                        {isShortClose && (
                            <div className="space-y-1">
                                <label className="block text-xs font-semibold text-foreground">
                                    Short-Close Reason <span className="text-destructive">*</span>
                                </label>
                                <textarea
                                    rows={2}
                                    value={shortCloseReason}
                                    onChange={(e) => {
                                        setShortCloseReason(e.target.value);
                                        setInvalidFields((p) => {
                                            const n = new Set(p);
                                            n.delete("short_close_reason");
                                            return n;
                                        });
                                    }}
                                    placeholder="Explain why output is below target quantity..."
                                    className={`w-full rounded-lg border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                                        invalidFields.has("short_close_reason")
                                            ? "border-destructive ring-1 ring-destructive"
                                            : ""
                                    }`}
                                />
                            </div>
                        )}
                        <div className={`space-y-1 ${isShortClose ? "" : "md:col-span-2"}`}>
                            <label className="block text-xs font-medium text-muted-foreground">
                                Close-Out Remarks (Optional)
                            </label>
                            <textarea
                                rows={2}
                                value={closeRemarks}
                                onChange={(e) => setCloseRemarks(e.target.value)}
                                placeholder="Optional accounting or close-out notes..."
                                className="w-full rounded-lg border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                        </div>
                    </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
                    <span className="text-xs text-muted-foreground">
                        {isClosed
                            ? "This Job Order is closed. Corrections require a strict reversal."
                            : isForClosing
                              ? "Closing posts FG receipt movements, posts the balanced costing journal, and marks the Job Order Closed."
                              : "Close-Out button activates once this Job Order reaches For Closing."}
                    </span>
                    <div className="flex items-center gap-2">
                        {isForClosing && (
                            <button
                                type="button"
                                disabled={closing || !canClose}
                                onClick={handleCloseClick}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-45 transition cursor-pointer"
                            >
                                {closing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                Close Job Order &amp; Post FG Receipt
                            </button>
                        )}
                        {canReverse && activeCloseRun && (
                            <button
                                type="button"
                                disabled={reversing}
                                onClick={() => setReversalModalOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-xs font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50 transition cursor-pointer"
                            >
                                <ShieldAlert className="h-3.5 w-3.5" />
                                Reverse Close-Out
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Modals */}
            <LotBatchSelectionModal
                open={allocModalOpen}
                onOpenChange={setAllocModalOpen}
                inventoryType="FINISHED_GOODS"
                adjustmentType="IN"
                branchId={job.branchId}
                productId={job.productId}
                productName={job.productDescription}
                productCode={job.productCode}
                productUomId={job.uomId ?? null}
                productUomName={uom}
                productType={job.productType ?? "Finished Goods"}
                requestedQuantity={costCard.verifiedGoodQty}
                requireExactQuantity={true}
                initialLotAllocations={allocLotGroups.length > 0 ? allocLotGroups : undefined}
                onConfirm={(result: LotBatchSelectionResult) => {
                    const groups = result.lot_allocations || [];
                    setAllocLotGroups(groups);
                    const flattened: OutputAllocationDraft[] = [];
                    groups.forEach((grp, gIdx) => {
                        (grp.batches || []).forEach((b, bIdx) => {
                            const qty = Number(b.quantity || 0);
                            if (qty <= 0) return;
                            flattened.push({
                                key: `fg-${grp.lot_id}-${gIdx}-${bIdx}-${Date.now()}`,
                                mmLotId: Number(grp.lot_id),
                                lotNo: grp.lot_name || `Lot #${grp.lot_id}`,
                                batchNo: String(b.batch_no || "").trim(),
                                manufacturingDate: b.manufacturing_date ? String(b.manufacturing_date).slice(0, 10) : "",
                                expiryDate: b.expiry_date ? String(b.expiry_date).slice(0, 10) : "",
                                quantityInput: String(qty),
                                remarks: "",
                            });
                        });
                    });
                    setAllocDrafts(flattened);
                    setInvalidFields((p) => {
                        const n = new Set(p);
                        n.delete("alloc");
                        return n;
                    });
                    toast.success(
                        `Assigned ${formatQty(result.total_quantity ?? costCard.verifiedGoodQty)} ${uom} across ${flattened.length} lot batch(es).`
                    );
                }}
            />

            {activeCloseRun && (
                <StrictReversalModal
                    isOpen={reversalModalOpen}
                    closeNo={activeCloseRun.closeNo}
                    jobOrderNo={job.jobOrderNo}
                    busy={reversing}
                    onCancel={() => setReversalModalOpen(false)}
                    onConfirm={async (confirmJo, reason) => {
                        await onExecuteReverse(confirmJo, reason);
                        setReversalModalOpen(false);
                    }}
                />
            )}
        </motion.div>
    );
};
