"use client";

import React, { useMemo, useState } from "react";
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ChevronLeft,
    ChevronRight,
    Eye,
    Info
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
    SupplierKpiRow,
    SupplierKpiStatus,
    SupplierTendency
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface SupplierRegistryTableProps {
    rows: SupplierKpiRow[];
    onSelectSupplier: (supplierId: number) => void;
}

type SortKey =
    | "supplierName"
    | "origin"
    | "primaryItemCategory"
    | "avgLeadTimeDays"
    | "fulfillmentPct"
    | "otdPct"
    | "kpiScore"
    | "status";

function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "SP";
    return parts
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || "")
        .join("");
}

function statusBadgeClass(status: SupplierKpiStatus): string {
    if (status === "Preferred") {
        return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/20";
    }
    if (status === "At Risk") {
        return "bg-destructive/15 text-destructive border-destructive/20";
    }
    if (status === "Watchlist") {
        return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/20";
    }
    return "bg-muted text-muted-foreground border-border";
}

function tendencyDisplay(tendency: SupplierTendency): { symbol: string; className: string } {
    if (tendency === "Improving") {
        return { symbol: "↗", className: "text-emerald-600 dark:text-emerald-400 font-semibold" };
    }
    if (tendency === "Declining") {
        return { symbol: "↘", className: "text-destructive font-semibold" };
    }
    if (tendency === "Stable") {
        return { symbol: "→", className: "text-amber-600 dark:text-amber-400 font-semibold" };
    }
    return { symbol: "—", className: "text-muted-foreground" };
}

