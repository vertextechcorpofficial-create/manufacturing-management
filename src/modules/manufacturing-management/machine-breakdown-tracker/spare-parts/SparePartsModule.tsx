"use client";

import React from "react";
import { Cog } from "lucide-react";
import {
    BreakdownTrackerProvider,
    useBreakdownTrackerContext,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/providers/BreakdownTrackerProvider";
import { MbtModuleShell } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/MbtModuleShell";
import { SparePartsView } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/SparePartsView";

function SparePartsInner() {
    const {
        currentUser,
        machines,
        tickets,
        technicians,
        nowMs,
        spareParts,
        partsError,
        reloadSpareParts,
        registerPart,
        patchPart,
        createPurchaseRequest,
        patchPurchaseRequest,
        receiveDelivery,
        custodyAction,
        uploadMediaFile,
    } = useBreakdownTrackerContext();

    return (
        <MbtModuleShell
            icon={<Cog className="h-5 w-5" />}
            title="Spare Parts"
            subtitle="Register parts, track stock and technician custody"
        >
            {({ openTicket }) => (
                <SparePartsView
                    snapshot={spareParts}
                    partsError={partsError}
                    machines={machines}
                    tickets={tickets}
                    technicians={technicians}
                    currentUser={currentUser}
                    nowMs={nowMs}
                    onReload={reloadSpareParts}
                    onRegisterPart={registerPart}
                    onPatchPart={patchPart}
                    onCreatePr={createPurchaseRequest}
                    onPatchPr={patchPurchaseRequest}
                    onReceiveDelivery={receiveDelivery}
                    onCustodyAction={custodyAction}
                    onUploadMedia={uploadMediaFile}
                    onViewTicket={(id) => openTicket(id, "", true)}
                />
            )}
        </MbtModuleShell>
    );
}

export default function SparePartsModule() {
    return (
        <BreakdownTrackerProvider loadParts loadPm={false}>
            <SparePartsInner />
        </BreakdownTrackerProvider>
    );
}
