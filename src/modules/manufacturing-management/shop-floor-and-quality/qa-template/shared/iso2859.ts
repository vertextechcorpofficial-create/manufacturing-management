import { DefectClass, QASamplingConfig, SamplingLevel } from "./types";

export const DEFECT_CLASSES: DefectClass[] = ["Critical", "Major", "Minor"];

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

export interface SamplingPlanResult {
    aqlLabel: string;
    codeLetter: string;
    sampleSize: number;
    ac: number;
    re: number;
    isFullLot: boolean;
}

export interface LookupTableRow {
    index: number;
    lotRangeLabel: string;
    codeLetter: string;
    isHighlighted: boolean;
    plans: Record<DefectClass, SamplingPlanResult>;
}

export function formatCount(value: number): string {
    return value.toLocaleString("en-US");
}

export function formatLotRange(index: number): string {
    if (index === ISO_LOT_MIN.length - 1) {
        return `${formatCount(ISO_LOT_MIN[index])} and over`;
    }
    return `${formatCount(ISO_LOT_MIN[index])} to ${formatCount(ISO_LOT_MAX[index])}`;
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
        const lot = lotSizeInput > 0 ? Math.floor(lotSizeInput) : fixedCount;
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

    const lot = Math.max(2, Math.floor(Number(lotSizeInput) || 2));
    const aqlValue = getClassAqlValue(sampling, defectClass);

    if (aqlValue === "100") {
        return {
            aqlLabel: "100 %",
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
    const codeLetter =
        resolvedIdx !== baseLetterIdx ? `${resolvedLetter} (${baseLetter})` : resolvedLetter;

    return {
        aqlLabel: `${aqlValue} %`,
        codeLetter,
        sampleSize,
        ac,
        re: ac + 1,
        isFullLot,
    };
}

export function buildIsoLookupTable(
    sampling: QASamplingConfig,
    previewLotSize: number,
    inspectionType: string
): LookupTableRow[] {
    const lot = Math.max(2, Math.floor(Number(previewLotSize) || 2));
    const highlightedBracket = ISO_LOT_MAX.findIndex((maxLot) => lot <= maxLot);
    const level: SamplingLevel = sampling.sampling_level in ISO_LEVEL_CODES ? sampling.sampling_level : "II";

    return ISO_LOT_MIN.map((_, index) => {
        const representativeLot = index === ISO_LOT_MIN.length - 1 ? 500001 : ISO_LOT_MAX[index];
        return {
            index,
            lotRangeLabel: formatLotRange(index),
            codeLetter: ISO_LEVEL_CODES[level][index],
            isHighlighted: index === highlightedBracket,
            plans: {
                Critical: calculateSamplingPlan(sampling, "Critical", representativeLot, inspectionType),
                Major: calculateSamplingPlan(sampling, "Major", representativeLot, inspectionType),
                Minor: calculateSamplingPlan(sampling, "Minor", representativeLot, inspectionType),
            },
        };
    });
}
