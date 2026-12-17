"use client";

import React from "react";
import { ArrowUpDown, RefreshCw } from "lucide-react";
import { useCalendarOfSchedule } from "./hooks/useCalendarOfSchedule";
import { CalendarGrid } from "./components/CalendarGrid";
import { ScheduleDetailsPanel } from "./components/ScheduleDetailsPanel";
import type { CalendarFilterMode, CalendarSortMode } from "./types";

const FILTER_TABS: { id: CalendarFilterMode; label: string }[] = [
    { id: "all", label: "All Schedules" },
    { id: "planning", label: "Calendar Planning" },
    { id: "jo", label: "Job Orders Only" },
    { id: "shipments", label: "Incoming ETAs" }
];

const SORT_OPTIONS: { value: CalendarSortMode; label: string }[] = [
    { value: "default", label: "Sort: Default" },
    { value: "planning-first", label: "Sort: Planning First" },
    { value: "so-first", label: "Sort: SO To Plan First" },
    { value: "jo-first", label: "Sort: Job Orders First" },
    { value: "eta-first", label: "Sort: Incoming ETAs First" },
    { value: "alpha", label: "Sort: A–Z" }
];

export default function CalendarOfScheduleModule() {
    const {
        currentDate,
        jobOrders,
        shipments,
        planningRuns,
        unscheduledSalesOrders,
        loadingShipments,
        reload,
        filterMode,
        setFilterMode,
        sortMode,
        setSortMode,
        selectedJO,
        setSelectedJO,
        selectedShipment,
        setSelectedShipment,
        selectedPlanningRun,
        setSelectedPlanningRun,
        selectedSO,
        setSelectedSO,
        nextMonth,
        prevMonth,
        handleSelectJO,
        handleSelectShipment,
        handleSelectPlanningRun,
        handleSelectSO,
        handleResetDate
    } = useCalendarOfSchedule();

    const draftRuns = planningRuns.filter((r) => r.status === "Active");
    const postedRuns = planningRuns.filter((r) => r.status === "Released");
    const draftUnits = draftRuns.reduce((sum, r) => sum + r.targetQty, 0);
    const postedUnits = postedRuns.reduce((sum, r) => sum + r.targetQty, 0);
    const soOnCalendarCount = unscheduledSalesOrders.filter((s) => Boolean(s.dueDate)).length;

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between border-b pb-4 gap-3">
                <div>
                    <h3 className="text-base font-bold text-foreground">Calendar of Schedule</h3>
                    <p className="text-xs text-muted-foreground">
                        Monitor Calendar Planning runs (both To Plan drafts and Planned posted runs), unscheduled Sales Orders, floor Job Orders, and incoming material ETAs.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* Filter Selector tabs */}
                    <div className="flex rounded-lg border bg-muted/10 p-0.5 text-xs font-semibold w-fit">
                        {FILTER_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setFilterMode(tab.id)}
                                className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap ${
                                    filterMode === tab.id
                                        ? "bg-background text-foreground shadow-xs font-bold"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {/* Sort Filter */}
                    <div className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1 text-xs">
                        <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <select
                            value={sortMode}
                            onChange={(e) => setSortMode(e.target.value as CalendarSortMode)}
                            className="bg-transparent text-xs font-semibold text-foreground outline-none cursor-pointer"
                            aria-label="Sort schedule items"
                        >
                            {SORT_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Refresh */}
                    <button
                        type="button"
                        onClick={reload}
                        disabled={loadingShipments}
                        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:opacity-50"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${loadingShipments ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-4 flex flex-col justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700">
                        To Plan (Draft Runs)
                    </span>
                    <div className="mt-2 flex items-baseline justify-between">
                        <span className="text-xl font-extrabold text-foreground">{draftRuns.length}</span>
                        <span className="text-xs font-semibold text-muted-foreground">
                            {draftUnits.toLocaleString()} units
                        </span>
                    </div>
                </div>

                <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 flex flex-col justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
                        Planned (Posted Runs)
                    </span>
                    <div className="mt-2 flex items-baseline justify-between">
                        <span className="text-xl font-extrabold text-foreground">{postedRuns.length}</span>
                        <span className="text-xs font-semibold text-muted-foreground">
                            {postedUnits.toLocaleString()} units
                        </span>
                    </div>
                </div>

                <div className="rounded-xl border border-dashed border-purple-500/40 bg-purple-500/5 p-4 flex flex-col justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-purple-700">
                        SO To Plan (Unscheduled)
                    </span>
                    <div className="mt-2 flex items-baseline justify-between">
                        <span className="text-xl font-extrabold text-foreground">
                            {unscheduledSalesOrders.length}
                        </span>
                        <span className="text-xs font-semibold text-muted-foreground">
                            {soOnCalendarCount} on calendar
                        </span>
                    </div>
                </div>

                <div className="rounded-xl border bg-card p-4 flex flex-col justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                        Job Orders &amp; Incoming ETAs
                    </span>
                    <div className="mt-2 flex items-baseline justify-between">
                        <span className="text-xl font-extrabold text-foreground">
                            {jobOrders.length} JO / {shipments.length} ETA
                        </span>
                    </div>
                </div>
            </div>

            {/* Calendar & Details Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
                {/* Main Calendar View (Left Column) */}
                <div className="lg:col-span-3">
                    <CalendarGrid
                        currentDate={currentDate}
                        jobOrders={jobOrders}
                        shipments={shipments}
                        planningRuns={planningRuns}
                        unscheduledSalesOrders={unscheduledSalesOrders}
                        filterMode={filterMode}
                        sortMode={sortMode}
                        loadingShipments={loadingShipments}
                        handleSelectJO={handleSelectJO}
                        handleSelectShipment={handleSelectShipment}
                        handleSelectPlanningRun={handleSelectPlanningRun}
                        handleSelectSO={handleSelectSO}
                        nextMonth={nextMonth}
                        prevMonth={prevMonth}
                        handleResetDate={handleResetDate}
                    />
                </div>

                {/* Details Side Panel (Right Column) */}
                <div className="space-y-6">
                    <ScheduleDetailsPanel
                        selectedJO={selectedJO}
                        setSelectedJO={setSelectedJO}
                        selectedShipment={selectedShipment}
                        setSelectedShipment={setSelectedShipment}
                        selectedPlanningRun={selectedPlanningRun}
                        setSelectedPlanningRun={setSelectedPlanningRun}
                        selectedSO={selectedSO}
                        setSelectedSO={setSelectedSO}
                    />
                </div>
            </div>
        </div>
    );
}
