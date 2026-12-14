"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    BookOpen,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    FilterX,
    Loader2,
    Printer,
    RefreshCw,
    Search,
    ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { formatInZone } from "@/lib/datetime";
import {
    DEFAULT_PAGE_SIZE,
    JOB_CLOSE_OUT_ROUTE,
    PAGE_SIZE_OPTIONS,
} from "../shared/constants";
import {
    fetchCostingJournal,
    reverseJobOrderCloseOut,
} from "../shared/services/production-costing-api";
import type {
    CostingJournalEntryRecord,
    CostingJournalResponse,
} from "../shared/types";
import { ComboboxOption, SearchableCombobox } from "../shared/ui/searchable-combobox";
import { ScrollControls } from "../shared/ui/scroll-controls";
import { formatPeso } from "../shared/utils/costing-engine";
import {
    exportJournalEntriesExcel,
    openJournalEntryPrintWindow,
} from "../shared/utils/export-builders";
import { StrictReversalModal } from "../production-finalization/components/StrictReversalModal";

type SortCol = "posted_at" | "entry_no" | "job_order_no" | "total_debit" | "status";

const TYPE_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All Entry Types" },
    { value: "ORIGINAL", label: "Original" },
    { value: "REVERSAL", label: "Reversal" },
];

const STATUS_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All Statuses" },
    { value: "POSTED", label: "Posted" },
    { value: "REVERSED", label: "Reversed" },
];

interface CostingJournalModuleProps {
    initialData: CostingJournalResponse | null;
    initialError: string | null;
}

