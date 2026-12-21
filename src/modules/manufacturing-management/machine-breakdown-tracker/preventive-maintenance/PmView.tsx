"use client";

import React, { useMemo, useState } from "react";
import { CalendarCheck, ClipboardList } from "lucide-react";
import type {
    MachineItem,
    MediaAttachmentInput,
    TechnicianOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import type {
    PmHoliday,
    PmOccurrence,
    PmRegistration,
    PmSnapshot,
    PmSubTab,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import type {
    CreatePmHolidayInput,
    CreatePmRegistrationInput,
    PmOccurrencePatchInput,
    PmRegistrationPatchInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import { getPmOccurrenceStatus } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.helpers";
import { PmScheduleTab } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmScheduleTab";
import { PmRegistrationTab } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmRegistrationTab";
import { PmRegisterModal } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmRegisterModal";
import { PmOccurrenceModal } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmOccurrenceModal";
import { PmCompleteModal } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmCompleteModal";
import { PmRevisionHistoryModal } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmRevisionHistoryModal";
import { PmHolidaysModal } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/PmHolidaysModal";

interface PmViewProps {
    snapshot: PmSnapshot;
    pmError: string | null;
    machines: MachineItem[];
    technicians: TechnicianOption[];
    spareParts: SparePartsSnapshot;
    nowMs: number;
    onReload: () => Promise<void>;
    onCreateRegistration: (input: CreatePmRegistrationInput) => Promise<PmRegistration>;
    onPatchRegistration: (regId: number, input: PmRegistrationPatchInput) => Promise<PmRegistration>;
    onPatchOccurrence: (
        occId: number,
        input: PmOccurrencePatchInput
    ) => Promise<{ occurrence: PmOccurrence; followUpTicketNo: string | null }>;
    onAddHoliday: (input: CreatePmHolidayInput) => Promise<PmHoliday>;
    onDeleteHoliday: (holidayId: number) => Promise<void>;
    onUploadMedia: (file: File) => Promise<MediaAttachmentInput>;
    onViewTicket: (ticketId: number) => void;
}

type PmModalState =
    | { kind: "none" }
    | { kind: "register"; assetId: number | null; revising: PmRegistration | null }
    | { kind: "occurrence"; occId: number }
    | { kind: "complete"; occId: number }
    | { kind: "history"; seriesCode: string }
    | { kind: "holidays" };

export function PmView({
    snapshot,
    pmError,
    machines,
    technicians,
    spareParts,
    nowMs,
    onReload,
    onCreateRegistration,
    onPatchRegistration,
    onPatchOccurrence,
    onAddHoliday,
    onDeleteHoliday,
    onUploadMedia,
    onViewTicket,
}: PmViewProps) {
    const [subTab, setSubTab] = useState<PmSubTab>("schedule");
    const [modal, setModal] = useState<PmModalState>({ kind: "none" });

    const overdueCount = useMemo(
        () =>
            snapshot.occurrences.filter((o) => getPmOccurrenceStatus(o, nowMs) === "overdue")
                .length,
        [snapshot.occurrences, nowMs]
    );
    const activeRegCount = useMemo(
        () => snapshot.registrations.filter((r) => r.status === "active").length,
        [snapshot.registrations]
    );

    const activeOcc =
        modal.kind === "occurrence" || modal.kind === "complete"
            ? snapshot.occurrences.find((o) => o.id === modal.occId) ?? null
            : null;
    const activeOccReg = activeOcc
        ? snapshot.registrations.find((r) => r.id === activeOcc.regId)
        : undefined;
    const activeOccMachine = activeOcc
        ? machines.find((m) => m.id === activeOcc.assetId)
        : undefined;

    const historyRevs =
        modal.kind === "history"
            ? snapshot.registrations.filter((r) => r.seriesCode === modal.seriesCode)
            : [];
    const historyMachineName =
        historyRevs.length > 0
            ? machines.find((m) => m.id === historyRevs[0].assetId)?.name ??
              `Asset #${historyRevs[0].assetId}`
            : "";

    return (
        <div className="space-y-4">
            {pmError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                    <div className="font-semibold">Unable to load Preventive Maintenance</div>
                    <p className="mt-1">{pmError}</p>
                    <button
                        type="button"
                        onClick={() => void onReload()}
                        className="mt-2 rounded border border-red-300 bg-white px-3 py-1 font-medium hover:bg-red-100"
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* Underline Sub-tabs + Register CTA */}
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200">
                <div className="flex items-end gap-5">
                    <button
                        type="button"
                        onClick={() => setSubTab("schedule")}
                        className={`-mb-px inline-flex items-center gap-1.5 border-b-2 py-2.5 text-sm transition ${
                            subTab === "schedule"
                                ? "border-slate-900 font-semibold text-slate-900"
                                : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                    >
                        <CalendarCheck className="h-4 w-4" />
                        Schedule
                        {overdueCount > 0 && (
                            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                {overdueCount}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setSubTab("registrations")}
                        className={`-mb-px inline-flex items-center gap-1.5 border-b-2 py-2.5 text-sm transition ${
                            subTab === "registrations"
                                ? "border-slate-900 font-semibold text-slate-900"
                                : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                    >
                        <ClipboardList className="h-4 w-4" />
                        Registration
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {activeRegCount}
                        </span>
                    </button>
                </div>

                <button
                    type="button"
                    onClick={() => setModal({ kind: "register", assetId: null, revising: null })}
                    className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                    + Register maintenance
                </button>
            </div>

            {subTab === "schedule" && (
                <PmScheduleTab
                    registrations={snapshot.registrations}
                    occurrences={snapshot.occurrences}
                    holidays={snapshot.holidays}
                    machines={machines}
                    technicians={technicians}
                    nowMs={nowMs}
                    onOpenOccurrence={(occId) => setModal({ kind: "occurrence", occId })}
                    onOpenComplete={(occId) => setModal({ kind: "complete", occId })}
                    onStartOccurrence={async (occId) => {
                        await onPatchOccurrence(occId, { action: "start" });
                    }}
                    onOpenHolidays={() => setModal({ kind: "holidays" })}
                />
            )}

            {subTab === "registrations" && (
                <PmRegistrationTab
                    registrations={snapshot.registrations}
                    machines={machines}
                    technicians={technicians}
                    onOpenRegister={(assetId = null) =>
                        setModal({ kind: "register", assetId, revising: null })
                    }
                    onOpenRevise={(reg) =>
                        setModal({ kind: "register", assetId: reg.assetId, revising: reg })
                    }
                    onOpenHistory={(seriesCode) => setModal({ kind: "history", seriesCode })}
                    onEndRegistration={onPatchRegistration}
                />
            )}

            {modal.kind === "register" && (
                <PmRegisterModal
                    revisingReg={modal.revising}
                    preselectedAssetId={modal.assetId}
                    machines={machines}
                    technicians={technicians}
                    parts={spareParts.parts}
                    holidays={snapshot.holidays}
                    onClose={() => setModal({ kind: "none" })}
                    onCreate={onCreateRegistration}
                    onRevise={onPatchRegistration}
                />
            )}

            {modal.kind === "occurrence" && activeOcc && (
                <PmOccurrenceModal
                    occurrence={activeOcc}
                    registration={activeOccReg}
                    machine={activeOccMachine}
                    technicians={technicians}
                    spareParts={spareParts}
                    holidays={snapshot.holidays}
                    nowMs={nowMs}
                    onClose={() => setModal({ kind: "none" })}
                    onOpenComplete={() => setModal({ kind: "complete", occId: activeOcc.id })}
                    onPatchOccurrence={onPatchOccurrence}
                    onViewTicket={(id) => {
                        setModal({ kind: "none" });
                        onViewTicket(id);
                    }}
                />
            )}

            {modal.kind === "complete" && activeOcc && (
                <PmCompleteModal
                    occurrence={activeOcc}
                    registration={activeOccReg}
                    machine={activeOccMachine}
                    spareParts={spareParts}
                    onClose={() => setModal({ kind: "none" })}
                    onComplete={onPatchOccurrence}
                    onUploadMedia={onUploadMedia}
                />
            )}

            {modal.kind === "history" && historyRevs.length > 0 && (
                <PmRevisionHistoryModal
                    seriesRevisions={historyRevs}
                    machineName={historyMachineName}
                    onClose={() => setModal({ kind: "none" })}
                />
            )}

            {modal.kind === "holidays" && (
                <PmHolidaysModal
                    holidays={snapshot.holidays}
                    onClose={() => setModal({ kind: "none" })}
                    onAddHoliday={onAddHoliday}
                    onDeleteHoliday={onDeleteHoliday}
                />
            )}
        </div>
    );
}
