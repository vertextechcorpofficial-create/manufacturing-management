"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Eye, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    formatDateTime,
    formatQuantity,
    getStatusBadgeClass,
} from "../utils/formatting";
import type { BadOrderQueueItem, SelectedTarget } from "../types";

const PAGE_SIZE = 15;

interface BadOrderRegisterTableProps {
    items: BadOrderQueueItem[];
    loading: boolean;
    error: string | null;
    selected: SelectedTarget | null;
    onSelect: (target: SelectedTarget) => void;
}

export function BadOrderRegisterTable({
    items,
    loading,
    error,
    selected,
    onSelect,
}: BadOrderRegisterTableProps) {
    const [page, setPage] = useState(1);

    const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    const paginated = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return items.slice(start, start + PAGE_SIZE);
    }, [items, safePage]);

    const startIndex = items.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
    const endIndex = Math.min(safePage * PAGE_SIZE, items.length);

    if (error) {
        return (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
            </div>
        );
    }

    return (
        <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
            <div className="overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow className="bg-muted/40">
                            <TableHead className="w-[135px]">Reference No</TableHead>
                            <TableHead>Product</TableHead>
                            <TableHead className="w-[140px]">Batch / Lot</TableHead>
                            <TableHead className="w-[130px]">Site</TableHead>
                            <TableHead className="w-[95px] text-right">Original</TableHead>
                            <TableHead className="w-[95px] text-right">Remaining</TableHead>
                            <TableHead className="w-[135px]">Date</TableHead>
                            <TableHead className="w-[95px]">Status</TableHead>
                            <TableHead className="w-[82px] text-right">Action</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {loading ? (
                            Array.from({ length: 6 }).map((_, idx) => (
                                <TableRow key={idx}>
                                    <TableCell colSpan={9}>
                                        <div className="h-6 w-full animate-pulse rounded bg-muted" />
                                    </TableCell>
                                </TableRow>
                            ))
                        ) : paginated.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={9} className="py-12 text-center">
                                    <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
                                        <Inbox className="h-8 w-8 opacity-50" />
                                        <p className="text-sm font-medium text-foreground">
                                            No bad orders found
                                        </p>
                                        <p className="text-xs">
                                            Adjust your filters or check back when PO, JO, or Sales
                                            Return bad orders are recorded.
                                        </p>
                                    </div>
                                </TableCell>
                            </TableRow>
                        ) : (
                            paginated.map((item) => {
                                const isSelected =
                                    selected?.sourceType === item.sourceType &&
                                    selected?.sourceDetailId === item.sourceDetailId;
                                return (
                                    <TableRow
                                        key={item.key}
                                        className={
                                            isSelected
                                                ? "bg-primary/5 hover:bg-primary/10"
                                                : "hover:bg-muted/40"
                                        }
                                    >
                                        <TableCell className="font-mono text-xs font-semibold">
                                            {item.sourceReferenceNo}
                                        </TableCell>
                                        <TableCell>
                                            <div className="max-w-[190px] truncate text-sm font-medium">
                                                {item.productName}
                                            </div>
                                            {item.productCode && (
                                                <div className="max-w-[190px] truncate text-xs text-muted-foreground">
                                                    {item.productCode}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <div
                                                className="max-w-[130px] truncate font-mono text-xs text-muted-foreground"
                                                title={item.batchNo || undefined}
                                            >
                                                {item.batchNo || "—"}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="max-w-[125px] truncate text-xs">
                                                {item.branchName}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                                            {formatQuantity(item.originalQuantity, item.uomLabel)}
                                        </TableCell>
                                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                                            {formatQuantity(item.remainingQuantity, item.uomLabel)}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                            {formatDateTime(item.sourceDate)}
                                        </TableCell>
                                        <TableCell>
                                            <Badge
                                                variant="outline"
                                                className={getStatusBadgeClass(
                                                    item.dispositionStatus
                                                )}
                                            >
                                                {item.dispositionStatus}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <Button
                                                variant={isSelected ? "default" : "outline"}
                                                size="sm"
                                                onClick={() =>
                                                    onSelect({
                                                        sourceType: item.sourceType,
                                                        sourceDetailId: item.sourceDetailId,
                                                    })
                                                }
                                                className="h-7 px-2.5 text-xs"
                                            >
                                                <Eye className="mr-1 h-3.5 w-3.5" />
                                                View
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                );
                            })
                        )}
                    </TableBody>
                </Table>
            </div>

            {!loading && items.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
                    <span>
                        Showing <strong className="text-foreground">{startIndex}</strong>–
                        <strong className="text-foreground">{endIndex}</strong> of{" "}
                        <strong className="text-foreground">{items.length}</strong> records
                    </span>
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            disabled={safePage <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                            <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                            Previous
                        </Button>
                        <span className="px-1 font-medium text-foreground">
                            Page {safePage} of {totalPages}
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            disabled={safePage >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        >
                            Next
                            <ChevronRight className="ml-1 h-3.5 w-3.5" />
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
