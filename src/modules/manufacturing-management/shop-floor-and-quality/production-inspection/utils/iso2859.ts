import type {
    CheckKind,
    ControlTag,
    DefectClass,
    LineVerdict,
    QASamplingConfig,
    SamplingLevel,
    SamplingVerdict,
} from "../types";
import type { InspectionDisposition } from "../constants";

export const DEFECT_CLASSES: readonly DefectClass[] = ["Critical", "Major", "Minor"];

export const ISO_LETTERS = "ABCDEFGHJKLMNPQR";
export const ISO_SAMPLE_SIZES = [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000];
export const ISO_LOT_MAX = [8, 15, 25, 50, 90, 150, 280, 500, 1200, 3200, 10000, 35000, 150000, 500000, Infinity];
export const ISO_LOT_MIN = [2, 9, 16, 26, 51, 91, 151, 281, 501, 1201, 3201, 10001, 35001, 150001, 500001];

export const ISO_LEVEL_CODES: Record<SamplingLevel, string> = {
    I: "AABCCDEFGHJKLMN",
    II: "ABCDEFGHJKLMNPQ",
    III: "BCDEFGHJKLMNPQR",
};

export const ISO_AQL_VALUES = ["0.065", "0.10", "0.15", "0.25", "0.40", "0.65", "1.0", "1.5", "2.5", "4.0", "6.5"];
const ISO_AC_TABLE = [1, 2, 3, 5, 7, 10, 14, 21];

const QTY_SCALE = 10_000;

export interface SamplingPlanResult {
    aqlLabel: string;
    codeLetter: string;
    sampleSize: number;
    ac: number;
    re: number;
    isFullLot: boolean;
}

export interface ClassVerdictSummary {
    defectClass: DefectClass;
    lineCount: number;
    recordedCount: number;
    failedLineCount: number;
    totalDefectives: number;
    plan: SamplingPlanResult;
    rejected: boolean;
    status: "Accept" | "Reject" | "Pending";
}

export interface RunVerdictEvaluation {
    byClass: Record<DefectClass, ClassVerdictSummary>;
    totalLines: number;
    recordedLines: number;
    outOfRangeLines: number;
    verdict: SamplingVerdict | "";
}

export function formatCount(value: number): string {
    return value.toLocaleString("en-US");
}

export function formatQuantity(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "-";
    if (Number.isInteger(value)) return value.toLocaleString("en-US");
    return value.toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 4,
    });
}

export function toScaledInt(value: number): number {
    return Math.round(value * QTY_SCALE);
}

export function fromScaledInt(scaled: number): number {
    return scaled / QTY_SCALE;
}

export function quantitiesMatchTotal(goodQty: number, badQty: number, totalQty: number): boolean {
    if (!Number.isFinite(goodQty) || !Number.isFinite(badQty) || !Number.isFinite(totalQty)) {
        return false;
    }
    if (goodQty < 0 || badQty < 0 || totalQty <= 0) return false;
    return toScaledInt(goodQty) + toScaledInt(badQty) === toScaledInt(totalQty);
}

export function isFixedSamplingMode(samplingMode: string, inspectionType: string): boolean {
    if (samplingMode === "fixed") return true;
    return inspectionType === "ini" || inspectionType === "ipqc";
}

export function getClassAqlValue(sampling: QASamplingConfig, defectClass: DefectClass): string {
    if (defectClass === "Critical") return sampling.aql_critical || "100";
    if (defectClass === "Major") return sampling.aql_major || "1.0";
    return sampling.aql_minor || "2.5";
}

