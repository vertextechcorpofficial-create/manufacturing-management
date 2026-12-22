"use client";

import React, { useMemo } from "react";
import {
    Download,
    Loader2,
    RefreshCw,
    RotateCcw,
    Search,
    X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
    ComboboxOption,
    FilterState,
    SupplierOption,
} from "../types";
import { SearchableCombobox } from "./SearchableCombobox";

interface FilterToolbarProps {
    searchInput: string;
    onSearchChange: (value: string) => void;
    filters: FilterState;
    productTypes: Array<{ id: number; name: string }>;
    suppliers: SupplierOption[];
    isLoadingSuppliers: boolean;
    isLoadingList: boolean;
    isExporting: boolean;
    hasActiveFilters: boolean;
    onProductTypeChange: (productTypeId: number | null) => void;
    onSupplierChange: (supplierId: number | null) => void;
    onOnlyWithQuotesChange: (checked: boolean) => void;
    onClearUnderThree: () => void;
    onResetFilters: () => void;
    onRefresh: () => void;
    onExportExcel: () => void;
}

export function FilterToolbar({
    searchInput,
    onSearchChange,
    filters,
    productTypes,
    suppliers,
    isLoadingSuppliers,
    isLoadingList,
    isExporting,
    hasActiveFilters,
    onProductTypeChange,
    onSupplierChange,
    onOnlyWithQuotesChange,
    onClearUnderThree,
    onResetFilters,
    onRefresh,
    onExportExcel,
}: FilterToolbarProps) {
    const typeSegments = useMemo<Array<{ value: number | null; label: string }>>(() => {
        return [
            { value: null, label: "All" },
            ...productTypes.map((pt) => ({ value: pt.id, label: pt.name || "-" })),
        ];
    }, [productTypes]);

    const supplierOptions = useMemo<ComboboxOption[]>(() => {
        const base: ComboboxOption[] = [
            { value: "all", label: "All Suppliers", hint: "Show items from any supplier" },
        ];
        for (const s of suppliers) {
            base.push({
                value: String(s.id),
                label: s.name,
                hint: [s.shortcut, s.isForeign ? "Foreign" : "Local"].filter(Boolean).join(" · "),
                keywords: s.shortcut || undefined,
            });
        }
        return base;
    }, [suppliers]);

    return (
        <div className="flex flex-col gap-2.5 rounded-xl border bg-card p-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Left filter group */}
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    {/* Search input */}
                    <div className="relative min-w-[200px] flex-1 sm:max-w-[260px]">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={searchInput}
                            onChange={(e) => onSearchChange(e.target.value)}
                            placeholder="Search SKU, item, or supplier..."
                            aria-label="Search SKU, item name, or supplier"
                            className="h-9 pl-9 pr-8 text-sm"
                        />
                        {searchInput ? (
                            <button
                                type="button"
                                onClick={() => onSearchChange("")}
                                aria-label="Clear search"
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        ) : null}
                    </div>

                    {/* Segmented Product Type toggle */}
                    <div
                        className="inline-flex h-9 items-center rounded-lg border bg-muted/40 p-0.5"
                        role="group"
                        aria-label="Filter by item type"
                    >
                        {typeSegments.map((seg) => {
                            const active = filters.productTypeId === seg.value;
                            return (
                                <button
                                    key={String(seg.value ?? "all")}
                                    type="button"
                                    onClick={() => onProductTypeChange(seg.value)}
                                    className={cn(
                                        "h-8 rounded-md px-3 text-xs font-medium transition-all",
                                        active
                                            ? "bg-background text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    {seg.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Searchable Supplier Combobox */}
                    <SearchableCombobox
                        value={filters.supplierId ? String(filters.supplierId) : "all"}
                        onValueChange={(val) =>
                            onSupplierChange(val === "all" ? null : Number(val))
                        }
                        options={supplierOptions}
                        placeholder={isLoadingSuppliers ? "Loading suppliers..." : "All Suppliers"}
                        searchPlaceholder="Search supplier..."
                        emptyText="No active suppliers found."
                        className="w-full sm:w-[205px]"
                        disabled={isLoadingSuppliers}
                        ariaLabel="Filter by supplier"
                    />

                    {/* Only items with quotes checkbox */}
                    <label className="flex h-9 cursor-pointer select-none items-center gap-2 rounded-lg border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent/40">
                        <Checkbox
                            checked={filters.onlyWithQuotes}
                            onCheckedChange={(checked) => onOnlyWithQuotesChange(checked === true)}
                        />
                        <span className="whitespace-nowrap">Quoted only</span>
                    </label>
                </div>

                {/* Right actions */}
                <div className="flex flex-wrap items-center gap-1.5">
                    {hasActiveFilters ? (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={onResetFilters}
                            className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                        >
                            <RotateCcw className="mr-1 h-3.5 w-3.5" />
                            Reset
                        </Button>
                    ) : null}
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={onRefresh}
                        disabled={isLoadingList}
                        aria-label="Refresh items"
                        title="Refresh"
                        className="h-9 w-9"
                    >
                        <RefreshCw
                            className={cn("h-3.5 w-3.5", isLoadingList && "animate-spin")}
                        />
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        onClick={onExportExcel}
                        disabled={isExporting || isLoadingList}
                        className="h-9 bg-slate-900 px-3.5 text-xs text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                    >
                        {isExporting ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Download className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Export Excel
                    </Button>
                </div>
            </div>

            {/* Secondary pill only for the KPI card quick filter */}
            {filters.underThreeSuppliers ? (
                <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-xs">
                    <span className="text-muted-foreground">Quick filter:</span>
                    <button
                        type="button"
                        onClick={onClearUnderThree}
                        className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                    >
                        &lt; 3 Active Suppliers
                        <X className="h-3 w-3" />
                    </button>
                </div>
            ) : null}
        </div>
    );
}
