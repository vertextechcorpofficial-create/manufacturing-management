"use client";

import React from "react";
import { SEVERITY_CONFIG } from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/types/breakdown.constants";
import {
    computeOverdueInfo,
    computeRepeatInfo,
    computeRouteImpact,
    formatDuration,
    getDowntimeMs,
    ordinal,
    stationLabel,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    RoutingInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/types/breakdown.types";

interface TicketCardProps {
    ticket: BreakdownTicket;
    machine: MachineItem | undefined;
    allTickets: BreakdownTicket[];
    routes: RoutingInfo[];
    nowMs: number;
    onClick: () => void;
    onDragStart: (e: React.DragEvent<HTMLDivElement>) => void;
}

export function TicketCard({
    ticket,
    machine,
    allTickets,
    routes,
    nowMs,
    onClick,
    onDragStart,
}: TicketCardProps) {
    const isResolved = ticket.stage === "resolved";
    const impact = computeRouteImpact(ticket, machine, routes);
    const overdue = computeOverdueInfo(ticket, nowMs);
    const repeat = computeRepeatInfo(ticket, allTickets);
    const sevCfg = SEVERITY_CONFIG[ticket.severity];

    const borderClass =
        impact.level === 2
            ? "border-red-300 ring-1 ring-red-200"
            : overdue
              ? "border-rose-200"
              : "border-slate-200";

    const totalMedia =
        ticket.media.length + ticket.updates.reduce((acc, u) => acc + u.media.length, 0);

    return (
        <div
            draggable
            onDragStart={onDragStart}
            onClick={onClick}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onClick();
                }
            }}
            className={`cursor-pointer rounded-lg border bg-white p-3 shadow-xs transition hover:shadow-md ${borderClass}`}
        >
            <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {ticket.ticketNo}
                    </span>
                    <span
                        className={`inline-flex items-center whitespace-nowrap rounded px-1 py-0.5 text-[10px] font-semibold ${
                            ticket.source === "sfe"
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-slate-100 text-slate-600"
                        }`}
                    >
                        {ticket.source === "sfe" ? "⚡ SFE" : "✍ Manual"}
                    </span>
                </span>
                <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${sevCfg.badgeClass}`}>
                    {ticket.severity}
                </span>
            </div>

            <div className="mt-1 text-sm font-semibold text-foreground">
                {machine?.name ?? `Asset #${ticket.assetId}`}
            </div>

            <div className="text-[11px] text-muted-foreground">
                {machine ? `${machine.classification} · ${stationLabel(machine)}` : ""}
                {ticket.sfeRouteCode ? ` · ${ticket.sfeRouteCode}` : ""}
            </div>

            {(impact.level > 0 || overdue || repeat) && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                    {impact.level === 2 && (
                        <span className="rounded bg-red-600 px-1 py-0.5 text-[10px] font-semibold text-white">
                            ⛔ {impact.text}
                        </span>
                    )}
                    {impact.level === 1 && (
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

            <div className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
                {ticket.sfeReason && (
                    <span className="font-medium text-foreground">{ticket.sfeReason}. </span>
                )}
                {ticket.description}
            </div>

            {(ticket.sfeYieldAtHalt !== null || totalMedia > 0 || ticket.parts.length > 0) && (
                <div className="mt-1.5 flex gap-3 text-[11px] text-muted-foreground">
                    {ticket.sfeYieldAtHalt !== null && (
                        <span>📦 {ticket.sfeYieldAtHalt.toLocaleString()} pcs</span>
                    )}
                    {totalMedia > 0 && <span>📎 {totalMedia}</span>}
                    {ticket.parts.length > 0 && (
                        <span>
                            🔩 {ticket.parts.length} part{ticket.parts.length === 1 ? "" : "s"}
                        </span>
                    )}
                </div>
            )}

            {ticket.stage === "verify" && (
                <div className="mt-1.5 text-[11px] text-violet-700">
                    {ticket.source === "sfe"
                        ? "⏳ Waiting for SFE run signal"
                        : "⏳ Waiting for operator to confirm"}
                </div>
            )}

            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-muted-foreground">
                    {ticket.technicianName ? (
                        `🔧 ${ticket.technicianName}`
                    ) : (
                        <span className="text-red-600">Unassigned</span>
                    )}
                </span>
                <span
                    className={`shrink-0 font-mono ${
                        isResolved ? "text-emerald-700" : "text-red-600"
                    }`}
                >
                    {formatDuration(getDowntimeMs(ticket, nowMs))}
                </span>
            </div>
        </div>
    );
}
