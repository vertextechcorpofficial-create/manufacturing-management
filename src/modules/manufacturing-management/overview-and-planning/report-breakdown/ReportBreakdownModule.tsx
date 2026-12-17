"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import {
    BreakdownTrackerProvider,
    useBreakdownTrackerContext,
} from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/providers/BreakdownTrackerProvider";
import { MbtModuleShell } from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/components/shared/MbtModuleShell";
import { ReportBreakdownView } from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/ReportBreakdownView";

function ReportBreakdownInner() {
    const router = useRouter();
    const { machines, tickets, nowMs, createTicket, patchTicket, uploadMediaFile } =
        useBreakdownTrackerContext();

    return (
        <MbtModuleShell
            icon={<AlertTriangle className="h-5 w-5" />}
            title="Report Breakdown"
            subtitle="Log a stopped or faulty machine"
        >
            {({ openTicket }) => (
                <ReportBreakdownView
                    machines={machines}
                    tickets={tickets}
                    nowMs={nowMs}
                    onCreateTicket={createTicket}
                    onPatchTicket={patchTicket}
                    onUploadMedia={uploadMediaFile}
                    onOpenTicket={(id) => openTicket(id)}
                    onSubmitted={() =>
                        router.push("/mm/machine-breakdown-tracker/repair-board")
                    }
                />
            )}
        </MbtModuleShell>
    );
}

export default function ReportBreakdownModule() {
    return (
        <BreakdownTrackerProvider loadParts={false} loadPm={false}>
            <ReportBreakdownInner />
        </BreakdownTrackerProvider>
    );
}
