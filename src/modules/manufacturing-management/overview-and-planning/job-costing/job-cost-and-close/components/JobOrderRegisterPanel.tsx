"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import type { JobCostRegisterItem } from "../types";
import { formatNumber } from "../utils/formatting";

const READINESS_OPTIONS = [
    { value: "all", label: "All readiness" },
    { value: "Needs review", label: "Needs review" },
    { value: "Ready to close", label: "Ready to close" },
    { value: "Closed", label: "Closed" },
];

const PAGE_SIZE_OPTIONS = [
    { value: "10", label: "10 / page" },
    { value: "20", label: "20 / page" },
    { value: "50", label: "50 / page" },
];

interface JobOrderRegisterPanelProps {
    items: JobCostRegisterItem[];
    loading: boolean;
    search: string;
    onSearchChange: (value: string) => void;
    readinessFilter: string;
    onReadinessFilterChange: (value: string) => void;
    selectedJobId: number | null;
    onSelectJob: (jobOrderId: number) => void;
}

export function JobOrderRegisterPanel({
    items,
    loading,
    search,
    onSearchChange,
    readinessFilter,
    onReadinessFilterChange,
    selectedJobId,
    onSelectJob,
}: JobOrderRegisterPanelProps) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
    const currentPage = Math.min(page, totalPages);

    const paginatedItems = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return items.slice(start, start + pageSize);
    }, [items, currentPage, pageSize]);

    const rangeStart = items.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
    const rangeEnd = Math.min(currentPage * pageSize, items.length);

    return (
        <Card>
            <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[220px] sm:max-w-sm">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(e) => {
                                setPage(1);
                                onSearchChange(e.target.value);
                            }}
                            placeholder="Search order or product..."
                            className="h-9 pl-8 text-xs"
                        />
                    </div>
                    <SearchableSelect
                        options={READINESS_OPTIONS}
                        value={readinessFilter}
                        onValueChange={(val) => {
                            setPage(1);
                            onReadinessFilterChange(val);
                        }}
                        placeholder="Readiness"
                        className="h-9 w-44 text-xs"
                    />
                </div>
            </CardHeader>
            <CardContent className="space-y-4 overflow-x-auto">
                {loading ? (
                    <div className="animate-pulse space-y-3">
                        <div className="grid grid-cols-7 gap-3 border-b pb-2.5">
                            {Array.from({ length: 7 }).map((_, idx) => (
                                <div key={idx} className="h-3.5 rounded bg-muted" />
                            ))}
                        </div>
                        {Array.from({ length: 6 }).map((_, rowIdx) => (
                            <div
                                key={rowIdx}
                                className="grid grid-cols-7 items-center gap-3 border-b py-2.5 last:border-b-0"
                            >
                                <div className="h-4 w-24 rounded bg-muted" />
                                <div className="space-y-1.5">
                                    <div className="h-3.5 w-32 rounded bg-muted" />
                                    <div className="h-3 w-20 rounded bg-muted/70" />
                                </div>
                                <div className="h-3.5 w-24 rounded bg-muted" />
                                <div className="ml-auto h-3.5 w-20 rounded bg-muted" />
                                <div className="ml-auto h-3.5 w-12 rounded bg-muted" />
                                <div className="h-5 w-24 rounded-full bg-muted" />
                                <div className="ml-auto h-8 w-16 rounded-md bg-muted" />
                            </div>
                        ))}
                        <div className="flex items-center justify-between border-t pt-3">
                            <div className="h-3.5 w-40 rounded bg-muted" />
                            <div className="flex items-center gap-2">
                                <div className="h-8 w-28 rounded-md bg-muted" />
                                <div className="h-8 w-20 rounded-md bg-muted" />
                                <div className="h-8 w-16 rounded-md bg-muted" />
                            </div>
                        </div>
                    </div>
                ) : items.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                        No job orders match the current filter.
                    </p>
                ) : (
                    <>
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b text-left text-xs text-muted-foreground">
                                    <th className="py-2 pr-3">Job Order</th>
                                    <th className="py-2 pr-3">Product</th>
                                    <th className="py-2 pr-3">Lifecycle</th>
                                    <th className="py-2 pr-3 text-right">
                                        Released / Target
                                    </th>
                                    <th className="py-2 pr-3 text-right">Open WIP</th>
                                    <th className="py-2 pr-3">Readiness</th>
                                    <th className="py-2 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {paginatedItems.map((item) => {
                                    const isSelected = item.jobOrderId === selectedJobId;
                                    return (
                                        <tr
                                            key={item.jobOrderId}
                                            className={isSelected ? "bg-muted/50" : undefined}
                                        >
                                            <td className="py-2.5 pr-3 font-mono font-medium">
                                                {item.jobOrderNo}
                                            </td>
                                            <td className="py-2.5 pr-3">
                                                <div className="font-medium">
                                                    {item.productName}
                                                </div>
                                                {item.productCode && (
                                                    <div className="text-xs text-muted-foreground">
                                                        {item.productCode}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-2.5 pr-3 text-xs">
                                                {item.status}
                                            </td>
                                            <td className="py-2.5 pr-3 text-right font-mono text-xs">
                                                {formatNumber(item.releasedQuantity)} /{" "}
                                                {formatNumber(item.targetQuantity)}{" "}
                                                {item.uomName}
                                            </td>
                                            <td className="py-2.5 pr-3 text-right font-mono text-xs">
                                                {formatNumber(item.openWipQuantity)}
                                            </td>
                                            <td className="py-2.5 pr-3">
                                                <Badge
                                                    variant={
                                                        item.readiness === "Closed"
                                                            ? "default"
                                                            : item.readiness ===
                                                                "Ready to close"
                                                              ? "secondary"
                                                              : "destructive"
                                                    }
                                                >
                                                    {item.readiness}
                                                </Badge>
                                            </td>
                                            <td className="py-2.5 text-right">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => onSelectJob(item.jobOrderId)}
                                                >
                                                    Review
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground">
                            <div>
                                Showing{" "}
                                <span className="font-medium text-foreground">
                                    {rangeStart}–{rangeEnd}
                                </span>{" "}
                                of{" "}
                                <span className="font-medium text-foreground">
                                    {items.length}
                                </span>{" "}
                                job orders
                            </div>
                            <div className="flex items-center gap-2">
                                <SearchableSelect
                                    options={PAGE_SIZE_OPTIONS}
                                    value={String(pageSize)}
                                    onValueChange={(val) => {
                                        setPageSize(Number(val));
                                        setPage(1);
                                    }}
                                    placeholder="Rows"
                                    className="h-8 w-32 text-xs"
                                />
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-2.5"
                                    disabled={currentPage <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                >
                                    <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                                    Previous
                                </Button>
                                <span className="px-1 font-medium text-foreground">
                                    Page {currentPage} of {totalPages}
                                </span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-2.5"
                                    disabled={currentPage >= totalPages}
                                    onClick={() =>
                                        setPage((p) => Math.min(totalPages, p + 1))
                                    }
                                >
                                    Next
                                    <ChevronRight className="ml-1 h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    </>
                )}
            </CardContent>
        </Card>
    );
}
