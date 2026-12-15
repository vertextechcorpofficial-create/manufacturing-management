"use client";

import React, { useMemo, useState } from "react";
import {
    AlertTriangle,
    BarChart3,
    CalendarClock,
    Cog,
    Columns3,
    LayoutGrid,
    RefreshCw,
    Wrench,
} from "lucide-react";
import { useBreakdownTrackerContext } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/providers/BreakdownTrackerProvider";
import {
    formatClock,
    isTicketOpen,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.helpers";
import { isPartLowStock } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/spare-parts.helpers";
import { getPmOccurrenceStatus } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/pm.helpers";
import type {
    BreakdownViewTab,
    TicketMedia,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.types";
import { KpiStrip } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/KpiStrip";
import { FloorStatusView } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/FloorStatusView";
import { ReportBreakdownView } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/ReportBreakdownView";
import {
    RepairBoardView,
    type TicketOpenMode,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/RepairBoardView";
import { TicketModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/TicketModal";
import { MachineDetailModal } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/MachineDetailModal";
import { MediaLightbox } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/MediaLightbox";
import { SparePartsView } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/spare-parts/SparePartsView";
import { PmView } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/pm/PmView";
import { ReportsView } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/components/reports/ReportsView";

const VIEW_META: Record<BreakdownViewTab, { title: string; subtitle: string }> = {
    floor: {
        title: "Floor status",
        subtitle: "Live status of every machine",
    },
    report: {
        title: "Report breakdown",
        subtitle: "Log a stopped or faulty machine",
    },
    board: {
        title: "Repair board",
        subtitle: "Track tickets from report to verified running",
    },
    parts: {
        title: "Spare parts",
        subtitle: "Register parts, track stock and technician custody",
    },
    pm: {
        title: "Preventive maintenance",
        subtitle: "Schedule, run, and revise machine PM plans",
    },
    reports: {
        title: "Reports",
        subtitle: "Reliability, downtime, PM compliance, and spare parts analytics",
    },
};

export function BreakdownTrackerPage({
    initialMachineId = null,
    initialDescription = "",
}: {
    initialMachineId?: number | null;
    initialDescription?: string;
} = {}) {
    const {
        currentUser,
        machines,
        routes,
        tickets,
        technicians,
        lastSyncedAt,
        nowMs,
        activeView,
        setActiveView,
        isLoading,
        isSyncing,
        error,
        reload,
        refreshSfe,
        createTicket,
        patchTicket,
        uploadMediaFile,
        spareParts,
        partsError,
        reloadSpareParts,
        registerPart,
        patchPart,
        createPurchaseRequest,
        patchPurchaseRequest,
        receiveDelivery,
        custodyAction,
        pm,
        pmError,
        reloadPm,
        createPmRegistration,
        patchPmRegistration,
        patchPmOccurrence,
        createPmHoliday,
        deletePmHoliday,
    } = useBreakdownTrackerContext();

    const [activeTicketId, setActiveTicketId] = useState<number | null>(null);
    const [activeTicketMode, setActiveTicketMode] = useState<TicketOpenMode>("");
    const [activeTicketViewOnly, setActiveTicketViewOnly] = useState(false);
    const [activeMachineId, setActiveMachineId] = useState<number | null>(null);
    const [lightboxMedia, setLightboxMedia] = useState<TicketMedia | null>(null);

    const openCount = useMemo(() => tickets.filter(isTicketOpen).length, [tickets]);
    const downCount = useMemo(
        () => machines.filter((m) => ["down", "repair", "verify"].includes(m.status)).length,
        [machines]
    );
    const lowStockCount = useMemo(
        () => spareParts.parts.filter((p) => isPartLowStock(p, spareParts.custody)).length,
        [spareParts.parts, spareParts.custody]
    );
    const overduePmCount = useMemo(
        () => pm.occurrences.filter((o) => getPmOccurrenceStatus(o, nowMs) === "overdue").length,
        [pm.occurrences, nowMs]
    );

    const activeTicket = useMemo(
        () => (activeTicketId ? tickets.find((t) => t.id === activeTicketId) ?? null : null),
        [activeTicketId, tickets]
    );
    const activeTicketMachine = useMemo(
        () =>
            activeTicket ? machines.find((m) => m.id === activeTicket.assetId) : undefined,
        [activeTicket, machines]
    );
    const activeMachine = useMemo(
        () => (activeMachineId ? machines.find((m) => m.id === activeMachineId) ?? null : null),
        [activeMachineId, machines]
    );

    const handleOpenTicket = (
        ticketId: number,
        mode: TicketOpenMode = "",
        viewOnly = false
    ) => {
        setActiveMachineId(null);
        setActiveTicketMode(mode);
        setActiveTicketViewOnly(viewOnly);
        setActiveTicketId(ticketId);
    };

    const handleOpenMachine = (machineId: number) => {
        setActiveTicketId(null);
        setActiveMachineId(machineId);
    };

    return (
        <div className="mx-auto w-full max-w-7xl space-y-5 pb-8">
            {/* Module Header + SFE Sync Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs">
                <div className="flex items-center gap-3">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-500 text-slate-950">
                        <Wrench className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-base font-semibold leading-tight">
                            {VIEW_META[activeView].title}
                        </h1>
                        <p className="truncate text-xs text-muted-foreground">
                            {VIEW_META[activeView].subtitle}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="hidden md:inline">
                        Shop Floor Execution · last synced{" "}
                        <span className="font-mono text-foreground">
                            {formatClock(lastSyncedAt)}
                        </span>
                    </span>
                    <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => void refreshSfe()}
                        title="Get the latest halts and run signals from Shop Floor Execution"
                        className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted disabled:opacity-50"
                    >
                        <RefreshCw className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* Sub-module Navigation Tabs */}
            <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
                <button
                    type="button"
                    onClick={() => setActiveView("floor")}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                        activeView === "floor"
                            ? "bg-foreground text-background"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                >
                    <LayoutGrid className="h-4 w-4" />
                    Floor status
                    {downCount > 0 && (
                        <span className="min-w-[20px] rounded-full bg-red-500 px-1.5 text-center text-[11px] font-semibold text-white">
                            {downCount}
                        </span>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => setActiveView("report")}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                        activeView === "report"
                            ? "bg-foreground text-background"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                >
                    <AlertTriangle className="h-4 w-4" />
                    Report breakdown
                </button>

                <button
                    type="button"
                    onClick={() => setActiveView("board")}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                        activeView === "board"
                            ? "bg-foreground text-background"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                >
                    <Columns3 className="h-4 w-4" />
                    Repair board
                    {openCount > 0 && (
                        <span className="min-w-[20px] rounded-full bg-amber-500 px-1.5 text-center text-[11px] font-semibold text-slate-950">
                            {openCount}
                        </span>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => setActiveView("parts")}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                        activeView === "parts"
                            ? "bg-foreground text-background"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                >
                    <Cog className="h-4 w-4" />
                    Spare parts
                    {lowStockCount > 0 && (
                        <span className="min-w-[20px] rounded-full bg-red-500 px-1.5 text-center text-[11px] font-semibold text-white">
                            {lowStockCount}
                        </span>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => setActiveView("pm")}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                        activeView === "pm"
                            ? "bg-foreground text-background"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                >
                    <CalendarClock className="h-4 w-4" />
                    Preventive maint.
                    {overduePmCount > 0 && (
                        <span className="min-w-[20px] rounded-full bg-red-500 px-1.5 text-center text-[11px] font-semibold text-white">
                            {overduePmCount}
                        </span>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => setActiveView("reports")}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                        activeView === "reports"
                            ? "bg-foreground text-background"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                >
                    <BarChart3 className="h-4 w-4" />
                    Reports
                </button>
            </div>

            {/* Error State */}
            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                    <div className="font-semibold">Unable to load Machine Breakdown Tracker</div>
                    <p className="mt-1 text-xs">{error}</p>
                    <button
                        type="button"
                        onClick={() => void reload(false)}
                        className="mt-3 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* Loading Skeleton */}
            {isLoading ? (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {[0, 1, 2, 3].map((i) => (
                            <div
                                key={i}
                                className="h-20 animate-pulse rounded-xl border bg-muted/50"
                            />
                        ))}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
                        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                            <div
                                key={i}
                                className="h-36 animate-pulse rounded-xl border bg-muted/40"
                            />
                        ))}
                    </div>
                </div>
            ) : !error ? (
                <>
                    {(activeView === "floor" || activeView === "board") && (
                        <KpiStrip
                            machines={machines}
                            routes={routes}
                            tickets={tickets}
                            nowMs={nowMs}
                        />
                    )}

                    {activeView === "floor" && (
                        <FloorStatusView
                            machines={machines}
                            tickets={tickets}
                            routes={routes}
                            nowMs={nowMs}
                            onOpenTicket={(id) => handleOpenTicket(id)}
                            onOpenMachine={handleOpenMachine}
                        />
                    )}

                    {activeView === "report" && (
                        <ReportBreakdownView
                            machines={machines}
                            tickets={tickets}
                            nowMs={nowMs}
                            initialMachineId={initialMachineId}
                            initialDescription={initialDescription}
                            onCreateTicket={createTicket}
                            onPatchTicket={patchTicket}
                            onUploadMedia={uploadMediaFile}
                            onOpenTicket={(id) => handleOpenTicket(id)}
                            onSubmitted={() => setActiveView("board")}
                        />
                    )}

                    {activeView === "board" && (
                        <RepairBoardView
                            machines={machines}
                            tickets={tickets}
                            routes={routes}
                            technicians={technicians}
                            nowMs={nowMs}
                            onOpenTicket={handleOpenTicket}
                            onPatchTicket={patchTicket}
                        />
                    )}

                    {activeView === "parts" && (
                        <SparePartsView
                            snapshot={spareParts}
                            partsError={partsError}
                            machines={machines}
                            tickets={tickets}
                            technicians={technicians}
                            currentUser={currentUser}
                            nowMs={nowMs}
                            onReload={reloadSpareParts}
                            onRegisterPart={registerPart}
                            onPatchPart={patchPart}
                            onCreatePr={createPurchaseRequest}
                            onPatchPr={patchPurchaseRequest}
                            onReceiveDelivery={receiveDelivery}
                            onCustodyAction={custodyAction}
                            onUploadMedia={uploadMediaFile}
                            onViewTicket={(id) => handleOpenTicket(id, "", true)}
                        />
                    )}

                    {activeView === "pm" && (
                        <PmView
                            snapshot={pm}
                            pmError={pmError}
                            machines={machines}
                            technicians={technicians}
                            spareParts={spareParts}
                            nowMs={nowMs}
                            onReload={reloadPm}
                            onCreateRegistration={createPmRegistration}
                            onPatchRegistration={patchPmRegistration}
                            onPatchOccurrence={patchPmOccurrence}
                            onAddHoliday={createPmHoliday}
                            onDeleteHoliday={deletePmHoliday}
                            onUploadMedia={uploadMediaFile}
                            onViewTicket={(id) => handleOpenTicket(id, "", true)}
                        />
                    )}

                    {activeView === "reports" && (
                        <ReportsView
                            machines={machines}
                            tickets={tickets}
                            technicians={technicians}
                            spareParts={spareParts}
                            pm={pm}
                            currentUser={currentUser}
                            nowMs={nowMs}
                            onViewTicket={(id) => handleOpenTicket(id, "", true)}
                            onOpenMachine={handleOpenMachine}
                        />
                    )}
                </>
            ) : null}

            {/* Modals */}
            <TicketModal
                key={
                    activeTicket
                        ? `${activeTicket.id}-${activeTicket.updatedAt}-${activeTicketMode}-${activeTicketViewOnly ? "ro" : "rw"}`
                        : "ticket-modal-closed"
                }
                ticket={activeTicket}
                machine={activeTicketMachine}
                allTickets={tickets}
                routes={routes}
                technicians={technicians}
                spareParts={spareParts}
                nowMs={nowMs}
                initialMode={activeTicketMode}
                viewOnly={activeTicketViewOnly}
                onClose={() => {
                    setActiveTicketId(null);
                    setActiveTicketMode("");
                    setActiveTicketViewOnly(false);
                }}
                onPatchTicket={patchTicket}
                onUploadMedia={uploadMediaFile}
                onRefreshSfe={refreshSfe}
                onOpenTicket={(id) => handleOpenTicket(id)}
                onOpenMachine={handleOpenMachine}
                onOpenMedia={setLightboxMedia}
            />

            <MachineDetailModal
                machine={activeMachine}
                allTickets={tickets}
                routes={routes}
                nowMs={nowMs}
                onClose={() => setActiveMachineId(null)}
                onOpenTicket={(id) => handleOpenTicket(id)}
            />

            <MediaLightbox item={lightboxMedia} onClose={() => setLightboxMedia(null)} />
        </div>
    );
}
