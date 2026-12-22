import { DecimalValue } from "@/modules/manufacturing-management/decimal";

export const MONEY_SCALE = 4;
export const FX_RATE_SCALE = 6;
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

export function meanOf(values: readonly string[]): string | null {
    if (values.length === 0) return null;
    let total = DecimalValue.from(0);
    for (const raw of values) {
        const dec = parseDecimalStrict(raw);
        if (!dec) return null;
        total = total.add(dec);
    }
    return total.divideRounded(values.length, MONEY_SCALE).toFixed(MONEY_SCALE);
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

export function spreadPctOf(
    min: string | null | undefined,
    max: string | null | undefined
): string | null {
    const minDec = parseDecimalStrict(min);
    const maxDec = parseDecimalStrict(max);
    if (!minDec || !maxDec || minDec.compare(0) <= 0) return null;
    return maxDec.subtract(minDec).multiply(100).divideRounded(minDec, PCT_SCALE).toFixed(PCT_SCALE);
}

export function computePhpEquivalent(
    inputAmount: string | number | null | undefined,
    fxRate: string | number | null | undefined
): string | null {
    const amountDec = parseDecimalStrict(inputAmount);
    const rateDec = parseDecimalStrict(fxRate);
    if (!amountDec || !rateDec || amountDec.compare(0) <= 0 || rateDec.compare(0) <= 0) {
        return null;
    }
    return amountDec.multiply(rateDec).divideRounded(1, MONEY_SCALE).toFixed(MONEY_SCALE);
}

export function percentChange(
    current: string | null | undefined,
    baseline: string | null | undefined
): string | null {
    const cur = parseDecimalStrict(current);
    const base = parseDecimalStrict(baseline);
    if (!cur || !base || base.compare(0) <= 0) return null;
    return cur.subtract(base).multiply(100).divideRounded(base, PCT_SCALE).toFixed(PCT_SCALE);
}
