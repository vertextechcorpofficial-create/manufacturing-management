"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    History,
    Loader2,
    RefreshCw,
    Search,
    ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { formatInZone } from "@/lib/datetime";
import {
    DEFAULT_PAGE_SIZE,
    JOB_CLOSE_OUT_ROUTE,
    PAGE_SIZE_OPTIONS,
} from "../shared/constants";
import { fetchCloseOutHistory } from "../shared/services/production-costing-api";
import type { CloseOutHistoryResponse } from "../shared/types";
import { ComboboxOption, SearchableCombobox } from "../shared/ui/searchable-combobox";
import { ScrollControls } from "../shared/ui/scroll-controls";
import { formatPeso, formatQty } from "../shared/utils/costing-engine";
import { exportHistorySummaryExcel } from "../shared/utils/export-builders";

type SummarySortCol = "closed_at" | "close_no" | "job_order_no" | "unit_cost" | "fg_cost";

const RUN_STATUS_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All Close-Out Statuses" },
    { value: "POSTED", label: "Posted" },
    { value: "REVERSED", label: "Reversed" },
    { value: "FAILED", label: "Failed" },
];

interface CloseOutHistoryModuleProps {
    initialData: CloseOutHistoryResponse | null;
    initialError: string | null;
}

export default function CloseOutHistoryModule({
    initialData,
    initialError,
}: CloseOutHistoryModuleProps) {
    const topRef = useRef<HTMLDivElement | null>(null);
    const [data, setData] = useState<CloseOutHistoryResponse | null>(initialData);
    const [error, setError] = useState<string | null>(initialError);
    const [refreshing, setRefreshing] = useState(false);

    const [activeTab, setActiveTab] = useState<"summary" | "audit">("summary");
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [branchFilter, setBranchFilter] = useState("");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [sortCol, setSortCol] = useState<SummarySortCol>("closed_at");
    const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
    const [exporting, setExporting] = useState(false);

    const load = useCallback(
        async (opts?: { dateFrom?: string; dateTo?: string; silent?: boolean }) => {
            setRefreshing(true);
            try {
                const res = await fetchCloseOutHistory({
                    dateFrom: opts?.dateFrom !== undefined ? opts.dateFrom : dateFrom || undefined,
                    dateTo: opts?.dateTo !== undefined ? opts.dateTo : dateTo || undefined,
                });
                setData(res);
                setError(null);
            } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to load Close-Out History.";
                setError(msg);
                if (!opts?.silent) toast.error(msg);
            } finally {
                setRefreshing(false);
            }
        },
        [dateFrom, dateTo]
    );

    const closedRuns = useMemo(() => data?.closedRuns ?? [], [data]);
    const auditEvents = useMemo(() => data?.auditEvents ?? [], [data]);
    const timeZone = data?.timeZone ?? null;

    const branchOptions = useMemo<ComboboxOption[]>(
        () => [
            { value: "", label: "All Active Branches" },
            ...(data?.branches ?? []).map((b) => ({ value: String(b.id), label: b.name })),
        ],
        [data]
    );
    const pageSizeOptions = useMemo<ComboboxOption[]>(
        () => PAGE_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} per page` })),
        []
    );

    const filteredRuns = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = closedRuns.filter((r) => {
            if (statusFilter && r.status !== statusFilter) return false;
            if (branchFilter && String(r.branchId) !== branchFilter) return false;
            if (!q) return true;
            return [r.closeNo, r.jobOrderNo, r.productDescription, r.branchName, r.closedByName]
                .join(" ")
                .toLowerCase()
                .includes(q);
        });
        const dir = sortDir === "asc" ? 1 : -1;
        return [...list].sort((a, b) => {
            switch (sortCol) {
                case "closed_at":
                    return dir * a.closedAt.localeCompare(b.closedAt);
                case "close_no":
                    return dir * a.closeNo.localeCompare(b.closeNo, undefined, { numeric: true });
                case "job_order_no":
                    return dir * a.jobOrderNo.localeCompare(b.jobOrderNo, undefined, { numeric: true });
                case "unit_cost":
                    return dir * (a.actualCostPerGoodUnit - b.actualCostPerGoodUnit);
                case "fg_cost":
                    return dir * (a.capitalizedFgCost - b.capitalizedFgCost);
            }
        });
    }, [closedRuns, search, statusFilter, branchFilter, sortCol, sortDir]);

    const filteredEvents = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return auditEvents;
        return auditEvents.filter((ev) =>
            [ev.jobOrderNo, ev.closeNo || "", ev.eventType, ev.actorName, ev.remarks || ""]
                .join(" ")
                .toLowerCase()
                .includes(q)
        );
    }, [auditEvents, search]);

    const activeListLength = activeTab === "summary" ? filteredRuns.length : filteredEvents.length;
    const totalPages = Math.max(1, Math.ceil(activeListLength / pageSize));
    const safePage = Math.min(page, totalPages);
    const pageRuns = useMemo(
        () => filteredRuns.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredRuns, safePage, pageSize]
    );
    const pageEvents = useMemo(
        () => filteredEvents.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredEvents, safePage, pageSize]
    );

    const toggleSort = (col: SummarySortCol) => {
        if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        else {
            setSortCol(col);
            setSortDir("desc");
        }
        setPage(1);
    };

    const sortIcon = (col: SummarySortCol) => {
        if (sortCol !== col) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
        return sortDir === "asc" ? (
            <ArrowUp className="h-3 w-3 text-primary" />
        ) : (
            <ArrowDown className="h-3 w-3 text-primary" />
        );
    };

    const handleExportExcel = async () => {
        if (filteredRuns.length === 0) {
            toast.error("No close-out summary rows to export.");
            return;
        }
        setExporting(true);
        try {
            const filename = await exportHistorySummaryExcel(filteredRuns);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel.");
        } finally {
            setExporting(false);
        }
    };

    return (
        <div ref={topRef} className="mx-auto w-full max-w-[1440px] space-y-4 pb-12">
            {/* Header */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2">
                        <History className="h-5 w-5 text-primary" />
                        <h1 className="text-lg font-bold tracking-tight text-foreground">
                            Production Costing · Close-Out History
                        </h1>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Closed job cost summaries, unit cost comparisons, and complete close-out / reversal audit trail.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={refreshing}
                        onClick={() => void load()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 cursor-pointer"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                    <button
                        type="button"
                        disabled={exporting || filteredRuns.length === 0}
                        onClick={handleExportExcel}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                        {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
                        Export Summary Excel
                    </button>
                </div>
            </div>

            {error && (
                <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* Animated Tabs */}
            <div className="flex items-center gap-1 border-b">
                <button
                    type="button"
                    onClick={() => {
                        setActiveTab("summary");
                        setPage(1);
                    }}
                    className={`relative px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                        activeTab === "summary" ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                    Closed Job Summary ({filteredRuns.length})
                    {activeTab === "summary" && (
                        <motion.div layoutId="history-tab-bar" className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setActiveTab("audit");
                        setPage(1);
                    }}
                    className={`relative inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                        activeTab === "audit" ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Audit Trail ({filteredEvents.length})
                    {activeTab === "audit" && (
                        <motion.div layoutId="history-tab-bar" className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
                    )}
                </button>
            </div>

            {/* Filters */}
            <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="relative sm:col-span-2">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Search close-out no., Job Order, product, or actor..."
                            className="h-9 w-full rounded-lg border bg-background pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                    {activeTab === "summary" && (
                        <>
                            <SearchableCombobox
                                value={statusFilter}
                                options={RUN_STATUS_OPTIONS}
                                placeholder="All Statuses"
                                onChange={(v) => {
                                    setStatusFilter(v);
                                    setPage(1);
                                }}
                            />
                            <SearchableCombobox
                                value={branchFilter}
                                options={branchOptions}
                                placeholder="All Branches"
                                onChange={(v) => {
                                    setBranchFilter(v);
                                    setPage(1);
                                }}
                            />
                            <div className="flex items-center gap-1.5">
                                <input
                                    type="date"
                                    value={dateFrom}
                                    onChange={(e) => {
                                        setDateFrom(e.target.value);
                                        void load({ dateFrom: e.target.value, dateTo });
                                    }}
                                    className="h-9 w-full rounded-lg border bg-background px-2 text-xs"
                                    aria-label="From date"
                                />
                                <input
                                    type="date"
                                    value={dateTo}
                                    onChange={(e) => {
                                        setDateTo(e.target.value);
                                        void load({ dateFrom, dateTo: e.target.value });
                                    }}
                                    className="h-9 w-full rounded-lg border bg-background px-2 text-xs"
                                    aria-label="To date"
                                />
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Content Table */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="min-h-[380px] overflow-x-auto">
                    <AnimatePresence mode="wait">
                        {activeTab === "summary" ? (
                            <motion.div
                                key="tab-summary"
                                initial={{ opacity: 0, y: 4 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -4 }}
                                transition={{ duration: 0.15 }}
                            >
                                {pageRuns.length === 0 ? (
                                    <div className="flex min-h-[380px] flex-col items-center justify-center gap-2 p-8 text-center">
                                        <History className="h-10 w-10 text-muted-foreground/40" />
                                        <h2 className="text-sm font-bold text-foreground">No close-out runs recorded</h2>
                                        <p className="text-xs text-muted-foreground">
                                            Completed and reversed Job Close-Out records appear here.
                                        </p>
                                    </div>
                                ) : (
                                    <table className="w-full min-w-[1040px] table-fixed border-collapse text-xs">
                                        <colgroup>
                                            <col className="w-[15%]" />
                                            <col className="w-[16%]" />
                                            <col className="w-[20%]" />
                                            <col className="w-[11%]" />
                                            <col className="w-[13%]" />
                                            <col className="w-[13%]" />
                                            <col className="w-[12%]" />
                                        </colgroup>
                                        <thead>
                                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                                <th className="px-3 py-2.5">
                                                    <button type="button" onClick={() => toggleSort("close_no")} className="inline-flex items-center gap-1 cursor-pointer">
                                                        Close-Out No. {sortIcon("close_no")}
                                                    </button>
                                                </th>
                                                <th className="px-3 py-2.5">
                                                    <button type="button" onClick={() => toggleSort("job_order_no")} className="inline-flex items-center gap-1 cursor-pointer">
                                                        Job Order {sortIcon("job_order_no")}
                                                    </button>
                                                </th>
                                                <th className="px-3 py-2.5">Product</th>
                                                <th className="px-3 py-2.5 text-right">Good / Bad</th>
                                                <th className="px-3 py-2.5 text-right">
                                                    <button type="button" onClick={() => toggleSort("unit_cost")} className="inline-flex items-center gap-1 cursor-pointer">
                                                        Actual / Unit {sortIcon("unit_cost")}
                                                    </button>
                                                </th>
                                                <th className="px-3 py-2.5 text-right">
                                                    <button type="button" onClick={() => toggleSort("fg_cost")} className="inline-flex items-center gap-1 cursor-pointer">
                                                        Capitalized FG {sortIcon("fg_cost")}
                                                    </button>
                                                </th>
                                                <th className="px-3 py-2.5">
                                                    <button type="button" onClick={() => toggleSort("closed_at")} className="inline-flex items-center gap-1 cursor-pointer">
                                                        Closed {sortIcon("closed_at")}
                                                    </button>
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {pageRuns.map((r) => (
                                                <tr key={r.closeRunId} className="hover:bg-muted/30">
                                                    <td className="px-3 py-2.5">
                                                        <div className="font-mono font-bold text-foreground">{r.closeNo}</div>
                                                        <span
                                                            className={`mt-0.5 inline-flex rounded-full border px-2 py-0.2 text-[10px] font-semibold ${
                                                                r.status === "POSTED"
                                                                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                    : r.status === "REVERSED"
                                                                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                                                                      : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                                            }`}
                                                        >
                                                            {r.status}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <Link
                                                            href={`${JOB_CLOSE_OUT_ROUTE}?jobOrderId=${r.jobOrderId}`}
                                                            className="block truncate font-bold text-primary hover:underline"
                                                        >
                                                            {r.jobOrderNo}
                                                        </Link>
                                                        <div className="truncate text-[11px] text-muted-foreground">
                                                            {r.branchName}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <div className="truncate font-semibold">{r.productDescription}</div>
                                                        {r.isShortClose && (
                                                            <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                                Short Close
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right tabular-nums">
                                                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                                            {formatQty(r.verifiedGoodQty)}
                                                        </span>{" "}
                                                        /{" "}
                                                        <span className="font-semibold text-destructive">
                                                            {formatQty(r.verifiedBadQty)}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right tabular-nums">
                                                        <div className="font-semibold">{formatPeso(r.actualCostPerGoodUnit)}</div>
                                                        <div className="text-[10px] text-muted-foreground">
                                                            Std {formatPeso(r.standardCostPerUnit)}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right tabular-nums font-bold">
                                                        {formatPeso(r.capitalizedFgCost)}
                                                    </td>
                                                    <td className="px-3 py-2.5 tabular-nums">
                                                        <div className="font-medium">{r.postingDate}</div>
                                                        <div className="truncate text-[10px] text-muted-foreground">
                                                            {r.closedByName}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </motion.div>
                        ) : (
                            <motion.div
                                key="tab-audit"
                                initial={{ opacity: 0, y: 4 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -4 }}
                                transition={{ duration: 0.15 }}
                            >
                                {pageEvents.length === 0 ? (
                                    <div className="flex min-h-[380px] flex-col items-center justify-center gap-2 p-8 text-center">
                                        <ShieldCheck className="h-10 w-10 text-muted-foreground/40" />
                                        <h2 className="text-sm font-bold text-foreground">No audit events recorded</h2>
                                        <p className="text-xs text-muted-foreground">
                                            Every close-out start, lot allocation, journal posting, failure, and reversal is recorded here.
                                        </p>
                                    </div>
                                ) : (
                                    <table className="w-full min-w-[920px] table-fixed border-collapse text-xs">
                                        <colgroup>
                                            <col className="w-[18%]" />
                                            <col className="w-[15%]" />
                                            <col className="w-[15%]" />
                                            <col className="w-[14%]" />
                                            <col className="w-[38%]" />
                                        </colgroup>
                                        <thead>
                                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                                <th className="px-3 py-2.5">Occurred At</th>
                                                <th className="px-3 py-2.5">Event</th>
                                                <th className="px-3 py-2.5">Job Order / Ref</th>
                                                <th className="px-3 py-2.5">Actor</th>
                                                <th className="px-3 py-2.5">Remarks</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {pageEvents.map((ev) => (
                                                <tr key={`${ev.source}-${ev.eventId}`} className="hover:bg-muted/30">
                                                    <td className="px-3 py-2.5 tabular-nums text-muted-foreground">
                                                        {formatInZone(ev.occurredAt, timeZone)}
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <span className="inline-flex rounded border bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold">
                                                            {ev.eventType}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <Link
                                                            href={`${JOB_CLOSE_OUT_ROUTE}?jobOrderId=${ev.jobOrderId}`}
                                                            className="font-bold text-primary hover:underline"
                                                        >
                                                            {ev.jobOrderNo}
                                                        </Link>
                                                        {ev.closeNo && (
                                                            <div className="font-mono text-[10px] text-muted-foreground">
                                                                {ev.closeNo}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5 truncate">{ev.actorName}</td>
                                                    <td className="px-3 py-2.5 text-muted-foreground">{ev.remarks || "-"}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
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
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                </div>
            </div>

            <ScrollControls anchorRef={topRef} />
        </div>
    );
}