export function SupplierRegistryTable({
    rows,
    onSelectSupplier
}: SupplierRegistryTableProps) {
    const [sortKey, setSortKey] = useState<SortKey>("kpiScore");
    const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
    const [page, setPage] = useState(1);
    const pageSize = 15;

    const handleSort = (key: SortKey) => {
        if (sortKey === key) {
            setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
        } else {
            setSortKey(key);
            setSortDir(key === "supplierName" || key === "origin" ? "asc" : "desc");
        }
        setPage(1);
    };

    const sortedRows = useMemo(() => {
        const copy = [...rows];
        copy.sort((a, b) => {
            const av = a[sortKey];
            const bv = b[sortKey];
            if (av === null && bv === null) return 0;
            if (av === null) return 1;
            if (bv === null) return -1;

            let cmp = 0;
            if (typeof av === "number" && typeof bv === "number") {
                cmp = av - bv;
            } else {
                cmp = String(av).localeCompare(String(bv));
            }
            return sortDir === "asc" ? cmp : -cmp;
        });
        return copy;
    }, [rows, sortKey, sortDir]);

    const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const paginatedRows = sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize);

    const renderSortIcon = (key: SortKey) => {
        if (sortKey !== key) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
        return sortDir === "asc" ? (
            <ArrowUp className="h-3 w-3 text-primary" />
        ) : (
            <ArrowDown className="h-3 w-3 text-primary" />
        );
    };

    return (
        <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-b px-4 py-3">
                <div>
                    <h3 className="text-sm font-semibold text-foreground">
                        Supplier Performance Registry
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        Showing {sortedRows.length} supplier{sortedRows.length === 1 ? "" : "s"} • Select a supplier to open its scorecard & transaction drill-down
                    </p>
                </div>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs min-w-[920px]">
                    <thead>
                        <tr className="border-b bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            <th className="px-4 py-2.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort("supplierName")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    Supplier {renderSortIcon("supplierName")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort("origin")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    Origin {renderSortIcon("origin")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort("primaryItemCategory")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    Category {renderSortIcon("primaryItemCategory")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5 text-right">
                                <button
                                    type="button"
                                    onClick={() => handleSort("avgLeadTimeDays")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    Avg. Lead Time {renderSortIcon("avgLeadTimeDays")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5 text-right">
                                <button
                                    type="button"
                                    onClick={() => handleSort("fulfillmentPct")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    Fulfillment {renderSortIcon("fulfillmentPct")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5 text-right">
                                <button
                                    type="button"
                                    onClick={() => handleSort("otdPct")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    OTD % {renderSortIcon("otdPct")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5">Tendency</th>
                            <th className="px-3 py-2.5 text-right">
                                <button
                                    type="button"
                                    onClick={() => handleSort("kpiScore")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    KPI Score {renderSortIcon("kpiScore")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort("status")}
                                    className="inline-flex items-center gap-1 hover:text-foreground"
                                >
                                    Status {renderSortIcon("status")}
                                </button>
                            </th>
                            <th className="px-3 py-2.5 text-right">Scorecard</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {paginatedRows.length === 0 ? (
                            <tr>
                                <td colSpan={10} className="px-4 py-10 text-center text-muted-foreground">
                                    No suppliers match the selected filters.
                                </td>
                            </tr>
                        ) : (
                            paginatedRows.map((row) => {
                                const trend = tendencyDisplay(row.tendency);
                                return (
                                    <tr
                                        key={row.supplierId}
                                        onClick={() => onSelectSupplier(row.supplierId)}
                                        className="cursor-pointer transition-colors hover:bg-muted/40"
                                    >
                                        <td className="px-4 py-2.5">
                                            <div className="flex items-center gap-2.5">
                                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-[10px] font-bold text-primary">
                                                    {getInitials(row.supplierName)}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-foreground truncate max-w-[230px]">
                                                        {row.supplierName}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground">
                                                        {row.eligiblePoCount} PO{row.eligiblePoCount === 1 ? "" : "s"} •{" "}
                                                        {row.receiptCount} receipt{row.receiptCount === 1 ? "" : "s"}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <div className="text-foreground">{row.origin}</div>
                                            <div className="text-[10px] text-muted-foreground">
                                                {row.isForeign ? "Imported" : "Domestic"}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5 text-muted-foreground">
                                            {row.primaryItemCategory}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                                            {row.avgLeadTimeDays !== null
                                                ? `${row.avgLeadTimeDays.toFixed(1)} d`
                                                : "No Data"}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                                            {row.fulfillmentPct !== null
                                                ? `${row.fulfillmentPct.toFixed(1)}%`
                                                : "No Data"}
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                                            {row.otdPct !== null ? `${row.otdPct.toFixed(1)}%` : "No Data"}
                                        </td>
                                        <td className={`px-3 py-2.5 ${trend.className}`}>
                                            {trend.symbol} {row.tendency}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-foreground">
                                            <div className="inline-flex flex-col items-end">
                                                <span>{row.kpiScore !== null ? row.kpiScore.toFixed(1) : "—"}</span>
                                                {row.kpiScore !== null && row.hasIncompleteData && (
                                                    <span
                                                        className="text-[9px] font-medium text-amber-600 dark:text-amber-400"
                                                        title={`Normalized across available KPIs. Missing: ${row.missingKpiMetrics.join(", ")}`}
                                                    >
                                                        Incomplete
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <span
                                                title={row.statusReason}
                                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(
                                                    row.status
                                                )}`}
                                            >
                                                <span>{row.status}</span>
                                                {row.status !== "Preferred" && (
                                                    <Info className="h-3 w-3 opacity-75 shrink-0" />
                                                )}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2.5 text-right">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onSelectSupplier(row.supplierId);
                                                }}
                                                className="h-7 px-2 text-xs gap-1"
                                            >
                                                <Eye className="h-3.5 w-3.5" />
                                                <span>View</span>
                                            </Button>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {totalPages > 1 && (
                <div className="flex items-center justify-between border-t px-4 py-2.5 text-xs text-muted-foreground">
                    <span>
                        Page {safePage} of {totalPages} ({sortedRows.length} total)
                    </span>
                    <div className="flex items-center gap-1.5">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={safePage <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="h-7 px-2 text-xs"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Prev
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={safePage >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="h-7 px-2 text-xs"
                        >
                            Next
                            <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