export function calculateSamplingPlan(
    sampling: QASamplingConfig,
    defectClass: DefectClass,
    lotSizeInput: number,
    inspectionType: string
): SamplingPlanResult {
    if (isFixedSamplingMode(sampling.sampling_mode, inspectionType)) {
        const fixedCount = Math.max(1, Math.floor(Number(sampling.fixed_sample_size) || 5));
        const lot = lotSizeInput > 0 ? Math.max(1, Math.floor(lotSizeInput)) : fixedCount;
        const sampleSize = Math.min(fixedCount, lot);
        return {
            aqlLabel: "Fixed",
            codeLetter: "-",
            sampleSize,
            ac: 0,
            re: 1,
            isFullLot: sampleSize >= lot,
        };
    }

    const rawLot = Math.floor(Number(lotSizeInput) || 0);
    const lot = Math.max(1, rawLot);
    const aqlValue = getClassAqlValue(sampling, defectClass);

    if (aqlValue === "100" || lot < 2) {
        return {
            aqlLabel: aqlValue === "100" ? "100 %" : `${aqlValue} %`,
            codeLetter: "-",
            sampleSize: lot,
            ac: 0,
            re: 1,
            isFullLot: true,
        };
    }

    const level: SamplingLevel = sampling.sampling_level in ISO_LEVEL_CODES ? sampling.sampling_level : "II";
    const lotBracketIndex = ISO_LOT_MAX.findIndex((maxLot) => lot <= maxLot);
    const bracketCode = ISO_LEVEL_CODES[level][lotBracketIndex >= 0 ? lotBracketIndex : ISO_LOT_MAX.length - 1];
    const baseLetterIdx = ISO_LETTERS.indexOf(bracketCode);
    const aqlIdx = ISO_AQL_VALUES.indexOf(aqlValue);
    const zeroIdx = 10 - (aqlIdx >= 0 ? aqlIdx : 6);
    const offset = baseLetterIdx - zeroIdx;

    let resolvedIdx = baseLetterIdx;
    let ac = 0;

    if (offset <= 1) {
        resolvedIdx = zeroIdx;
        ac = 0;
    } else if (offset === 2) {
        resolvedIdx = zeroIdx + 3;
        ac = 1;
    } else if (offset - 3 < ISO_AC_TABLE.length) {
        ac = ISO_AC_TABLE[offset - 3];
    } else {
        resolvedIdx = zeroIdx + 10;
        ac = 21;
    }

    resolvedIdx = Math.max(0, Math.min(ISO_SAMPLE_SIZES.length - 1, resolvedIdx));
    let sampleSize = ISO_SAMPLE_SIZES[resolvedIdx];
    let isFullLot = false;
    if (sampleSize >= lot) {
        sampleSize = lot;
        isFullLot = true;
    }

    const resolvedLetter = ISO_LETTERS[resolvedIdx];
    const baseLetter = ISO_LETTERS[baseLetterIdx];
    const codeLetter = resolvedIdx !== baseLetterIdx ? `${resolvedLetter} (${baseLetter})` : resolvedLetter;

    return {
        aqlLabel: `${aqlValue} %`,
        codeLetter,
        sampleSize,
        ac,
        re: ac + 1,
        isFullLot,
    };
}

export function getSampleLockReason(
    sampling: QASamplingConfig,
    inspectionType: string,
    defectClass: DefectClass,
    controlTag: ControlTag,
    lotSize: number
): string {
    if (isFixedSamplingMode(sampling.sampling_mode, inspectionType)) {
        return "Set by control plan";
    }
    if (controlTag === "CCP") {
        return "Critical control point";
    }
    if (getClassAqlValue(sampling, defectClass) === "100") {
        return "100% inspection";
    }
    const plan = calculateSamplingPlan(sampling, defectClass, lotSize, inspectionType);
    if (plan.isFullLot) {
        return "Whole lot inspected";
    }
    return "";
}

export function isMeasuredOutOfRange(
    checkKind: CheckKind,
    readingMin: number | null,
    readingMax: number | null,
    minLimit: number | null,
    maxLimit: number | null
): boolean {
    if (checkKind !== "Measured") return false;
    if (minLimit !== null) {
        if (readingMin !== null && readingMin < minLimit) return true;
        if (readingMax !== null && readingMax < minLimit) return true;
    }
    if (maxLimit !== null) {
        if (readingMin !== null && readingMin > maxLimit) return true;
        if (readingMax !== null && readingMax > maxLimit) return true;
    }
    return false;
}

