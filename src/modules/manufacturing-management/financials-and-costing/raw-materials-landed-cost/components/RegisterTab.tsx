"use client";

import React from "react";
import { motion } from "framer-motion";
import { Download, Eye, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { formatInZone } from "@/lib/datetime";
import { buildCurrencyComboboxOptions, formatPct, formatPhp, formatRate } from "../utils/format";
import { FilterCombobox } from "./FilterCombobox";
import { AnimatedEmptyState } from "./MotionPrimitives";
import { PaginationBar } from "./PaginationBar";
import type {
    ComboboxOption,
    FilterOptionsPayload,
    LiveForexPayload,
    RegisterRow,
} from "../types";

interface RegisterTabProps {
    rows: RegisterRow[];
    total: number;
    page: number;
    pageSize: number;
    loading: boolean;
    filters: FilterOptionsPayload | null;
    liveForex: LiveForexPayload | null;
    query: string;
    supplierId: string;
    branchId: string;
    poCurrencyCode: string;
    dateFrom: string;
    dateTo: string;
    timeZone: string | null;
    onQueryChange: (v: string) => void;
    onSupplierChange: (v: string) => void;
    onBranchChange: (v: string) => void;
    onCurrencyChange: (v: string) => void;
    onDateFromChange: (v: string) => void;
    onDateToChange: (v: string) => void;
    onResetFilters: () => void;
    onPageChange: (p: number) => void;
    onPageSizeChange: (size: number) => void;
    onOpenDetail: (computationId: number) => void;
    onExportCsv: () => void;
}

export function RegisterTab({
    rows,
    total,
    page,
    pageSize,
    loading,
    filters,
    liveForex,
    query,
    supplierId,
    branchId,
    poCurrencyCode,
    dateFrom,
    dateTo,
    timeZone,
    onQueryChange,
    onSupplierChange,
    onBranchChange,
    onCurrencyChange,
    onDateFromChange,
    onDateToChange,
    onResetFilters,
    onPageChange,
    onPageSizeChange,
    onOpenDetail,
    onExportCsv,
}: RegisterTabProps) {
    const supplierOptions: ComboboxOption[] = [
        { value: "", label: "All suppliers" },
        ...(filters?.suppliers || []).map((s) => ({ value: String(s.id), label: s.name })),
    ];
    const branchOptions: ComboboxOption[] = [
        { value: "", label: "All branches" },
        ...(filters?.branches || []).map((b) => ({
            value: String(b.id),
            label: b.name,
            hint: b.code || undefined,
        })),
    ];
    const currencyOptions = buildCurrencyComboboxOptions(filters?.currencies, liveForex);

    const hasActiveFilters = Boolean(
        query.trim() || supplierId || branchId || poCurrencyCode || dateFrom || dateTo
    );

    return (
        <div className="rounded-xl border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                <div>
                    <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-foreground">Landed Cost Register</h2>
                        <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]">
                            Finalized POs Only
                        </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Materials &amp; Packaging totals from finalized purchase orders (all monetary amounts shown in PHP).
                    </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={onExportCsv} disabled={loading || rows.length === 0}>
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Export CSV
                </Button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 border-b bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-12">
                <div className="relative lg:col-span-3">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        value={query}
                        onChange={(e) => onQueryChange(e.target.value)}
                        placeholder="Search LC no., PO no., supplier, branch..."
                        className="h-9 bg-background pl-8 text-sm"
                    />
                </div>
                <div className="lg:col-span-2">
                    <FilterCombobox
                        value={supplierId}
                        onValueChange={onSupplierChange}
                        options={supplierOptions}
                        placeholder="All suppliers"
                        searchPlaceholder="Search supplier..."
                        className="w-full bg-background"
                    />
                </div>
                <div className="lg:col-span-2">
                    <FilterCombobox
                        value={branchId}
                        onValueChange={onBranchChange}
                        options={branchOptions}
                        placeholder="All branches"
                        searchPlaceholder="Search branch..."
                        className="w-full bg-background"
                    />
                </div>
                <div className="lg:col-span-2">
                    <FilterCombobox
                        value={poCurrencyCode}
                        onValueChange={onCurrencyChange}
                        options={currencyOptions}
                        placeholder="All currencies"
                        searchPlaceholder="Search ISO currency..."
                        className="w-full bg-background"
                    />
                </div>
                <div className="flex items-center gap-1.5 lg:col-span-3">
                    <Input
                        type="date"
                        aria-label="Finalized from date"
                        value={dateFrom}
                        onChange={(e) => onDateFromChange(e.target.value)}
                        className="h-9 bg-background text-xs"
                    />
                    <Input
                        type="date"
                        aria-label="Finalized to date"
                        value={dateTo}
                        onChange={(e) => onDateToChange(e.target.value)}
                        className="h-9 bg-background text-xs"
                    />
                    {hasActiveFilters ? (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Reset filters"
                            onClick={onResetFilters}
                            className="h-9 w-9 shrink-0"
                        >
                            <RotateCcw className="h-4 w-4" />
                        </Button>
                    ) : null}
                </div>
            </div>

            {loading ? (
                <div className="space-y-2 p-4">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-11 w-full" />
                    ))}
                </div>
            ) : rows.length === 0 ? (
                <div className="p-6">
                    <AnimatedEmptyState
                        title="No finalized landed-cost records found"
                        description={
                            hasActiveFilters
                                ? "Try clearing or adjusting your search and filter selections."
                                : "Finalized purchase orders containing Raw Materials or Packaging Items will appear here automatically."
                        }
                        action={
                            hasActiveFilters ? (
                                <Button type="button" variant="outline" size="sm" onClick={onResetFilters}>
                                    Clear Filters
                                </Button>
                            ) : undefined
                        }
                    />
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <Table className="min-w-[1060px]">
                        <TableHeader>
                            <TableRow className="bg-muted/30">
                                <TableHead>Cost Sheet / PO</TableHead>
                                <TableHead>Supplier / Branch</TableHead>
                                <TableHead>Currency / Rate</TableHead>
                                <TableHead className="text-right">Purchase Cost</TableHead>
                                <TableHead className="text-right">Added Charges</TableHead>
                                <TableHead className="text-right">Added %</TableHead>
                                <TableHead className="text-right">Landed Total</TableHead>
                                <TableHead>Notes</TableHead>
                                <TableHead>Finalized Date</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map((row, idx) => (
                                <motion.tr
                                    key={row.computationId}
                                    initial={{ opacity: 0, y: -6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.14, delay: Math.min(idx * 0.02, 0.2) }}
                                    className="border-b transition-colors hover:bg-muted/40"
                                >
                                    <TableCell>
                                        <button
                                            type="button"
                                            onClick={() => onOpenDetail(row.computationId)}
                                            className="text-left font-semibold text-blue-700 hover:underline dark:text-blue-400"
                                        >
                                            {row.landedCostNo}
                                        </button>
                                        <div className="text-xs text-muted-foreground">
                                            {row.purchaseOrderNo} • {row.rmPkgItemCount} item
                                            {row.rmPkgItemCount === 1 ? "" : "s"}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="max-w-[220px] truncate font-medium">{row.supplierName}</div>
                                        <div className="max-w-[220px] truncate text-xs text-muted-foreground">
                                            {row.branchName}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="outline" className="font-mono text-[11px]">
                                            {row.poCurrencyCode}
                                        </Badge>
                                        {row.poCurrencyCode !== "PHP" && row.poCurrencyCode !== "-" ? (
                                            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                                                {row.poExchangeRate ? `₱${formatRate(row.poExchangeRate)}` : "-"}
                                            </div>
                                        ) : null}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                        {formatPhp(row.rmPkgPurchaseValue, 2)}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                        {formatPhp(row.rmPkgAdditionalCost, 2)}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                        {formatPct(row.addedCostPct)}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                                        {formatPhp(row.rmPkgLandedTotal, 2)}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-wrap gap-1">
                                            {row.fgLineCount > 0 ? (
                                                <Badge
                                                    variant="outline"
                                                    className="bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
                                                >
                                                    +{row.fgLineCount} {row.fgProductTypeName}
                                                </Badge>
                                            ) : null}
                                            {row.excludedLineCount > 0 ? (
                                                <Badge
                                                    variant="outline"
                                                    className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                                >
                                                    {row.excludedLineCount} excluded
                                                </Badge>
                                            ) : null}
                                            {row.fgLineCount === 0 && row.excludedLineCount === 0 ? (
                                                <span className="text-xs text-muted-foreground">-</span>
                                            ) : null}
                                        </div>
                                    </TableCell>
                                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                                        {formatInZone(row.finalizedAtUtc, timeZone)}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => onOpenDetail(row.computationId)}
                                            className="h-8 px-2 text-xs"
                                        >
                                            <Eye className="mr-1 h-3.5 w-3.5" />
                                            View
                                        </Button>
                                    </TableCell>
                                </motion.tr>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}

            <PaginationBar
                page={page}
                pageSize={pageSize}
                total={total}
                onPageChange={onPageChange}
                onPageSizeChange={onPageSizeChange}
                itemLabel="finalized sheets"
            />
        </div>
    );
}
