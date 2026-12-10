"use client";

import React, { useMemo } from "react";
import { RotateCcw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SearchableSelect, type SearchableSelectOption } from "./SearchableSelect";
import type { QueueFilterMeta, QueueFilters } from "../types";

interface DispositionFilterBarProps {
    filters: QueueFilters;
    meta: QueueFilterMeta;
    onChange: (next: QueueFilters) => void;
    onReset: () => void;
}

const STATUS_OPTIONS: SearchableSelectOption[] = [
    { value: "all", label: "All Statuses" },
    { value: "Pending", label: "Pending" },
    { value: "Partial", label: "Partial" },
    { value: "Completed", label: "Completed" },
];

export function DispositionFilterBar({
    filters,
    meta,
    onChange,
    onReset,
}: DispositionFilterBarProps) {
    const update = (patch: Partial<QueueFilters>) => {
        onChange({ ...filters, ...patch });
    };

    const productOptions = useMemo<SearchableSelectOption[]>(
        () => [
            { value: "all", label: "All Products" },
            ...meta.products.map((p) => ({
                value: String(p.productId),
                label: p.productName,
                sublabel: p.productCode || undefined,
            })),
        ],
        [meta.products]
    );

    const branchOptions = useMemo<SearchableSelectOption[]>(
        () => [
            { value: "all", label: "All Sites" },
            ...meta.branches.map((b) => ({
                value: String(b.id),
                label: b.branchName,
                sublabel: b.branchCode || undefined,
            })),
        ],
        [meta.branches]
    );

    const hasActive =
        filters.search.trim() !== "" ||
        filters.productId !== "all" ||
        filters.branchId !== "all" ||
        filters.status !== "all" ||
        filters.dateFrom !== "";

    return (
        <div className="rounded-lg border bg-card p-3.5 shadow-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
                <div className="relative lg:col-span-3">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        value={filters.search}
                        onChange={(e) => update({ search: e.target.value })}
                        placeholder="Search reference no..."
                        className="w-full pl-8 text-sm"
                    />
                </div>

                <div className="lg:col-span-3">
                    <SearchableSelect
                        value={filters.productId}
                        onValueChange={(value) => update({ productId: value })}
                        options={productOptions}
                        placeholder="Product"
                        searchPlaceholder="Search product..."
                    />
                </div>

                <div className="lg:col-span-2">
                    <SearchableSelect
                        value={filters.branchId}
                        onValueChange={(value) => update({ branchId: value })}
                        options={branchOptions}
                        placeholder="Site / Branch"
                        searchPlaceholder="Search site..."
                    />
                </div>

                <div className="lg:col-span-2">
                    <SearchableSelect
                        value={filters.status}
                        onValueChange={(value) => update({ status: value })}
                        options={STATUS_OPTIONS}
                        placeholder="Status"
                        searchPlaceholder="Search status..."
                    />
                </div>

                <div className="flex items-center gap-2 lg:col-span-2">
                    <Input
                        type="date"
                        value={filters.dateFrom}
                        onChange={(e) => update({ dateFrom: e.target.value })}
                        aria-label="Date from"
                        className="w-full text-xs"
                    />
                    {hasActive && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={onReset}
                            title="Reset filters"
                            className="shrink-0"
                        >
                            <RotateCcw className="h-4 w-4" />
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
