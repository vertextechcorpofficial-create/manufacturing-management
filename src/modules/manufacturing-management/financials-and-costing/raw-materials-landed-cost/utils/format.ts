import { formatInZone, isValidTimeZone, nowUtcSql } from "@/lib/datetime";
import type {
    ComboboxOption,
    CurrencyOption,
    ExclusionReasonCode,
    LiveForexPayload,
    SheetStatus,
} from "../types";

/**
 * Formats a decimal string as PHP currency (`₱1,234.5678` or `₱1,234.57`).
 * Strictly returns `"-"` when missing or invalid (no silent zero fallback).
 */
export function formatPhp(value: string | number | null | undefined, decimals: 2 | 4 = 4): string {
    if (value === null || value === undefined || String(value).trim() === "") return "-";
    const num = Number(value);
    if (!Number.isFinite(num)) return "-";
    const sign = num < 0 ? "-" : "";
    const abs = Math.abs(num);
    const formatted = abs.toLocaleString("en-PH", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
    return `${sign}₱${formatted}`;
}

export function formatQty(value: string | number | null | undefined): string {
    if (value === null || value === undefined || String(value).trim() === "") return "-";
    const num = Number(value);
    if (!Number.isFinite(num)) return "-";
    return num.toLocaleString("en-PH", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 4,
    });
}

export function formatPct(
    value: string | number | null | undefined,
    options: { signed?: boolean } = {}
): string {
    if (value === null || value === undefined || String(value).trim() === "") return "-";
    const num = Number(value);
    if (!Number.isFinite(num)) return "-";
    const prefix = options.signed && num > 0 ? "+" : "";
    return `${prefix}${num.toFixed(2)}%`;
}

export function formatRate(value: string | number | null | undefined): string {
    if (value === null || value === undefined || String(value).trim() === "") return "-";
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return "-";
    return num.toLocaleString("en-PH", {
        minimumFractionDigits: 4,
        maximumFractionDigits: 4,
    });
}

/**
 * Merges DB-configured currencies (`forex_configurations` + currencies used on finalized POs)
 * with live ISO currencies and exchange rates (no hardcoded currency list).
 * Configured/used currencies appear first, followed by remaining world currencies.
 */
export function buildCurrencyComboboxOptions(
    configuredCurrencies: readonly CurrencyOption[] | undefined,
    liveForex: LiveForexPayload | null
): ComboboxOption[] {
    const liveMetaByCode = new Map<string, { name: string; symbol: string | null }>();
    for (const c of liveForex?.currencies || []) {
        liveMetaByCode.set(c.code.toUpperCase(), { name: c.name, symbol: c.symbol });
    }

    const resolveRateHint = (code: string, configuredRate: string | null): string => {
        const liveRate = liveForex?.ratesToBase?.[code];
        if (typeof liveRate === "number" && liveRate > 0 && code !== "PHP") {
            return `Live: 1 ${code} = ₱${formatRate(liveRate)}${liveForex?.date ? ` (${liveForex.date})` : ""}`;
        }
        if (configuredRate) {
            return `Forex Manager: 1 ${code} = ₱${formatRate(configuredRate)}`;
        }
        if (code === "PHP") return "Base currency (PHP)";
        return "Exchange rate unavailable";
    };

    const primaryOptions: ComboboxOption[] = [];
    const seen = new Set<string>();

    for (const cur of configuredCurrencies || []) {
        const code = cur.currencyCode.toUpperCase();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        const liveMeta = liveMetaByCode.get(code);
        const name =
            cur.currencyName && cur.currencyName !== code
                ? cur.currencyName
                : liveMeta?.name || code;
        const symbol = cur.symbol || liveMeta?.symbol || null;
        primaryOptions.push({
            value: code,
            label: `${code}${name !== code ? ` — ${name}` : ""}${symbol ? ` (${symbol})` : ""}`,
            hint: resolveRateHint(code, cur.exchangeRate),
        });
    }

    const extraOptions: ComboboxOption[] = [];
    for (const cur of liveForex?.currencies || []) {
        const code = cur.code.toUpperCase();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        extraOptions.push({
            value: code,
            label: `${code} — ${cur.name}${cur.symbol ? ` (${cur.symbol})` : ""}`,
            hint: resolveRateHint(code, null),
        });
    }

    return [
        { value: "", label: "All currencies" },
        ...primaryOptions,
        ...extraOptions,
    ];
}

