import {
    COLLECTIONS,
    fetchOptionalRows,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.repo";

const DEFAULT_TIME_ZONE = "Asia/Manila";
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedTimeZone = DEFAULT_TIME_ZONE;
let cachedAtMs = 0;

function isValidTimeZone(tz: string): boolean {
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return true;
    } catch {
        return false;
    }
}

export async function ensureConfiguredTimeZone(): Promise<string> {
    const now = Date.now();
    if (cachedAtMs > 0 && now - cachedAtMs < CACHE_TTL_MS) {
        return cachedTimeZone;
    }
    try {
        const rows = await fetchOptionalRows(COLLECTIONS.GENERAL_SETTING, {
            "filter[setting_key][_eq]": "time_zone",
            fields: "setting_key,setting_value",
            limit: "1",
        });
        const raw = typeof rows[0]?.setting_value === "string" ? rows[0].setting_value.trim() : "";
        if (raw && isValidTimeZone(raw)) {
            cachedTimeZone = raw;
        }
    } catch {
        // Keep default fallback
    }
    cachedAtMs = now;
    return cachedTimeZone;
}

export function getCachedTimeZone(): string {
    return cachedTimeZone;
}

function getTzOffsetString(date: Date, timeZone: string): string {
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone,
            timeZoneName: "longOffset",
        }).formatToParts(date);
        const tzPart = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
        const m = /GMT([+-]\d{2}:\d{2})/.exec(tzPart);
        if (m) return m[1];
        if (tzPart === "GMT" || tzPart === "UTC") return "+00:00";
    } catch {
        // fallback below
    }
    return "+08:00";
}

export function toDbDateTime(date = new Date(), timeZone = cachedTimeZone): string {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    }).formatToParts(date);

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
    const hour = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}:${get("second")}`;
}

export function toDbDateYmd(date = new Date(), timeZone = cachedTimeZone): string {
    return toDbDateTime(date, timeZone).slice(0, 10);
}

export function normalizeDbTimestamp(v: unknown, timeZone = cachedTimeZone): string | null {
    const raw = typeof v === "string" ? v.trim() : "";
    if (!raw) return null;
    const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)) {
        const ms = Date.parse(normalized);
        return Number.isFinite(ms) ? new Date(ms).toISOString() : raw;
    }
    const offset = getTzOffsetString(new Date(), timeZone);
    const ms = Date.parse(`${normalized}${offset}`);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : raw;
}