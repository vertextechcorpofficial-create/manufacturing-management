"use client";

import React from "react";
import { BarChart3 } from "lucide-react";
import {
    BreakdownTrackerProvider,
    useBreakdownTrackerContext,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/providers/BreakdownTrackerProvider";
import { MbtModuleShell } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/components/shared/MbtModuleShell";
import { ReportsView } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/ReportsView";

function MbtReportsInner() {
    const { machines, tickets, technicians, spareParts, pm, currentUser, nowMs } =
        useBreakdownTrackerContext();

    return (
        <MbtModuleShell
            icon={<BarChart3 className="h-5 w-5" />}
            title="MBT Reports"
            subtitle="Reliability, downtime, PM compliance, and spare parts analytics"
        >
            {({ openTicket, openMachine }) => (
                <ReportsView
                    machines={machines}
                    tickets={tickets}
                    technicians={technicians}
                    spareParts={spareParts}
                    pm={pm}
                    currentUser={currentUser}
                    nowMs={nowMs}
                    onViewTicket={(id) => openTicket(id, "", true)}
                    onOpenMachine={openMachine}
                />
            )}
        </MbtModuleShell>
    );
}

export default function MbtReportsModule() {
    return (
        <BreakdownTrackerProvider loadParts loadPm>
            <MbtReportsInner />
        </BreakdownTrackerProvider>
    );
}