export function formatWindowLabel(
    windowMonths: number | null | undefined,
    windowFromUtc?: string | null
): string {
    if (windowMonths === null || windowMonths === undefined) {
        return windowFromUtc ? "Custom range" : "All time";
    }
    return `Last ${windowMonths} month${windowMonths === 1 ? "" : "s"}`;
}

/**
 * Converts a local calendar date (`YYYY-MM-DD`) + wall clock (`00:00:00` or `23:59:59`)
 * in the configured General Settings timezone into a UTC SQL string (`YYYY-MM-DD HH:mm:ss`).
 * When `clampToNow` is true, future instants (e.g. end of today) are clamped to the current UTC instant.
 */
export function calendarDateToUtcSql(
    dateStr: string,
    wallTime: "00:00:00" | "23:59:59",
    timeZone: string | null,
    clampToNow = false
): string | undefined {
    const trimmed = dateStr.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
    let exactUtcMs: number;
    const [y, m, d] = trimmed.split("-").map(Number);
    const [hh, mm, ss] = wallTime.split(":").map(Number);
    const targetUtcApprox = Date.UTC(y, m - 1, d, hh, mm, ss);

    if (!isValidTimeZone(timeZone)) {
        exactUtcMs = targetUtcApprox;
    } else {
        const zonedAtApprox = formatInZone(new Date(targetUtcApprox), timeZone);
        if (!zonedAtApprox || zonedAtApprox === "-") {
            exactUtcMs = targetUtcApprox;
        } else {
            const [zDate, zTime] = zonedAtApprox.split(" ");
            const [zy, zm, zd] = zDate.split("-").map(Number);
            const [zhh, zmm, zss] = zTime.split(":").map(Number);
            const zonedMs = Date.UTC(zy, zm - 1, zd, zhh, zmm, zss);
            const offsetMs = zonedMs - targetUtcApprox;
            exactUtcMs = targetUtcApprox - offsetMs;
        }
    }

    if (clampToNow && exactUtcMs > Date.now()) {
        return nowUtcSql(new Date()) || undefined;
    }
    return nowUtcSql(new Date(exactUtcMs)) || undefined;
}

/**
 * Extracts `YYYY-MM-DD` in the configured timezone from a persisted UTC timestamp.
 */
export function utcToCalendarDate(
    utcValue: string | null | undefined,
    timeZone: string | null
): string {
    if (!utcValue) return "";
    const formatted = formatInZone(utcValue, timeZone);
    if (!formatted || formatted === "-" || formatted.length < 10) return "";
    const datePart = formatted.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : "";
}

export function exclusionReasonLabel(code: ExclusionReasonCode): string {
    switch (code) {
        case "ZERO_QTY":
            return "Zero or missing quantity";
        case "NON_POSITIVE_COST":
            return "Zero or negative landed cost";
        case "MISSING_AMOUNT":
            return "Missing purchase or fee amount";
        case "MANUAL":
            return "Manually excluded";
    }
}

export function sheetStatusStyle(status: SheetStatus): string {
    switch (status) {
        case "Draft":
            return "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700";
        case "For Review":
            return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800";
        case "For Approval":
            return "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800";
        case "Approved":
            return "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-200 dark:border-indigo-800";
        case "Posted":
            return "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800";
        case "Finalized":
            return "bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-200 dark:border-teal-800";
        case "Rejected":
            return "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800";
        case "Reversed":
            return "bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-200 dark:border-purple-800";
        case "Cancelled":
            return "bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700";
    }
}

export interface CsvColumnSpec<T> {
    header: string;
    numeric?: boolean;
    value: (row: T) => string | number | null | undefined;
}

/**
 * Type-aware CSV cell serializer:
 * - Numeric columns are NEVER formula-prefixed (keeps `-5.25` numeric).
 * - Text columns starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'`.
 */
export function serializeCsvCell(
    value: string | number | null | undefined,
    numeric = false
): string {
    if (value === null || value === undefined) return '""';
    let text = String(value);
    if (!numeric && /^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
    }
    return `"${text.replace(/"/g, '""')}"`;
}

export function downloadCsv<T>(
    fileName: string,
    columns: readonly CsvColumnSpec<T>[],
    rows: readonly T[]
): void {
    const headerLine = columns.map((c) => serializeCsvCell(c.header, false)).join(",");
    const dataLines = rows.map((row) =>
        columns.map((c) => serializeCsvCell(c.value(row), Boolean(c.numeric))).join(",")
    );
    const csv = [headerLine, ...dataLines].join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function generateIdempotencyKey(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `rmlc-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}
