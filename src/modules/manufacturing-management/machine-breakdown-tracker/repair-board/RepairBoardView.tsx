"use client";

import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import {
    BOARD_COLUMNS,
    PROBLEM_CATEGORIES,
    STAGE_INDEX,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/types/breakdown.constants";
import {
    computeOverdueInfo,
    computeRepeatInfo,
    computeRouteImpact,
    parseTs,
    severityRank,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    RoutingInfo,
    TechnicianOption,
    TicketStage,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/types/breakdown.types";
import type { TicketPatchInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/types/breakdown.schema";
import { TicketCard } from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/TicketCard";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/components/shared/SearchableCombobox";

export type TicketOpenMode = "" | "assign" | "repair" | "verify";

interface RepairBoardViewProps {
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    routes: RoutingInfo[];
    technicians: TechnicianOption[];
    nowMs: number;
    onOpenTicket: (ticketId: number, mode?: TicketOpenMode) => void;
    onPatchTicket: (ticketId: number, input: TicketPatchInput) => Promise<BreakdownTicket>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function RepairBoardView({
    machines,
    tickets,
    routes,
    technicians,
    nowMs,
    onOpenTicket,
    onPatchTicket,
}: RepairBoardViewProps) {
    const [search, setSearch] = useState("");
    const [source, setSource] = useState<"" | "sfe" | "manual">("");
    const [severity, setSeverity] = useState("");
    const [dept, setDept] = useState("");
    const [classification, setClassification] = useState("");
    const [category, setCategory] = useState("");
    const [tech, setTech] = useState("");
    const [flaggedOnly, setFlaggedOnly] = useState(false);
    const [dragOverCol, setDragOverCol] = useState<TicketStage | null>(null);

    const machineById = useMemo(() => {
        const map = new Map<number, MachineItem>();
        for (const m of machines) map.set(m.id, m);
        return map;
    }, [machines]);

    const departments = useMemo(
        () => [...new Set(machines.map((m) => m.departmentName).filter(Boolean))].sort(),
        [machines]
    );
    const classifications = useMemo(
        () => [...new Set(machines.map((m) => m.classification).filter(Boolean))].sort(),
        [machines]
    );
    const technicianOptions = useMemo<ComboboxOption[]>(() => {
        const seen = new Set<string>();
        const opts: ComboboxOption[] = [{ value: "-", label: "Unassigned" }];
        for (const t of technicians) {
            const key = t.name.trim().toLowerCase();
            if (!t.name.trim() || seen.has(key)) continue;
            seen.add(key);
            opts.push({
                value: t.name,
                label: t.name,
                sub: t.position || undefined,
                searchText: `${t.name} ${t.position}`,
            });
        }
        return opts;
    }, [technicians]);

    const hasFilters = Boolean(
        search || source || severity || dept || classification || category || tech || flaggedOnly
    );

    const clearFilters = () => {
        setSearch("");
        setSource("");
        setSeverity("");
        setDept("");
        setClassification("");
        setCategory("");
        setTech("");
        setFlaggedOnly(false);
    };

    const filteredTickets = useMemo(() => {
        const q = search.trim().toLowerCase();
        return tickets.filter((t) => {
            const m = machineById.get(t.assetId);
            if (source && t.source !== source) return false;
            if (severity && t.severity !== severity) return false;
            if (dept && m?.departmentName !== dept) return false;
            if (classification && m?.classification !== classification) return false;
            if (category && t.category !== category) return false;
            if (tech === "-" && t.technicianName) return false;
            if (tech && tech !== "-" && t.technicianName !== tech) return false;

            if (flaggedOnly) {
                const hasFlag =
                    computeRouteImpact(t, m, routes).level > 0 ||
                    computeOverdueInfo(t, nowMs) !== null ||
                    computeRepeatInfo(t, tickets) !== null;
                if (!hasFlag) return false;
            }

            if (q) {
                const hay = [
                    t.ticketNo,
                    m?.name ?? "",
                    m?.workCenterName ?? "",
                    t.technicianName ?? "",
                    t.category,
                    t.description,
                    t.sfeReason ?? "",
                    t.sfeRouteCode ?? "",
                    t.rootCause ?? "",
                ]
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [
        tickets,
        machineById,
        routes,
        nowMs,
        search,
        source,
        severity,
        dept,
        classification,
        category,
        tech,
        flaggedOnly,
    ]);

    const handleDropOnColumn = async (ticketId: number, targetStage: TicketStage) => {
        const ticket = tickets.find((t) => t.id === ticketId);
        if (!ticket || ticket.stage === targetStage) return;

        const isForward = STAGE_INDEX[targetStage] > STAGE_INDEX[ticket.stage];

        // Spec guardrail 1: Leaving Reported needs a technician
        if (isForward && targetStage !== "reported" && !ticket.technicianName) {
            onOpenTicket(ticket.id, "assign");
            return;
        }

        // Spec guardrail 2: Dragging from Acknowledged straight to Verify/Resolved moves to In repair first and asks for findings
        if (
            isForward &&
            STAGE_INDEX[ticket.stage] < STAGE_INDEX.inrepair &&
            STAGE_INDEX[targetStage] > STAGE_INDEX.inrepair
        ) {
            try {
                await onPatchTicket(ticket.id, { action: "transition", targetStage: "inrepair" });
                toast.info(`${ticket.ticketNo} → In repair — fill in the findings to finish`);
                onOpenTicket(ticket.id, "repair");
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not move ticket.");
            }
            return;
        }

        // Spec guardrail 3: Entering Verify (or jumping to Resolved without findings) opens Repair tab
        if (
            isForward &&
            (targetStage === "verify" ||
                (targetStage === "resolved" && ticket.stage !== "verify"))
        ) {
            onOpenTicket(ticket.id, "repair");
            return;
        }

        // Spec guardrail 4: Verify → Resolved opens modal to confirm running
        if (isForward && targetStage === "resolved") {
            onOpenTicket(ticket.id, "verify");
            return;
        }

        // Allowed direct move (e.g., Reported → Acknowledged when tech exists, Acknowledged → In repair, or backward)
        try {
            await onPatchTicket(ticket.id, { action: "transition", targetStage });
            toast.success(
                `${ticket.ticketNo} → ${BOARD_COLUMNS[STAGE_INDEX[targetStage]].label}`
            );
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not move ticket.");
        }
    };

    const resolvedCutoff = nowMs - DAY_MS;

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-muted-foreground">Tickets by stage</h2>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search machine, ticket, tech..."
                        className="h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-36"
                        value={source}
                        onChange={(v) => setSource(v as "" | "sfe" | "manual")}
                        placeholder="All sources"
                        searchPlaceholder="Search source..."
                        clearable
                        options={[
                            { value: "sfe", label: "From SFE" },
                            { value: "manual", label: "Manual reports" },
                        ]}
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-36"
                        value={severity}
                        onChange={setSeverity}
                        placeholder="All severities"
                        searchPlaceholder="Search severity..."
                        clearable
                        options={[
                            { value: "Critical", label: "Critical" },
                            { value: "Major", label: "Major" },
                            { value: "Minor", label: "Minor" },
                        ]}
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-40"
                        value={dept}
                        onChange={setDept}
                        placeholder="All departments"
                        searchPlaceholder="Search department..."
                        clearable
                        options={departments.map((d) => ({ value: d, label: d }))}
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-44"
                        value={classification}
                        onChange={setClassification}
                        placeholder="All classifications"
                        searchPlaceholder="Search classification..."
                        clearable
                        options={classifications.map((c) => ({ value: c, label: c }))}
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-44"
                        value={category}
                        onChange={setCategory}
                        placeholder="All problem types"
                        searchPlaceholder="Search problem type..."
                        clearable
                        options={PROBLEM_CATEGORIES.map((c) => ({ value: c, label: c }))}
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-44"
                        value={tech}
                        onChange={setTech}
                        placeholder="All technicians"
                        searchPlaceholder="Search technician..."
                        clearable
                        options={technicianOptions}
                    />
                    <label
                        className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-sm"
                        title="Halting a route, overdue, or repeat"
                    >
                        <input
                            type="checkbox"
                            checked={flaggedOnly}
                            onChange={(e) => setFlaggedOnly(e.target.checked)}
                        />
                        Flagged only
                    </label>
                    {hasFilters && (
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="px-1.5 text-xs text-muted-foreground underline hover:text-foreground"
                        >
                            Clear filters
                        </button>
                    )}
                </div>
            </div>

            <p className="text-xs text-muted-foreground">
                Drag cards between columns, or open a card to update it. Tickets that halt a
                production route are listed first. Resolved shows the last 24 hours.
            </p>

            <div className="overflow-x-auto pb-2">
                <div className="grid min-w-[1100px] grid-cols-5 gap-3">
                    {BOARD_COLUMNS.map((col) => {
                        const colTickets = filteredTickets
                            .filter(
                                (t) =>
                                    t.stage === col.id &&
                                    (col.id !== "resolved" ||
                                        parseTs(t.resolvedAt) >= resolvedCutoff)
                            )
                            .sort((a, b) => {
                                if (col.id === "resolved") {
                                    return parseTs(b.resolvedAt) - parseTs(a.resolvedAt);
                                }
                                const impA = computeRouteImpact(
                                    a,
                                    machineById.get(a.assetId),
                                    routes
                                ).level;
                                const impB = computeRouteImpact(
                                    b,
                                    machineById.get(b.assetId),
                                    routes
                                ).level;
                                return (
                                    impB - impA ||
                                    severityRank(a.severity) - severityRank(b.severity) ||
                                    parseTs(a.reportedAt) - parseTs(b.reportedAt)
                                );
                            });

                        const isOver = dragOverCol === col.id;

                        return (
                            <div
                                key={col.id}
                                className="rounded-xl bg-slate-100/70 p-3"
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    if (dragOverCol !== col.id) setDragOverCol(col.id);
                                }}
                                onDragLeave={() => {
                                    if (dragOverCol === col.id) setDragOverCol(null);
                                }}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setDragOverCol(null);
                                    const rawId = e.dataTransfer.getData("text/plain");
                                    const id = Number(rawId);
                                    if (Number.isSafeInteger(id) && id > 0) {
                                        void handleDropOnColumn(id, col.id);
                                    }
                                }}
                            >
                                <div className="mb-3 flex items-center gap-2">
                                    <span className={`h-2 w-2 rounded-full ${col.accent}`} />
                                    <span className="text-sm font-semibold text-slate-800">
                                        {col.label}
                                    </span>
                                    <span className="ml-auto font-mono text-xs text-slate-500">
                                        {colTickets.length}
                                    </span>
                                </div>

                                <div
                                    className={`min-h-[220px] space-y-2 rounded-lg transition ${
                                        isOver
                                            ? "bg-slate-200/70 outline-2 outline-dashed outline-slate-400"
                                            : ""
                                    }`}
                                >
                                    {colTickets.length === 0 ? (
                                        <div className="py-8 text-center text-xs text-muted-foreground">
                                            Nothing here
                                        </div>
                                    ) : (
                                        colTickets.map((t) => (
                                            <TicketCard
                                                key={t.id}
                                                ticket={t}
                                                machine={machineById.get(t.assetId)}
                                                allTickets={tickets}
                                                routes={routes}
                                                nowMs={nowMs}
                                                onClick={() => onOpenTicket(t.id)}
                                                onDragStart={(e) =>
                                                    e.dataTransfer.setData("text/plain", String(t.id))
                                                }
                                            />
                                        ))
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
