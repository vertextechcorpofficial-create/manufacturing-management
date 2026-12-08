"use client";

import React from "react";
import { Loader2, RefreshCw } from "lucide-react";
import type { CalendarTab } from "./types";
import { useCalendarOfSchedule } from "./hooks/useCalendarOfSchedule";
import { TargetQuantityTab } from "./components/TargetQuantityTab";
import { MaterialAllocationTab } from "./components/MaterialAllocationTab";
import { MachineAssignmentTab } from "./components/MachineAssignmentTab";
import { SalesOrderAssignmentTab } from "./components/SalesOrderAssignmentTab";
import { CalendarSummaryTab } from "./components/CalendarSummaryTab";
import { ScheduleRunModal } from "./components/ScheduleRunModal";

const TABS: { id: CalendarTab; step: number; label: string; href: string }[] = [
    {
        id: "target-qty",
        step: 1,
        label: "Target Quantity & Hours",
        href: "/bia/calendar-of-schedule/target-quantity-hours"
    },
    {
        id: "material-allocation",
        step: 2,
        label: "Material Allocation",
        href: "/bia/calendar-of-schedule/material-allocation"
    },
    {
        id: "machine-assignment",
        step: 3,
        label: "Line Item Machine Assignment",
        href: "/bia/calendar-of-schedule/line-item-machine-assignment"
    },
    {
        id: "so-assignment",
        step: 4,
        label: "Assignment of SO",
        href: "/bia/calendar-of-schedule/assignment-of-so"
    },
    {
        id: "calendar-summary",
        step: 5,
        label: "Calendar Summary",
        href: "/bia/calendar-of-schedule/calendar-summary"
    }
];

interface CalendarOfScheduleModuleProps {
    activeTab?: CalendarTab;
    apiEndpoint?: string;
}

export default function CalendarOfScheduleModule({
    activeTab = "target-qty",
    apiEndpoint = "/api/bia/calendar-of-schedule"
}: CalendarOfScheduleModuleProps) {
    const state = useCalendarOfSchedule(apiEndpoint);
    const activeMeta = TABS.find((t) => t.id === activeTab) ?? TABS[0];

    return (
        <div className="space-y-5">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
                <div>
                    <h2 className="text-base font-bold text-foreground">
                        {activeMeta.label}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                        Plan finished-goods targets and machine hours, allocate raw materials, assign work centers, and peg runs to sales orders.
                    </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={state.reload}
                        disabled={state.loading}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:opacity-50"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${state.loading ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* Error Banner */}
            {state.error && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                    {state.error}
                </div>
            )}

            {/* Loading State */}
            {state.loading ? (
                <div className="flex items-center justify-center py-16 text-xs text-muted-foreground gap-2">
                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                    Loading schedule workspace...
                </div>
            ) : (
                <>
                    {activeTab === "target-qty" && (
                        <TargetQuantityTab
                            runs={state.runs}
                            workCenters={state.workCenters}
                            productMap={state.productMap}
                            workCenterMap={state.workCenterMap}
                            viewMode={state.viewMode}
                            setViewMode={state.setViewMode}
                            currentDate={state.currentDate}
                            selectedDate={state.selectedDate}
                            setSelectedDate={state.setSelectedDate}
                            selectedWorkCenterId={state.selectedWorkCenterId}
                            setSelectedWorkCenterId={state.setSelectedWorkCenterId}
                            navigatePeriod={state.navigatePeriod}
                            resetToToday={state.resetToToday}
                            onAddForDate={state.openAddModal}
                            onEditRun={state.openEditModal}
                            onDeleteRun={state.deleteRun}
                            onQuickAdjustQty={state.quickAdjustQty}
                            onQuickAdjustHours={state.quickAdjustHours}
                        />
                    )}

                    {activeTab === "material-allocation" && (
                        <MaterialAllocationTab
                            runs={state.runs}
                            productMap={state.productMap}
                            workCenterMap={state.workCenterMap}
                            onAutoAllocateAll={state.autoAllocateAll}
                            onUpdateAllocation={state.updateRunAllocation}
                            onSaveIngredientAllocations={state.saveIngredientAllocations}
                        />
                    )}

                    {activeTab === "machine-assignment" && (
                        <MachineAssignmentTab
                            runs={state.runs}
                            productMap={state.productMap}
                            workCenters={state.workCenters}
                            onSaveRouteAssignments={state.saveRouteAssignments}
                        />
                    )}

                    {activeTab === "so-assignment" && (
                        <SalesOrderAssignmentTab
                            runs={state.runs}
                            salesOrders={state.salesOrders}
                            soMap={state.soMap}
                            onAssignSalesOrder={state.assignSalesOrder}
                        />
                    )}

                    {activeTab === "calendar-summary" && (
                        <CalendarSummaryTab
                            runs={state.runs}
                            productMap={state.productMap}
                            workCenterMap={state.workCenterMap}
                            soMap={state.soMap}
                            onPostRun={state.postRun}
                            onExportCsv={state.exportSummaryCsv}
                        />
                    )}
                </>
            )}

            {/* Add / Edit Run Modal */}
            {state.modalOpen && (
                <ScheduleRunModal
                    key={state.editingRun?.id ?? `new-${state.selectedDate}`}
                    open={state.modalOpen}
                    onClose={() => state.setModalOpen(false)}
                    onSave={state.saveRun}
                    editingRun={state.editingRun}
                    defaultDate={state.selectedDate}
                    products={state.products}
                    workCenters={state.workCenters}
                    salesOrders={state.salesOrders}
                />
            )}
        </div>
    );
}
