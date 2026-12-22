import type {
    MachineLiveStatus,
    TicketSeverity,
    TicketStage,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";

export const MACHINE_STATUS_CONFIG: Record<
    MachineLiveStatus,
    { label: string; dot: string; ring: string; bg: string; text: string; rank: number }
> = {
    down: {
        label: "Down",
        dot: "bg-red-500",
        ring: "border-red-300",
        bg: "bg-red-50/70",
        text: "text-red-700",
        rank: 0,
    },
    repair: {
        label: "In repair",
        dot: "bg-amber-500",
        ring: "border-amber-300",
        bg: "bg-amber-50/70",
        text: "text-amber-700",
        rank: 1,
    },
    verify: {
        label: "Test run",
        dot: "bg-violet-500",
        ring: "border-violet-300",
        bg: "bg-violet-50/70",
        text: "text-violet-700",
        rank: 2,
    },
    degraded: {
        label: "Running slow",
        dot: "bg-orange-400",
        ring: "border-orange-200",
        bg: "bg-orange-50/70",
        text: "text-orange-700",
        rank: 3,
    },
    maintenance: {
        label: "Planned PM",
        dot: "bg-sky-500",
        ring: "border-sky-200",
        bg: "bg-sky-50/70",
        text: "text-sky-700",
        rank: 4,
    },
    running: {
        label: "Running",
        dot: "bg-emerald-500",
        ring: "border-emerald-200",
        bg: "bg-card",
        text: "text-emerald-700",
        rank: 5,
    },
};

export const PROBLEM_CATEGORIES = [
    "Mechanical",
    "Electrical",
    "Hydraulic",
    "Pneumatic",
    "Software / PLC",
    "Tooling",
    "Safety",
    "Other",
] as const;

export const SEVERITY_CONFIG: Record<
    TicketSeverity,
    { badgeClass: string; pickClass: string; hint: string; rank: number }
> = {
    Critical: {
        badgeClass: "bg-red-600 text-white",
        pickClass: "border-red-500 bg-red-50 text-red-700",
        hint: "Machine stopped / safety",
        rank: 0,
    },
    Major: {
        badgeClass: "bg-orange-500 text-white",
        pickClass: "border-orange-500 bg-orange-50 text-orange-700",
        hint: "Output reduced",
        rank: 1,
    },
    Minor: {
        badgeClass: "bg-slate-500 text-white",
        pickClass: "border-slate-500 bg-slate-100 text-slate-700",
        hint: "Can wait",
        rank: 2,
    },
};

/** Response targets in minutes (overdue flag only, no escalation). */
export const SLA_TARGETS: Record<TicketSeverity, { ackMinutes: number; fixMinutes: number }> = {
    Critical: { ackMinutes: 10, fixMinutes: 60 },
    Major: { ackMinutes: 30, fixMinutes: 240 },
    Minor: { ackMinutes: 120, fixMinutes: 480 },
};

export const BOARD_COLUMNS: Array<{ id: TicketStage; label: string; accent: string }> = [
    { id: "reported", label: "Reported", accent: "bg-red-500" },
    { id: "acknowledged", label: "Acknowledged", accent: "bg-orange-400" },
    { id: "inrepair", label: "In repair", accent: "bg-amber-500" },
    { id: "verify", label: "Awaiting verification", accent: "bg-violet-500" },
    { id: "resolved", label: "Resolved", accent: "bg-emerald-500" },
];

export const STAGE_INDEX: Record<TicketStage, number> = {
    reported: 0,
    acknowledged: 1,
    inrepair: 2,
    verify: 3,
    resolved: 4,
};

export const ROOT_CAUSES = [
    "Wear / end of life",
    "Leak / seal failure",
    "Lack of lubrication",
    "Misalignment / loose part",
    "Electrical component failure",
    "Sensor failure",
    "Overload / overheating",
    "Contamination / debris",
    "Wrong setup / settings",
    "Operator error",
    "Software / program error",
    "Utility failure (air, power, water)",
    "Safety device triggered",
    "Other",
] as const;

export const API_BASE = "/api/manufacturing/machine-breakdown-tracker/preventive-maintenance";

export const DIRECTUS_MEDIA_FOLDER_ID = "246cbe91-8312-4602-8c66-d64e244935c6";
export const MAX_MEDIA_UPLOAD_MB = 20;
export const MAX_MEDIA_UPLOAD_BYTES = MAX_MEDIA_UPLOAD_MB * 1024 * 1024;
