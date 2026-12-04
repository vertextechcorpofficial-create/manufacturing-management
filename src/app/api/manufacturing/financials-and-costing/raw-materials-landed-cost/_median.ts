import { createHash } from "node:crypto";
import { DecimalValue, PROCUREMENT_MONEY_DECIMAL_SCALE } from "@/modules/manufacturing-management/decimal";
import { parseUtc } from "@/lib/datetime";

export const MONEY_SCALE = PROCUREMENT_MONEY_DECIMAL_SCALE; // 4 decimal places, half-up
export const QTY_SCALE = 6;
export const PCT_SCALE = 2;

export function parseDecimalStrict(value: unknown): DecimalValue | null {
    if (value === null || value === undefined) return null;
    if (value instanceof DecimalValue) return value;
    if (typeof value === "number") {
        if (!Number.isFinite(value)) return null;
        try {
            return DecimalValue.from(value);
        } catch {
            return null;
        }
    }
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed) return null;
        try {
            return DecimalValue.from(trimmed);
        } catch {
            return null;
        }
    }
    return null;
}

export function formatDecimalMoney(value: DecimalValue | string): string {
    return DecimalValue.from(value).toFixed(MONEY_SCALE);
}

/**
 * Unweighted median of decimal strings, rounded half-up to 4 decimal places
 * (matches MySQL `ROUND(AVG(landed_unit_cost), 4)` on DECIMAL).
 * Returns `null` when empty or if any input is not a valid decimal.
 */
export function medianOf(values: readonly string[]): string | null {
    if (values.length === 0) return null;
    const parsed: DecimalValue[] = [];
    for (const raw of values) {
        const dec = parseDecimalStrict(raw);
        if (!dec) return null;
        parsed.push(dec);
    }
    parsed.sort((a, b) => a.compare(b));
    const mid = Math.floor(parsed.length / 2);
    if (parsed.length % 2 === 1) {
        return parsed[mid].toFixed(MONEY_SCALE);
    }
    return parsed[mid - 1].add(parsed[mid]).divideRounded(2, MONEY_SCALE).toFixed(MONEY_SCALE);
}

/**
 * Quantity-weighted average: sum(qty * cost) / sum(qty), rounded half-up to 4 dp.
 * Returns `null` when empty, invalid, or total quantity <= 0.
 */
export function weightedAverage(
    rows: ReadonlyArray<{ qty: string; cost: string }>
): string | null {
    if (rows.length === 0) return null;
    let totalWeighted = DecimalValue.from(0);
    let totalQty = DecimalValue.from(0);
    for (const row of rows) {
        const qty = parseDecimalStrict(row.qty);
        const cost = parseDecimalStrict(row.cost);
        if (!qty || !cost || qty.compare(0) <= 0) return null;
        totalWeighted = totalWeighted.add(qty.multiply(cost));
        totalQty = totalQty.add(qty);
    }
    if (totalQty.compare(0) <= 0) return null;
    return totalWeighted.divideRounded(totalQty, MONEY_SCALE).toFixed(MONEY_SCALE);
}

export function sumDecimalStrings(values: readonly string[], scale = MONEY_SCALE): string {
    let total = DecimalValue.from(0);
    for (const raw of values) {
        const dec = parseDecimalStrict(raw);
        if (dec) total = total.add(dec);
    }
    return total.toFixed(scale);
}

export function minMaxDecimal(values: readonly string[]): { min: string; max: string } | null {
    if (values.length === 0) return null;
    let minVal: DecimalValue | null = null;
    let maxVal: DecimalValue | null = null;
    for (const raw of values) {
        const dec = parseDecimalStrict(raw);
        if (!dec) return null;
        if (!minVal || dec.compare(minVal) < 0) minVal = dec;
        if (!maxVal || dec.compare(maxVal) > 0) maxVal = dec;
    }
    if (!minVal || !maxVal) return null;
    return {
        min: minVal.toFixed(MONEY_SCALE),
        max: maxVal.toFixed(MONEY_SCALE),
    };
}

/**
 * ((current - baseline) / baseline) * 100 rounded half-up to 2 dp.
 * Returns `null` if baseline <= 0 or inputs are invalid.
 */
export function percentChange(current: string | null | undefined, baseline: string | null | undefined): string | null {
    const cur = parseDecimalStrict(current);
    const base = parseDecimalStrict(baseline);
    if (!cur || !base || base.compare(0) <= 0) return null;
    return cur.subtract(base).multiply(100).divideRounded(base, PCT_SCALE).toFixed(PCT_SCALE);
}

/**
 * (part / whole) * 100 rounded half-up to 2 dp.
 * Returns `null` when whole <= 0 (e.g. free-of-charge PO with purchase_value = 0).
 */
export function percentRatio(part: string | null | undefined, whole: string | null | undefined): string | null {
    const p = parseDecimalStrict(part);
    const w = parseDecimalStrict(whole);
    if (!p || !w || w.compare(0) <= 0) return null;
    return p.multiply(100).divideRounded(w, PCT_SCALE).toFixed(PCT_SCALE);
}

