import type { MediaAttachmentInput } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type { TicketPartUsage } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";

export type PmFrequencyMode = "count" | "interval" | "usage" | "specific_days";
export type PmPeriodUnit = "week" | "month" | "year";
export type PmIntervalUnit = "days" | "weeks" | "months" | "years";
export type PmLateBasis = "fixed" | "shift";
export type PmRegistrationStatus = "active" | "superseded" | "ended";
export type PmOccurrenceDbStatus = "planned" | "inprogress" | "done" | "skipped";
export type PmOccurrenceDisplayStatus =
    | "overdue"
    | "today"
    | "soon"
    | "scheduled"
    | "inprogress"
    | "done"
    | "skipped";
export type PmHolidayType = "regular" | "special" | "company";
export type PmSubTab = "schedule" | "registrations";

export interface PmChecklistGroup {
    name: string;
    items: string[];
}

export interface PmPlannedPart {
    partId: number;
    qty: number;
}

export interface PmChecklistResult {
    checklist: string;
    item: string;
    ok: boolean;
    note: string;
    extra?: boolean;
}

export interface PmOccurrenceLog {
    at: string;
    by: string;
    message: string;
}

export interface PmRegistration {
    id: number;
    regCode: string;
    seriesCode: string;
    revNo: number;
    assetId: number;
    title: string;
    mode: PmFrequencyMode;
    timesPerPeriod: number | null;
    periodUnit: PmPeriodUnit | null;
    everyN: number | null;
    intervalUnit: PmIntervalUnit | null;
    specificDays: number[] | null;
    maxDaysPerCycle: number | null;
    clampToMonthEnd: boolean;
    usageEvery: number | null;
    meterUnit: string | null;
    meterBaseline: number | null;
    meterPerDay: number | null;
    defaultTechId: number | null;
    defaultTechName: string | null;
    estMinutes: number;
    lateBasis: PmLateBasis;
    checklists: PmChecklistGroup[];
    plannedParts: PmPlannedPart[];
    notes: string;
    effFrom: string; // YYYY-MM-DD
    effTo: string | null;
    status: PmRegistrationStatus;
    reason: string;
    endReason: string | null;
    registeredById: number | null;
    registeredByName: string;
    registeredAt: string;
    endedByName: string | null;
    endedAt: string | null;
}

export interface PmOccurrence {
    id: number;
    occCode: string;
    regId: number;
    seriesCode: string;
    assetId: number;
    dueDate: string; // YYYY-MM-DD
    origDueDate: string; // YYYY-MM-DD
    dueMeter: number | null;
    assignedTechId: number | null;
    assignedTechName: string | null;
    status: PmOccurrenceDbStatus;
    startedAt: string | null;
    startedByName: string | null;
    completedAt: string | null;
    completedById: number | null;
    completedByName: string | null;
    actualMinutes: number | null;
    completionMeter: number | null;
    checklistResults: PmChecklistResult[];
    partsUsed: TicketPartUsage[];
    remark: string;
    media: MediaAttachmentInput[];
    followUpTicketId: number | null;
    skipReason: string | null;
    logs: PmOccurrenceLog[];
    createdAt: string;
    updatedAt: string;
}

export interface PmHoliday {
    id: number | null; // null for built-in PH 2026-2027 holiday
    date: string; // YYYY-MM-DD
    name: string;
    type: PmHolidayType;
    isBuiltIn: boolean;
    createdByName: string | null;
}

export interface PmSnapshot {
    registrations: PmRegistration[];
    occurrences: PmOccurrence[];
    holidays: PmHoliday[];
}
