"use client";

import React, { useMemo, useState } from "react";
import { Calendar, List } from "lucide-react";
import { PM_OCC_STATUS_META } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";
import type {
    MachineItem,
    TechnicianOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type {
    PmHoliday,
    PmOccurrence,
    PmOccurrenceDisplayStatus,
    PmRegistration,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import {
    addDaysYmdLocal,
    findHolidayOnDate,
    formatDueRelative,
    formatPmFrequency,
    getPmOccurrenceStatus,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import { PmCalendarGrid } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmCalendarGrid";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/SearchableCombobox";

interface PmScheduleTabProps {
    registrations: PmRegistration[];
    occurrences: PmOccurrence[];
    holidays: PmHoliday[];
    machines: MachineItem[];
    technicians: TechnicianOption[];
    nowMs: number;
    onOpenOccurrence: (occId: number) => void;
    onOpenHolidays: () => void;
}

export function PmScheduleTab({
    registrations,
    occurrences,
    holidays,
    machines,
    technicians,
    nowMs,
    onOpenOccurrence,
    onOpenHolidays,
}: PmScheduleTabProps) {
    const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
    const [monthAnchor, setMonthAnchor] = useState<Date>(() => {
        const d = new Date(nowMs);
        return new Date(d.getFullYear(), d.getMonth(), 1);
    });
    const [search, setSearch] = useState("");
    const [range, setRange] = useState<"upcoming" | "overdue" | "30d" | "all">("upcoming");
    const [statusFilter, setStatusFilter] = useState<"" | PmOccurrenceDisplayStatus>("");
    const [deptFilter, setDeptFilter] = useState("");
    const [clsFilter, setClsFilter] = useState("");
    const [typeFilter, setTypeFilter] = useState<"" | "time" | "usage">("");
    const [techFilter, setTechFilter] = useState("");

    const regById = useMemo(
        () => new Map(registrations.map((r) => [r.id, r])),
        [registrations]
    );
    const machineById = useMemo(
        () => new Map(machines.map((m) => [m.id, m])),
        [machines]
    );

    const departments = useMemo(
        () => Array.from(new Set(machines.map((m) => m.departmentName).filter(Boolean))).sort(),
        [machines]
    );
    const classifications = useMemo(
        () => Array.from(new Set(machines.map((m) => m.classification).filter(Boolean))).sort(),
        [machines]
    );
    const technicianOptions = useMemo<ComboboxOption[]>(() => {
        const seen = new Set<string>();
        const opts: ComboboxOption[] = [];
        for (const t of technicians) {
            const key = t.name.trim().toLowerCase();
            if (!t.name.trim() || seen.has(key)) continue;
            seen.add(key);
            opts.push({ value: t.name, label: t.name, sub: t.position || undefined });
        }
        return opts;
    }, [technicians]);

    const today = todayYmd(new Date(nowMs));
    const plus30 = addDaysYmdLocal(today, 30);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return occurrences.filter((o) => {
            const reg = regById.get(o.regId);
            const m = machineById.get(o.assetId);
            const st = getPmOccurrenceStatus(o, nowMs);

            if (statusFilter && st !== statusFilter) return false;
            if (!statusFilter && viewMode === "list") {
                if (range === "overdue" && st !== "overdue") return false;
                if (range === "upcoming" && (o.status === "done" || o.status === "skipped"))
                    return false;
                if (range === "30d" && (o.dueDate < today || o.dueDate > plus30)) return false;
            }
            if (deptFilter && (m?.departmentName ?? "") !== deptFilter) return false;
            if (clsFilter && (m?.classification ?? "") !== clsFilter) return false;
            if (typeFilter === "usage" && reg?.mode !== "usage") return false;
            if (typeFilter === "time" && reg?.mode === "usage") return false;
            if (techFilter && (o.assignedTechName ?? "") !== techFilter) return false;
            if (q) {
                const hay =
                    `${o.occCode} ${reg?.title ?? ""} ${reg?.regCode ?? ""} ${m?.name ?? ""} ${o.assignedTechName ?? ""}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [
        occurrences,
        regById,
        machineById,
        nowMs,
        statusFilter,
        viewMode,
        range,
        today,
        plus30,
        deptFilter,
        clsFilter,
        typeFilter,
        techFilter,
        search,
    ]);

    const clearFilters = () => {
        setSearch("");
        setRange("upcoming");
        setStatusFilter("");
        setDeptFilter("");
        setClsFilter("");
        setTypeFilter("");
        setTechFilter("");
    };

    return (
        <div className="space-y-4">
            {/* Controls */}
            <div className="flex flex-wrap items-center gap-2">
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search machine, task, PMS code..."
                    className="w-52 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                />
                {viewMode === "list" && (
                    <SearchableCombobox
                        size="xs"
                        className="w-36"
                        value={range}
                        onChange={(v) => {
                            if (v) setRange(v as "upcoming" | "overdue" | "30d" | "all");
                        }}
                        searchPlaceholder="Search range..."
                        options={[
                            { value: "upcoming", label: "Upcoming & open" },
                            { value: "overdue", label: "Overdue only" },
                            { value: "30d", label: "Next 30 days" },
                            { value: "all", label: "All dates" },
                        ]}
                    />
                )}
                <SearchableCombobox
                    size="xs"
                    className="w-36"
                    value={statusFilter}
                    onChange={(v) => setStatusFilter(v as "" | PmOccurrenceDisplayStatus)}
                    placeholder="All statuses"
                    searchPlaceholder="Search status..."
                    clearable
                    options={Object.entries(PM_OCC_STATUS_META).map(([k, v]) => ({
                        value: k,
                        label: v.label,
                    }))}
                />
                <SearchableCombobox
                    size="xs"
                    className="w-40"
                    value={deptFilter}
                    onChange={setDeptFilter}
                    placeholder="All departments"
                    searchPlaceholder="Search department..."
                    clearable
                    options={departments.map((d) => ({ value: d, label: d }))}
                />
                <SearchableCombobox
                    size="xs"
                    className="w-40"
                    value={clsFilter}
                    onChange={setClsFilter}
                    placeholder="All classifications"
                    searchPlaceholder="Search classification..."
                    clearable
                    options={classifications.map((c) => ({ value: c, label: c }))}
                />
                <SearchableCombobox
                    size="xs"
                    className="w-36"
                    value={typeFilter}
                    onChange={(v) => setTypeFilter(v as "" | "time" | "usage")}
                    placeholder="Time & counter"
                    searchPlaceholder="Search type..."
                    clearable
                    options={[
                        { value: "time", label: "Time-based" },
                        { value: "usage", label: "Counter-based" },
                    ]}
                />
                <SearchableCombobox
                    size="xs"
                    className="w-40"
                    value={techFilter}
                    onChange={setTechFilter}
                    placeholder="All technicians"
                    searchPlaceholder="Search technician..."
                    clearable
                    options={technicianOptions}
                />
                <button
                    type="button"
                    onClick={clearFilters}
                    className="rounded-md border border-input px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted"
                >
                    Clear
                </button>

                <div className="ml-auto flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onOpenHolidays}
                        className="rounded-md border border-input px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                        🎌 Holidays
                    </button>
                    <div className="inline-flex overflow-hidden rounded-md border border-input">
                        <button
                            type="button"
                            onClick={() => setViewMode("list")}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium ${
                                viewMode === "list"
                                    ? "bg-foreground text-background"
                                    : "bg-background text-muted-foreground hover:bg-muted"
                            }`}
                        >
                            <List className="h-3.5 w-3.5" />
                            List
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode("calendar")}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium ${
                                viewMode === "calendar"
                                    ? "bg-foreground text-background"
                                    : "bg-background text-muted-foreground hover:bg-muted"
                            }`}
                        >
                            <Calendar className="h-3.5 w-3.5" />
                            Calendar
                        </button>
                    </div>
                </div>
            </div>

            {viewMode === "calendar" ? (
                <PmCalendarGrid
                    monthAnchor={monthAnchor}
                    occurrences={filtered}
                    regById={regById}
                    machineById={machineById}
                    holidays={holidays}
                    nowMs={nowMs}
                    onChangeMonth={setMonthAnchor}
                    onOpenOccurrence={onOpenOccurrence}
                />
            ) : filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                    No scheduled PM occurrences match the current filters.
                </div>
            ) : (
                <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/40 text-[11px] uppercase text-muted-foreground">
                            <tr>
                                <th className="px-3 py-2.5">Due date</th>
                                <th className="px-3 py-2.5">Machine</th>
                                <th className="px-3 py-2.5">Task</th>
                                <th className="px-3 py-2.5">Frequency</th>
                                <th className="px-3 py-2.5">Technician</th>
                                <th className="px-3 py-2.5">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {filtered.map((o) => {
                                const reg = regById.get(o.regId);
                                const m = machineById.get(o.assetId);
                                const st = getPmOccurrenceStatus(o, nowMs);
                                const meta = PM_OCC_STATUS_META[st];
                                const hol = findHolidayOnDate(o.dueDate, holidays);
                                return (
                                    <tr
                                        key={o.id}
                                        onClick={() => onOpenOccurrence(o.id)}
                                        className="cursor-pointer transition hover:bg-muted/40"
                                    >
                                        <td className="whitespace-nowrap px-3 py-2.5">
                                            <div className="flex items-center gap-1.5 font-mono font-medium">
                                                {o.dueDate}
                                                {hol && (
                                                    <span
                                                        title={hol.name}
                                                        className="rounded bg-rose-50 px-1 py-0.5 text-[10px] text-rose-700"
                                                    >
                                                        🎌
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[11px] text-muted-foreground">
                                                {formatDueRelative(o.dueDate, nowMs)}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <div className="font-medium">
                                                {m?.name ?? `Asset #${o.assetId}`}
                                            </div>
                                            <div className="text-[11px] text-muted-foreground">
                                                {m?.classification} · {m?.departmentName}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <div className="font-medium">
                                                {reg?.title ?? o.occCode}
                                            </div>
                                            <div className="font-mono text-[11px] text-muted-foreground">
                                                {o.occCode}
                                                {o.dueMeter !== null && reg?.meterUnit
                                                    ? ` · at ${o.dueMeter.toLocaleString()} ${reg.meterUnit}`
                                                    : ""}
                                            </div>
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                                            {reg ? formatPmFrequency(reg) : "—"}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5">
                                            {o.assignedTechName || (
                                                <span className="text-muted-foreground">
                                                    Unassigned
                                                </span>
                                            )}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5">
                                            <span
                                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                                            >
                                                {meta.label}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
