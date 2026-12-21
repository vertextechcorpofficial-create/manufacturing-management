"use client";

import React, { useMemo, useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import type {
    AuthenticatedActor,
    BreakdownTicket,
    MachineItem,
    TechnicianOption,
    TicketSeverity,
    TicketSource,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/types/breakdown.types";
import type { PmSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/types/pm.types";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/types/spare-parts.types";
import {
    buildBreakdownTimeline,
    buildMachineReportRows,
    buildPartsReportSummary,
    buildPmComplianceRows,
    computeOverviewMetrics,
    filterMachinesForReport,
    filterTicketsInWindow,
    resolveReportWindow,
    type ReportFilterState,
    type ReportPeriodKey,
    type ReportsSubTab,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/reports.helpers";
import {
    exportReportCsv,
    exportReportExcel,
    exportReportPdf,
    type ReportExportScope,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/reports.export";
import { addDaysYmdLocal } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/pm.helpers";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/spare-parts.helpers";
import { ReportsOverviewTab } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/ReportsOverviewTab";
import { ReportsMachinesTab } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/ReportsMachinesTab";
import { ReportsBreakdownLogTab } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/ReportsBreakdownLogTab";
import { ReportsPmTab } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/ReportsPmTab";
import { ReportsPartsTab } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/ReportsPartsTab";
import {
    SearchableCombobox,
    type ComboboxOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/components/shared/SearchableCombobox";

interface ReportsViewProps {
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    technicians: TechnicianOption[];
    spareParts: SparePartsSnapshot;
    pm: PmSnapshot;
    currentUser: AuthenticatedActor;
    nowMs: number;
    onViewTicket: (ticketId: number) => void;
    onOpenMachine: (machineId: number) => void;
}

const SUB_TABS: Array<[ReportsSubTab, string]> = [
    ["overview", "Overview"],
    ["machines", "Machines"],
    ["log", "Breakdown log"],
    ["pm", "Preventive maintenance"],
    ["parts", "Spare parts"],
];

export function ReportsView({
    machines,
    tickets,
    technicians,
    spareParts,
    pm,
    currentUser,
    nowMs,
    onViewTicket,
    onOpenMachine,
}: ReportsViewProps) {
    const [subTab, setSubTab] = useState<ReportsSubTab>("overview");
    const [exportScope, setExportScope] = useState<ReportExportScope>("full");
    const [filters, setFilters] = useState<ReportFilterState>(() => ({
        period: "30d",
        customFrom: addDaysYmdLocal(todayYmd(), -30),
        customTo: todayYmd(),
        department: "",
        classification: "",
        severity: "",
        source: "",
        technician: "",
    }));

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

    const window = useMemo(() => resolveReportWindow(filters, nowMs), [filters, nowMs]);
    const filteredMachines = useMemo(
        () => filterMachinesForReport(machines, filters),
        [machines, filters]
    );
    const windowTickets = useMemo(
        () => filterTicketsInWindow(tickets, machineById, filters, window.fromMs, window.toMs),
        [tickets, machineById, filters, window]
    );
    const prevTickets = useMemo(
        () =>
            filterTicketsInWindow(
                tickets,
                machineById,
                filters,
                window.prevFromMs,
                window.prevToMs
            ),
        [tickets, machineById, filters, window]
    );

    const overview = useMemo(
        () =>
            computeOverviewMetrics(
                windowTickets,
                tickets,
                filteredMachines.length,
                window.spanDays,
                nowMs
            ),
        [windowTickets, tickets, filteredMachines.length, window.spanDays, nowMs]
    );
    const prevOverview = useMemo(
        () =>
            computeOverviewMetrics(
                prevTickets,
                tickets,
                filteredMachines.length,
                window.spanDays,
                window.prevToMs
            ),
        [prevTickets, tickets, filteredMachines.length, window.spanDays, window.prevToMs]
    );
    const timeline = useMemo(
        () => buildBreakdownTimeline(windowTickets, window, nowMs),
        [windowTickets, window, nowMs]
    );
    const machineRows = useMemo(
        () =>
            buildMachineReportRows(
                filteredMachines,
                windowTickets,
                tickets,
                spareParts.movements,
                pm.occurrences,
                window,
                nowMs
            ),
        [filteredMachines, windowTickets, tickets, spareParts.movements, pm.occurrences, window, nowMs]
    );
    const pmRows = useMemo(
        () =>
            buildPmComplianceRows(
                filteredMachines,
                pm.registrations,
                pm.occurrences,
                window,
                nowMs
            ),
        [filteredMachines, pm.registrations, pm.occurrences, window, nowMs]
    );
    const partsSummary = useMemo(
        () =>
            buildPartsReportSummary(
                spareParts.parts,
                spareParts.movements,
                machineById,
                filters,
                window
            ),
        [spareParts.parts, spareParts.movements, machineById, filters, window]
    );

    const exportPayload = {
        window,
        filters,
        generatedBy: currentUser.name,
        overview,
        prevOverview,
        tickets: windowTickets,
        machineById,
        machineRows,
        pmRows,
        partsSummary,
        nowMs,
    };

    const handleExportExcel = async () => {
        try {
            await exportReportExcel(exportScope, exportPayload);
            toast.success("Excel report downloaded");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export Excel report.");
        }
    };

    const handleExportCsv = () => {
        exportReportCsv(exportScope, exportPayload);
        toast.success("CSV report downloaded");
    };

    const handleExportPdf = () => {
        try {
            exportReportPdf(exportScope, exportPayload);
            toast.success("PDF report downloaded");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export PDF report.");
        }
    };

    const PERIOD_PILLS: Array<{ value: ReportPeriodKey; label: string }> = [
        { value: "7d", label: "7 days" },
        { value: "30d", label: "30 days" },
        { value: "90d", label: "90 days" },
        { value: "year", label: "This year" },
        { value: "custom", label: "Custom" },
    ];

    return (
        <div className="space-y-4">
            {/* Shared Filter & Export Bar */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5">
                        {PERIOD_PILLS.map((p) => {
                            const active = filters.period === p.value;
                            return (
                                <button
                                    key={p.value}
                                    type="button"
                                    onClick={() =>
                                        setFilters((f) => ({ ...f, period: p.value }))
                                    }
                                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                                        active
                                            ? "bg-white text-slate-900 shadow-xs"
                                            : "text-slate-600 hover:text-slate-900"
                                    }`}
                                >
                                    {p.label}
                                </button>
                            );
                        })}
                    </div>

                    {filters.period === "custom" && (
                        <>
                            <input
                                type="date"
                                value={filters.customFrom}
                                onChange={(e) =>
                                    setFilters((f) => ({ ...f, customFrom: e.target.value }))
                                }
                                className="rounded-md border border-input bg-background px-2 py-1 text-xs"
                            />
                            <span className="text-xs text-muted-foreground">to</span>
                            <input
                                type="date"
                                value={filters.customTo}
                                onChange={(e) =>
                                    setFilters((f) => ({ ...f, customTo: e.target.value }))
                                }
                                className="rounded-md border border-input bg-background px-2 py-1 text-xs"
                            />
                        </>
                    )}

                    <SearchableCombobox
                        size="xs"
                        className="w-40"
                        value={filters.department}
                        onChange={(v) => setFilters((f) => ({ ...f, department: v }))}
                        placeholder="All departments"
                        searchPlaceholder="Search department..."
                        clearable
                        options={departments.map((d) => ({ value: d, label: d }))}
                    />

                    <SearchableCombobox
                        size="xs"
                        className="w-40"
                        value={filters.classification}
                        onChange={(v) => setFilters((f) => ({ ...f, classification: v }))}
                        placeholder="All classifications"
                        searchPlaceholder="Search classification..."
                        clearable
                        options={classifications.map((c) => ({ value: c, label: c }))}
                    />

                    <SearchableCombobox
                        size="xs"
                        className="w-36"
                        value={filters.severity}
                        onChange={(v) =>
                            setFilters((f) => ({ ...f, severity: v as "" | TicketSeverity }))
                        }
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
                        size="xs"
                        className="w-40"
                        value={filters.source}
                        onChange={(v) =>
                            setFilters((f) => ({ ...f, source: v as "" | TicketSource }))
                        }
                        placeholder="SFE & Manual"
                        searchPlaceholder="Search source..."
                        clearable
                        options={[
                            { value: "sfe", label: "Shop Floor Execution" },
                            { value: "manual", label: "Manual" },
                        ]}
                    />

                    <SearchableCombobox
                        size="xs"
                        className="w-40"
                        value={filters.technician}
                        onChange={(v) => setFilters((f) => ({ ...f, technician: v }))}
                        placeholder="All technicians"
                        searchPlaceholder="Search technician..."
                        clearable
                        options={technicianOptions}
                    />

                    <button
                        type="button"
                        onClick={() =>
                            setFilters({
                                period: "30d",
                                customFrom: addDaysYmdLocal(todayYmd(), -30),
                                customTo: todayYmd(),
                                department: "",
                                classification: "",
                                severity: "",
                                source: "",
                                technician: "",
                            })
                        }
                        className="rounded-md border border-input px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted"
                    >
                        Clear filters
                    </button>
                </div>

                {/* Export Controls: PDF + CSV / Excel only */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                    <span className="text-[11px] text-muted-foreground">
                        Showing <b>{window.label}</b> ({window.fromYmd} → {window.toYmd})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <SearchableCombobox
                            size="xs"
                            className="w-40"
                            value={exportScope}
                            onChange={(v) => {
                                if (v) setExportScope(v as ReportExportScope);
                            }}
                            searchPlaceholder="Export scope..."
                            options={[
                                { value: "full", label: "Full report" },
                                { value: "log", label: "Breakdown log" },
                                { value: "machines", label: "Machines" },
                                { value: "pm", label: "PM compliance" },
                                { value: "parts", label: "Spare parts used" },
                            ]}
                        />
                        <button
                            type="button"
                            onClick={handleExportPdf}
                            className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted"
                        >
                            <FileText className="h-3.5 w-3.5 text-red-600" />
                            PDF
                        </button>
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted"
                        >
                            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                            CSV
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleExportExcel()}
                            className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted"
                        >
                            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                            Excel (.xlsx)
                        </button>
                    </div>
                </div>
            </div>

            {/* Underline Report Sub-tabs + Range Summary */}
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200">
                <div className="flex items-end gap-5 overflow-x-auto whitespace-nowrap">
                    {SUB_TABS.map(([key, label]) => (
                        <button
                            key={key}
                            type="button"
                            onClick={() => setSubTab(key)}
                            className={`-mb-px border-b-2 py-2.5 text-sm transition ${
                                subTab === key
                                    ? "border-slate-900 font-semibold text-slate-900"
                                    : "border-transparent text-slate-500 hover:text-slate-800"
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <span className="pb-2 text-xs text-slate-500">
                    {window.label} ·{" "}
                    <span className="font-mono text-slate-700">
                        {window.fromYmd} → {window.toYmd}
                    </span>
                </span>
            </div>

            {subTab === "overview" && (
                <ReportsOverviewTab
                    overview={overview}
                    prevOverview={prevOverview}
                    timeline={timeline}
                    tickets={windowTickets}
                    machineById={machineById}
                    nowMs={nowMs}
                />
            )}

            {subTab === "machines" && (
                <ReportsMachinesTab rows={machineRows} onOpenMachine={onOpenMachine} />
            )}

            {subTab === "log" && (
                <ReportsBreakdownLogTab
                    tickets={windowTickets}
                    machineById={machineById}
                    nowMs={nowMs}
                    onViewTicket={onViewTicket}
                />
            )}

            {subTab === "pm" && <ReportsPmTab rows={pmRows} />}

            {subTab === "parts" && <ReportsPartsTab summary={partsSummary} />}
        </div>
    );
}
