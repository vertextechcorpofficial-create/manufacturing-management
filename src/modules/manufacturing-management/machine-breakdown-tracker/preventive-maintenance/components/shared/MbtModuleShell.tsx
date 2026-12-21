"use client";

import React, { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useBreakdownTrackerContext } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/providers/BreakdownTrackerProvider";
import { formatClock } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import type { TicketMedia } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { TicketOpenMode } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/ticket-open-mode";
import { TicketModal } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/TicketModal";
import { MachineDetailModal } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/MachineDetailModal";
import { MediaLightbox } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/MediaLightbox";

export interface MbtModalActions {
    openTicket: (ticketId: number, mode?: TicketOpenMode, viewOnly?: boolean) => void;
    openMachine: (machineId: number) => void;
}

interface MbtModuleShellProps {
    icon: React.ReactNode;
    title: string;
    subtitle: string;
    children: (actions: MbtModalActions) => React.ReactNode;
}

export function MbtModuleShell({ icon, title, subtitle, children }: MbtModuleShellProps) {
    const {
        machines,
        routes,
        tickets,
        technicians,
        spareParts,
        lastSyncedAt,
        nowMs,
        isLoading,
        isSyncing,
        error,
        reload,
        refreshSfe,
        patchTicket,
        uploadMediaFile,
    } = useBreakdownTrackerContext();

    const [activeTicketId, setActiveTicketId] = useState<number | null>(null);
    const [activeTicketMode, setActiveTicketMode] = useState<TicketOpenMode>("");
    const [activeTicketViewOnly, setActiveTicketViewOnly] = useState(false);
    const [activeMachineId, setActiveMachineId] = useState<number | null>(null);
    const [lightboxMedia, setLightboxMedia] = useState<TicketMedia | null>(null);

    const activeTicket = useMemo(
        () => (activeTicketId ? tickets.find((t) => t.id === activeTicketId) ?? null : null),
        [activeTicketId, tickets]
    );
    const activeTicketMachine = useMemo(
        () => (activeTicket ? machines.find((m) => m.id === activeTicket.assetId) : undefined),
        [activeTicket, machines]
    );
    const activeMachine = useMemo(
        () => (activeMachineId ? machines.find((m) => m.id === activeMachineId) ?? null : null),
        [activeMachineId, machines]
    );

    const openTicket = (ticketId: number, mode: TicketOpenMode = "", viewOnly = false) => {
        setActiveMachineId(null);
        setActiveTicketMode(mode);
        setActiveTicketViewOnly(viewOnly);
        setActiveTicketId(ticketId);
    };

    const openMachine = (machineId: number) => {
        setActiveTicketId(null);
        setActiveMachineId(machineId);
    };

    return (
        <div className="mx-auto w-full max-w-7xl space-y-5 pb-8">
            {/* Module Header + SFE Sync Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700">
                        {icon}
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-[15px] font-semibold leading-tight text-slate-900">
                            {title}
                        </h1>
                        <p className="truncate text-xs text-slate-500">{subtitle}</p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                    <span className="hidden md:inline">
                        Shop Floor Execution · last synced{" "}
                        <span className="font-mono font-medium text-slate-700">
                            {formatClock(lastSyncedAt)}
                        </span>
                    </span>
                    <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => void refreshSfe()}
                        title="Get the latest halts and run signals from Shop Floor Execution"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                        Refresh
                    </button>
                </div>
            </div>

            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                    <div className="font-semibold">Unable to load {title}</div>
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
                children({ openTicket, openMachine })
            ) : null}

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
                onOpenTicket={(id) => openTicket(id)}
                onOpenMachine={openMachine}
                onOpenMedia={setLightboxMedia}
            />

            <MachineDetailModal
                machine={activeMachine}
                allTickets={tickets}
                routes={routes}
                nowMs={nowMs}
                onClose={() => setActiveMachineId(null)}
                onOpenTicket={(id) => openTicket(id)}
            />

            <MediaLightbox item={lightboxMedia} onClose={() => setLightboxMedia(null)} />
        </div>
    );
}