export function evaluateLineVerdict(input: {
    checkKind: CheckKind;
    defectiveQty: number | null;
    readingMin: number | null;
    readingMax: number | null;
    minLimit: number | null;
    maxLimit: number | null;
}): {
    verdict: LineVerdict | null;
    outOfRange: boolean;
    autoFlaggedNg: boolean;
} {
    const outOfRange = isMeasuredOutOfRange(
        input.checkKind,
        input.readingMin,
        input.readingMax,
        input.minLimit,
        input.maxLimit
    );
    if (input.defectiveQty === null || !Number.isFinite(input.defectiveQty)) {
        return { verdict: null, outOfRange, autoFlaggedNg: false };
    }
    if (input.defectiveQty > 0) {
        return { verdict: "NG", outOfRange, autoFlaggedNg: false };
    }
    if (outOfRange) {
        return { verdict: "NG", outOfRange: true, autoFlaggedNg: true };
    }
    return { verdict: "OK", outOfRange: false, autoFlaggedNg: false };
}

export function computeRunVerdict(
    sampling: QASamplingConfig,
    inspectionType: string,
    lotSize: number,
    lines: Array<{
        defectClass: DefectClass;
        checkKind: CheckKind;
        defectiveQty: number | null;
        readingMin: number | null;
        readingMax: number | null;
        minLimit: number | null;
        maxLimit: number | null;
    }>
): RunVerdictEvaluation {
    const byClass = {} as Record<DefectClass, ClassVerdictSummary>;
    let outOfRangeLines = 0;

    for (const cls of DEFECT_CLASSES) {
        const clsLines = lines.filter((l) => l.defectClass === cls);
        const plan = calculateSamplingPlan(sampling, cls, lotSize, inspectionType);
        const recordedCount = clsLines.filter((l) => l.defectiveQty !== null).length;
        const failedLineCount = clsLines.filter((l) => l.defectiveQty !== null && l.defectiveQty > 0).length;
        const totalDefectives = clsLines.reduce((acc, l) => acc + (l.defectiveQty && l.defectiveQty > 0 ? l.defectiveQty : 0), 0);
        const rejected = clsLines.length > 0 && totalDefectives >= plan.re;
        const status: ClassVerdictSummary["status"] = rejected
            ? "Reject"
            : clsLines.length > 0 && recordedCount === clsLines.length
              ? "Accept"
              : "Pending";

        byClass[cls] = {
            defectClass: cls,
            lineCount: clsLines.length,
            recordedCount,
            failedLineCount,
            totalDefectives,
            plan,
            rejected,
            status,
        };
    }

    for (const l of lines) {
        if (isMeasuredOutOfRange(l.checkKind, l.readingMin, l.readingMax, l.minLimit, l.maxLimit)) {
            outOfRangeLines += 1;
        }
    }

    const totalLines = lines.length;
    const recordedLines = lines.filter((l) => l.defectiveQty !== null).length;
    const anyRejected = DEFECT_CLASSES.some((c) => byClass[c].rejected);
    const verdict: SamplingVerdict | "" = anyRejected
        ? "Reject"
        : totalLines > 0 && recordedLines === totalLines
          ? "Accept"
          : "";

    return {
        byClass,
        totalLines,
        recordedLines,
        outOfRangeLines,
        verdict,
    };
}

export function isCompletingDisposition(disposition: InspectionDisposition | string | null | undefined): boolean {
    return disposition === "Accept" || disposition === "Reject";
}

/**
 * Formats a Date into `YYYY-MM-DD` in the configured timezone (e.g. `Asia/Manila`).
 * Returns null if the timezone is invalid or missing.
 */
export function todayInZone(timeZone: string | null | undefined, date: Date = new Date()): string | null {
    if (!timeZone || typeof timeZone !== "string" || !timeZone.trim()) return null;
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: timeZone.trim(),
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).formatToParts(date);
        let year = "";
        let month = "";
        let day = "";
        for (const p of parts) {
            if (p.type === "year") year = p.value;
            if (p.type === "month") month = p.value;
            if (p.type === "day") day = p.value;
        }
        if (!year || !month || !day) return null;
        return `${year}-${month}-${day}`;
    } catch {
        return null;
    }
}

/**
 * Computes `YYMM` in the configured timezone for sequential record numbering (`PIR-YYMM-XXXX`).
 */
export function yymmInZone(timeZone: string | null | undefined, date: Date = new Date()): string | null {
    const ymd = todayInZone(timeZone, date);
    if (!ymd) return null;
    return `${ymd.slice(2, 4)}${ymd.slice(5, 7)}`;
}
