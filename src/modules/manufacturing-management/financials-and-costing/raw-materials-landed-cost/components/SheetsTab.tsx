"use client";

import React from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Download, Eye, Lock, Search } from "lucide-react";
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
import { formatWindowLabel, sheetStatusStyle } from "../utils/format";
import { FilterCombobox } from "./FilterCombobox";
import { AnimatedEmptyState } from "./MotionPrimitives";
import { PaginationBar } from "./PaginationBar";
import { SHEET_STATUSES, type ComboboxOption, type SheetSummaryRow } from "../types";

const STATUS_OPTIONS: ComboboxOption[] = [
    { value: "", label: "All statuses" },
    ...SHEET_STATUSES.map((s) => ({ value: s, label: s })),
];

interface SheetsTabProps {
    rows: SheetSummaryRow[];
    total: number;
    page: number;
    pageSize: number;
    loading: boolean;
    statusFilter: string;
    query: string;
    timeZone: string | null;
    onStatusChange: (val: string) => void;
    onQueryChange: (val: string) => void;
    onPageChange: (p: number) => void;
    onPageSizeChange: (size: number) => void;
    onOpenDetail: (snapshotId: number) => void;
    onExportExcel: () => void;
}

export function SheetsTab({
    rows,
    total,
    page,
    pageSize,
    loading,
    statusFilter,
    query,
    timeZone,
    onStatusChange,
    onQueryChange,
    onPageChange,
    onPageSizeChange,
    onOpenDetail,
    onExportExcel,
}: SheetsTabProps) {
    return (
        <div className="rounded-xl border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                <div>
                    <h2 className="text-base font-bold text-foreground">Reference Cost Sheets</h2>
                    <p className="text-xs text-muted-foreground">
                        Tracks median cost sheets through Draft, For Review, For Approval, Approved, Posted, Finalized, and Reversed states.
                    </p>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onExportExcel}
                    disabled={loading || rows.length === 0}
                >
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Export Excel
                </Button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 border-b bg-muted/20 p-4 sm:grid-cols-3">
                <div className="relative sm:col-span-2">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        value={query}
                        onChange={(e) => onQueryChange(e.target.value)}
                        placeholder="Search sheet no., reference, remarks, or preparer..."
                        className="h-9 bg-background pl-8 text-sm"
                    />
                </div>
                <FilterCombobox
                    value={statusFilter}
                    onValueChange={onStatusChange}
                    options={STATUS_OPTIONS}
                    placeholder="Filter by status"
                    searchPlaceholder="Search status..."
                    className="w-full bg-background"
                />
            </div>

            {loading ? (
                <div className="space-y-2 p-4">
                    {Array.from({ length: 5 }).map((_, i) => (
                        <Skeleton key={i} className="h-12 w-full" />
                    ))}
                </div>
            ) : rows.length === 0 ? (
                <div className="p-6">
                    <AnimatedEmptyState
                        title="No reference cost sheets yet"
                        description="Select items in the Item Costs tab and click Create Cost Sheet to start your first Draft."
                    />
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <Table className="min-w-[920px]">
                        <TableHeader>
                            <TableRow className="bg-muted/30">
                                <TableHead>Sheet No.</TableHead>
                                <TableHead>Window</TableHead>
                                <TableHead className="text-right">Items</TableHead>
                                <TableHead>Prepared By</TableHead>
                                <TableHead>Posting Reference</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Created</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map((row, idx) => {
                                const isLockedStatus =
                                    row.status === "Posted" || row.status === "Finalized";
                                return (
                                    <motion.tr
                                        key={row.id}
                                        initial={{ opacity: 0, y: -5 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ duration: 0.14, delay: Math.min(idx * 0.02, 0.2) }}
                                        className="border-b transition-colors hover:bg-muted/40"
                                    >
                                        <TableCell>
                                            <button
                                                type="button"
                                                onClick={() => onOpenDetail(row.id)}
                                                className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                                            >
                                                {row.sheetNo}
                                            </button>
                                            <div className="text-xs text-muted-foreground">
                                                Version {row.currentRevision}
                                                {row.remarks ? ` • ${row.remarks.slice(0, 42)}${row.remarks.length > 42 ? "…" : ""}` : ""}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-xs">
                                            <div>{formatWindowLabel(row.windowMonths, row.windowFromUtc)}</div>
                                            {row.windowMonths === null && row.windowFromUtc ? (
                                                <div className="text-[10px] text-muted-foreground tabular-nums">
                                                    {formatInZone(row.windowFromUtc, timeZone).slice(0, 10)} →{" "}
                                                    {formatInZone(row.windowToUtc, timeZone).slice(0, 10)}
                                                </div>
                                            ) : null}
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                                            {row.itemCount}
                                        </TableCell>
                                        <TableCell className="text-xs">{row.createdByName}</TableCell>
                                        <TableCell className="font-mono text-xs">{row.postingRef || "-"}</TableCell>
                                        <TableCell>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <Badge
                                                    variant="outline"
                                                    className={`gap-1 ${sheetStatusStyle(row.status)}`}
                                                >
                                                    {isLockedStatus ? <Lock className="h-3 w-3" /> : null}
                                                    {row.status}
                                                </Badge>
                                                {row.incompleteSave ? (
                                                    <Badge
                                                        variant="outline"
                                                        className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                                    >
                                                        <AlertTriangle className="mr-1 h-3 w-3" />
                                                        Unfinished Draft
                                                    </Badge>
                                                ) : null}
                                            </div>
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                                            {formatInZone(row.createdAtUtc, timeZone)}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => onOpenDetail(row.id)}
                                                className="h-8 px-2 text-xs"
                                            >
                                                <Eye className="mr-1 h-3.5 w-3.5" />
                                                Open
                                            </Button>
                                        </TableCell>
                                    </motion.tr>
                                );
                            })}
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
                itemLabel="cost sheets"
            />
        </div>
    );
}
