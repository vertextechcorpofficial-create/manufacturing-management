"use client";

import React, { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PaginationBarProps {
    page: number;
    pageSize: number;
    totalItems: number;
    itemLabel?: string;
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
    pageSizeChoices?: number[];
}

export function PaginationBar({
    page,
    pageSize,
    totalItems,
    itemLabel = "items",
    onPageChange,
    onPageSizeChange,
    pageSizeChoices = [10, 20, 50],
}: PaginationBarProps) {
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
    const endIdx = Math.min(totalItems, safePage * pageSize);

    const pageNumbers = useMemo(() => {
        const result: Array<number | "ellipsis"> = [];
        if (totalPages <= 7) {
            for (let i = 1; i <= totalPages; i += 1) result.push(i);
            return result;
        }
        result.push(1);
        if (safePage > 3) result.push("ellipsis");
        const start = Math.max(2, safePage - 1);
        const end = Math.min(totalPages - 1, safePage + 1);
        for (let i = start; i <= end; i += 1) result.push(i);
        if (safePage < totalPages - 2) result.push("ellipsis");
        result.push(totalPages);
        return result;
    }, [safePage, totalPages]);

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5 text-xs text-muted-foreground shadow-xs">
            <div className="flex items-center gap-3">
                <span className="tabular-nums">
                    Showing <strong className="font-semibold text-foreground">{startIdx}</strong>–
                    <strong className="font-semibold text-foreground">{endIdx}</strong> of{" "}
                    <strong className="font-semibold text-foreground">{totalItems}</strong> {itemLabel}
                </span>
                {onPageSizeChange ? (
                    <div
                        className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5"
                        role="group"
                        aria-label="Rows per page"
                    >
                        {pageSizeChoices.map((choice) => {
                            const active = pageSize === choice;
                            return (
                                <button
                                    key={choice}
                                    type="button"
                                    onClick={() => onPageSizeChange(choice)}
                                    aria-pressed={active}
                                    className={cn(
                                        "h-6 rounded-md px-2 text-[11px] font-medium tabular-nums transition-all",
                                        active
                                            ? "bg-background text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    {choice}
                                </button>
                            );
                        })}
                        <span className="px-1.5 text-[10px] text-muted-foreground">/ page</span>
                    </div>
                ) : null}
            </div>

            <div className="flex items-center gap-1">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onPageChange(safePage - 1)}
                    disabled={safePage <= 1}
                    className="h-8 px-2.5 text-xs"
                >
                    <ChevronLeft className="mr-0.5 h-3.5 w-3.5" />
                    Prev
                </Button>

                {pageNumbers.map((entry, idx) =>
                    entry === "ellipsis" ? (
                        <span key={`e-${idx}`} className="px-1.5 text-muted-foreground">
                            …
                        </span>
                    ) : (
                        <Button
                            key={entry}
                            type="button"
                            variant={entry === safePage ? "default" : "outline"}
                            size="sm"
                            onClick={() => onPageChange(entry)}
                            className="h-8 w-8 p-0 text-xs tabular-nums"
                        >
                            {entry}
                        </Button>
                    )
                )}

                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onPageChange(safePage + 1)}
                    disabled={safePage >= totalPages}
                    className="h-8 px-2.5 text-xs"
                >
                    Next
                    <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                </Button>
            </div>
        </div>
    );
}
