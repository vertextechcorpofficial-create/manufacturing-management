import { formatInZone, isValidTimeZone, nowUtcSql, parseUtc } from "@/lib/datetime";
import type { OperatorUser } from "./types";

/**
 * Strict "-" fallback ONLY when the value is genuinely null, undefined, or empty.
 */
export function dash(value: unknown): string {
    if (value === null || value === undefined) return "-";
    const str = String(value).trim();
    return str.length > 0 ? str : "-";
}

export function formatQty(value: unknown, maxDecimals = 4): string {
    if (value === null || value === undefined || value === "") return "-";
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return "-";
    return parsed.toLocaleString("en-PH", { maximumFractionDigits: maxDecimals });
}

export function formatHoursDuration(hours: unknown): string {
    const parsed = Number(hours);
    if (!Number.isFinite(parsed) || parsed < 0) return "-";
    const totalSeconds = Math.round(parsed * 3600);
    const hh = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
    const mm = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
    const ss = String(totalSeconds % 60).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
}

export function formatZoneDateTime(value: unknown, timeZone: string | null | undefined): string {
    return formatInZone(value, timeZone);
}

export function formatZoneDateOnly(value: unknown, timeZone: string | null | undefined): string {
    const full = formatInZone(value, timeZone);
    if (full === "-") {
        // Handle pure YYYY-MM-DD dates when no timezone conversion is needed
        if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
            return value.trim();
        }
        return "-";
    }
    return full.slice(0, 10);
}

/**
 * Returns today's calendar date (`YYYY-MM-DD`) in `general_setting.time_zone`.
 * Returns `""` if `timeZone` is missing/invalid (strictly no UTC silent fallback).
 */
export function getTodayInZone(timeZone: string | null | undefined, now: Date = new Date()): string {
    const formatted = formatInZone(now, timeZone);
    return formatted === "-" ? "" : formatted.slice(0, 10);
}

/**
 * Formats a persisted UTC timestamp into `YYYY-MM-DDTHH:mm` in `timeZone` for `<input type="datetime-local">`.
 */
export function toDateTimeLocalInZone(value: unknown, timeZone: string | null | undefined): string {
    const formatted = formatInZone(value, timeZone);
    if (formatted === "-") return "";
    return `${formatted.slice(0, 10)}T${formatted.slice(11, 16)}`;
}

/**
 * Converts a wall-clock `YYYY-MM-DDTHH:mm` (or `YYYY-MM-DD HH:mm:ss`) value interpreted in `timeZone`
 * into an exact UTC SQL string (`YYYY-MM-DD HH:mm:ss`) via `@/lib/datetime`.
 * Returns `""` if `localValue` or `timeZone` is missing or invalid so callers halt posting.
 */
