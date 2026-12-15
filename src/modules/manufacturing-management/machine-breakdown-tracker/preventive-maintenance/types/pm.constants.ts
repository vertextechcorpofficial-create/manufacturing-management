import type {
    PmHoliday,
    PmHolidayType,
    PmOccurrenceDisplayStatus,
    PmRegistrationStatus,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";

export const PM_OCC_STATUS_META: Record<
    PmOccurrenceDisplayStatus,
    { label: string; badgeClass: string }
> = {
    overdue: { label: "Overdue", badgeClass: "bg-red-100 text-red-700" },
    today: { label: "Due today", badgeClass: "bg-amber-100 text-amber-800" },
    soon: { label: "Due this week", badgeClass: "bg-sky-100 text-sky-800" },
    scheduled: { label: "Scheduled", badgeClass: "bg-slate-100 text-slate-700" },
    inprogress: { label: "In progress", badgeClass: "bg-violet-100 text-violet-800" },
    done: { label: "Done", badgeClass: "bg-emerald-100 text-emerald-800" },
    skipped: { label: "Skipped", badgeClass: "bg-slate-100 text-slate-400 line-through" },
};

export const PM_REG_STATUS_META: Record<
    PmRegistrationStatus,
    { label: string; badgeClass: string }
> = {
    active: { label: "Active", badgeClass: "bg-emerald-100 text-emerald-800" },
    superseded: { label: "Superseded", badgeClass: "bg-slate-100 text-slate-500" },
    ended: { label: "Ended", badgeClass: "bg-slate-200 text-slate-600" },
};

export const PM_HOLIDAY_TYPE_LABELS: Record<PmHolidayType, string> = {
    regular: "Regular holiday",
    special: "Special non-working day",
    company: "Company / local",
};

export const PM_METER_UNITS = ["shots", "run hours", "strokes", "cycles"] as const;

// Philippine national holidays (Proclamation No. 1006 s.2025 for 2026; Proclamation No. 1427 s.2026 for 2027)
const BUILTIN_PH_HOLIDAY_TUPLES: Array<[string, string, PmHolidayType]> = [
    ["2026-01-01", "New Year's Day", "regular"],
    ["2026-02-17", "Chinese New Year", "special"],
    ["2026-04-02", "Maundy Thursday", "regular"],
    ["2026-04-03", "Good Friday", "regular"],
    ["2026-04-04", "Black Saturday", "special"],
    ["2026-04-09", "Araw ng Kagitingan", "regular"],
    ["2026-05-01", "Labor Day", "regular"],
    ["2026-06-12", "Independence Day", "regular"],
    ["2026-08-21", "Ninoy Aquino Day", "special"],
    ["2026-08-31", "National Heroes Day", "regular"],
    ["2026-11-01", "All Saints' Day", "special"],
    ["2026-11-02", "All Souls' Day", "special"],
    ["2026-11-30", "Bonifacio Day", "regular"],
    ["2026-12-08", "Feast of the Immaculate Conception", "special"],
    ["2026-12-24", "Christmas Eve", "special"],
    ["2026-12-25", "Christmas Day", "regular"],
    ["2026-12-30", "Rizal Day", "regular"],
    ["2026-12-31", "Last Day of the Year", "special"],
    ["2027-01-01", "New Year's Day", "regular"],
    ["2027-02-06", "Chinese New Year", "special"],
    ["2027-03-25", "Maundy Thursday", "regular"],
    ["2027-03-26", "Good Friday", "regular"],
    ["2027-03-27", "Black Saturday", "special"],
    ["2027-04-09", "Araw ng Kagitingan", "regular"],
    ["2027-05-01", "Labor Day", "regular"],
    ["2027-06-12", "Independence Day", "regular"],
    ["2027-08-21", "Ninoy Aquino Day", "special"],
    ["2027-08-30", "National Heroes Day", "regular"],
    ["2027-11-01", "All Saints' Day", "special"],
    ["2027-11-02", "All Souls' Day", "special"],
    ["2027-11-30", "Bonifacio Day", "regular"],
    ["2027-12-08", "Feast of the Immaculate Conception", "special"],
    ["2027-12-24", "Christmas Eve", "special"],
    ["2027-12-25", "Christmas Day", "regular"],
    ["2027-12-30", "Rizal Day", "regular"],
    ["2027-12-31", "Last Day of the Year", "special"],
];

export const BUILTIN_PH_HOLIDAYS: PmHoliday[] = BUILTIN_PH_HOLIDAY_TUPLES.map(
    ([date, name, type]) => ({
        id: null,
        date,
        name,
        type,
        isBuiltIn: true,
        createdByName: null,
    })
);
