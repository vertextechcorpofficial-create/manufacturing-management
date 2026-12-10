"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { MotionEmptyState } from "./MotionPrimitives";

export interface TableColumnDef<T> {
    id: string;
    header: string;
    sortable?: boolean;
    sortValue?: (row: T) => string | number | null | undefined;
    searchValue?: (row: T) => string;
    align?: "left" | "center" | "right";
    width?: string;
    headerClassName?: string;
    cellClassName?: string;
    render: (row: T, rowIndex: number) => React.ReactNode;
}

interface SortablePaginatedTableProps<T> {
    data: T[];
    columns: TableColumnDef<T>[];
    getRowKey: (row: T, index: number) => string;
    searchPlaceholder?: string;
    searchQuery?: string;
    onSearchChange?: (q: string) => void;
    hideSearch?: boolean;
    toolbarLeft?: React.ReactNode;
    toolbarRight?: React.ReactNode;
    defaultPageSize?: number;
    pageSizeOptions?: number[];
    defaultSort?: { id: string; dir: "asc" | "desc" } | null;
    isLoading?: boolean;
    isRefreshing?: boolean;
    emptyTitle?: string;
    emptyDescription?: string;
    emptyIcon?: React.ReactNode;
    emptyAction?: React.ReactNode;
    minHeightClass?: string;
    tableMinWidthClass?: string;
    renderMobileCard?: (row: T, index: number) => React.ReactNode;
    onRowClick?: (row: T) => void;
    rowClassName?: (row: T) => string;
    footerRow?: React.ReactNode;
    filterResetKey?: string;
}

