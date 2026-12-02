import type { PurchaseOrderPaymentMode } from "@/modules/manufacturing-management/procurement/types";

export const PURCHASE_ORDER_DELIVERY_TERMS = [
    { value: "Delivery", label: "Local Delivery" },
    { value: "FOB (Free on Board)", label: "FOB (Free on Board)" },
    { value: "EXW (Ex Works)", label: "EXW (Ex Works)" },
    { value: "CIF (Cost, Insurance & Freight)", label: "CIF (Cost, Insurance & Freight)" },
    { value: "DDP (Delivered Duty Paid)", label: "DDP (Delivered Duty Paid)" },
    { value: "FOB / Delivery", label: "FOB / Delivery" }
] as const;

type PaymentTerm = {
    id: number;
    payment_name: string;
    payment_days?: number | null;
};

function normalizeTerm(value: string | null | undefined): string {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function hasNumericPaymentDays(term: PaymentTerm): boolean {
    return term.payment_days !== null
        && term.payment_days !== undefined
        && String(term.payment_days).trim() !== ""
        && Number.isFinite(Number(term.payment_days));
}

export function resolveSupplierPaymentTermId(
    profileValue: string | number | null | undefined,
    paymentTerms: PaymentTerm[]
): number | null {
    if (!profileValue || !Array.isArray(paymentTerms) || paymentTerms.length === 0) return null;

    const trimmedValue = String(profileValue).trim();
    if (!trimmedValue) return null;

    // 1. Direct ID match if profileValue is or contains a valid numeric term id
    const numericDirect = Number(trimmedValue);
    if (Number.isSafeInteger(numericDirect) && numericDirect > 0) {
        const idMatch = paymentTerms.find(term => term.id === numericDirect);
        if (idMatch) return idMatch.id;
    }

    const normalizedProfile = normalizeTerm(trimmedValue);
    if (!normalizedProfile) return null;

    // 2. Exact normalized name match
    const exactMatch = paymentTerms.find(term => normalizeTerm(term.payment_name) === normalizedProfile);
    if (exactMatch) return exactMatch.id;

    // 3. Match by number of days (e.g. "Net 30 Days", "30 Days", "30")
    const profileDays = normalizedProfile.match(/\b(\d+)\b/);
    if (profileDays) {
        const days = Number(profileDays[1]);
        const dayMatch = paymentTerms.find(term => hasNumericPaymentDays(term) && Number(term.payment_days) === days);
        if (dayMatch) return dayMatch.id;

        // Also check if any payment_name has the same days
        const nameDayMatch = paymentTerms.find(term => {
            const termMatch = normalizeTerm(term.payment_name).match(/\b(\d+)\b/);
            return termMatch ? Number(termMatch[1]) === days : false;
        });
        if (nameDayMatch) return nameDayMatch.id;
    }

    // 4. Cash on delivery / COD match
    if (normalizedProfile.includes("cash on delivery") || normalizedProfile === "cod" || normalizedProfile.includes("cash")) {
        const cashMatch = paymentTerms.find(term => {
            const name = normalizeTerm(term.payment_name);
            return name.includes("cash on delivery") || name === "cod" || name.includes("cash");
        });
        if (cashMatch) return cashMatch.id;

        const zeroDayMatch = paymentTerms.find(term => hasNumericPaymentDays(term) && Number(term.payment_days) === 0);
        if (zeroDayMatch) return zeroDayMatch.id;
    }

    // 5. Substring / partial match fallback
    const partialMatch = paymentTerms.find(term => {
        const normName = normalizeTerm(term.payment_name);
        return normName.includes(normalizedProfile) || normalizedProfile.includes(normName);
    });
    if (partialMatch) return partialMatch.id;

    return null;
}

export function defaultPurchaseOrderPaymentModeId(paymentModes: PurchaseOrderPaymentMode[]): number | null {
    const activeModes = paymentModes
        .filter(mode => mode.is_active === undefined || mode.is_active === true || Number(mode.is_active) === 1)
        .slice()
        .sort((left, right) => {
            const orderDifference = Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0);
            return orderDifference || left.mode_name.localeCompare(right.mode_name);
        });
    return activeModes[0]?.id ?? null;
}

export type PurchaseOrderPaymentTermKind = "advance" | "advance-split" | "cod" | "credit" | "unknown";
export type PurchaseOrderPaymentArrangementKind = "advance" | "partial" | "full" | "installment" | "refund" | "unknown";

export interface PurchaseOrderPaymentTermLike {
    payment_name?: string | null;
    payment_days?: number | null;
}

export interface PurchaseOrderPaymentArrangementLike {
    id: number;
    payment_type_name?: string | null;
    payment_name?: string | null;
    name?: string | null;
}

