"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ChevronLeft,
    ChevronRight,
    ClipboardCheck,
    FileSpreadsheet,
    FilterX,
    Loader2,
    RefreshCw,
    Search,
} from "lucide-react";
import { toast } from "sonner";
import {
    ACTIVE_QA_JOB_ORDER_STATUS,
    DEFAULT_PAGE_SIZE,
    IN_PRODUCTION_JOB_ORDER_STATUS,
    INSPECTABLE_JOB_ORDER_STATUSES,
    PAGE_SIZE_OPTIONS,
    PRODUCTION_COMPLETED_JOB_ORDER_STATUS,
    QUEUE_STATUS_VIEWS,
    type QueueStatusView,
} from "../constants";
import type {
    FilterLookupOption,
    JobOrderInspectionState,
    JobOrderQueueRow,
    QueuePaginationMeta,
} from "../types";
import { ComboboxOption, SearchableCombobox } from "../ui/searchable-combobox";
import { exportJobOrderQueueExcel } from "../utils/export-builders";
import { formatQuantity } from "../utils/iso2859";

type SortColumn =
    | "newest"
    | "job_order_no"
    | "work_center"
    | "product"
    | "output"
    | "dates"
    | "status"
    | "checks";
type SortDir = "asc" | "desc";

const ATTENTION_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All Attention States" },
    { value: "hold_rework", label: "On Hold or Needs Rework" },
    { value: "overdue", label: "Past Due Date" },
    { value: "rejected", label: "Has Rejected Check" },
    { value: "ready", label: "Ready for Closing" },
];

const TABLE_BODY_VARIANTS = {
    hidden: {},
    visible: {
        transition: {
            staggerChildren: 0.035,
        },
    },
};

const TABLE_ROW_VARIANTS = {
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

interface JobOrderQueueViewProps {
    statusView: QueueStatusView;
    jobOrders: JobOrderQueueRow[];
    workCenters: FilterLookupOption[];
    branches: FilterLookupOption[];
    productTypes: FilterLookupOption[];
    timeZone: string | null;
    refreshing: boolean;
    loadError: string | null;
    serverPagination?: QueuePaginationMeta;
    dateFrom: string;
    dateTo: string;
    onStatusViewChange: (view: QueueStatusView) => void;
    onDateRangeChange: (from: string, to: string) => void;
    onServerPageChange: (page: number) => void;
    onRefresh: () => void;
    onOpenJobOrder: (jobOrderId: number) => void;
}

const JO_STATUS_FILTER_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All Job Order Statuses" },
    ...INSPECTABLE_JOB_ORDER_STATUSES.map((s) => ({ value: s, label: s })),
];

function getJoStatusPillClasses(status: string): string {
    if (status === IN_PRODUCTION_JOB_ORDER_STATUS) {
        return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    }
    if (status === PRODUCTION_COMPLETED_JOB_ORDER_STATUS) {
        return "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300";
    }
    if (status === ACTIVE_QA_JOB_ORDER_STATUS) {
        return "border-primary/40 bg-primary/10 text-primary";
    }
    return "border-muted-foreground/30 bg-muted text-muted-foreground";
}

function getStateBadgeClasses(state: JobOrderInspectionState): string {
    switch (state) {
        case "not_started":
            return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
        case "in_progress":
            return "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300";
        case "attention":
            return "border-destructive/40 bg-destructive/10 text-destructive";
        case "ready_for_closing":
            return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
        case "for_closing":
            return "border-primary/40 bg-primary/10 text-primary";
        case "closed":
            return "border-muted-foreground/30 bg-muted text-muted-foreground";
    }
}

