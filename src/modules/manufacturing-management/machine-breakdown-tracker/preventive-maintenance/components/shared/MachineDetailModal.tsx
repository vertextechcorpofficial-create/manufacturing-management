"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { MACHINE_STATUS_CONFIG } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";
import {
    computeConditionReviewReasons,
    computeRepeatInfo,
    formatDurationShort,
    formatHours,
    formatPeso,
    formatStamp,
    getDowntimeMs,
    getRoutesForMachine,
    parseTs,
    stationLabel,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    RoutingInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";

interface MachineDetailModalProps {
    machine: MachineItem | null;
    allTickets: BreakdownTicket[];
    routes: RoutingInfo[];
    nowMs: number;
    onClose: () => void;
    onOpenTicket: (ticketId: number) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function MachineDetailModal({
    machine,
    allTickets,
    routes,
    nowMs,
    onClose,
    onOpenTicket,
}: MachineDetailModalProps) {
    useEffect(() => {
        if (!machine) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [machine, onClose]);

    if (!machine) return null;

    const statusCfg = MACHINE_STATUS_CONFIG[machine.status];
    const usedInRoutes = getRoutesForMachine(machine, routes);
    const reviewReasons = computeConditionReviewReasons(machine.id, allTickets, nowMs);

    const history = allTickets
        .filter((t) => t.assetId === machine.id && t.resolvedAt !== null)
        .sort((a, b) => parseTs(b.resolvedAt) - parseTs(a.resolvedAt));

    const last30 = history.filter((t) => parseTs(t.reportedAt) >= nowMs - 30 * DAY_MS);
    const downtime30 = last30.reduce((sum, t) => sum + getDowntimeMs(t, nowMs), 0);
    const mtbfMs = last30.length > 0 ? Math.max(0, 30 * DAY_MS - downtime30) / last30.length : null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 sm:items-center sm:p-6"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="relative flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-2xl"
            >
                <div className="sticky top-0 z-10 flex items-start justify-between border-b bg-background px-5 py-4">
                    <div className="min-w-0 pr-4">
                        <h2 className="truncate text-xl font-semibold">{machine.name}</h2>
                        <p className="text-xs text-muted-foreground">
                            {machine.itemType} · {machine.classification}
                            {machine.serial ? ` · SN ${machine.serial}` : ""}
                            {machine.barcode ? ` · Barcode ${machine.barcode}` : ""}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close machine details"
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                    <div className="flex items-center gap-2">
                        <span className={`h-3 w-3 rounded-full ${statusCfg.dot}`} />
                        <span className="font-medium">{statusCfg.label}</span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                        <div className="rounded-md bg-muted/50 px-3 py-2">
                            <div className="text-[11px] text-muted-foreground">Work station</div>
                            <div className="font-medium">{stationLabel(machine)}</div>
                            {machine.workCenterId !== null && (
                                <div className="text-[11px] text-muted-foreground">
                                    {Math.round(machine.capacityPerHour).toLocaleString()} units/h ·{" "}
                                    {formatPeso(machine.overheadCostPerHour)}/h overhead
                                </div>
                            )}
                        </div>
                        <div className="rounded-md bg-muted/50 px-3 py-2">
                            <div className="text-[11px] text-muted-foreground">
                                Department · Condition
                            </div>
                            <div className="font-medium">
                                {machine.departmentName} ·{" "}
                                <span
                                    className={
                                        machine.condition === "Good"
                                            ? "text-emerald-700"
                                            : machine.condition === "Bad" ||
                                                machine.condition === "Discontinued"
                                              ? "text-red-700"
                                              : "text-amber-700"
                                    }
                                >
                                    {machine.condition}
                                </span>
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                                Condition is managed in Asset Registration
                            </div>
                        </div>
                        <div className="rounded-md bg-muted/50 px-3 py-2 sm:col-span-2">
                            <div className="text-[11px] text-muted-foreground">
                                Used in routings
                            </div>
                            <div className="font-medium">
                                {usedInRoutes.length > 0
                                    ? usedInRoutes
                                          .map((r) => `${r.code} ${r.productName}`)
                                          .join(", ")
                                    : "—"}
                            </div>
                        </div>
                    </div>

                    {reviewReasons && (
                        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                            <b>Condition review suggested</b> — {reviewReasons.join("; ")}. The
                            asset is currently registered as <b>{machine.condition}</b>.
                        </div>
                    )}

                    {machine.workCenterId !== null && !machine.workCenterActive && (
                        <div className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">
                            The work station <b>{machine.workCenterName}</b> is marked inactive, so
                            it is left out of routing impact and loss estimates.
                        </div>
                    )}

                    <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-md bg-muted/50 py-2">
                            <div className="text-[11px] text-muted-foreground">
                                Breakdowns (30d)
                            </div>
                            <div className="font-mono font-semibold">{last30.length}</div>
                        </div>
                        <div className="rounded-md bg-muted/50 py-2">
                            <div className="text-[11px] text-muted-foreground">Downtime (30d)</div>
                            <div className="font-mono font-semibold">
                                {formatHours(downtime30)} h
                            </div>
                        </div>
                        <div className="rounded-md bg-muted/50 py-2">
                            <div className="text-[11px] text-muted-foreground">MTBF</div>
                            <div className="font-mono font-semibold">
                                {mtbfMs !== null ? formatDurationShort(mtbfMs) : "—"}
                            </div>
                        </div>
                    </div>

                    <div>
                        <h3 className="mb-2 text-sm font-semibold">Breakdown history</h3>
                        {history.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                No resolved breakdowns recorded.
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {history.slice(0, 12).map((t) => (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => onOpenTicket(t.id)}
                                        className="w-full rounded-md border p-3 text-left text-sm transition hover:bg-muted/50"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-mono text-xs font-medium">
                                                {t.ticketNo}{" "}
                                                {computeRepeatInfo(t, allTickets) && (
                                                    <span className="text-fuchsia-700">🔁</span>
                                                )}
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                {formatStamp(t.reportedAt, nowMs)} ·{" "}
                                                {formatDurationShort(getDowntimeMs(t, nowMs))} down
                                            </span>
                                        </div>
                                        <div className="mt-1 text-xs">
                                            {t.sfeReason || t.category}
                                            {t.rootCause && (
                                                <span className="text-muted-foreground">
                                                    {" "}
                                                    → {t.rootCause}
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
