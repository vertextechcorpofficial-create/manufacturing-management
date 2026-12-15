import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";

const DEFAULT_TIMEZONE = "Asia/Manila";

function isValidIanaTimeZone(tz: string): boolean {
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
        return true;
    } catch {
        return false;
    }
}

export async function getConfiguredTimeZone(): Promise<string> {
    try {
        const qs = new URLSearchParams({
            "filter[setting_key][_in]": "time_zone,timezone",
            fields: "setting_key,setting_value",
            limit: "5",
        });
        const res = await fetch(
            `${DIRECTUS_URL}/items/general_setting?${qs.toString()}`,
            { headers, cache: "no-store" }
        );
        if (!res.ok) return DEFAULT_TIMEZONE;
        const json = (await res.json().catch(() => ({}))) as {
            data?: Array<{ setting_key?: string; setting_value?: string }>;
        };
        const rows = Array.isArray(json.data) ? json.data : [];
        const preferred =
            rows.find((r) => r.setting_key === "time_zone") ??
            rows.find((r) => r.setting_key === "timezone");
        const value = preferred?.setting_value?.trim();
        if (value && isValidIanaTimeZone(value)) {
            return value;
        }
        return DEFAULT_TIMEZONE;
    } catch {
        return DEFAULT_TIMEZONE;
    }
}

export function formatDateTimeInTimeZone(
    timeZone: string,
    date: Date = new Date()
): string {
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

    const get = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((p) => p.type === type)?.value ?? "00";

    return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

export function formatYmdCompactInTimeZone(
    timeZone: string,
    date: Date = new Date()
): string {
    return formatDateTimeInTimeZone(timeZone, date).slice(0, 10).replace(/-/g, "");
}
