"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    Calculator,
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    FilterX,
    Loader2,
    RefreshCw,
    Search,
} from "lucide-react";
import { toast } from "sonner";
import {
    ALL_JOB_ORDER_STATUSES,
    DEFAULT_PAGE_SIZE,
    FOR_CLOSING_STATUS,
    PAGE_SIZE_OPTIONS,
} from "../../shared/constants";
import type {
    CloseReadinessState,
    FilterLookupOption,
    JobCloseOutRegisterRow,
} from "../../shared/types";
import { ComboboxOption, SearchableCombobox } from "../../shared/ui/searchable-combobox";
import { formatPeso, formatQty } from "../../shared/utils/costing-engine";
import { exportRegisterExcel } from "../../shared/utils/export-builders";

type SortColumn = "newest" | "job_order_no" | "product" | "good_qty" | "open_wip" | "readiness";
type SortDir = "asc" | "desc";

const TABLE_BODY_VARIANTS = {
    hidden: {},
    visible: { transition: { staggerChildren: 0.032 } },
};

const TABLE_ROW_VARIANTS = {
    hidden: { opacity: 0, x: -20, y: -5 },
    visible: {
        opacity: 1,
        x: 0,
        y: 0,
        transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const },
    },
};

const READINESS_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All Readiness States" },
    { value: "ready_to_close", label: "Ready to Close" },
    { value: "needs_review", label: "Needs Review" },
    { value: "live_cost", label: "Live Cost (In Progress)" },
    { value: "closed", label: "Closed" },
];

const STATUS_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All Job Order Statuses" },
    ...ALL_JOB_ORDER_STATUSES.map((s) => ({ value: s, label: s })),
];

interface JobCloseOutRegisterViewProps {
    jobOrders: JobCloseOutRegisterRow[];
    branches: FilterLookupOption[];
    refreshing: boolean;
    loadError: string | null;
    onRefresh: () => void;
    onOpenJobOrder: (jobOrderId: number) => void;
}

function readinessBadgeClass(state: CloseReadinessState): string {
    switch (state) {
        case "ready_to_close":
            return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
        case "live_cost":
            return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
        case "needs_review":
            return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
        case "closed":
            return "border-muted-foreground/30 bg-muted text-muted-foreground";
    }
}