export function SortablePaginatedTable<T>({
    data,
    columns,
    getRowKey,
    searchPlaceholder = "Search records...",
    searchQuery: controlledSearch,
    onSearchChange,
    hideSearch = false,
    toolbarLeft,
    toolbarRight,
    defaultPageSize = 10,
    pageSizeOptions = [10, 25, 50, 100],
    defaultSort = null,
    isLoading = false,
    isRefreshing = false,
    emptyTitle = "No records found",
    emptyDescription = "Try adjusting your search or filter selections.",
    emptyIcon,
    emptyAction,
    minHeightClass = "min-h-[340px]",
    tableMinWidthClass = "min-w-[780px]",
    renderMobileCard,
    onRowClick,
    rowClassName,
    footerRow,
    filterResetKey = "",
}: SortablePaginatedTableProps<T>) {
    const [internalSearch, setInternalSearch] = useState("");
    const [sortState, setSortState] = useState<{ id: string; dir: "asc" | "desc" } | null>(defaultSort);
    const [pageState, setPageState] = useState<{ resetKey: string; page: number }>({
        resetKey: filterResetKey,
        page: 1,
    });
    const [pageSize, setPageSize] = useState(defaultPageSize);

    const page = pageState.resetKey === filterResetKey ? pageState.page : 1;
    const setPage = (updater: number | ((prev: number) => number)) => {
        setPageState((prev) => {
            const current = prev.resetKey === filterResetKey ? prev.page : 1;
            const next = typeof updater === "function" ? updater(current) : updater;
            return { resetKey: filterResetKey, page: next };
        });
    };

    const search = controlledSearch !== undefined ? controlledSearch : internalSearch;
    const handleSearch = (val: string) => {
        if (onSearchChange) onSearchChange(val);
        else setInternalSearch(val);
        setPage(1);
    };

    const filteredData = useMemo(() => {
        // When search is controlled externally, still filter if columns define searchValue and caller wants local search
        const q = search.trim().toLowerCase();
        if (!q || onSearchChange) return data;
        return data.filter((row) =>
            columns.some((col) => {
                if (col.searchValue) {
                    return col.searchValue(row).toLowerCase().includes(q);
                }
                if (col.sortValue) {
                    const val = col.sortValue(row);
                    return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
                }
                return false;
            })
        );
    }, [data, search, onSearchChange, columns]);

    const sortedData = useMemo(() => {
        if (!sortState) return filteredData;
        const col = columns.find((c) => c.id === sortState.id);
        if (!col || !col.sortValue) return filteredData;
        const dirFactor = sortState.dir === "asc" ? 1 : -1;
        return [...filteredData].sort((a, b) => {
            const av = col.sortValue!(a);
            const bv = col.sortValue!(b);
            if (av === bv) return 0;
            if (av === null || av === undefined || av === "") return 1;
            if (bv === null || bv === undefined || bv === "") return -1;
            if (typeof av === "number" && typeof bv === "number") {
                return (av - bv) * dirFactor;
            }
            return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: "base" }) * dirFactor;
        });
    }, [filteredData, sortState, columns]);

    const totalItems = sortedData.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const pageRows = sortedData.slice(startIdx, startIdx + pageSize);

    const toggleSort = (colId: string) => {
        setSortState((prev) => {
            if (!prev || prev.id !== colId) return { id: colId, dir: "asc" };
            if (prev.dir === "asc") return { id: colId, dir: "desc" };
            return null;
        });
        setPage(1);
    };

    return (
        <div className="space-y-3">
            {/* Toolbar */}
            {(!hideSearch || toolbarLeft || toolbarRight || isRefreshing) ? (
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                        {!hideSearch ? (
                            <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    type="search"
                                    value={search}
                                    onChange={(e) => handleSearch(e.target.value)}
                                    placeholder={searchPlaceholder}
                                    aria-label={searchPlaceholder}
                                    className="pl-9 text-sm"
                                />
                            </div>
                        ) : null}
                        {toolbarLeft}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {isRefreshing ? (
                            <span
                                role="status"
                                aria-live="polite"
                                className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-2.5 py-1 text-xs font-medium text-muted-foreground"
                            >
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                Updating...
                            </span>
                        ) : null}
                        {toolbarRight}
                    </div>
                </div>
            ) : null}

            {/* Table / Cards Body — strictly min-height only, NEVER max-height */}
            <div className={cn("relative rounded-xl border border-border/80 bg-card", minHeightClass)}>
                <AnimatePresence mode="wait" initial={false}>
                    {isLoading && data.length === 0 ? (
                        <motion.div
                            key="table-loading"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.16 }}
                            className="space-y-3 p-4"
                            role="status"
                            aria-label="Loading records"
                        >
                            {Array.from({ length: 6 }).map((_, idx) => (
                                <Skeleton key={idx} className="h-12 w-full rounded-lg" />
                            ))}
                        </motion.div>
                    ) : pageRows.length === 0 ? (
                        <motion.div
                            key="table-empty"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.18 }}
                            className="p-4"
                        >
                            <MotionEmptyState
                                icon={emptyIcon}
                                title={emptyTitle}
                                description={emptyDescription}
                                action={emptyAction}
                            />
                        </motion.div>
                    ) : (
                        <motion.div
                            key="table-content"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.16 }}
                        >
                            {/* Mobile / Narrow Card Stack */}
                            <div className={cn("divide-y divide-border/70 md:hidden", isRefreshing && "opacity-90 transition-opacity")}>
                                {pageRows.map((row, idx) => (
                                    <motion.div
                                        key={getRowKey(row, startIdx + idx)}
                                        initial={{ opacity: 0, y: -6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{
                                            duration: 0.18,
                                            delay: Math.min(idx * 0.025, 0.18),
                                            ease: [0.22, 1, 0.36, 1],
                                        }}
                                        onClick={onRowClick ? () => onRowClick(row) : undefined}
                                        className={cn("p-3.5", onRowClick && "cursor-pointer hover:bg-muted/30", rowClassName?.(row))}
                                    >
                                        {renderMobileCard ? (
                                            renderMobileCard(row, startIdx + idx)
                                        ) : (
                                            <dl className="grid grid-cols-1 gap-2 text-xs">
                                                {columns.map((col) => (
                                                    <div key={col.id} className="flex items-start justify-between gap-3">
                                                        <dt className="shrink-0 font-semibold text-muted-foreground">{col.header}</dt>
                                                        <dd className="min-w-0 text-right text-foreground">
                                                            {col.render(row, startIdx + idx)}
                                                        </dd>
                                                    </div>
                                                ))}
                                            </dl>
                                        )}
                                    </motion.div>
                                ))}
                            </div>

                            {/* Tablet & Desktop Table */}
                            <div className={cn("hidden overflow-x-auto md:block", isRefreshing && "opacity-90 transition-opacity")}>
                                <table
                                    className={cn(
                                        "w-full border-collapse text-sm",
                                        columns.some((c) => Boolean(c.width)) ? "table-fixed" : "table-auto",
                                        tableMinWidthClass
                                    )}
                                >
                                    {columns.some((c) => Boolean(c.width)) ? (
                                        <colgroup>
                                            {columns.map((col) => (
                                                <col key={col.id} style={col.width ? { width: col.width } : undefined} />
                                            ))}
                                        </colgroup>
                                    ) : null}
                                    <thead className="border-b border-border bg-muted/40">
                                        <tr>
                                            {columns.map((col) => {
                                                const isSorted = sortState?.id === col.id;
                                                const alignClass =
                                                    col.align === "right"
                                                        ? "text-right"
                                                        : col.align === "center"
                                                            ? "text-center"
                                                            : "text-left";
                                                return (
                                                    <th
                                                        key={col.id}
                                                        scope="col"
                                                        className={cn(
                                                            "whitespace-nowrap px-3.5 py-3 text-xs font-bold uppercase tracking-wider text-muted-foreground",
                                                            alignClass,
                                                            col.headerClassName
                                                        )}
                                                    >
                                                        {col.sortable && col.sortValue ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleSort(col.id)}
                                                                className={cn(
                                                                    "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1 py-0.5 text-xs font-bold uppercase tracking-wider text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                                                                    col.align === "right" && "ml-auto justify-end",
                                                                    col.align === "center" && "mx-auto justify-center"
                                                                )}
                                                            >
                                                                <span className="whitespace-nowrap">{col.header}</span>
                                                                {isSorted && sortState?.dir === "asc" ? (
                                                                    <ArrowUp className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                                                                ) : isSorted && sortState?.dir === "desc" ? (
                                                                    <ArrowDown className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                                                                ) : (
                                                                    <ArrowUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
                                                                )}
                                                            </button>
                                                        ) : (
                                                            col.header
                                                        )}
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/70">
                                        {pageRows.map((row, idx) => (
                                            <motion.tr
                                                key={getRowKey(row, startIdx + idx)}
                                                initial={{ opacity: 0, y: -6 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{
                                                    duration: 0.18,
                                                    delay: Math.min(idx * 0.025, 0.18),
                                                    ease: [0.22, 1, 0.36, 1],
                                                }}
                                                onClick={onRowClick ? () => onRowClick(row) : undefined}
                                                className={cn(
                                                    "transition-colors hover:bg-muted/25",
                                                    onRowClick && "cursor-pointer",
                                                    rowClassName?.(row)
                                                )}
                                            >
                                                {columns.map((col) => {
                                                    const alignClass =
                                                        col.align === "right"
                                                            ? "text-right"
                                                            : col.align === "center"
                                                                ? "text-center"
                                                                : "text-left";
                                                    return (
                                                        <td
                                                            key={col.id}
                                                            className={cn("break-words px-3.5 py-3 align-top", alignClass, col.cellClassName)}
                                                        >
                                                            {col.render(row, startIdx + idx)}
                                                        </td>
                                                    );
                                                })}
                                            </motion.tr>
                                        ))}
                                        {footerRow}
                                    </tbody>
                                </table>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-col items-center justify-between gap-2.5 rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-xs sm:flex-row">
                <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                    <span>
                        Showing{" "}
                        <strong className="text-foreground">
                            {totalItems === 0 ? 0 : startIdx + 1}–{Math.min(startIdx + pageSize, totalItems)}
                        </strong>{" "}
                        of <strong className="text-foreground">{totalItems}</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                        <span>Rows:</span>
                        <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                            {pageSizeOptions.map((size) => (
                                <button
                                    key={size}
                                    type="button"
                                    onClick={() => {
                                        setPageSize(size);
                                        setPage(1);
                                    }}
                                    className={cn(
                                        "h-7 min-w-7 rounded-md px-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                                        pageSize === size
                                            ? "bg-primary text-primary-foreground"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    {size}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="gap-1 px-2.5 text-xs font-semibold"
                    >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Previous
                    </Button>
                    <span className="min-w-[74px] text-center font-medium text-foreground">
                        Page {safePage} / {totalPages}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="gap-1 px-2.5 text-xs font-semibold"
                    >
                        Next
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                </div>
            </div>
        </div>
    );
}