export default function CostingJournalModule({
    initialData,
    initialError,
}: CostingJournalModuleProps) {
    const topRef = useRef<HTMLDivElement | null>(null);
    const [data, setData] = useState<CostingJournalResponse | null>(initialData);
    const [error, setError] = useState<string | null>(initialError);
    const [refreshing, setRefreshing] = useState(false);

    const [search, setSearch] = useState("");
    const [typeFilter, setTypeFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [sortCol, setSortCol] = useState<SortCol>("posted_at");
    const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
    const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
    const [exporting, setExporting] = useState(false);

    const [reverseTarget, setReverseTarget] = useState<CostingJournalEntryRecord | null>(null);
    const [reversing, setReversing] = useState(false);

    const load = useCallback(
        async (opts?: { dateFrom?: string; dateTo?: string; silent?: boolean }) => {
            setRefreshing(true);
            try {
                const res = await fetchCostingJournal({
                    dateFrom: opts?.dateFrom !== undefined ? opts.dateFrom : dateFrom || undefined,
                    dateTo: opts?.dateTo !== undefined ? opts.dateTo : dateTo || undefined,
                });
                setData(res);
                setError(null);
            } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to load Costing Journal.";
                setError(msg);
                if (!opts?.silent) toast.error(msg);
            } finally {
                setRefreshing(false);
            }
        },
        [dateFrom, dateTo]
    );

    const entries = useMemo(() => data?.entries ?? [], [data]);
    const timeZone = data?.timeZone ?? null;
    const canReverse = Boolean(data?.canReverse);

    const filteredAndSorted = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = entries.filter((e) => {
            if (typeFilter && e.entryType !== typeFilter) return false;
            if (statusFilter && e.status !== statusFilter) return false;
            if (!q) return true;
            return [e.entryNo, e.closeNo, e.jobOrderNo, e.productDescription, e.branchName, e.postedByName]
                .join(" ")
                .toLowerCase()
                .includes(q);
        });
        const dir = sortDir === "asc" ? 1 : -1;
        return [...list].sort((a, b) => {
            switch (sortCol) {
                case "posted_at":
                    return dir * a.postedAt.localeCompare(b.postedAt);
                case "entry_no":
                    return dir * a.entryNo.localeCompare(b.entryNo, undefined, { numeric: true });
                case "job_order_no":
                    return dir * a.jobOrderNo.localeCompare(b.jobOrderNo, undefined, { numeric: true });
                case "total_debit":
                    return dir * (a.totalDebit - b.totalDebit);
                case "status":
                    return dir * a.status.localeCompare(b.status);
            }
        });
    }, [entries, search, typeFilter, statusFilter, sortCol, sortDir]);

    const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const pageRows = useMemo(
        () => filteredAndSorted.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredAndSorted, safePage, pageSize]
    );

    const toggleSort = (col: SortCol) => {
        if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        else {
            setSortCol(col);
            setSortDir("desc");
        }
        setPage(1);
    };

    const sortIcon = (col: SortCol) => {
        if (sortCol !== col) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
        return sortDir === "asc" ? (
            <ArrowUp className="h-3 w-3 text-primary" />
        ) : (
            <ArrowDown className="h-3 w-3 text-primary" />
        );
    };

    const pageSizeOptions = useMemo<ComboboxOption[]>(
        () => PAGE_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} per page` })),
        []
    );

    const handleExportExcel = async () => {
        if (filteredAndSorted.length === 0) {
            toast.error("No journal entries match your filters.");
            return;
        }
        setExporting(true);
        try {
            const filename = await exportJournalEntriesExcel(filteredAndSorted);
            toast.success(`Exported ${filename}`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel.");
        } finally {
            setExporting(false);
        }
    };

    const handleConfirmReverse = async (confirmJo: string, reason: string) => {
        if (!reverseTarget) return;
        setReversing(true);
        try {
            const res = await reverseJobOrderCloseOut(reverseTarget.jobOrderId, {
                closeRunId: reverseTarget.closeRunId,
                confirmJobOrderNo: confirmJo,
                reason,
            });
            setReverseTarget(null);
            toast.success(
                `Reversed ${res.closeNo}${res.reversalEntryNo ? ` (${res.reversalEntryNo})` : ""}. Job Order reopened to ${res.jobOrderStatus}.`
            );
            await load({ silent: true });
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to reverse journal entry.");
        } finally {
            setReversing(false);
        }
    };

    const hasFilters = Boolean(search.trim() || typeFilter || statusFilter || dateFrom || dateTo);

    return (
        <div ref={topRef} className="mx-auto w-full max-w-[1440px] space-y-4 pb-12">
            {/* Header */}
            <div className="rounded-xl border bg-card p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2">
                        <BookOpen className="h-5 w-5 text-primary" />
                        <h1 className="text-lg font-bold tracking-tight text-foreground">
                            Production Costing · Costing Journal
                        </h1>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Balanced PAS 2 / IAS 2 job close-out journal entries and reversals (immutable audit ledger).
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={refreshing}
                        onClick={() => void load()}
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

            {error && (
                <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* Filters */}
            <div className="rounded-xl border bg-card p-3.5 shadow-2xs space-y-3">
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
                            placeholder="Search entry no., Job Order, product, or poster..."
                            className="h-9 w-full rounded-lg border bg-background pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                    <SearchableCombobox
                        value={typeFilter}
                        options={TYPE_OPTIONS}
                        placeholder="All Entry Types"
                        onChange={(v) => {
                            setTypeFilter(v);
                            setPage(1);
                        }}
                    />
                    <SearchableCombobox
                        value={statusFilter}
                        options={STATUS_OPTIONS}
                        placeholder="All Statuses"
                        onChange={(v) => {
                            setStatusFilter(v);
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
                </div>
                <div className="flex items-center justify-between pt-1 border-t text-xs">
                    <span className="text-muted-foreground tabular-nums">
                        Showing <strong className="text-foreground">{filteredAndSorted.length}</strong> journal entr
                        {filteredAndSorted.length === 1 ? "y" : "ies"}
                    </span>
                    {hasFilters && (
                        <button
                            type="button"
                            onClick={() => {
                                setSearch("");
                                setTypeFilter("");
                                setStatusFilter("");
                                setDateFrom("");
                                setDateTo("");
                                void load({ dateFrom: "", dateTo: "" });
                            }}
                            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted cursor-pointer"
                        >
                            <FilterX className="h-3 w-3" /> Clear Filters
                        </button>
                    )}
                </div>
            </div>

            {/* Journal Entries Table */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="min-h-[380px] overflow-x-auto">
                    {pageRows.length === 0 ? (
                        <div className="flex min-h-[380px] flex-col items-center justify-center gap-2 p-8 text-center">
                            <BookOpen className="h-10 w-10 text-muted-foreground/40" />
                            <h2 className="text-sm font-bold text-foreground">No costing journal entries yet</h2>
                            <p className="max-w-md text-xs text-muted-foreground">
                                Balanced costing journal entries are automatically created whenever a Job Order is closed in Job Close-Out.
                            </p>
                        </div>
                    ) : (
                        <table className="w-full min-w-[1000px] table-fixed border-collapse text-xs">
                            <colgroup>
                                <col className="w-[4%]" />
                                <col className="w-[16%]" />
                                <col className="w-[15%]" />
                                <col className="w-[22%]" />
                                <col className="w-[11%]" />
                                <col className="w-[12%]" />
                                <col className="w-[10%]" />
                                <col className="w-[10%]" />
                            </colgroup>
                            <thead>
                                <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold uppercase text-muted-foreground">
                                    <th className="px-2 py-2.5" />
                                    <th className="px-3 py-2.5">
                                        <button type="button" onClick={() => toggleSort("entry_no")} className="inline-flex items-center gap-1 cursor-pointer">
                                            Entry No. {sortIcon("entry_no")}
                                        </button>
                                    </th>
                                    <th className="px-3 py-2.5">
                                        <button type="button" onClick={() => toggleSort("posted_at")} className="inline-flex items-center gap-1 cursor-pointer">
                                            Posted {sortIcon("posted_at")}
                                        </button>
                                    </th>
                                    <th className="px-3 py-2.5">
                                        <button type="button" onClick={() => toggleSort("job_order_no")} className="inline-flex items-center gap-1 cursor-pointer">
                                            Job Order &amp; Product {sortIcon("job_order_no")}
                                        </button>
                                    </th>
                                    <th className="px-3 py-2.5">
                                        <button type="button" onClick={() => toggleSort("status")} className="inline-flex items-center gap-1 cursor-pointer">
                                            Type / Status {sortIcon("status")}
                                        </button>
                                    </th>
                                    <th className="px-3 py-2.5 text-right">
                                        <button type="button" onClick={() => toggleSort("total_debit")} className="inline-flex items-center gap-1 cursor-pointer">
                                            Dr / Cr Total {sortIcon("total_debit")}
                                        </button>
                                    </th>
                                    <th className="px-3 py-2.5">Posted By</th>
                                    <th className="px-3 py-2.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {pageRows.map((entry) => {
                                    const expanded = Boolean(expandedIds[entry.entryId]);
                                    return (
                                        <React.Fragment key={entry.entryId}>
                                            <tr className="hover:bg-muted/30 transition-colors">
                                                <td className="px-2 py-2.5 text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setExpandedIds((p) => ({
                                                                ...p,
                                                                [entry.entryId]: !p[entry.entryId],
                                                            }))
                                                        }
                                                        className="rounded p-1 hover:bg-muted cursor-pointer"
                                                        aria-label="Toggle journal lines"
                                                    >
                                                        {expanded ? (
                                                            <ChevronDown className="h-3.5 w-3.5" />
                                                        ) : (
                                                            <ChevronRight className="h-3.5 w-3.5" />
                                                        )}
                                                    </button>
                                                </td>
                                                <td className="px-3 py-2.5">
                                                    <div className="truncate font-mono font-bold text-foreground">
                                                        {entry.entryNo}
                                                    </div>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {entry.closeNo}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2.5 tabular-nums">
                                                    <div className="font-medium">{entry.postingDate}</div>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {formatInZone(entry.postedAt, timeZone)}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2.5">
                                                    <Link
                                                        href={`${JOB_CLOSE_OUT_ROUTE}?jobOrderId=${entry.jobOrderId}`}
                                                        className="block truncate font-bold text-primary hover:underline"
                                                    >
                                                        {entry.jobOrderNo}
                                                    </Link>
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {entry.productDescription}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2.5">
                                                    <span
                                                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                                            entry.entryType === "REVERSAL"
                                                                ? "border-destructive/40 bg-destructive/10 text-destructive"
                                                                : entry.status === "REVERSED"
                                                                  ? "border-muted-foreground/30 bg-muted text-muted-foreground"
                                                                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                        }`}
                                                    >
                                                        {entry.entryType === "REVERSAL" ? "Reversal" : entry.status}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2.5 text-right tabular-nums font-bold">
                                                    {formatPeso(entry.totalDebit)}
                                                </td>
                                                <td className="px-3 py-2.5 truncate text-muted-foreground">
                                                    {entry.postedByName}
                                                </td>
                                                <td className="px-3 py-2.5 text-right">
                                                    <div className="inline-flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                if (!openJournalEntryPrintWindow(entry, timeZone)) {
                                                                    toast.error("Pop-up blocked.");
                                                                }
                                                            }}
                                                            className="rounded border p-1.5 hover:bg-muted cursor-pointer"
                                                            title="Print / Save PDF"
                                                        >
                                                            <Printer className="h-3.5 w-3.5" />
                                                        </button>
                                                        {canReverse &&
                                                            entry.entryType === "ORIGINAL" &&
                                                            entry.status === "POSTED" && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setReverseTarget(entry)}
                                                                    className="rounded border border-destructive/40 p-1.5 text-destructive hover:bg-destructive/10 cursor-pointer"
                                                                    title="Strict Reversal"
                                                                >
                                                                    <ShieldAlert className="h-3.5 w-3.5" />
                                                                </button>
                                                            )}
                                                    </div>
                                                </td>
                                            </tr>

                                            <AnimatePresence initial={false}>
                                                {expanded && (
                                                    <tr>
                                                        <td colSpan={8} className="bg-muted/20 p-3">
                                                            <motion.div
                                                                initial={{ opacity: 0, y: -4 }}
                                                                animate={{ opacity: 1, y: 0 }}
                                                                exit={{ opacity: 0, y: -4 }}
                                                                transition={{ duration: 0.16 }}
                                                                className="rounded-lg border bg-card overflow-hidden"
                                                            >
                                                                <table className="w-full border-collapse text-xs">
                                                                    <thead>
                                                                        <tr className="border-b bg-muted/40 text-left text-[10px] font-semibold uppercase text-muted-foreground">
                                                                            <th className="px-3 py-1.5 w-10 text-center">#</th>
                                                                            <th className="px-3 py-1.5 w-28">GL Code</th>
                                                                            <th className="px-3 py-1.5">Account</th>
                                                                            <th className="px-3 py-1.5 text-right w-32">Debit</th>
                                                                            <th className="px-3 py-1.5 text-right w-32">Credit</th>
                                                                            <th className="px-3 py-1.5">Remarks</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody className="divide-y">
                                                                        {entry.lines.map((l) => (
                                                                            <tr key={l.lineNo}>
                                                                                <td className="px-3 py-1.5 text-center text-muted-foreground">{l.lineNo}</td>
                                                                                <td className="px-3 py-1.5 font-mono text-[11px]">{l.glCode || "-"}</td>
                                                                                <td className="px-3 py-1.5 font-medium">{l.accountLabel}</td>
                                                                                <td className="px-3 py-1.5 text-right tabular-nums font-semibold">
                                                                                    {l.debit > 0 ? formatPeso(l.debit) : "-"}
                                                                                </td>
                                                                                <td className="px-3 py-1.5 text-right tabular-nums font-semibold">
                                                                                    {l.credit > 0 ? formatPeso(l.credit) : "-"}
                                                                                </td>
                                                                                <td className="px-3 py-1.5 text-muted-foreground">{l.remarks}</td>
                                                                            </tr>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                            </motion.div>
                                                        </td>
                                                    </tr>
                                                )}
                                            </AnimatePresence>
                                        </React.Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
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

            {reverseTarget && (
                <StrictReversalModal
                    isOpen={Boolean(reverseTarget)}
                    closeNo={reverseTarget.closeNo}
                    jobOrderNo={reverseTarget.jobOrderNo}
                    busy={reversing}
                    onCancel={() => setReverseTarget(null)}
                    onConfirm={handleConfirmReverse}
                />
            )}

            <ScrollControls anchorRef={topRef} />
        </div>
    );
}