export function zonedDateTimeLocalToUtcSql(
    localValue: string | null | undefined,
    timeZone: string | null | undefined
): string {
    if (!localValue || !isValidTimeZone(timeZone)) return "";
    const raw = localValue.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
    if (!m) return "";

    const targetWall = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] || "00"}`;
    const targetAsUtc = parseUtc(targetWall);
    if (!targetAsUtc) return "";

    // Iterative offset convergence (handles any IANA timezone including DST transitions cleanly)
    let guessMs = targetAsUtc.getTime();
    for (let i = 0; i < 3; i++) {
        const rendered = formatInZone(new Date(guessMs), timeZone);
        if (rendered === "-") return "";
        const renderedAsUtc = parseUtc(rendered);
        if (!renderedAsUtc) return "";
        const diffMs = targetAsUtc.getTime() - renderedAsUtc.getTime();
        if (diffMs === 0) break;
        guessMs += diffMs;
    }

    return nowUtcSql(new Date(guessMs));
}

/**
 * Computes the active 8-hour shift window (`Shift 1: 06-14`, `Shift 2: 14-22`, `Shift 3: 22-06`)
 * in the configured `general_setting.time_zone`, returning exact UTC epoch bounds and display label.
 */
export function getShiftWindowInZone(
    anchorMs: number,
    shiftOffset: number,
    timeZone: string | null | undefined
): { windowStart: number; windowEnd: number; label: string; startDateLabel: string } {
    const SHIFT_MS = 8 * 60 * 60 * 1000;
    const formatted = formatInZone(new Date(anchorMs), timeZone);

    let baseStartMs: number;
    if (formatted !== "-" && isValidTimeZone(timeZone)) {
        const datePart = formatted.slice(0, 10);
        const hour = Number(formatted.slice(11, 13));
        let anchorDate = datePart;
        let startHour = 22;

        if (hour >= 6 && hour < 14) {
            startHour = 6;
        } else if (hour >= 14 && hour < 22) {
            startHour = 14;
        } else {
            startHour = 22;
            if (hour < 6) {
                const prevDayUtc = parseUtc(`${datePart} 00:00:00`);
                if (prevDayUtc) {
                    const prev = new Date(prevDayUtc.getTime() - 24 * 60 * 60 * 1000);
                    anchorDate = nowUtcSql(prev).slice(0, 10);
                }
            }
        }

        const wall = `${anchorDate}T${String(startHour).padStart(2, "0")}:00`;
        const utcSql = zonedDateTimeLocalToUtcSql(wall, timeZone);
        baseStartMs = parseUtc(utcSql)?.getTime() ?? anchorMs;
    } else {
        // Fallback alignment only until timezone finishes loading
        const d = new Date(anchorMs);
        const hour = d.getHours();
        const startHour = hour >= 6 && hour < 14 ? 6 : hour >= 14 && hour < 22 ? 14 : 22;
        const base = new Date(d);
        if (hour < 6) base.setDate(base.getDate() - 1);
        base.setHours(startHour, 0, 0, 0);
        baseStartMs = base.getTime();
    }

    const windowStart = baseStartMs + shiftOffset * SHIFT_MS;
    const windowEnd = windowStart + SHIFT_MS;
    const startFormatted = formatInZone(new Date(windowStart), timeZone);
    const startHourInZone =
        startFormatted !== "-" ? Number(startFormatted.slice(11, 13)) : new Date(windowStart).getHours();

    const label =
        startHourInZone === 6
            ? "Shift 1 — Day (06:00–14:00)"
            : startHourInZone === 14
                ? "Shift 2 — Mid (14:00–22:00)"
                : "Shift 3 — Night (22:00–06:00)";

    return {
        windowStart,
        windowEnd,
        label,
        startDateLabel: startFormatted !== "-" ? startFormatted.slice(0, 10) : "-",
    };
}

export function getOperatorFullName(user: OperatorUser | null | undefined): string {
    if (!user) return "-";
    const first = String(user.user_fname || user.first_name || "").trim();
    const last = String(user.user_lname || user.last_name || "").trim();
    const joined = [first, last].filter(Boolean).join(" ");
    return joined || "-";
}

export function formatActionLabel(action: string | null | undefined): string {
    if (!action) return "-";
    const normalized = action.trim().toLowerCase();
    const map: Record<string, string> = {
        initialize: "Order Initialized",
        pick: "Materials Staged",
        "start-production": "Production Started",
        "place-on-hold": "Placed on Hold",
        "resume-production": "Production Resumed",
        "complete-production": "Production Completed",
        "terminate-production": "Production Terminated",
        cancel: "Order Cancelled",
        "cancel-and-return": "Cancelled & Stock Returned",
        "return-materials": "Unused Stock Returned",
        "workstation-breakdown": "Machine Breakdown Reported",
        "report-breakdown": "Machine Breakdown Reported",
    };
    if (map[normalized]) return map[normalized];
    return normalized
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatStockStatusLabel(status: string | null | undefined): string {
    if (!status) return "-";
    const upper = status.trim().toUpperCase();
    const map: Record<string, string> = {
        SOFT: "Reserved in Warehouse",
        PARTIAL: "Partially Staged",
        HARD: "Staged on Floor",
        WIP: "In Use on Floor",
        CONSUMED: "Fully Used",
        RETURNED: "Returned to Warehouse",
        RELEASED: "Released",
    };
    return map[upper] || status;
}

export function formatBreakdownStageLabel(stage: string | null | undefined): string {
    if (!stage) return "-";
    const lower = stage.trim().toLowerCase();
    const map: Record<string, string> = {
        reported: "Reported",
        acknowledged: "Acknowledged",
        inrepair: "Repair in Progress",
        verify: "Pending Verification",
        resolved: "Restored",
    };
    return map[lower] || stage;
}

export function isEvidenceVideo(mimeType?: string | null, fileName?: string | null): boolean {
    if (mimeType && mimeType.toLowerCase().startsWith("video/")) return true;
    if (fileName && /\.(mp4|webm|mov|m4v|ogg)$/i.test(fileName)) return true;
    return false;
}

export const TERMINAL_ROUTES = {
    queue: "/mm/shop-floor-and-quality/shop-floor-execution/job-order-queue",
    floor: "/mm/shop-floor-and-quality/shop-floor-execution/workstation-operators",
    shift: "/mm/shop-floor-and-quality/shop-floor-execution/shift-output-logging",
    traceability: "/mm/shop-floor-and-quality/shop-floor-execution/traceability-history",
    materialStaging: "/mm/material-staging",
    breakdownTracker: "/md/machine-breakdown-tracker",
} as const;

export function buildTerminalHref(base: string, joId?: number | string | null, joNo?: string | null, extra?: Record<string, string>): string {
    const params = new URLSearchParams();
    if (joId !== undefined && joId !== null && String(joId).trim() !== "") {
        params.set("joId", String(joId));
    }
    if (joNo && joNo.trim()) {
        params.set("jo", joNo.trim());
    }
    if (extra) {
        Object.entries(extra).forEach(([k, v]) => {
            if (v) params.set(k, v);
        });
    }
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
}
