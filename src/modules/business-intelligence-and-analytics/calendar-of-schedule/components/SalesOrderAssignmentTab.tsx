"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Link2, Lock, Search } from "lucide-react";
import type { SalesOrderOption, ScheduledRun } from "../types";

interface SearchableSalesOrderSelectProps {
    value: string | null;
    options: SalesOrderOption[];
    disabled?: boolean;
    onChange: (soId: string | null) => void;
}

function SearchableSalesOrderSelect({
    value,
    options,
    disabled,
    onChange
}: SearchableSalesOrderSelectProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;

        const updatePosition = () => {
            if (!buttonRef.current) return;
            const rect = buttonRef.current.getBoundingClientRect();
            const menuHeight = 250;
            const spaceBelow = window.innerHeight - rect.bottom;
            const top = spaceBelow < menuHeight && rect.top > menuHeight
                ? rect.top - menuHeight - 4
                : rect.bottom + 4;
            setCoords({
                top,
                left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 260) - 8)),
                width: Math.max(rect.width, 260)
            });
        };

        updatePosition();

        const handleOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (
                buttonRef.current?.contains(target) ||
                menuRef.current?.contains(target)
            ) {
                return;
            }
            setOpen(false);
        };

        window.addEventListener("scroll", updatePosition, true);
        window.addEventListener("resize", updatePosition);
        document.addEventListener("mousedown", handleOutside);
        return () => {
            window.removeEventListener("scroll", updatePosition, true);
            window.removeEventListener("resize", updatePosition);
            document.removeEventListener("mousedown", handleOutside);
        };
    }, [open]);

    const selected = value ? options.find((o) => o.id === value) : null;
    const q = query.trim().toLowerCase();
    const filtered = q
        ? options.filter(
              (o) =>
                  o.orderNo.toLowerCase().includes(q) ||
                  o.customerName.toLowerCase().includes(q)
          )
        : options;

    return (
        <div className="relative w-full max-w-xs">
            <button
                ref={buttonRef}
                type="button"
                disabled={disabled}
                onClick={() => {
                    setOpen((prev) => !prev);
                    setQuery("");
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5 text-left text-xs font-medium text-foreground hover:bg-muted/30 disabled:opacity-50 disabled:cursor-not-allowed"
            >
                <span className="truncate">
                    {selected ? `${selected.orderNo} — ${selected.customerName}` : "Buffer Stock"}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>

            {open && !disabled && coords && typeof document !== "undefined" &&
                createPortal(
                    <div
                        ref={menuRef}
                        style={{
                            position: "fixed",
                            top: coords.top,
                            left: coords.left,
                            width: coords.width,
                            zIndex: 9999
                        }}
                        className="rounded-lg border bg-popover shadow-lg overflow-hidden"
                    >
                        <div className="flex items-center gap-1.5 border-b px-2.5 py-1.5 bg-background">
                            <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <input
                                type="text"
                                autoFocus
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Search SO or customer..."
                                className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                            />
                        </div>
                        <div className="max-h-52 overflow-y-auto p-1">
                            <button
                                type="button"
                                onClick={() => {
                                    onChange(null);
                                    setOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                                    !value
                                        ? "bg-primary/10 font-semibold text-primary"
                                        : "text-foreground hover:bg-muted"
                                }`}
                            >
                                <span>Buffer Stock</span>
                                {!value && <Check className="h-3.5 w-3.5 shrink-0" />}
                            </button>

                            {filtered.length === 0 ? (
                                <div className="px-2.5 py-2 text-center text-[11px] text-muted-foreground">
                                    No matching SO for this product
                                </div>
                            ) : (
                                filtered.map((so) => {
                                    const isSelected = so.id === value;
                                    return (
                                        <button
                                            key={so.id}
                                            type="button"
                                            onClick={() => {
                                                onChange(so.id);
                                                setOpen(false);
                                            }}
                                            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                                                isSelected
                                                    ? "bg-primary/10 font-semibold text-primary"
                                                    : "text-foreground hover:bg-muted"
                                            }`}
                                        >
                                            <span className="truncate">
                                                {so.orderNo} — {so.customerName}
                                            </span>
                                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
}

interface SalesOrderAssignmentTabProps {
    runs: ScheduledRun[];
    salesOrders: SalesOrderOption[];
    soMap: Map<string, SalesOrderOption>;
    onAssignSalesOrder: (runId: string, soId: string | null) => void;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50];

export function SalesOrderAssignmentTab({
    runs,
    salesOrders,
    soMap,
    onAssignSalesOrder
}: SalesOrderAssignmentTabProps) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const totalPages = Math.max(1, Math.ceil(runs.length / pageSize));
    const safePage = Math.min(page, totalPages);

    const paginatedRuns = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return runs.slice(start, start + pageSize);
    }, [runs, safePage, pageSize]);

    const rangeStart = runs.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
    const rangeEnd = Math.min(safePage * pageSize, runs.length);

    return (
        <div className="space-y-4">
            {/* Scheduled Runs Table with Product-Validated Searchable SO Select */}
            <div className="rounded-xl border bg-card overflow-visible">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/20 text-[11px] uppercase text-muted-foreground">
                            <tr>
                                <th className="px-4 py-3 font-bold">Date</th>
                                <th className="px-4 py-3 font-bold">Finished Good</th>
                                <th className="px-4 py-3 font-bold text-right">Target Qty</th>
                                <th className="px-4 py-3 font-bold">Current Link</th>
                                <th className="px-4 py-3 font-bold">Change SO</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {paginatedRuns.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                                        No scheduled runs available for Sales Order assignment.
                                    </td>
                                </tr>
                            ) : (
                                paginatedRuns.map((run) => {
                                    const linkedSo = run.linkedSoId ? soMap.get(run.linkedSoId) : null;
                                    const isPosted = run.status === "Released";
                                    const matchingSOs = salesOrders.filter((so) =>
                                        so.productIds.includes(run.productId)
                                    );

                                    return (
                                        <tr key={run.id} className="hover:bg-muted/10">
                                            <td className="px-4 py-3 font-medium whitespace-nowrap">{run.date}</td>
                                            <td className="px-4 py-3">
                                                <div className="font-bold text-foreground">{run.productCode}</div>
                                                <div className="text-[11px] text-muted-foreground">{run.productName}</div>
                                            </td>
                                            <td className="px-4 py-3 text-right font-semibold">
                                                {run.targetQty.toLocaleString()}
                                            </td>
                                            <td className="px-4 py-3">
                                                {linkedSo ? (
                                                    <div className="inline-flex items-center gap-1.5 text-emerald-600 font-semibold">
                                                        <Link2 className="h-3.5 w-3.5" />
                                                        <span>
                                                            {linkedSo.orderNo} ({linkedSo.customerName})
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                                                        Buffer Stock
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                {isPosted ? (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                                                        <Lock className="h-3 w-3" /> Posted (Locked)
                                                    </span>
                                                ) : (
                                                    <SearchableSalesOrderSelect
                                                        value={run.linkedSoId}
                                                        options={matchingSOs}
                                                        onChange={(soId) => onAssignSalesOrder(run.id, soId)}
                                                    />
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination Bar */}
                {runs.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/10 px-4 py-3 text-xs">
                        <div className="text-muted-foreground">
                            Showing <span className="font-semibold text-foreground">{rangeStart}–{rangeEnd}</span> of{" "}
                            <span className="font-semibold text-foreground">{runs.length}</span> runs
                        </div>

                        <div className="flex items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                                <span>Rows:</span>
                                <select
                                    value={pageSize}
                                    onChange={(e) => {
                                        setPageSize(Number(e.target.value));
                                        setPage(1);
                                    }}
                                    className="rounded-md border bg-background px-2 py-1 text-xs font-medium text-foreground"
                                >
                                    {PAGE_SIZE_OPTIONS.map((size) => (
                                        <option key={size} value={size}>
                                            {size}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                    Prev
                                </button>
                                <span className="px-2 font-semibold text-foreground">
                                    Page {safePage} of {totalPages}
                                </span>
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40"
                                >
                                    Next
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
