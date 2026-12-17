"use client";

import React from "react";
import { Columns3 } from "lucide-react";
import {
    BreakdownTrackerProvider,
    useBreakdownTrackerContext,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/providers/BreakdownTrackerProvider";
import { MbtModuleShell } from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/components/shared/MbtModuleShell";
import { KpiStrip } from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/components/shared/KpiStrip";
import { RepairBoardView } from "@/modules/manufacturing-management/machine-breakdown-tracker/repair-board/RepairBoardView";

function RepairBoardInner() {
    const { machines, routes, tickets, technicians, nowMs, patchTicket } =
        useBreakdownTrackerContext();

    return (
        <MbtModuleShell
            icon={<Columns3 className="h-5 w-5" />}
            title="Repair Board"
            subtitle="Track tickets from report to verified running"
        >
            {({ openTicket }) => (
                <>
                    <KpiStrip
                        machines={machines}
                        routes={routes}
                        tickets={tickets}
                        nowMs={nowMs}
                    />
                    <RepairBoardView
                        machines={machines}
                        tickets={tickets}
                        routes={routes}
                        technicians={technicians}
                        nowMs={nowMs}
                        onOpenTicket={(id, mode) => openTicket(id, mode)}
                        onPatchTicket={patchTicket}
                    />
                </>
            )}
        </MbtModuleShell>
    );
}

export default function RepairBoardModule() {
    return (
        <BreakdownTrackerProvider loadParts loadPm={false}>
            <RepairBoardInner />
        </BreakdownTrackerProvider>
    );
}
