"use client";

import React from "react";
import { MACHINE_STATUS_CONFIG } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/types/breakdown.constants";
import {
    computeConditionReviewReasons,
    computeOverdueInfo,
    computeRepeatInfo,
    computeRouteImpact,
    formatDuration,
    getDowntimeMs,
    ordinal,
    parseSfeMessage,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    RoutingInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/types/breakdown.types";

interface MachineCardProps {
    machine: MachineItem;
    openTicket: BreakdownTicket | null;
    allTickets: BreakdownTicket[];
    routes: RoutingInfo[];
    nowMs: number;
    onClick: () => void;
}

export function MachineCard({
    machine,
    openTicket,
    allTickets,
    routes,
    nowMs,
    onClick,
}: MachineCardProps) {
    const statusCfg = MACHINE_STATUS_CONFIG[machine.status];
    const isLiveIssue = ["down", "repair", "degraded", "verify"].includes(machine.status);
    const impact = openTicket ? computeRouteImpact(openTicket, machine, routes) : null;
    const overdue = openTicket ? computeOverdueInfo(openTicket, nowMs) : null;
    const repeat = openTicket ? computeRepeatInfo(openTicket, allTickets) : null;
    const reviewReasons = computeConditionReviewReasons(machine.id, allTickets, nowMs);

    return (
        <button
            type="button"
            onClick={onClick}
            className={`flex flex-col rounded-xl border-2 p-3 text-left transition hover:shadow-md ${statusCfg.ring} ${statusCfg.bg}`}
        >
            <div className="flex w-full items-start justify-between gap-2">
                <span
                    className="text-sm font-semibold leading-snug text-slate-900"
                    title={machine.name}
                >
                    {machine.name}
                </span>
                <span
                    className={`mt-1 h-3 w-3 shrink-0 rounded-full ${statusCfg.dot} ${
                        isLiveIssue ? "animate-pulse" : ""
                    }`}
                />
            </div>

            <div className="mt-0.5 w-full truncate text-xs text-slate-500">
                {machine.classification}
                {machine.condition !== "Good" && (
                    <>
                        {" · "}
                        <span
                            className={
                                machine.condition === "Bad" || machine.condition === "Discontinued"
                                    ? "font-medium text-red-600"
                                    : "font-medium text-amber-700"
                            }
                        >
                            {machine.condition}
                        </span>
                    </>
                )}
            </div>

            <div className="w-full truncate text-[11px] text-slate-400">
                {machine.workCenterName ?? "No work station"} · {machine.departmentName}
            </div>

            {machine.status === "maintenance" && (
                <div className="mt-1">
                    <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">
                        🛠 Planned stop (PM)
                    </span>
                </div>
            )}

            {machine.workCenterId !== null && !machine.workCenterActive && (
                <div className="mt-1">
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        Work station inactive
                    </span>
                </div>
            )}

            {reviewReasons && (
                <div className="mt-1">
                    <span
                        title={reviewReasons.join("; ")}
                        className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                    >
                        ⚑ Review condition
                    </span>
                </div>
            )}

            <div className="mt-3 flex w-full items-center justify-between text-xs">
                <span className={`font-medium ${statusCfg.text}`}>{statusCfg.label}</span>
                {openTicket && (
                    <span className={`font-mono ${statusCfg.text}`}>
                        {formatDuration(getDowntimeMs(openTicket, nowMs))}
                    </span>
                )}
            </div>

            {openTicket && (
                <div className="mt-1 flex w-full min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span
                        className={`inline-flex shrink-0 items-center rounded px-1 py-0.5 text-[10px] font-semibold ${
                            openTicket.source === "sfe"
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-slate-100 text-slate-600"
                        }`}
                    >
                        {openTicket.source === "sfe" ? "⚡ SFE" : "✍ Manual"}
                    </span>
                    <span className="truncate">
                        {openTicket.source === "sfe"
                            ? parseSfeMessage(openTicket.sfeReason || openTicket.description)
                                  .cleanText || openTicket.category
                            : openTicket.sfeReason || openTicket.category}
                    </span>
                </div>
            )}

            {openTicket && (impact?.level || overdue || repeat) && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                    {impact?.level === 2 && (
                        <span className="rounded bg-red-600 px-1 py-0.5 text-[10px] font-semibold text-white">
                            ⛔ {impact.text}
                        </span>
                    )}
                    {impact?.level === 1 && (
                        <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-semibold text-amber-800">
                            ↓ {impact.text}
                        </span>
                    )}
                    {overdue && (
                        <span
                            title={overdue.text}
                            className="rounded bg-rose-100 px-1 py-0.5 text-[10px] font-semibold text-rose-700"
                        >
                            ⏰ {overdue.short}
                        </span>
                    )}
                    {repeat && (
                        <span className="rounded bg-fuchsia-100 px-1 py-0.5 text-[10px] font-semibold text-fuchsia-700">
                            🔁 {ordinal(repeat.count)} in 7d
                        </span>
                    )}
                </div>
            )}
        </button>
    );
}
