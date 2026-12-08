"use client";

import React, { useMemo, useState } from "react";
import {
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    useReactTable,
    type ColumnDef,
    type SortingState,
    type VisibilityState,
} from "@tanstack/react-table";
import { AnimatePresence, motion } from "framer-motion";
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ChevronLeft,
    ChevronRight,
    Columns3,
    Inbox,
    Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * Custom sorting function that ensures null, undefined, empty string, and "-" always sort last.
 */
export function sortWithDashLast(a: unknown, b: unknown, desc: boolean): number {
    const isEmpty = (v: unknown) =>
        v === null || v === undefined || v === "" || v === "-";
    const aEmpty = isEmpty(a);
    const bEmpty = isEmpty(b);
    if (aEmpty && bEmpty) return 0;
    if (aEmpty) return desc ? -1 : 1;
    if (bEmpty) return desc ? 1 : -1;

    const aNum = typeof a === "number" ? a : Number(a);
    const bNum = typeof b === "number" ? b : Number(b);
    if (
        typeof a !== "boolean" &&
        typeof b !== "boolean" &&
        Number.isFinite(aNum) &&
        Number.isFinite(bNum) &&
        String(a).trim() !== "" &&
        String(b).trim() !== ""
    ) {
        return aNum - bNum;
    }

    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

interface SortableDataTableProps<TData> {
    columns: ColumnDef<TData, unknown>[];
    data: TData[];
    initialSorting?: SortingState;
    searchPlaceholder?: string;
    emptyTitle?: string;
    emptyDescription?: string;
    defaultPageSize?: number;
    enableColumnToggle?: boolean;
    onRowClick?: (row: TData) => void;
    minHeightClass?: string;
}

export function SortableDataTable<TData>({
    columns,
    data,
    initialSorting = [],
    searchPlaceholder = "Search records...",
    emptyTitle = "No records found",
    emptyDescription = "Try adjusting your filters or date range.",
    defaultPageSize = 10,
    enableColumnToggle = true,
    onRowClick,
    minHeightClass = "min-h-[320px]",
}: SortableDataTableProps<TData>) {
    const [sorting, setSorting] = useState<SortingState>(initialSorting);
    const [globalFilter, setGlobalFilter] = useState("");
    const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

    const enhancedColumns = useMemo<ColumnDef<TData, unknown>[]>(
        () =>
            columns.map((col) => ({
                ...col,
                enableSorting: col.enableSorting ?? true,
                sortingFn:
                    col.sortingFn ??
                    ((rowA, rowB, columnId) => {
                        const sortEntry = sorting.find((s) => s.id === columnId);
                        return sortWithDashLast(
                            rowA.getValue(columnId),
                            rowB.getValue(columnId),
                            Boolean(sortEntry?.desc)
                        );
                    }),
            })),
        [columns, sorting]
    );

    // eslint-disable-next-line react-hooks/incompatible-library
    const table = useReactTable({
        data,
        columns: enhancedColumns,
        state: {
            sorting,
            globalFilter,
            columnVisibility,
        },
        onSortingChange: setSorting,
        onGlobalFilterChange: setGlobalFilter,
        onColumnVisibilityChange: setColumnVisibility,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        initialState: {
            pagination: {
                pageSize: defaultPageSize,
            },
        },
    });

    const pageIndex = table.getState().pagination.pageIndex;
    const pageCount = Math.max(1, table.getPageCount());
    const filteredCount = table.getFilteredRowModel().rows.length;

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        value={globalFilter}
                        onChange={(e) => setGlobalFilter(e.target.value)}
                        placeholder={searchPlaceholder}
                        className="h-9 pl-8 text-xs"
                    />
                </div>

                <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground tabular-nums">
                        {filteredCount.toLocaleString()} record{filteredCount === 1 ? "" : "s"}
                    </span>
                    {enableColumnToggle && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
                                    <Columns3 className="h-3.5 w-3.5" />
                                    Columns
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                                {table
                                    .getAllColumns()
                                    .filter((col) => col.getCanHide())
                                    .map((col) => (
                                        <DropdownMenuCheckboxItem
                                            key={col.id}
                                            className="text-xs capitalize"
                                            checked={col.getIsVisible()}
                                            onCheckedChange={(val) => col.toggleVisibility(Boolean(val))}
                                        >
                                            {typeof col.columnDef.header === "string"
                                                ? col.columnDef.header
                                                : col.id.replace(/([A-Z])/g, " $1").replace(/_/g, " ")}
                                        </DropdownMenuCheckboxItem>
                                    ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
            </div>

            <div className={cn("rounded-xl border bg-card overflow-x-auto", minHeightClass)}>
                <Table className="min-w-full w-max">
                    <TableHeader className="bg-muted/40">
                        {table.getHeaderGroups().map((headerGroup) => (
                            <TableRow key={headerGroup.id}>
                                {headerGroup.headers.map((header) => {
                                    const canSort = header.column.getCanSort();
                                    const sorted = header.column.getIsSorted();
                                    return (
                                        <TableHead
                                            key={header.id}
                                            className="px-3.5 whitespace-nowrap text-xs font-semibold"
                                        >
                                            {header.isPlaceholder ? null : canSort ? (
                                                <button
                                                    type="button"
                                                    onClick={header.column.getToggleSortingHandler()}
                                                    className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
                                                >
                                                    {flexRender(
                                                        header.column.columnDef.header,
                                                        header.getContext()
                                                    )}
                                                    {sorted === "asc" ? (
                                                        <ArrowUp className="h-3.5 w-3.5 text-primary" />
                                                    ) : sorted === "desc" ? (
                                                        <ArrowDown className="h-3.5 w-3.5 text-primary" />
                                                    ) : (
                                                        <ArrowUpDown className="h-3 w-3 opacity-40" />
                                                    )}
                                                </button>
                                            ) : (
                                                flexRender(
                                                    header.column.columnDef.header,
                                                    header.getContext()
                                                )
                                            )}
                                        </TableHead>
                                    );
                                })}
                            </TableRow>
                        ))}
                    </TableHeader>
                    <TableBody>
                        <AnimatePresence mode="popLayout" initial={false}>
                            {table.getRowModel().rows.length > 0 ? (
                                table.getRowModel().rows.map((row, idx) => (
                                    <motion.tr
                                        key={row.id}
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0 }}
                                        transition={{
                                            duration: 0.18,
                                            delay: Math.min(idx * 0.015, 0.15),
                                        }}
                                        onClick={() => onRowClick?.(row.original)}
                                        className={cn(
                                            "border-b transition-colors hover:bg-muted/40",
                                            onRowClick && "cursor-pointer"
                                        )}
                                    >
                                        {row.getVisibleCells().map((cell) => (
                                            <TableCell
                                                key={cell.id}
                                                className="px-3.5 py-2.5 text-xs whitespace-nowrap"
                                            >
                                                {flexRender(
                                                    cell.column.columnDef.cell,
                                                    cell.getContext()
                                                )}
                                            </TableCell>
                                        ))}
                                    </motion.tr>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell
                                        colSpan={Math.max(1, table.getVisibleLeafColumns().length)}
                                        className="h-56 text-center"
                                    >
                                        <motion.div
                                            initial={{ opacity: 0, scale: 0.96 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            transition={{ duration: 0.25 }}
                                            className="flex flex-col items-center justify-center gap-2 text-muted-foreground"
                                        >
                                            <div className="rounded-full bg-muted p-3">
                                                <Inbox className="h-5 w-5 opacity-70" />
                                            </div>
                                            <p className="text-sm font-medium text-foreground">
                                                {emptyTitle}
                                            </p>
                                            <p className="text-xs max-w-sm">{emptyDescription}</p>
                                        </motion.div>
                                    </TableCell>
                                </TableRow>
                            )}
                        </AnimatePresence>
                    </TableBody>
                </Table>
            </div>

            {filteredCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
                    <div className="flex items-center gap-2">
                        <span>Rows per page</span>
                        <div className="inline-flex rounded-md border bg-background p-0.5">
                            {[10, 20, 50].map((size) => (
                                <button
                                    key={size}
                                    type="button"
                                    onClick={() => table.setPageSize(size)}
                                    className={cn(
                                        "rounded px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer",
                                        table.getState().pagination.pageSize === size
                                            ? "bg-primary text-primary-foreground"
                                            : "hover:bg-muted"
                                    )}
                                >
                                    {size}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="tabular-nums">
                            Page {pageIndex + 1} of {pageCount}
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 w-8 p-0"
                            onClick={() => table.previousPage()}
                            disabled={!table.getCanPreviousPage()}
                            aria-label="Previous page"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 w-8 p-0"
                            onClick={() => table.nextPage()}
                            disabled={!table.getCanNextPage()}
                            aria-label="Next page"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
