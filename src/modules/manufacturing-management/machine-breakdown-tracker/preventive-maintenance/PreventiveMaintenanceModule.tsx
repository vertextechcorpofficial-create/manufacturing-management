"use client";

import React from "react";
import { CalendarClock } from "lucide-react";
import {
    BreakdownTrackerProvider,
    useBreakdownTrackerContext,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/providers/BreakdownTrackerProvider";
import { MbtModuleShell } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/components/shared/MbtModuleShell";
import { PmView } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmView";

function PreventiveMaintenanceInner() {
    const {
        machines,
        technicians,
        spareParts,
        pm,
        pmError,
        nowMs,
        reloadPm,
        createPmRegistration,
        patchPmRegistration,
        patchPmOccurrence,
        createPmHoliday,
        deletePmHoliday,
        uploadMediaFile,
    } = useBreakdownTrackerContext();

    return (
        <MbtModuleShell
            icon={<CalendarClock className="h-5 w-5" />}
            title="Preventive Maintenance"
            subtitle="Schedule, run, and revise machine PM plans"
        >
            {({ openTicket }) => (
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
                    onViewTicket={(id) => openTicket(id, "", true)}
                />
            )}
        </MbtModuleShell>
    );
}

export default function PreventiveMaintenanceModule() {
    return (
        <BreakdownTrackerProvider loadParts loadPm>
            <PreventiveMaintenanceInner />
        </BreakdownTrackerProvider>
    );
}
