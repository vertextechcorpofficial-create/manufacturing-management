"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterCombobox } from "./FilterCombobox";
import type { ComboboxOption } from "../types";

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 25, 50, 100];

interface PaginationBarProps {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
    pageSizeOptions?: number[];
    itemLabel?: string;
}

export function PaginationBar({
    page,
    pageSize,
    total,
    onPageChange,
    onPageSizeChange,
    pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
    itemLabel = "records",
}: PaginationBarProps) {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
    const end = Math.min(total, page * pageSize);

    const sizeChoices: ComboboxOption[] = Array.from(
        new Set([...pageSizeOptions, pageSize])
    )
        .sort((a, b) => a - b)
        .map((n) => ({ value: String(n), label: `${n} / page` }));

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
            <span className="tabular-nums">
                Showing <strong className="text-foreground">{start}</strong>–
                <strong className="text-foreground">{end}</strong> of{" "}
                <strong className="text-foreground">{total}</strong> {itemLabel}
            </span>
            <div className="flex flex-wrap items-center gap-3">
                {onPageSizeChange ? (
                    <div className="flex items-center gap-2">
                        <span className="whitespace-nowrap">Items per page</span>
                        <FilterCombobox
                            value={String(pageSize)}
                            onValueChange={(val) => {
                                const parsed = Number(val);
                                if (Number.isSafeInteger(parsed) && parsed > 0) {
                                    onPageSizeChange(parsed);
                                }
                            }}
                            options={sizeChoices}
                            placeholder={`${pageSize} / page`}
                            searchPlaceholder="Rows..."
                            ariaLabel="Items per page"
                            className="h-8 w-[108px] text-xs"
                        />
                    </div>
                ) : null}
                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page <= 1}
                        onClick={() => onPageChange(page - 1)}
                        className="h-8 px-2.5"
                    >
                        <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                        Previous
                    </Button>
                    <span className="px-1 font-medium text-foreground tabular-nums">
                        Page {page} of {totalPages}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page >= totalPages}
                        onClick={() => onPageChange(page + 1)}
                        className="h-8 px-2.5"
                    >
                        Next
                        <ChevronRight className="ml-1 h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
        </div>
    );
}
