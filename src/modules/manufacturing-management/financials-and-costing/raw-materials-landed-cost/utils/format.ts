import { formatInZone } from "@/lib/datetime";
import { parseDecimalStrict } from "./median";

function insertGrouping(intPart: string): string {
    const negative = intPart.startsWith("-");
    const digits = negative ? intPart.slice(1) : intPart;
    const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return negative ? `-${grouped}` : grouped;
}

export function formatPhp(value: string | number | null | undefined, decimals = 4): string {
    const dec = parseDecimalStrict(value);
    if (!dec) return "-";
    const fixed = dec.toFixed(decimals);
    const [intPart, fracPart] = fixed.split(".");
    const grouped = insertGrouping(intPart);
    return fracPart !== undefined ? `₱${grouped}.${fracPart}` : `₱${grouped}`;
}

export function formatDecimal(value: string | number | null | undefined, decimals = 4): string {
    const dec = parseDecimalStrict(value);
    if (!dec) return "-";
    const fixed = dec.toFixed(decimals);
    const [intPart, fracPart] = fixed.split(".");
    const grouped = insertGrouping(intPart);
    return fracPart !== undefined ? `${grouped}.${fracPart}` : grouped;
}

export function formatRate(value: string | number | null | undefined): string {
    const dec = parseDecimalStrict(value);
    if (!dec || dec.compare(0) <= 0) return "-";
    return dec.toFixed(6);
}

/**
 * Formats an FX rate cleanly for display pills by trimming trailing zeros
 * while preserving at least 2 decimal places (e.g., 63.600000 -> 63.60, 63.104200 -> 63.1042).
 */
export function formatCompactRate(value: string | number | null | undefined): string {
    const dec = parseDecimalStrict(value);
    if (!dec || dec.compare(0) <= 0) return "-";
    const fixed = dec.toFixed(6);
    const [intPart, fracPart] = fixed.split(".");
    const trimmed = fracPart.replace(/0+$/, "");
    const padded = trimmed.length < 2 ? trimmed.padEnd(2, "0") : trimmed;
    return `${insertGrouping(intPart)}.${padded}`;
}

export function formatPercent(value: string | number | null | undefined, decimals = 2): string {
    const dec = parseDecimalStrict(value);
    if (!dec) return "-";
    return `${dec.toFixed(decimals)}%`;
}

export function formatSignedPercent(value: string | number | null | undefined): string {
    const dec = parseDecimalStrict(value);
    if (!dec) return "-";
    const fixed = dec.toFixed(2);
    if (dec.compare(0) > 0) return `+${fixed}%`;
    return `${fixed}%`;
}

export function formatTimestamp(utcValue: string | null | undefined, timeZone: string | null | undefined): string {
    if (!utcValue || !timeZone) return "-";
    return formatInZone(utcValue, timeZone);
}

export function formatShortTimestamp(utcValue: string | null | undefined, timeZone: string | null | undefined): string {
    const full = formatTimestamp(utcValue, timeZone);
    if (full === "-") return "-";
    return full.slice(0, 16);
}

export function getMedianBasisLabel(activeCount: number): string {
    if (activeCount <= 0) return "No active quotes";
    if (activeCount === 1) return "Single quote";
    if (activeCount % 2 === 1) return `Middle of ${activeCount} quotes`;
    return `Midpoint of ${activeCount} quotes`;
}

export function formatCurrencyAmount(
    amount: string | null | undefined,
    currencyCode: string,
    decimals = 4
): string {
    const formatted = formatDecimal(amount, decimals);
    if (formatted === "-") return "-";
    if (currencyCode.toUpperCase() === "PHP") return `₱${formatted}`;
    return `${currencyCode.toUpperCase()} ${formatted}`;
}