export const JobCloseOutRegisterView: React.FC<JobCloseOutRegisterViewProps> = ({
    jobOrders,
    branches,
    refreshing,
    loadError,
    onRefresh,
    onOpenJobOrder,
}) => {
    const [kpiFilter, setKpiFilter] = useState<string>("");
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [branchFilter, setBranchFilter] = useState("");
    const [readinessFilter, setReadinessFilter] = useState("");
    const [sortCol, setSortCol] = useState<SortColumn>("newest");
    const [sortDir, setSortDir] = useState<SortDir>("desc");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
    const [exporting, setExporting] = useState(false);

    const branchOptions = useMemo<ComboboxOption[]>(
        () => [
            { value: "", label: "All Active Branches" },
            ...branches.map((b) => ({ value: String(b.id), label: b.name })),
        ],
        [branches]
    );
    const pageSizeOptions = useMemo<ComboboxOption[]>(
        () => PAGE_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} per page` })),
        []
    );

    const baseFiltered = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return jobOrders.filter((r) => {
            if (statusFilter && r.status !== statusFilter) return false;
            if (branchFilter && String(r.branchId) !== branchFilter) return false;
            if (readinessFilter && r.readinessState !== readinessFilter) return false;
            if (!q) return true;
            return [r.jobOrderNo, r.status, r.productDescription, r.productCode, r.branchName, r.latestCloseNo || ""]
                .join(" ")
                .toLowerCase()
                .includes(q);
        });
    }, [jobOrders, searchQuery, statusFilter, branchFilter, readinessFilter]);

    const kpiCards = useMemo(
        () => [
            { key: "", label: "All Job Orders", count: baseFiltered.length, accent: "text-foreground" },
            {
                key: "for_closing",
                label: "For Closing Queue",
                count: baseFiltered.filter((r) => r.status === FOR_CLOSING_STATUS).length,
                accent: "text-primary",
            },
            {
                key: "ready_to_close",
                label: "Ready to Close",
                count: baseFiltered.filter((r) => r.readinessState === "ready_to_close").length,
                accent: "text-emerald-600 dark:text-emerald-400",
            },
            {
                key: "live_cost",
                label: "Live Cost (In Progress)",
                count: baseFiltered.filter((r) => r.readinessState === "live_cost").length,
                accent: "text-sky-600 dark:text-sky-400",
            },
            {
                key: "closed",
                label: "Closed",
                count: baseFiltered.filter((r) => r.readinessState === "closed").length,
                accent: "text-muted-foreground",
            },
        ],
        [baseFiltered]
    );

    const filteredAndSorted = useMemo(() => {
        const list = baseFiltered.filter((r) => {
            if (!kpiFilter) return true;
            if (kpiFilter === "for_closing") return r.status === FOR_CLOSING_STATUS;
            return r.readinessState === kpiFilter;
        });

        const dir = sortDir === "asc" ? 1 : -1;
        return [...list].sort((a, b) => {
            switch (sortCol) {
                case "newest": {
                    const cmp = (a.createdAt || "").localeCompare(b.createdAt || "");
                    if (cmp !== 0) return dir * cmp;
                    return dir * (a.jobOrderId - b.jobOrderId);
                }
                case "job_order_no":
                    return dir * a.jobOrderNo.localeCompare(b.jobOrderNo, undefined, { numeric: true });
                case "product":
                    return dir * a.productDescription.localeCompare(b.productDescription);
                case "good_qty":
                    return dir * (a.verifiedGoodQty - b.verifiedGoodQty);
                case "open_wip":
                    return dir * (a.openWipValue - b.openWipValue);
                case "readiness":
                    return dir * a.readinessLabel.localeCompare(b.readinessLabel);
            }
        });
    }, [baseFiltered, kpiFilter, sortCol, sortDir]);

    const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const pageRows = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return filteredAndSorted.slice(start, start + pageSize);
    }, [filteredAndSorted, safePage, pageSize]);

    const toggleSort = (col: SortColumn) => {
        if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        else {
            setSortCol(col);
            setSortDir("asc");
        }
        setPage(1);
    };

    const sortIcon = (col: SortColumn) => {
        if (sortCol !== col) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
        return sortDir === "asc" ? (
            <ArrowUp className="h-3 w-3 text-primary" />
        ) : (
            <ArrowDown className="h-3 w-3 text-primary" />
        );
    };

    const hasFilters = Boolean(kpiFilter || searchQuery.trim() || statusFilter || branchFilter || readinessFilter);
    const clearFilters = () => {
        setKpiFilter("");
        setSearchQuery("");
        setStatusFilter("");
        setBranchFilter("");
        setReadinessFilter("");
        setPage(1);
    };

    const handleExportExcel = async () => {
        if (filteredAndSorted.length === 0) {
            toast.error("No rows match your filters to export.");
            return;
        }
        setExporting(true);
        try {
            const filename = await exportRegisterExcel(filteredAndSorted);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel.");
        } finally {
            setExporting(false);
        }
    };

    return (
        <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-4"
        >
            {/* Header Card */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                        <Calculator className="h-5 w-5 text-primary" />
                        <h1 className="text-lg font-bold tracking-tight text-foreground">
                            Production Costing · Job Close-Out
                        </h1>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Review PAS 2 / IAS 2 job costs, inspect QA results &amp; evidence, assign good output to warehouse lots, and post costing journals.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={refreshing}
                        onClick={onRefresh}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                    <button
                        type="button"
                        disabled={exporting || filteredAndSorted.length === 0}
                        onClick={handleExportExcel}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                    >
                        {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
                        Export Excel
                    </button>
                </div>
            </div>

            {loadError && (
                <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{loadError}</span>
                </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {kpiCards.map((c) => {
                    const active = kpiFilter === c.key;
                    return (
                        <button
                            key={c.key || "all"}
                            type="button"
                            onClick={() => {
                                setKpiFilter(active && c.key !== "" ? "" : c.key);
                                setPage(1);
                            }}
                            className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                                active
                                    ? "border-primary bg-primary/5 ring-1 ring-primary shadow-2xs"
                                    : "bg-card hover:bg-muted/40"
                            }`}
                        >
                            <div className={`text-2xl font-extrabold tabular-nums ${c.accent}`}>{c.count}</div>
                            <div className="mt-0.5 text-xs font-medium text-muted-foreground">{c.label}</div>
                        </button>
                    );
                })}
            </div>

            {/* Filter Bar */}
            <div className="rounded-xl border bg-card p-3.5 shadow-2xs space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="relative sm:col-span-2">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Search Job Order, product, branch, or close-out no..."
                            className="h-9 w-full rounded-lg border bg-background pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                    <SearchableCombobox
                        value={statusFilter}
                        options={STATUS_OPTIONS}
                        placeholder="All Statuses"
                        searchPlaceholder="Filter status..."
                        onChange={(v) => {
                            setStatusFilter(v);
                            setPage(1);
                        }}
                    />
                    <SearchableCombobox
                        value={branchFilter}
                        options={branchOptions}
                        placeholder="All Branches"
                        searchPlaceholder="Filter branch..."
                        onChange={(v) => {
                            setBranchFilter(v);
                            setPage(1);
                        }}
                    />
                    <SearchableCombobox
                        value={readinessFilter}
                        options={READINESS_OPTIONS}
                        placeholder="All Readiness"
                        searchPlaceholder="Filter readiness..."
                        onChange={(v) => {
                            setReadinessFilter(v);
                            setPage(1);
                        }}
                    />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t text-xs">
                    <span className="text-muted-foreground tabular-nums">
                        Showing <strong className="text-foreground">{filteredAndSorted.length}</strong> of{" "}
                        <strong className="text-foreground">{jobOrders.length}</strong> Job Orders (sorted newest first)
                    </span>
                    {hasFilters && (
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
                        >
                            <FilterX className="h-3 w-3" />
                            Clear Filters
                        </button>
                    )}
                </div>
            </div>

            {/* Table Card */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="min-h-[420px] overflow-x-auto overflow-y-hidden">
                    <AnimatePresence mode="wait">
                        {pageRows.length === 0 ? (
                            <motion.div
                                key="jco-empty"
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -6 }}
                                transition={{ duration: 0.15 }}
                                className="flex min-h-[420px] flex-col items-center justify-center gap-2 p-8 text-center"
                            >
                                <Calculator className="h-10 w-10 text-muted-foreground/40" />
                                <h2 className="text-sm font-bold text-foreground">No Job Orders found</h2>
                                <p className="max-w-md text-xs text-muted-foreground">
                                    Adjust your search or clear active filters to view Job Orders across all statuses.
                                </p>
                            </motion.div>
                        ) : (
                            <motion.div key="jco-table" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                                <table className="w-full min-w-[1040px] table-fixed border-collapse text-xs">
                                    <colgroup>
                                        <col className="w-[21%]" />
                                        <col className="w-[24%]" />
                                        <col className="w-[15%]" />
                                        <col className="w-[13%]" />
                                        <col className="w-[14%]" />
                                        <col className="w-[13%]" />
                                    </colgroup>
                                    <thead>
                                        <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("job_order_no")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Job Order &amp; Status {sortIcon("job_order_no")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("product")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Product {sortIcon("product")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("good_qty")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Verified Good / Target {sortIcon("good_qty")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("open_wip")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Open WIP {sortIcon("open_wip")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("readiness")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                                                >
                                                    Close Readiness {sortIcon("readiness")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">Close-Out Ref</th>
                                        </tr>
                                    </thead>
                                    <motion.tbody
                                        key={`${safePage}|${pageSize}|${sortCol}|${sortDir}|${kpiFilter}|${statusFilter}|${branchFilter}|${readinessFilter}`}
                                        variants={TABLE_BODY_VARIANTS}
                                        initial="hidden"
                                        animate="visible"
                                        className="divide-y"
                                    >
                                        {pageRows.map((row) => (
                                            <motion.tr
                                                key={`${sortCol}-${sortDir}-${safePage}-${row.jobOrderId}`}
                                                variants={TABLE_ROW_VARIANTS}
                                                tabIndex={0}
                                                onClick={() => onOpenJobOrder(row.jobOrderId)}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        onOpenJobOrder(row.jobOrderId);
                                                    }
                                                }}
                                                className="group cursor-pointer hover:bg-muted/40 focus:bg-muted/50 focus:outline-none transition-colors"
                                            >
                                                <td className="px-3.5 py-3 align-middle">
                                                    <div
                                                        title={row.jobOrderNo}
                                                        className="truncate font-bold text-foreground group-hover:text-primary transition-colors"
                                                    >
                                                        {row.jobOrderNo}
                                                    </div>
                                                    <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                                                        <span className="inline-flex shrink-0 rounded border bg-muted/60 px-1.5 py-0.2 text-[10px] font-semibold text-foreground">
                                                            {row.status}
                                                        </span>
                                                        <span className="truncate text-[11px] text-muted-foreground">
                                                            {row.branchName}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-3 align-middle">
                                                    <div title={row.productDescription} className="truncate font-semibold text-foreground">
                                                        {row.productDescription}
                                                    </div>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {row.productCode !== "-" ? row.productCode : "-"}
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-3 align-middle text-right tabular-nums">
                                                    <div className="truncate font-semibold text-foreground">
                                                        {formatQty(row.verifiedGoodQty)}{" "}
                                                        <span className="font-normal text-muted-foreground">
                                                            / {formatQty(row.targetQty)} {row.uomShortcut !== "-" ? row.uomShortcut : ""}
                                                        </span>
                                                    </div>
                                                    {row.verifiedBadQty > 0 && (
                                                        <div className="truncate text-[11px] text-destructive">
                                                            Bad: {formatQty(row.verifiedBadQty)}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3.5 py-3 align-middle text-right tabular-nums">
                                                    <div className="truncate font-semibold text-foreground">
                                                        {formatPeso(row.openWipValue)}
                                                    </div>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {row.openWipQty > 0 ? `${formatQty(row.openWipQty)} open units` : "Balanced"}
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-3 align-middle">
                                                    <span
                                                        className={`inline-flex max-w-full items-center truncate rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${readinessBadgeClass(
                                                            row.readinessState
                                                        )}`}
                                                    >
                                                        {row.readinessLabel}
                                                    </span>
                                                    {row.blockerCount > 0 && row.readinessState !== "closed" && (
                                                        <div className="mt-0.5 truncate text-[10px] text-muted-foreground">
                                                            {row.blockerCount} item{row.blockerCount === 1 ? "" : "s"} pending
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3.5 py-3 align-middle">
                                                    <div className="truncate font-mono text-[11px] font-semibold text-foreground">
                                                        {row.latestCloseNo || "-"}
                                                    </div>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {row.startDate || "-"}
                                                    </div>
                                                </td>
                                            </motion.tr>
                                        ))}
                                    </motion.tbody>
                                </table>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {/* Pagination */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-4 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Rows per page:</span>
                        <div className="w-32">
                            <SearchableCombobox
                                value={String(pageSize)}
                                options={pageSizeOptions}
                                className="h-8"
                                contentClassName="w-36"
                                onChange={(val) => {
                                    const n = Number(val);
                                    if (n > 0) {
                                        setPageSize(n);
                                        setPage(1);
                                    }
                                }}
                            />
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-muted-foreground tabular-nums">
                            Page <strong className="text-foreground">{safePage}</strong> of{" "}
                            <strong className="text-foreground">{totalPages}</strong>
                        </span>
                        <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                            aria-label="Previous page"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                            aria-label="Next page"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                </div>
            </div>
        </motion.div>
    );
};
