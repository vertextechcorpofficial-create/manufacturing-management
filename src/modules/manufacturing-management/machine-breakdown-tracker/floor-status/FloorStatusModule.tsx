"use client";

import React from "react";
import { LayoutGrid } from "lucide-react";
import {
    BreakdownTrackerProvider,
    useBreakdownTrackerContext,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/providers/BreakdownTrackerProvider";
import { MbtModuleShell } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/components/shared/MbtModuleShell";
import { KpiStrip } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/components/shared/KpiStrip";
import { FloorStatusView } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/FloorStatusView";

function FloorStatusInner() {
    const { machines, routes, tickets, nowMs } = useBreakdownTrackerContext();

    return (
        <MbtModuleShell
            icon={<LayoutGrid className="h-5 w-5" />}
            title="Floor Status"
            subtitle="Live status of every machine"
        >
            {({ openTicket, openMachine }) => (
                <>
                    <KpiStrip
                        machines={machines}
                        routes={routes}
                        tickets={tickets}
                        nowMs={nowMs}
                    />
                    <FloorStatusView
                        machines={machines}
                        tickets={tickets}
                        routes={routes}
                        nowMs={nowMs}
                        onOpenTicket={(id) => openTicket(id)}
                        onOpenMachine={openMachine}
                    />
                </>
            )}
        </MbtModuleShell>
    );
}

export default function FloorStatusModule() {
    return (
        <BreakdownTrackerProvider loadParts loadPm>
            <FloorStatusInner />
        </BreakdownTrackerProvider>
    );
}