/**
 * Calendar-month subtraction in UTC that clamps the day of month identically to
 * MySQL `TIMESTAMP - INTERVAL n MONTH`:
 * e.g. 2026-12-31 08:00:00 - 6 months -> 2026-06-30 08:00:00
 *      2024-03-31 08:00:00 - 1 month  -> 2024-02-29 08:00:00 (leap year)
 *      2025-03-31 08:00:00 - 1 month  -> 2025-02-28 08:00:00
 */
export function subtractMonthsClamped(toUtc: Date, months: number): Date {
    if (!(toUtc instanceof Date) || Number.isNaN(toUtc.getTime())) {
        throw new Error("Valid UTC Date is required for subtractMonthsClamped.");
    }
    if (!Number.isInteger(months) || months < 0) {
        throw new Error("Months must be a non-negative integer.");
    }
    const year = toUtc.getUTCFullYear();
    const monthIndex = toUtc.getUTCMonth();
    const totalMonths = year * 12 + monthIndex - months;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    const maxDayInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const clampedDay = Math.min(toUtc.getUTCDate(), maxDayInTargetMonth);
    return new Date(
        Date.UTC(
            targetYear,
            targetMonth,
            clampedDay,
            toUtc.getUTCHours(),
            toUtc.getUTCMinutes(),
            toUtc.getUTCSeconds(),
            toUtc.getUTCMilliseconds()
        )
    );
}

export interface TimestampedSample {
    finalizedAtUtc: string;
    allocationId: number;
}

/**
 * Deterministic latest sample ordered by `(finalized_at_utc DESC, allocation_id DESC)`.
 */
export function pickLatestSample<T extends TimestampedSample>(samples: readonly T[]): T | null {
    if (samples.length === 0) return null;
    let best = samples[0];
    let bestTime = parseUtc(best.finalizedAtUtc)?.getTime() ?? -Infinity;
    for (let i = 1; i < samples.length; i += 1) {
        const candidate = samples[i];
        const candidateTime = parseUtc(candidate.finalizedAtUtc)?.getTime() ?? -Infinity;
        if (
            candidateTime > bestTime ||
            (candidateTime === bestTime && candidate.allocationId > best.allocationId)
        ) {
            best = candidate;
            bestTime = candidateTime;
        }
    }
    return best;
}

export interface PreviewHashItem {
    productId: number;
    median: string;
    samples: ReadonlyArray<{
        allocationId: number;
        landedUnitCost: string;
        eligibleQuantity: string;
    }>;
}

/**
 * Hashes every product's median AND every contributing sample's `(allocationId, cost, qty)`
 * plus the pinned window bounds, so even an edited/added sample with an unchanged median
 * produces a different hash and forces preview revalidation.
 */
export function computePreviewHash(input: {
    items: readonly PreviewHashItem[];
    windowMonths: number | null;
    windowFromUtc: string | null;
    windowToUtc: string;
}): string {
    const lines = [...input.items]
        .sort((a, b) => a.productId - b.productId)
        .map((item) => {
            const sampleSpec = [...item.samples]
                .sort((a, b) => a.allocationId - b.allocationId)
                .map(
                    (s) =>
                        `${s.allocationId}=${DecimalValue.from(s.landedUnitCost).toFixed(MONEY_SCALE)}@${DecimalValue.from(s.eligibleQuantity).toFixed(QTY_SCALE)}`
                )
                .join(",");
            return `${item.productId}:${DecimalValue.from(item.median).toFixed(MONEY_SCALE)}:${sampleSpec}`;
        });
    const raw = `${lines.join("|")}#${input.windowMonths ?? "all"}#${input.windowFromUtc ?? "none"}#${input.windowToUtc}`;
    return createHash("sha256").update(raw).digest("hex");
}

export function computePayloadHash(input: {
    productIds: readonly number[];
    windowMonths: number | null;
    windowToUtc: string;
    previewHash: string;
    remarks: string | null;
}): string {
    const sortedProductIds = Array.from(new Set(input.productIds)).sort((a, b) => a - b);
    const canonical = JSON.stringify({
        productIds: sortedProductIds,
        windowMonths: input.windowMonths ?? null,
        windowToUtc: input.windowToUtc,
        previewHash: input.previewHash,
        remarks: (input.remarks ?? "").trim(),
    });
    return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Type-aware CSV cell serializer:
 * - Numeric columns are NEVER formula-prefixed (preserves negative numbers like `-5.25`).
 * - Text columns starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'`.
 */
export function serializeCsvCell(
    value: string | number | null | undefined,
    options: { numeric?: boolean } = {}
): string {
    if (value === null || value === undefined) return '""';
    let text = String(value);
    if (!options.numeric && /^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
    }
    return `"${text.replace(/"/g, '""')}"`;
}
