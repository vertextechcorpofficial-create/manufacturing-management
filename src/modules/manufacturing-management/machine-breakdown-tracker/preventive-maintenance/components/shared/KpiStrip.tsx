"use client";

import React from "react";
import {
    computeHaltedRouteCount,
    computeOverdueInfo,
    isTicketOpen,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    RoutingInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";

interface KpiStripProps {
    machines: MachineItem[];
    routes: RoutingInfo[];
    tickets: BreakdownTicket[];
    nowMs: number;
}

export function KpiStrip({ machines, routes, tickets, nowMs }: KpiStripProps) {
    const openTickets = tickets.filter(isTicketOpen);
    const stoppedCount = machines.filter((m) =>
        ["down", "repair", "verify"].includes(m.status)
    ).length;
    const haltedRoutes = computeHaltedRouteCount(machines, routes);
    const overdueCount = openTickets.filter((t) => computeOverdueInfo(t, nowMs) !== null).length;

    const cards = [
        {
            label: "Machines stopped",
            value: (
                <>
                    {stoppedCount}
                    <span className="text-base font-normal text-muted-foreground">
                        {" "}
                        / {machines.length}
                    </span>
                </>
            ),
            color: stoppedCount > 0 ? "text-red-600" : "text-emerald-600",
        },
        {
            label: "Routes halted",
            value: (
                <>
                    {haltedRoutes}
                    <span className="text-base font-normal text-muted-foreground">
                        {" "}
                        / {routes.length}
                    </span>
                </>
            ),
            color: haltedRoutes > 0 ? "text-red-600" : "text-emerald-600",
        },
        {
            label: "Open tickets",
            value: openTickets.length,
            color: "text-foreground",
        },
        {
            label: "Overdue",
            value: overdueCount,
            color: overdueCount > 0 ? "text-red-600" : "text-emerald-600",
        },
    ];

    return (
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {cards.map((card) => (
                <div
                    key={card.label}
                    className="rounded-xl border border-border bg-card px-4 py-3 shadow-xs"
                >
                    <div className="text-xs text-muted-foreground">{card.label}</div>
                    <div className={`mt-0.5 font-mono text-2xl font-semibold ${card.color}`}>
                        {card.value}
                    </div>
                </div>
            ))}
        </section>
    );
}