const PAYMENT_ARRANGEMENTS_BY_TERM: Record<
    Exclude<PurchaseOrderPaymentTermKind, "unknown">,
    PurchaseOrderPaymentArrangementKind[]
> = {
    cod: ["full", "partial"],
    credit: ["full", "partial", "installment"],
    advance: ["advance"],
    "advance-split": ["advance", "partial"]
};

function normalizeCommercialLabel(value: string | null | undefined): string {
    return String(value || "").trim().toLowerCase();
}

function paymentTermKindFromDays(term: PurchaseOrderPaymentTermLike | null | undefined): PurchaseOrderPaymentTermKind {
    const rawDays = term?.payment_days;
    if (rawDays === null || rawDays === undefined || String(rawDays).trim() === "") return "unknown";
    const days = Number(rawDays);
    if (!Number.isFinite(days)) return "unknown";
    if (days === 0) return "cod";
    return days > 0 ? "credit" : "unknown";
}

export function classifyPurchaseOrderPaymentTerm(
    term: PurchaseOrderPaymentTermLike | null | undefined
): PurchaseOrderPaymentTermKind {
    const name = normalizeCommercialLabel(term?.payment_name);
    if (!name) return paymentTermKindFromDays(term);

    if (/(?:cash\s*with\s*order|\bcwo\b|advance|prepay|pre-pay|deposit|down\s*payment|\bdp\b)/.test(name)) {
        return /(?:down\s*payment|\bdp\b|balance)/.test(name) ? "advance-split" : "advance";
    }
    if (/(?:cash\s*on\s*delivery|\bcod\b|upon\s*delivery|on\s*delivery|due\s*on\s*receipt|upon\s*receipt|on\s*receipt|^cash$)/.test(name)) {
        return "cod";
    }
    if (/(?:\bnet\b|letter\s*of\s*credit|\bcredit\b|\bdays?\b)/.test(name)) {
        return "credit";
    }
    return paymentTermKindFromDays(term);
}

export function classifyPurchaseOrderPaymentArrangement(
    arrangement: PurchaseOrderPaymentArrangementLike | null | undefined
): PurchaseOrderPaymentArrangementKind {
    const name = normalizeCommercialLabel(
        arrangement?.payment_type_name ?? arrangement?.payment_name ?? arrangement?.name
    );
    if (/(?:advance|prepay|pre-pay|deposit|down\s*payment)/.test(name)) return "advance";
    if (/(?:refund|reimburse|return)/.test(name)) return "refund";
    if (/(?:installment|instalment|milestone|scheduled)/.test(name)) return "installment";
    if (/(?:partial|split|balance)/.test(name)) return "partial";
    if (/(?:full|upon\s*delivery|on\s*delivery|due\s*date|cash)/.test(name)) return "full";

    switch (Number(arrangement?.id)) {
        case 1: return "advance";
        case 2: return "partial";
        case 3: return "full";
        case 4: return "refund";
        case 5: return "installment";
        default: return "unknown";
    }
}

export function filterPurchaseOrderPaymentArrangements<T extends PurchaseOrderPaymentArrangementLike>(
    term: PurchaseOrderPaymentTermLike | null | undefined,
    arrangements: readonly T[]
): T[] {
    const termKind = classifyPurchaseOrderPaymentTerm(term);
    if (termKind === "unknown") return [...arrangements];

    const allowed = PAYMENT_ARRANGEMENTS_BY_TERM[termKind];
    const filtered = arrangements
        .filter(arrangement => allowed.includes(classifyPurchaseOrderPaymentArrangement(arrangement)))
        .sort((left, right) =>
            allowed.indexOf(classifyPurchaseOrderPaymentArrangement(left))
            - allowed.indexOf(classifyPurchaseOrderPaymentArrangement(right))
        );
    return filtered.length > 0 ? filtered : [...arrangements];
}

export function defaultPurchaseOrderPaymentArrangementId(
    term: PurchaseOrderPaymentTermLike | null | undefined,
    arrangements: readonly PurchaseOrderPaymentArrangementLike[]
): number | null {
    const termKind = classifyPurchaseOrderPaymentTerm(term);
    if (termKind === "unknown") return null;

    const options = filterPurchaseOrderPaymentArrangements(term, arrangements);
    if (options.length === 0) return null;

    const preferredKind: PurchaseOrderPaymentArrangementKind = termKind === "advance-split"
        ? "partial"
        : termKind === "advance"
            ? "advance"
            : "full";
    const preferred = options.find(option => classifyPurchaseOrderPaymentArrangement(option) === preferredKind);
    return Number((preferred || options[0]).id);
}
