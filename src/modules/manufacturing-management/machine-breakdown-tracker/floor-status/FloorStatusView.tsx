"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { MACHINE_STATUS_CONFIG } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/types/breakdown.constants";
import {
    computeConditionReviewReasons,
    computeRouteImpact,
    findOpenTicketForMachine,
    machineSearchKey,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    RoutingInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/types/breakdown.types";
import { MachineCard } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/MachineCard";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/components/shared/SearchableCombobox";

interface FloorStatusViewProps {
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    routes: RoutingInfo[];
    nowMs: number;
    onOpenTicket: (ticketId: number) => void;
    onOpenMachine: (machineId: number) => void;
}

type FloorFlagFilter = "" | "ticket" | "halt" | "planned" | "inactive" | "review";
type FloorStatusFilter = "" | "down" | "repair" | "running";

const STATUS_BUTTONS: Array<{ value: FloorStatusFilter; label: string }> = [
    { value: "", label: "All" },
    { value: "down", label: "Down" },
    { value: "repair", label: "In repair" },
    { value: "running", label: "Running" },
];

export function FloorStatusView({
    machines,
    tickets,
    routes,
    nowMs,
    onOpenTicket,
    onOpenMachine,
}: FloorStatusViewProps) {
    const [search, setSearch] = useState("");
    const [dept, setDept] = useState("");
    const [classification, setClassification] = useState("");
    const [flag, setFlag] = useState<FloorFlagFilter>("");
    const [statusFilter, setStatusFilter] = useState<FloorStatusFilter>("");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(15);

    const departments = useMemo(
        () => [...new Set(machines.map((m) => m.departmentName).filter(Boolean))].sort(),
        [machines]
    );
    const classifications = useMemo(
        () => [...new Set(machines.map((m) => m.classification).filter(Boolean))].sort(),
        [machines]
    );

    const hasFilters = Boolean(search || dept || classification || flag || statusFilter);

    const filteredMachines = useMemo(() => {
        const q = search.trim().toLowerCase();
        return machines
            .filter((m) => {
                if (dept && m.departmentName !== dept) return false;
                if (classification && m.classification !== classification) return false;
                if (q && !machineSearchKey(m).includes(q)) return false;

                if (statusFilter === "down" && !["down", "degraded"].includes(m.status)) {
                    return false;
                }
                if (statusFilter === "repair" && !["repair", "verify"].includes(m.status)) {
                    return false;
                }
                if (statusFilter === "running" && m.status !== "running") {
                    return false;
                }

                if (flag) {
                    const openT = findOpenTicketForMachine(m.id, tickets);
                    if (flag === "ticket" && !openT) return false;
                    if (flag === "halt" && (!openT || computeRouteImpact(openT, m, routes).level !== 2)) {
                        return false;
                    }
                    if (flag === "planned" && m.status !== "maintenance") return false;
                    if (flag === "inactive" && !(m.workCenterId !== null && !m.workCenterActive)) {
                        return false;
                    }
                    if (flag === "review" && !computeConditionReviewReasons(m.id, tickets, nowMs)) {
                        return false;
                    }
                }
                return true;
            })
            .sort(
                (a, b) =>
                    MACHINE_STATUS_CONFIG[a.status].rank - MACHINE_STATUS_CONFIG[b.status].rank ||
                    a.name.localeCompare(b.name)
            );
    }, [machines, tickets, routes, nowMs, search, dept, classification, flag, statusFilter]);

    const clearFilters = () => {
        setSearch("");
        setDept("");
        setClassification("");
        setFlag("");
        setStatusFilter("");
        setPage(1);
    };

    const totalMachines = filteredMachines.length;
    const totalPages = Math.max(1, Math.ceil(totalMachines / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, totalMachines);
    const pagedMachines = useMemo(
        () => filteredMachines.slice(startIdx, endIdx),
        [filteredMachines, startIdx, endIdx]
    );

    const pageNumbers = useMemo(() => {
        const pages: Array<number | "ellipsis"> = [];
        if (totalPages <= 7) {
            for (let i = 1; i <= totalPages; i++) pages.push(i);
            return pages;
        }
        pages.push(1);
        if (safePage > 3) pages.push("ellipsis");
        const from = Math.max(2, safePage - 1);
        const to = Math.min(totalPages - 1, safePage + 1);
        for (let i = from; i <= to; i++) pages.push(i);
        if (safePage < totalPages - 2) pages.push("ellipsis");
        pages.push(totalPages);
        return pages;
    }, [totalPages, safePage]);

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <div className="relative min-w-[260px] flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setPage(1);
                        }}
                        placeholder="Search machine name, serial, barcode, station..."
                        className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-8 text-sm outline-none focus:ring-2 focus:ring-ring"
                    />
                    {search && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => {
                                setSearch("");
                                setPage(1);
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    )}
                </div>

                <SearchableCombobox
                    size="sm"
                    className="w-44"
                    value={dept}
                    onChange={(v) => {
                        setDept(v);
                        setPage(1);
                    }}
                    placeholder="All departments"
                    searchPlaceholder="Search department..."
                    clearable
                    options={departments.map((d) => ({ value: d, label: d }))}
                />

                <SearchableCombobox
                    size="sm"
                    className="w-44"
                    value={classification}
                    onChange={(v) => {
                        setClassification(v);
                        setPage(1);
                    }}
                    placeholder="All classifications"
                    searchPlaceholder="Search classification..."
                    clearable
                    options={classifications.map((c) => ({ value: c, label: c }))}
                />

                <SearchableCombobox
                    size="sm"
                    className="w-44"
                    value={flag}
                    onChange={(v) => {
                        setFlag(v as FloorFlagFilter);
                        setPage(1);
                    }}
                    placeholder="All machines"
                    searchPlaceholder="Filter flag..."
                    clearable
                    options={[
                        { value: "ticket", label: "With open ticket" },
                        { value: "halt", label: "Halting a route" },
                        { value: "planned", label: "Planned stop (PM)" },
                        { value: "inactive", label: "Inactive work station" },
                        { value: "review", label: "Condition review suggested" },
                    ]}
                />

                {hasFilters && (
                    <button
                        type="button"
                        onClick={clearFilters}
                        className="px-1.5 text-xs text-muted-foreground underline hover:text-foreground"
                    >
                        Clear filters
                    </button>
                )}

                <div className="flex gap-1">
                    {STATUS_BUTTONS.map((btn) => {
                        const active = statusFilter === btn.value;
                        return (
                            <button
                                key={btn.label}
                                type="button"
                                onClick={() => {
                                    setStatusFilter(btn.value);
                                    setPage(1);
                                }}
                                className={`h-9 rounded-lg border px-2.5 text-sm font-medium transition ${
                                    active
                                        ? "border-slate-900 bg-slate-900 text-white"
                                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                            >
                                {btn.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Status Legend */}
            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                {(
                    ["running", "down", "repair", "verify", "degraded", "maintenance"] as const
                ).map((key) => (
                    <span key={key} className="flex items-center gap-1.5">
                        <span
                            className={`h-2.5 w-2.5 rounded-full ${MACHINE_STATUS_CONFIG[key].dot}`}
                        />
                        {MACHINE_STATUS_CONFIG[key].label}
                    </span>
                ))}
            </div>

            {filteredMachines.length === 0 ? (
                <div className="rounded-xl border border-dashed py-16 text-center text-sm text-muted-foreground">
                    No machines match this filter.
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
                        {pagedMachines.map((m) => {
                            const openT = findOpenTicketForMachine(m.id, tickets);
                            return (
                                <MachineCard
                                    key={m.id}
                                    machine={m}
                                    openTicket={openT}
                                    allTickets={tickets}
                                    routes={routes}
                                    nowMs={nowMs}
                                    onClick={() => {
                                        if (openT) onOpenTicket(openT.id);
                                        else onOpenMachine(m.id);
                                    }}
                                />
                            );
                        })}
                    </div>

                    {/* Pagination Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs text-muted-foreground">
                        <div className="flex items-center gap-3">
                            <span>
                                Showing{" "}
                                <b className="font-mono text-foreground">
                                    {startIdx + 1}–{endIdx}
                                </b>{" "}
                                of <b className="font-mono text-foreground">{totalMachines}</b>{" "}
                                machine{totalMachines === 1 ? "" : "s"}
                            </span>
                            <div className="inline-flex items-center gap-1.5">
                                <span>Per page:</span>
                                <SearchableCombobox
                                    size="xs"
                                    className="w-20"
                                    value={String(pageSize)}
                                    onChange={(v) => {
                                        if (v) {
                                            setPageSize(Number(v));
                                            setPage(1);
                                        }
                                    }}
                                    searchPlaceholder="Per page..."
                                    options={[
                                        { value: "15", label: "15" },
                                        { value: "30", label: "30" },
                                        { value: "50", label: "50" },
                                    ]}
                                />
                            </div>
                        </div>

                        {totalPages > 1 && (
                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setPage(safePage - 1)}
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground transition hover:bg-muted disabled:opacity-40"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                    Prev
                                </button>
                                {pageNumbers.map((p, idx) =>
                                    p === "ellipsis" ? (
                                        <span key={`el-${idx}`} className="px-1.5">
                                            …
                                        </span>
                                    ) : (
                                        <button
                                            key={p}
                                            type="button"
                                            onClick={() => setPage(p)}
                                            className={`h-8 min-w-[32px] rounded-md border px-2 font-mono text-xs font-medium transition ${
                                                p === safePage
                                                    ? "border-foreground bg-foreground text-background"
                                                    : "border-input bg-background text-foreground hover:bg-muted"
                                            }`}
                                        >
                                            {p}
                                        </button>
                                    )
                                )}
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setPage(safePage + 1)}
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground transition hover:bg-muted disabled:opacity-40"
                                >
                                    Next
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