export const JobOrderQueueView: React.FC<JobOrderQueueViewProps> = ({
    statusView,
    jobOrders,
    workCenters,
    branches,
    productTypes,
    timeZone,
    refreshing,
    loadError,
    serverPagination,
    dateFrom,
    dateTo,
    onStatusViewChange,
    onDateRangeChange,
    onServerPageChange,
    onRefresh,
    onOpenJobOrder,
}) => {
    const [kpiFilter, setKpiFilter] = useState<string>("");
    const [searchQuery, setSearchQuery] = useState("");
    const [joStatusFilter, setJoStatusFilter] = useState("");
    const [workCenterFilter, setWorkCenterFilter] = useState("");
    const [branchFilter, setBranchFilter] = useState("");
    const [productTypeFilter, setProductTypeFilter] = useState("");
    const [attentionFilter, setAttentionFilter] = useState("");
    const [sortCol, setSortCol] = useState<SortColumn>("newest");
    const [sortDir, setSortDir] = useState<SortDir>("desc");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
    const [exporting, setExporting] = useState(false);

    const viewOptions = useMemo<ComboboxOption[]>(
        () => QUEUE_STATUS_VIEWS.map((v) => ({ value: v.value, label: v.label })),
        []
    );
    const wcOptions = useMemo<ComboboxOption[]>(
        () => [
            { value: "", label: "All Work Centers" },
            ...workCenters.map((w) => ({ value: String(w.id), label: w.name })),
        ],
        [workCenters]
    );
    const branchOptions = useMemo<ComboboxOption[]>(
        () => [
            { value: "", label: "All Branches" },
            ...branches.map((b) => ({ value: String(b.id), label: b.name })),
        ],
        [branches]
    );
    const ptOptions = useMemo<ComboboxOption[]>(
        () => [
            { value: "", label: "All Product Types" },
            ...productTypes.map((p) => ({ value: String(p.id), label: p.name })),
        ],
        [productTypes]
    );
    const pageSizeOptions = useMemo<ComboboxOption[]>(
        () => PAGE_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} per page` })),
        []
    );

    const baseFiltered = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return jobOrders.filter((row) => {
            if (statusView === "active" && joStatusFilter && row.status !== joStatusFilter) return false;
            if (workCenterFilter && String(row.work_center_id ?? "") !== workCenterFilter) return false;
            if (branchFilter && String(row.branch_id ?? "") !== branchFilter) return false;
            if (productTypeFilter && String(row.product_type_id ?? "") !== productTypeFilter) return false;
            if (dateFrom && (!row.start_date || row.start_date < dateFrom)) return false;
            if (dateTo && (!row.start_date || row.start_date > dateTo)) return false;
            if (attentionFilter === "hold_rework" && !row.has_hold && !row.has_rework) return false;
            if (attentionFilter === "overdue" && !row.is_overdue) return false;
            if (attentionFilter === "rejected" && !row.has_rejected) return false;
            if (attentionFilter === "ready" && row.inspection_state !== "ready_for_closing") return false;
            if (!q) return true;
            const hay = [
                row.job_order_no,
                row.status,
                row.product_description,
                row.product_code,
                row.product_type_name,
                row.work_center_name,
                row.production_line_name || "",
                row.branch_name,
            ]
                .join(" ")
                .toLowerCase();
            return hay.includes(q);
        });
    }, [jobOrders, statusView, joStatusFilter, searchQuery, workCenterFilter, branchFilter, productTypeFilter, dateFrom, dateTo, attentionFilter]);

    const kpiCards = useMemo(() => {
        if (statusView !== "active") {
            return [
                { key: "", label: "Loaded Records", count: baseFiltered.length, highlight: false },
                {
                    key: "has_rejected",
                    label: "Has Rejected Check",
                    count: baseFiltered.filter((r) => r.has_rejected).length,
                    highlight: true,
                },
                {
                    key: "with_checks",
                    label: "With Inspection Records",
                    count: baseFiltered.filter((r) => r.inspection_count > 0).length,
                    highlight: false,
                },
                {
                    key: "no_checks",
                    label: "No Inspection Records",
                    count: baseFiltered.filter((r) => r.inspection_count === 0).length,
                    highlight: false,
                },
            ];
        }
        return [
            { key: "", label: "All Job Orders", count: baseFiltered.length, highlight: false },
            {
                key: "not_started",
                label: "Not Started",
                count: baseFiltered.filter((r) => r.inspection_state === "not_started").length,
                highlight: true,
            },
            {
                key: "in_progress",
                label: "In Progress",
                count: baseFiltered.filter((r) => r.inspection_state === "in_progress").length,
                highlight: false,
            },
            {
                key: "attention",
                label: "On Hold / Rework",
                count: baseFiltered.filter((r) => r.inspection_state === "attention").length,
                highlight: true,
            },
        ];
    }, [baseFiltered, statusView]);

    const filteredAndSorted = useMemo(() => {
        const list = baseFiltered.filter((row) => {
            if (!kpiFilter) return true;
            if (statusView !== "active") {
                if (kpiFilter === "has_rejected") return row.has_rejected;
                if (kpiFilter === "with_checks") return row.inspection_count > 0;
                if (kpiFilter === "no_checks") return row.inspection_count === 0;
                return true;
            }
            return row.inspection_state === kpiFilter;
        });

        const dir = sortDir === "asc" ? 1 : -1;
        const stateOrder: Record<JobOrderInspectionState, number> = {
            attention: 0,
            not_started: 1,
            in_progress: 2,
            ready_for_closing: 3,
            for_closing: 4,
            closed: 5,
        };

        return [...list].sort((a, b) => {
            switch (sortCol) {
                case "newest": {
                    const cmpCreated = (a.created_at || "").localeCompare(b.created_at || "");
                    if (cmpCreated !== 0) return dir * cmpCreated;
                    return dir * (a.job_order_id - b.job_order_id);
                }
                case "job_order_no":
                    return dir * a.job_order_no.localeCompare(b.job_order_no, undefined, { numeric: true });
                case "work_center":
                    return dir * a.work_center_name.localeCompare(b.work_center_name);
                case "product":
                    return dir * a.product_description.localeCompare(b.product_description);
                case "output":
                    return dir * (a.logged_shift_quantity - b.logged_shift_quantity);
                case "dates":
                    return dir * (a.start_date || "").localeCompare(b.start_date || "");
                case "status":
                    return dir * (stateOrder[a.inspection_state] - stateOrder[b.inspection_state]);
                case "checks":
                    return dir * (a.inspection_count - b.inspection_count);
            }
        });
    }, [baseFiltered, kpiFilter, statusView, sortCol, sortDir]);

    const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const paginatedRows = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return filteredAndSorted.slice(start, start + pageSize);
    }, [filteredAndSorted, safePage, pageSize]);

    const hasActiveFilters = Boolean(
        kpiFilter ||
            joStatusFilter ||
            searchQuery.trim() ||
            workCenterFilter ||
            branchFilter ||
            productTypeFilter ||
            attentionFilter ||
            dateFrom ||
            dateTo
    );

    const toggleSort = (col: SortColumn) => {
        if (sortCol === col) {
            setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
        } else {
            setSortCol(col);
            setSortDir("asc");
        }
        setPage(1);
    };

    const renderSortIcon = (col: SortColumn) => {
        if (sortCol !== col) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
        return sortDir === "asc" ? (
            <ArrowUp className="h-3 w-3 text-primary" />
        ) : (
            <ArrowDown className="h-3 w-3 text-primary" />
        );
    };

    const clearFilters = () => {
        setKpiFilter("");
        setJoStatusFilter("");
        setSearchQuery("");
        setWorkCenterFilter("");
        setBranchFilter("");
        setProductTypeFilter("");
        setAttentionFilter("");
        onDateRangeChange("", "");
        setPage(1);
    };

    const handleExportExcel = async () => {
        if (filteredAndSorted.length === 0) {
            toast.error("No Job Orders match the current filters to export.");
            return;
        }
        setExporting(true);
        try {
            const viewLabel =
                QUEUE_STATUS_VIEWS.find((v) => v.value === statusView)?.label || "Production Inspection";
            const parts: string[] = [];
            if (kpiFilter) parts.push(`KPI: ${kpiFilter}`);
            if (joStatusFilter) parts.push(`Status: ${joStatusFilter}`);
            if (workCenterFilter) {
                parts.push(wcOptions.find((o) => o.value === workCenterFilter)?.label || workCenterFilter);
            }
            if (branchFilter) {
                parts.push(branchOptions.find((o) => o.value === branchFilter)?.label || branchFilter);
            }
            if (productTypeFilter) {
                parts.push(ptOptions.find((o) => o.value === productTypeFilter)?.label || productTypeFilter);
            }
            if (attentionFilter) {
                parts.push(ATTENTION_OPTIONS.find((o) => o.value === attentionFilter)?.label || attentionFilter);
            }
            if (searchQuery.trim()) parts.push(`Search "${searchQuery.trim()}"`);

            const filename = await exportJobOrderQueueExcel({
                rows: filteredAndSorted,
                viewLabel,
                filterSummary: parts.join(" · "),
                timeZone,
            });
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel workbook.");
        } finally {
            setExporting(false);
        }
    };

    return (
        <motion.div
            key="queue-view"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-4"
        >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5 min-w-0">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <ClipboardCheck className="h-5 w-5 text-primary shrink-0" />
                        Production Inspection
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Open a Job Order to run Initial, In-Process, and Final checks using your controlled QA
                        templates and record verified good and bad quantities.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="w-60">
                        <SearchableCombobox
                            value={statusView}
                            options={viewOptions}
                            searchPlaceholder="Switch view..."
                            onChange={(val) => {
                                if (val === "active" || val === "for_closing" || val === "closed") {
                                    setKpiFilter("");
                                    setPage(1);
                                    onStatusViewChange(val);
                                }
                            }}
                        />
                    </div>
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
                        {exporting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                        )}
                        Export Excel
                    </button>
                </div>
            </div>

            {loadError && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3.5 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{loadError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={onRefresh}
                        className="rounded-md border border-destructive/40 bg-background px-3 py-1 font-semibold hover:bg-destructive/10 transition cursor-pointer"
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* KPI Cards */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {kpiCards.map((card) => {
                    const active = kpiFilter === card.key;
                    return (
                        <button
                            key={card.key || "all"}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                                setKpiFilter(active ? "" : card.key);
                                setPage(1);
                            }}
                            className={`rounded-xl border bg-card p-3.5 text-left transition cursor-pointer hover:bg-muted/30 ${
                                active ? "border-primary ring-1 ring-primary shadow-xs" : ""
                            }`}
                        >
                            <div
                                className={`text-2xl font-extrabold tabular-nums leading-tight ${
                                    card.highlight && card.count > 0 ? "text-destructive" : "text-foreground"
                                }`}
                            >
                                {card.count}
                            </div>
                            <div className="mt-1 text-xs font-medium text-muted-foreground">{card.label}</div>
                        </button>
                    );
                })}
            </div>

            {/* Filter Bar */}
            <div className="rounded-xl border bg-card p-3.5 shadow-2xs space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
                    <div className="relative sm:col-span-2">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Search Job Order, product, line, or branch..."
                            aria-label="Search Job Orders"
                            className="h-9 w-full rounded-lg border bg-background pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                    <SearchableCombobox
                        value={workCenterFilter}
                        options={wcOptions}
                        placeholder="Work Center / Line"
                        searchPlaceholder="Search work centers..."
                        onChange={(v) => {
                            setWorkCenterFilter(v);
                            setPage(1);
                        }}
                    />
                    <SearchableCombobox
                        value={branchFilter}
                        options={branchOptions}
                        placeholder="Branch"
                        searchPlaceholder="Search branches..."
                        onChange={(v) => {
                            setBranchFilter(v);
                            setPage(1);
                        }}
                    />
                    <SearchableCombobox
                        value={productTypeFilter}
                        options={ptOptions}
                        placeholder="Product Type"
                        searchPlaceholder="Search product types..."
                        onChange={(v) => {
                            setProductTypeFilter(v);
                            setPage(1);
                        }}
                    />
                    <SearchableCombobox
                        value={attentionFilter}
                        options={ATTENTION_OPTIONS}
                        placeholder="Needs Attention"
                        searchPlaceholder="Filter attention..."
                        onChange={(v) => {
                            setAttentionFilter(v);
                            setPage(1);
                        }}
                    />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                        {statusView === "active" && (
                            <div className="w-56">
                                <SearchableCombobox
                                    value={joStatusFilter}
                                    options={JO_STATUS_FILTER_OPTIONS}
                                    placeholder="All Job Order Statuses"
                                    searchPlaceholder="Filter status..."
                                    className="h-8"
                                    onChange={(v) => {
                                        setJoStatusFilter(v);
                                        setPage(1);
                                    }}
                                />
                            </div>
                        )}
                        <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                            <span>Start from</span>
                            <input
                                type="date"
                                value={dateFrom}
                                onChange={(e) => {
                                    onDateRangeChange(e.target.value, dateTo);
                                    setPage(1);
                                }}
                                className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
                            />
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                            <span>to</span>
                            <input
                                type="date"
                                value={dateTo}
                                onChange={(e) => {
                                    onDateRangeChange(dateFrom, e.target.value);
                                    setPage(1);
                                }}
                                className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
                            />
                        </label>
                    </div>
                    <div className="flex items-center gap-3">
                        <span className="text-muted-foreground tabular-nums">
                            Showing <strong className="text-foreground">{filteredAndSorted.length}</strong> of{" "}
                            <strong className="text-foreground">{jobOrders.length}</strong> Job Orders
                        </span>
                        {hasActiveFilters && (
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
            </div>

            {/* Table Card (min-h only, no max-h so Framer Motion never clips) */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="min-h-[440px] overflow-x-auto overflow-y-hidden">
                    <AnimatePresence mode="wait">
                        {paginatedRows.length === 0 ? (
                            <motion.div
                                key="queue-empty"
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -6 }}
                                transition={{ duration: 0.15 }}
                                className="flex min-h-[440px] flex-col items-center justify-center gap-2 p-8 text-center"
                            >
                                <ClipboardCheck className="h-10 w-10 text-muted-foreground/40" />
                                <h2 className="text-base font-bold text-foreground">
                                    {jobOrders.length === 0
                                        ? "No Job Orders in this view"
                                        : "No Job Orders match your filters"}
                                </h2>
                                <p className="max-w-md text-xs text-muted-foreground">
                                    {jobOrders.length === 0
                                        ? statusView === "active"
                                            ? "Job Orders appear here once they enter In Production, Production Completed, or For QA and Reconciliation."
                                            : "No Job Orders were found for the selected historical view and date range."
                                        : "Adjust your search or clear filters to see all available Job Orders."}
                                </p>
                                {hasActiveFilters && (
                                    <button
                                        type="button"
                                        onClick={clearFilters}
                                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border bg-background px-3.5 py-1.5 text-xs font-semibold hover:bg-muted transition cursor-pointer"
                                    >
                                        <FilterX className="h-3.5 w-3.5" />
                                        Clear Filters
                                    </button>
                                )}
                            </motion.div>
                        ) : (
                            <motion.div
                                key="queue-table"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.14 }}
                            >
                                <table className="w-full min-w-[1060px] table-fixed border-collapse text-xs">
                                    <colgroup>
                                        <col className="w-[19%]" />
                                        <col className="w-[15%]" />
                                        <col className="w-[23%]" />
                                        <col className="w-[13%]" />
                                        <col className="w-[12%]" />
                                        <col className="w-[12%]" />
                                        <col className="w-[6%]" />
                                    </colgroup>
                                    <thead>
                                        <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("job_order_no")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition cursor-pointer"
                                                >
                                                    Job Order {renderSortIcon("job_order_no")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("work_center")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition cursor-pointer"
                                                >
                                                    Work Center / Line {renderSortIcon("work_center")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("product")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition cursor-pointer"
                                                >
                                                    Product {renderSortIcon("product")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("output")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition cursor-pointer"
                                                >
                                                    Shift Output {renderSortIcon("output")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("dates")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition cursor-pointer"
                                                >
                                                    Start · Due {renderSortIcon("dates")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("status")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition cursor-pointer"
                                                >
                                                    Inspection Status {renderSortIcon("status")}
                                                </button>
                                            </th>
                                            <th className="px-3.5 py-2.5 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort("checks")}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition cursor-pointer"
                                                >
                                                    Checks {renderSortIcon("checks")}
                                                </button>
                                            </th>
                                        </tr>
                                    </thead>
                                    <motion.tbody
                                        key={`${statusView}|${joStatusFilter}|${safePage}|${pageSize}|${sortCol}|${sortDir}|${kpiFilter}|${workCenterFilter}|${branchFilter}|${productTypeFilter}|${attentionFilter}`}
                                        variants={TABLE_BODY_VARIANTS}
                                        initial="hidden"
                                        animate="visible"
                                        className="divide-y"
                                    >
                                        {paginatedRows.map((row) => (
                                            <motion.tr
                                                key={`${sortCol}-${sortDir}-${safePage}-${row.job_order_id}`}
                                                variants={TABLE_ROW_VARIANTS}
                                                tabIndex={0}
                                                onClick={() => onOpenJobOrder(row.job_order_id)}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        onOpenJobOrder(row.job_order_id);
                                                    }
                                                }}
                                                className="group cursor-pointer hover:bg-muted/40 focus:bg-muted/50 focus:outline-none transition-colors"
                                            >
                                                <td className="px-3.5 py-3 align-middle">
                                                    <div
                                                        title={row.job_order_no}
                                                        className="truncate font-bold text-foreground group-hover:text-primary transition-colors"
                                                    >
                                                        {row.job_order_no}
                                                    </div>
                                                    <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                                                        <span
                                                            title={row.status}
                                                            className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.2 text-[10px] font-semibold ${getJoStatusPillClasses(
                                                                row.status
                                                            )}`}
                                                        >
                                                            {row.status}
                                                        </span>
                                                        <span
                                                            title={row.branch_name}
                                                            className="truncate text-[11px] text-muted-foreground"
                                                        >
                                                            {row.branch_name}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-3 align-middle">
                                                    <div
                                                        title={row.work_center_name}
                                                        className="truncate font-medium text-foreground"
                                                    >
                                                        {row.work_center_name}
                                                    </div>
                                                    {row.production_line_name && (
                                                        <div
                                                            title={row.production_line_name}
                                                            className="truncate text-[11px] text-muted-foreground"
                                                        >
                                                            {row.production_line_name}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3.5 py-3 align-middle">
                                                    <div
                                                        title={row.product_description}
                                                        className="truncate font-semibold text-foreground leading-snug"
                                                    >
                                                        {row.product_description}
                                                    </div>
                                                    <div
                                                        title={`${row.product_type_name}${row.product_code !== "-" ? ` · ${row.product_code}` : ""}`}
                                                        className="truncate text-[11px] text-muted-foreground"
                                                    >
                                                        {row.product_type_name}
                                                        {row.product_code !== "-" ? ` · ${row.product_code}` : ""}
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-3 align-middle text-right tabular-nums">
                                                    <div className="truncate font-semibold text-foreground">
                                                        {formatQuantity(row.logged_shift_quantity)}{" "}
                                                        <span className="font-normal text-muted-foreground">
                                                            / {formatQuantity(row.target_quantity)}{" "}
                                                            {row.uom_shortcut !== "-" ? row.uom_shortcut : ""}
                                                        </span>
                                                    </div>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {row.total_yield_rows > 0
                                                            ? `${row.inspected_yield_rows} of ${row.total_yield_rows} shift${row.total_yield_rows === 1 ? "" : "s"} checked`
                                                            : "No shift logs"}
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-3 align-middle tabular-nums">
                                                    <div className="truncate text-foreground">{row.start_date || "-"}</div>
                                                    <div
                                                        className={`truncate text-[11px] ${
                                                            row.is_overdue
                                                                ? "font-semibold text-destructive"
                                                                : "text-muted-foreground"
                                                        }`}
                                                    >
                                                        Due: {row.end_date || "-"}
                                                        {row.is_overdue ? " (Overdue)" : ""}
                                                    </div>
                                                </td>
                                                <td className="px-3.5 py-3 align-middle">
                                                    <span
                                                        className={`inline-flex max-w-full items-center truncate rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getStateBadgeClasses(
                                                            row.inspection_state
                                                        )}`}
                                                    >
                                                        {row.inspection_state_label}
                                                    </span>
                                                    {row.verified_good_qty > 0 || row.verified_bad_qty > 0 ? (
                                                        <div className="mt-1 truncate text-[11px] text-muted-foreground tabular-nums">
                                                            Good {formatQuantity(row.verified_good_qty)} · Bad{" "}
                                                            {formatQuantity(row.verified_bad_qty)}
                                                        </div>
                                                    ) : null}
                                                </td>
                                                <td className="px-3.5 py-3 align-middle text-right tabular-nums font-semibold">
                                                    {row.inspection_count > 0 ? row.inspection_count : "-"}
                                                </td>
                                            </motion.tr>
                                        ))}
                                    </motion.tbody>
                                </table>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {/* Pagination Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-4 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Rows per page:</span>
                        <div className="w-32">
                            <SearchableCombobox
                                value={String(pageSize)}
                                options={pageSizeOptions}
                                searchPlaceholder="Page size..."
                                className="h-8"
                                contentClassName="w-36"
                                onChange={(val) => {
                                    const n = Number(val);
                                    if (Number.isSafeInteger(n) && n > 0) {
                                        setPageSize(n);
                                        setPage(1);
                                    }
                                }}
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {serverPagination && serverPagination.totalPages > 1 && (
                            <span className="text-muted-foreground mr-2 tabular-nums">
                                Archive Batch {serverPagination.page} / {serverPagination.totalPages}
                            </span>
                        )}
                        <span className="text-muted-foreground tabular-nums">
                            Page <strong className="text-foreground">{safePage}</strong> of{" "}
                            <strong className="text-foreground">{totalPages}</strong>
                        </span>
                        <button
                            type="button"
                            disabled={safePage <= 1 && (!serverPagination || serverPagination.page <= 1)}
                            onClick={() => {
                                if (safePage > 1) setPage((p) => p - 1);
                                else if (serverPagination && serverPagination.page > 1) {
                                    onServerPageChange(serverPagination.page - 1);
                                }
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 transition cursor-pointer"
                            aria-label="Previous page"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            disabled={
                                safePage >= totalPages &&
                                (!serverPagination || serverPagination.page >= serverPagination.totalPages)
                            }
                            onClick={() => {
                                if (safePage < totalPages) setPage((p) => p + 1);
                                else if (serverPagination && serverPagination.page < serverPagination.totalPages) {
                                    onServerPageChange(serverPagination.page + 1);
                                }
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 transition cursor-pointer"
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
