import type {
    LeadTimeMode,
    NormalizedPoLine,
    NormalizedQuarantineDisposition,
    NormalizedReceipt,
    NormalizedSupplierMemo,
    ReportingPeriod,
    SupplierKpiAlert,
    SupplierKpiDataException,
    SupplierKpiFilters,
    SupplierKpiPolicyConfig,
    SupplierKpiRow,
    SupplierKpiStatus,
    SupplierMasterItem,
    SupplierMonthlyHistoryPoint,
    SupplierTendency,
    KpiSummaryMetrics
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseDateSafe(value: string | null | undefined): Date | null {
    if (!value) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const dateOnly = trimmed.includes("T") ? trimmed.split("T")[0] : trimmed.split(" ")[0];
    const parts = dateOnly.split("-").map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
        const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
        if (!Number.isNaN(d.getTime())) return d;
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDisplayDate(value: string | null | undefined, fallback = "—"): string {
    const parsed = parseDateSafe(value);
    if (!parsed) return fallback;
    const mm = String(parsed.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getUTCDate()).padStart(2, "0");
    const yyyy = parsed.getUTCFullYear();
    return `${mm}-${dd}-${yyyy}`;
}

export function formatPhtTime(iso: string | null | undefined): string {
    if (!iso) return "—";
    try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return "—";
        const timeStr = new Intl.DateTimeFormat("en-US", {
            timeZone: "Asia/Manila",
            hour: "2-digit",
            minute: "2-digit",
            hour12: true
        }).format(d);
        return `${timeStr} PHT (UTC+8)`;
    } catch {
        return "—";
    }
}

export function diffDays(start: Date, end: Date, mode: LeadTimeMode): number {
    const startUtc = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
    const endUtc = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
    const calendarDays = Math.round((endUtc - startUtc) / 86_400_000);
    if (mode === "calendar" || calendarDays <= 0) {
        return calendarDays;
    }

    let workingDays = 0;
    const cursor = new Date(startUtc);
    for (let i = 0; i < calendarDays; i += 1) {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        const day = cursor.getUTCDay();
        if (day !== 0 && day !== 6) {
            workingDays += 1;
        }
    }
    return workingDays;
}

export function getPeriodBounds(period: ReportingPeriod, referenceDate: Date = new Date()): {
    start: Date | null;
    end: Date;
    priorStart: Date | null;
    priorEnd: Date | null;
    label: string;
} {
    const end = new Date(
        Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate(), 23, 59, 59)
    );
    const year = end.getUTCFullYear();

    if (period === "all") {
        return { start: null, end, priorStart: null, priorEnd: null, label: "All Time" };
    }

    if (period === "30d") {
        const start = new Date(end.getTime() - 30 * 86_400_000);
        const priorEnd = new Date(start.getTime() - 1);
        const priorStart = new Date(priorEnd.getTime() - 30 * 86_400_000);
        return { start, end, priorStart, priorEnd, label: "Last 30 Days" };
    }

    if (period === "90d") {
        const start = new Date(end.getTime() - 90 * 86_400_000);
        const priorEnd = new Date(start.getTime() - 1);
        const priorStart = new Date(priorEnd.getTime() - 90 * 86_400_000);
        return { start, end, priorStart, priorEnd, label: "Last 90 Days" };
    }

    if (period === "ytd") {
        const start = new Date(Date.UTC(year, 0, 1));
        const priorStart = new Date(Date.UTC(year - 1, 0, 1));
        const priorEnd = new Date(Date.UTC(year - 1, end.getUTCMonth(), end.getUTCDate(), 23, 59, 59));
        return { start, end, priorStart, priorEnd, label: `YTD ${year}` };
    }

    if (period === "q4") {
        const start = new Date(Date.UTC(year, 9, 1));
        const qEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
        const priorStart = new Date(Date.UTC(year, 6, 1));
        const priorEnd = new Date(Date.UTC(year, 8, 30, 23, 59, 59));
        return { start, end: qEnd, priorStart, priorEnd, label: `Q4 ${year}` };
    }

    if (period === "q3") {
        const start = new Date(Date.UTC(year, 6, 1));
        const qEnd = new Date(Date.UTC(year, 8, 30, 23, 59, 59));
        const priorStart = new Date(Date.UTC(year, 3, 1));
        const priorEnd = new Date(Date.UTC(year, 5, 30, 23, 59, 59));
        return { start, end: qEnd, priorStart, priorEnd, label: `Q3 ${year}` };
    }

    // Default: Last 12 months
    const start = new Date(Date.UTC(year - 1, end.getUTCMonth(), end.getUTCDate()));
    const priorEnd = new Date(start.getTime() - 1);
    const priorStart = new Date(Date.UTC(year - 2, end.getUTCMonth(), end.getUTCDate()));
    return { start, end, priorStart, priorEnd, label: "Last 12 Months" };
}

function isWithinRange(d: Date | null, start: Date | null, end: Date | null): boolean {
    if (!d) return false;
    if (start && d.getTime() < start.getTime()) return false;
    if (end && d.getTime() > end.getTime()) return false;
    return true;
}

function getMonthKey(d: Date): string {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
}

function formatMonthLabel(monthKey: string): string {
    const [yStr, mStr] = monthKey.split("-");
    const mIdx = Number(mStr) - 1;
    const shortYear = yStr ? yStr.slice(-2) : "";
    return `${MONTH_SHORT[mIdx] || mStr} '${shortYear}`;
}

export function normalizeLeadTimeScore(actualDays: number | null, targetDays: number): number | null {
    if (actualDays === null || !Number.isFinite(actualDays)) return null;
    const safeTarget = Math.max(1, targetDays);
    if (actualDays <= safeTarget) return 100;
    const overageRatio = (actualDays - safeTarget) / safeTarget;
    return Math.max(0, Math.min(100, Math.round((100 - overageRatio * 50) * 10) / 10));
}

export function computeWeightedKpiScore(
    leadTimeScore: number | null,
    fulfillmentPct: number | null,
    otdPct: number | null,
    qualityPct: number | null,
    policy: SupplierKpiPolicyConfig
): number | null {
    // Require at least 2 of the 3 core delivery KPIs (Lead Time, Fulfillment, OTD)
    // so suppliers missing delivery/PO data do not receive a 100.0 score from Quality alone.
    const coreDeliveryPresent = [leadTimeScore, fulfillmentPct, otdPct].filter((v) => v !== null).length;
    if (coreDeliveryPresent < 2) return null;

    const components: { value: number; weight: number }[] = [];
    if (leadTimeScore !== null) components.push({ value: leadTimeScore, weight: policy.weights.leadTime });
    if (fulfillmentPct !== null) components.push({ value: Math.min(100, fulfillmentPct), weight: policy.weights.fulfillment });
    if (otdPct !== null) components.push({ value: Math.min(100, otdPct), weight: policy.weights.otd });
    if (qualityPct !== null) components.push({ value: Math.min(100, qualityPct), weight: policy.weights.quality });

    if (components.length === 0) return null;
    const totalWeight = components.reduce((sum, c) => sum + c.weight, 0);
    if (totalWeight <= 0) return null;

    const weighted = components.reduce((sum, c) => sum + c.value * (c.weight / totalWeight), 0);
    return Math.round(weighted * 10) / 10;
}

export function classifyTendency(
    currentScore: number | null,
    priorScore: number | null,
    tolerance: number
): SupplierTendency {
    if (currentScore === null || priorScore === null) return "Unrated";
    const delta = currentScore - priorScore;
    if (delta > tolerance) return "Improving";
    if (delta < -tolerance) return "Declining";
    return "Stable";
}

export function classifySupplierStatus(params: {
    score: number | null;
    tendency: SupplierTendency;
    hasCriticalException: boolean;
    openQuarantineCount: number;
    exceptionCount: number;
    policy: SupplierKpiPolicyConfig;
}): SupplierKpiStatus {
    const { score, tendency, hasCriticalException, openQuarantineCount, exceptionCount, policy } = params;
    if (score === null) return "Unrated";
    if (score < policy.thresholds.watchlistMin || hasCriticalException) return "At Risk";
    if (
        score < policy.thresholds.preferredMin ||
        tendency === "Declining" ||
        openQuarantineCount > 0 ||
        exceptionCount > 0
    ) {
        return "Watchlist";
    }
    return "Preferred";
}

function buildTrailingMonthKeys(referenceDate: Date, count = 12): string[] {
    const keys: string[] = [];
    const baseYear = referenceDate.getUTCFullYear();
    const baseMonth = referenceDate.getUTCMonth();
    for (let i = count - 1; i >= 0; i -= 1) {
        const d = new Date(Date.UTC(baseYear, baseMonth - i, 1));
        keys.push(getMonthKey(d));
    }
    return keys;
}

interface PeriodSnapshot {
    avgLeadTimeDays: number | null;
    fulfillmentPct: number | null;
    otdPct: number | null;
    qualityPct: number | null;
    score: number | null;
}

function computeSupplierSnapshot(
    poLines: NormalizedPoLine[],
    receipts: NormalizedReceipt[],
    leadTimeTargetDays: number,
    leadTimeMode: LeadTimeMode,
    policy: SupplierKpiPolicyConfig
): PeriodSnapshot {
    const poById = new Map<number, NormalizedPoLine>();
    for (const line of poLines) {
        if (!poById.has(line.poId)) {
            poById.set(line.poId, line);
        }
    }

    const leadTimes: number[] = [];
    let totalReceived = 0;
    let totalAccepted = 0;

    const receiptsByLine = new Map<number, NormalizedReceipt[]>();
    const receiptsByPoProduct = new Map<string, NormalizedReceipt[]>();

    for (const r of receipts) {
        totalReceived += r.receivedQuantity;
        totalAccepted += r.acceptedQuantity;

        if (r.poLineId) {
            const arr = receiptsByLine.get(r.poLineId) || [];
            arr.push(r);
            receiptsByLine.set(r.poLineId, arr);
        } else {
            const key = `${r.poId}:${r.productId}`;
            const arr = receiptsByPoProduct.get(key) || [];
            arr.push(r);
            receiptsByPoProduct.set(key, arr);
        }

        const poMeta = poById.get(r.poId);
        const startDate = parseDateSafe(poMeta?.dateApproved || poMeta?.dateEncoded);
        const endDate = parseDateSafe(r.receiptDate);
        if (startDate && endDate) {
            const days = diffDays(startDate, endDate, leadTimeMode);
            if (days >= 0) {
                leadTimes.push(days);
            }
        }
    }

    let totalOrdered = 0;
    let cumulativeAcceptedForOrdered = 0;
    let otdEligibleLines = 0;
    let otdOnTimeLines = 0;

    for (const line of poLines) {
        if (line.isUnlisted || line.orderedQuantity <= 0) continue;
        totalOrdered += line.orderedQuantity;

        const lineReceipts =
            receiptsByLine.get(line.poLineId) ||
            receiptsByPoProduct.get(`${line.poId}:${line.productId}`) ||
            [];

        const lineAccepted = lineReceipts.reduce((sum, r) => sum + r.acceptedQuantity, 0);
        cumulativeAcceptedForOrdered += Math.min(line.orderedQuantity, lineAccepted);

        const requiredDate = parseDateSafe(line.requiredDeliveryDate);
        if (requiredDate && lineReceipts.length > 0) {
            otdEligibleLines += 1;
            const latestReceiptDate = lineReceipts
                .map((r) => parseDateSafe(r.receiptDate))
                .filter((d): d is Date => d !== null)
                .sort((a, b) => b.getTime() - a.getTime())[0];

            if (latestReceiptDate && latestReceiptDate.getTime() <= requiredDate.getTime()) {
                otdOnTimeLines += 1;
            }
        }
    }

    const avgLeadTimeDays =
        leadTimes.length > 0
            ? Math.round((leadTimes.reduce((sum, d) => sum + d, 0) / leadTimes.length) * 10) / 10
            : null;

    const fulfillmentPct =
        totalOrdered > 0
            ? Math.round((cumulativeAcceptedForOrdered / totalOrdered) * 1000) / 10
            : null;

    const otdPct =
        otdEligibleLines > 0
            ? Math.round((otdOnTimeLines / otdEligibleLines) * 1000) / 10
            : null;

    const qualityPct =
        totalReceived > 0
            ? Math.round((totalAccepted / totalReceived) * 1000) / 10
            : null;

    const leadTimeScore = normalizeLeadTimeScore(avgLeadTimeDays, leadTimeTargetDays);
    const score = computeWeightedKpiScore(leadTimeScore, fulfillmentPct, otdPct, qualityPct, policy);

    return { avgLeadTimeDays, fulfillmentPct, otdPct, qualityPct, score };
}

export function computeSupplierKpiEngine(params: {
    suppliers: SupplierMasterItem[];
    poLines: NormalizedPoLine[];
    receipts: NormalizedReceipt[];
    quarantines: NormalizedQuarantineDisposition[];
    memos: NormalizedSupplierMemo[];
    filters: SupplierKpiFilters;
    policy: SupplierKpiPolicyConfig;
    referenceDate?: Date;
}): {
    rows: SupplierKpiRow[];
    summary: KpiSummaryMetrics;
    trendSeries: SupplierMonthlyHistoryPoint[];
    alerts: SupplierKpiAlert[];
    exceptions: SupplierKpiDataException[];
    filteredPoLines: NormalizedPoLine[];
    filteredReceipts: NormalizedReceipt[];
} {
    const {
        suppliers,
        poLines,
        receipts,
        quarantines,
        memos,
        filters,
        policy,
        referenceDate = new Date()
    } = params;

    const { start, end, priorStart, priorEnd } = getPeriodBounds(filters.period, referenceDate);
    const branchIdNum = filters.branchId !== "all" ? Number(filters.branchId) : null;

    // 1. Pre-filter suppliers by master-level attributes (origin scope, country, supplier type)
    const supplierMap = new Map<number, SupplierMasterItem>(suppliers.map((s) => [s.id, s]));

    // 2. Filter PO lines & receipts by branch, item category, and reporting period
    const matchesOrgAndItem = (branchId: number | null, itemCategory: string): boolean => {
        if (branchIdNum !== null && branchId !== branchIdNum) return false;
        if (filters.itemCategory !== "all" && itemCategory !== filters.itemCategory) return false;
        return true;
    };

    const scopedPoLines = poLines.filter((line) => matchesOrgAndItem(line.branchId, line.itemCategory));
    const scopedReceipts = receipts.filter((r) => matchesOrgAndItem(r.branchId, r.itemCategory));

    const periodPoLines = scopedPoLines.filter((line) => {
        const d = parseDateSafe(line.dateApproved || line.dateEncoded);
        return filters.period === "all" ? true : isWithinRange(d, start, end);
    });

    const periodReceipts = scopedReceipts.filter((r) => {
        const d = parseDateSafe(r.receiptDate);
        return filters.period === "all" ? true : isWithinRange(d, start, end);
    });

    const priorPoLines =
        priorStart && priorEnd
            ? scopedPoLines.filter((line) =>
                  isWithinRange(parseDateSafe(line.dateApproved || line.dateEncoded), priorStart, priorEnd)
              )
            : [];

    const priorReceipts =
        priorStart && priorEnd
            ? scopedReceipts.filter((r) => isWithinRange(parseDateSafe(r.receiptDate), priorStart, priorEnd))
            : [];

    // Group by supplier
    const poLinesBySupplier = new Map<number, NormalizedPoLine[]>();
    for (const line of periodPoLines) {
        const arr = poLinesBySupplier.get(line.supplierId) || [];
        arr.push(line);
        poLinesBySupplier.set(line.supplierId, arr);
    }

    const receiptsBySupplier = new Map<number, NormalizedReceipt[]>();
    for (const r of periodReceipts) {
        const arr = receiptsBySupplier.get(r.supplierId) || [];
        arr.push(r);
        receiptsBySupplier.set(r.supplierId, arr);
    }

    const priorPoBySupplier = new Map<number, NormalizedPoLine[]>();
    for (const line of priorPoLines) {
        const arr = priorPoBySupplier.get(line.supplierId) || [];
        arr.push(line);
        priorPoBySupplier.set(line.supplierId, arr);
    }

    const priorReceiptsBySupplier = new Map<number, NormalizedReceipt[]>();
    for (const r of priorReceipts) {
        const arr = priorReceiptsBySupplier.get(r.supplierId) || [];
        arr.push(r);
        priorReceiptsBySupplier.set(r.supplierId, arr);
    }

    const quarantinesBySupplier = new Map<number, NormalizedQuarantineDisposition[]>();
    for (const q of quarantines) {
        if (branchIdNum !== null && q.branchId !== branchIdNum) continue;
        const arr = quarantinesBySupplier.get(q.supplierId) || [];
        arr.push(q);
        quarantinesBySupplier.set(q.supplierId, arr);
    }

    const memosBySupplier = new Map<number, NormalizedSupplierMemo[]>();
    for (const m of memos) {
        const arr = memosBySupplier.get(m.supplierId) || [];
        arr.push(m);
        memosBySupplier.set(m.supplierId, arr);
    }

    // All-time scoped by supplier for 12-month history & rolling 3m tendency
    const allScopedPoBySupplier = new Map<number, NormalizedPoLine[]>();
    for (const line of scopedPoLines) {
        const arr = allScopedPoBySupplier.get(line.supplierId) || [];
        arr.push(line);
        allScopedPoBySupplier.set(line.supplierId, arr);
    }

    const allScopedReceiptsBySupplier = new Map<number, NormalizedReceipt[]>();
    for (const r of scopedReceipts) {
        const arr = allScopedReceiptsBySupplier.get(r.supplierId) || [];
        arr.push(r);
        allScopedReceiptsBySupplier.set(r.supplierId, arr);
    }

    const monthKeys = buildTrailingMonthKeys(referenceDate, 12);
    const todayUtc = Date.UTC(
        referenceDate.getUTCFullYear(),
        referenceDate.getUTCMonth(),
        referenceDate.getUTCDate()
    );

    const exceptions: SupplierKpiDataException[] = [];
    const alerts: SupplierKpiAlert[] = [];
    const allRows: SupplierKpiRow[] = [];

    for (const supplier of suppliers) {
        const sLines = poLinesBySupplier.get(supplier.id) || [];
        const sReceipts = receiptsBySupplier.get(supplier.id) || [];
        const sQuarantines = quarantinesBySupplier.get(supplier.id) || [];
        const sMemos = memosBySupplier.get(supplier.id) || [];

        // Exclude blank/empty suppliers that have zero PO and zero receipt records in the active scope
        if (sLines.length === 0 && sReceipts.length === 0) {
            continue;
        }

        // Apply supplier-level filters
        if (filters.supplierType !== "all" && supplier.supplierType !== filters.supplierType) continue;
        if (filters.originScope === "domestic" && supplier.isForeign) continue;
        if (filters.originScope === "imported" && !supplier.isForeign) continue;
        if (filters.country !== "all" && supplier.country !== filters.country) continue;

        const searchQ = filters.search.trim().toLowerCase();
        const itemCategorySet = new Set<string>();
        const matchesSearch =
            searchQ.length === 0 ||
            supplier.name.toLowerCase().includes(searchQ) ||
            Boolean(supplier.shortcut && supplier.shortcut.toLowerCase().includes(searchQ));

        if (!matchesSearch) continue;

        for (const line of sLines) {
            if (line.itemCategory) itemCategorySet.add(line.itemCategory);
        }

        const leadTimeTargetDays = supplier.isForeign
            ? policy.targets.leadTimeDaysImported
            : policy.targets.leadTimeDaysDomestic;

        // Data quality exceptions for this supplier
        const supplierExceptions: SupplierKpiDataException[] = [];
        if (!supplier.isOriginVerified) {
            supplierExceptions.push({
                id: `ex-origin-${supplier.id}`,
                supplierId: supplier.id,
                supplierName: supplier.name,
                poNo: null,
                category: "Unverified Origin",
                severity: "warning",
                message: "Supplier country is blank or unverified in Supplier Master."
            });
        }

        const poMetaMap = new Map<number, NormalizedPoLine>();
        const uniquePoIds = new Set<number>();
        const openPoIds = new Set<number>();
        const overduePoIds = new Set<number>();
        const pendingDueDatePoIds = new Set<number>();
        const missingPromisedPoIds = new Set<number>();
        const missingApprovalPoIds = new Set<number>();

        for (const line of sLines) {
            uniquePoIds.add(line.poId);
            if (!poMetaMap.has(line.poId)) poMetaMap.set(line.poId, line);

            // Open PO check: status != Received (6)
            if (line.inventoryStatus !== 6) {
                openPoIds.add(line.poId);
                const reqDate = parseDateSafe(line.requiredDeliveryDate);
                if (!reqDate) {
                    pendingDueDatePoIds.add(line.poId);
                } else if (reqDate.getTime() < todayUtc) {
                    overduePoIds.add(line.poId);
                }
            }

            if (!line.requiredDeliveryDate && !missingPromisedPoIds.has(line.poId)) {
                missingPromisedPoIds.add(line.poId);
                supplierExceptions.push({
                    id: `ex-promised-${line.poId}`,
                    supplierId: supplier.id,
                    supplierName: supplier.name,
                    poNo: line.poNo,
                    category: "Missing Promised Date",
                    severity: "warning",
                    message: `${line.poNo} is missing a required delivery date.`
                });
            }

            if (!line.dateApproved && !missingApprovalPoIds.has(line.poId)) {
                missingApprovalPoIds.add(line.poId);
                supplierExceptions.push({
                    id: `ex-approval-${line.poId}`,
                    supplierId: supplier.id,
                    supplierName: supplier.name,
                    poNo: line.poNo,
                    category: "Missing Approval Date",
                    severity: "warning",
                    message: `${line.poNo} is missing a PO approval date; encoded date used as fallback.`
                });
            }
        }

        for (const r of sReceipts) {
            const poMeta = poMetaMap.get(r.poId);
            const rDate = parseDateSafe(r.receiptDate);
            if (!rDate) {
                supplierExceptions.push({
                    id: `ex-rdate-${r.receiptId}`,
                    supplierId: supplier.id,
                    supplierName: supplier.name,
                    poNo: r.poNo,
                    category: "Missing Receipt Date",
                    severity: "warning",
                    message: `Receipt #${r.receiptNo || r.receiptId} on ${r.poNo} is missing a receipt date.`
                });
                continue;
            }
            const startDate = parseDateSafe(poMeta?.dateApproved || poMeta?.dateEncoded);
            if (startDate && diffDays(startDate, rDate, "calendar") < 0) {
                supplierExceptions.push({
                    id: `ex-neglead-${r.receiptId}`,
                    supplierId: supplier.id,
                    supplierName: supplier.name,
                    poNo: r.poNo,
                    category: "Receipt Before Approval",
                    severity: "critical",
                    message: `Receipt #${r.receiptNo || r.receiptId} (${formatDisplayDate(r.receiptDate)}) is earlier than PO approval date (${formatDisplayDate(poMeta?.dateApproved || poMeta?.dateEncoded)}).`
                });
            }
        }

        const currentSnap = computeSupplierSnapshot(
            sLines,
            sReceipts,
            leadTimeTargetDays,
            filters.leadTimeMode,
            policy
        );

        const priorSnap = computeSupplierSnapshot(
            priorPoBySupplier.get(supplier.id) || [],
            priorReceiptsBySupplier.get(supplier.id) || [],
            leadTimeTargetDays,
            filters.leadTimeMode,
            policy
        );

        // Build 12-month history for this supplier
        const sAllPo = allScopedPoBySupplier.get(supplier.id) || [];
        const sAllRec = allScopedReceiptsBySupplier.get(supplier.id) || [];
        const monthlyHistory: SupplierMonthlyHistoryPoint[] = monthKeys.map((mk) => {
            const mLines = sAllPo.filter((l) => {
                const d = parseDateSafe(l.dateApproved || l.dateEncoded);
                return d ? getMonthKey(d) === mk : false;
            });
            const mRecs = sAllRec.filter((r) => {
                const d = parseDateSafe(r.receiptDate);
                return d ? getMonthKey(d) === mk : false;
            });
            const snap = computeSupplierSnapshot(
                mLines.length > 0 ? mLines : sAllPo.filter((l) => mRecs.some((r) => r.poId === l.poId)),
                mRecs,
                leadTimeTargetDays,
                filters.leadTimeMode,
                policy
            );
            return {
                monthKey: mk,
                monthLabel: formatMonthLabel(mk),
                score: snap.score,
                leadTimeDays: snap.avgLeadTimeDays,
                fulfillmentPct: snap.fulfillmentPct,
                otdPct: snap.otdPct,
                targetScore: policy.targets.scoreTarget,
                receiptCount: mRecs.length
            };
        });

        // Tendency calculation:
        // 1. Both fixed 3-month calendar windows have data -> compare recent 3m vs prior 3m
        // 2. Sparse/non-recent activity with >= 2 active months -> compare consecutive active-month windows chronologically
        // 3. Fewer than 2 active months -> compare current period vs prior period (or Unrated if unavailable)
        const recent3Scores = monthlyHistory
            .slice(-3)
            .map((m) => m.score)
            .filter((v): v is number => v !== null);
        const prev3Scores = monthlyHistory
            .slice(-6, -3)
            .map((m) => m.score)
            .filter((v): v is number => v !== null);
        const activeScores = monthlyHistory
            .map((m) => m.score)
            .filter((v): v is number => v !== null);

        const mean = (nums: number[]): number =>
            nums.reduce((a, b) => a + b, 0) / nums.length;

        let rollingRecent: number | null = null;
        let rollingPrior: number | null = null;

        if (recent3Scores.length > 0 && prev3Scores.length > 0) {
            rollingRecent = mean(recent3Scores);
            rollingPrior = mean(prev3Scores);
        } else if (activeScores.length >= 2) {
            const windowSize = Math.min(3, Math.floor(activeScores.length / 2));
            rollingRecent = mean(activeScores.slice(-windowSize));
            rollingPrior = mean(activeScores.slice(-windowSize * 2, -windowSize));
        } else if (currentSnap.score !== null && priorSnap.score !== null) {
            rollingRecent = currentSnap.score;
            rollingPrior = priorSnap.score;
        }

        const tendency = classifyTendency(
            rollingRecent,
            rollingPrior,
            policy.thresholds.tendencyTolerance
        );

        const openQuarantineCount = sQuarantines.filter((q) => q.isOpen).length;
        const hasCriticalException =
            supplierExceptions.some((e) => e.severity === "critical") || overduePoIds.size >= 2;

        const missingKpiMetrics: string[] = [];
        if (currentSnap.avgLeadTimeDays === null) missingKpiMetrics.push("Lead Time");
        if (currentSnap.fulfillmentPct === null) missingKpiMetrics.push("Fulfillment");
        if (currentSnap.otdPct === null) missingKpiMetrics.push("OTD");
        if (currentSnap.qualityPct === null) missingKpiMetrics.push("Quality");

        const effectiveScore = uniquePoIds.size > 0 ? currentSnap.score : null;
        const hasIncompleteData = missingKpiMetrics.length > 0;

        const status = classifySupplierStatus({
            score: effectiveScore,
            tendency,
            hasCriticalException,
            openQuarantineCount,
            exceptionCount: supplierExceptions.length,
            policy
        });

        // Build clear human-readable status reason for UI tooltips
        let statusReason = "Meets preferred threshold with no open exceptions.";
        if (status === "Unrated") {
            statusReason =
                uniquePoIds.size === 0
                    ? "Insufficient PO data in the selected period."
                    : `Insufficient core delivery data (missing ${missingKpiMetrics.join(", ")}).`;
        } else if (status === "At Risk") {
            const reasons: string[] = [];
            if (effectiveScore !== null && effectiveScore < policy.thresholds.watchlistMin) {
                reasons.push(`KPI score below ${policy.thresholds.watchlistMin}`);
            }
            if (overduePoIds.size >= 2) {
                reasons.push(`${overduePoIds.size} overdue open POs`);
            }
            if (supplierExceptions.some((e) => e.severity === "critical")) {
                reasons.push("critical data exception");
            }
            statusReason = `At Risk: ${reasons.join("; ") || "critical breach"}.`;
        } else if (status === "Watchlist") {
            const reasons: string[] = [];
            if (effectiveScore !== null && effectiveScore < policy.thresholds.preferredMin) {
                reasons.push(`KPI score between ${policy.thresholds.watchlistMin} and ${policy.thresholds.preferredMin - 0.1}`);
            }
            if (tendency === "Declining") reasons.push("declining tendency");
            if (openQuarantineCount > 0) reasons.push(`${openQuarantineCount} open quarantine disposition(s)`);
            if (supplierExceptions.length > 0) {
                reasons.push(`${supplierExceptions.length} data quality exception${supplierExceptions.length === 1 ? "" : "s"}`);
            }
            statusReason = `Watchlist: ${reasons.join("; ")}.`;
        }

        // Apply post-calculation filters (status & tendency)
        if (filters.status !== "all" && status !== filters.status) continue;
        if (filters.tendency !== "all" && tendency !== filters.tendency) continue;

        const orderedQty = sLines.reduce((sum, l) => sum + (l.isUnlisted ? 0 : l.orderedQuantity), 0);
        const receivedQty = sReceipts.reduce((sum, r) => sum + r.receivedQuantity, 0);
        const acceptedQty = sReceipts.reduce((sum, r) => sum + r.acceptedQuantity, 0);
        const rejectedQty = sReceipts.reduce((sum, r) => sum + r.rejectedQuantity, 0);
        const quarantinedQty = sReceipts.reduce((sum, r) => sum + r.quarantinedQuantity, 0);
        const totalPoValue = sLines.reduce((sum, l) => sum + l.lineTotalAmount, 0);
        const memoTotalAmount = sMemos.reduce((sum, m) => sum + m.amount, 0);

        const lastReceiptDate =
            sReceipts
                .map((r) => r.receiptDate)
                .filter((d): d is string => Boolean(d))
                .sort((a, b) => (a < b ? 1 : -1))[0] || null;

        const categories = Array.from(itemCategorySet).sort();

        const row: SupplierKpiRow = {
            supplierId: supplier.id,
            supplierName: supplier.name,
            supplierShortcut: supplier.shortcut,
            origin: supplier.country,
            isOriginVerified: supplier.isOriginVerified,
            isForeign: supplier.isForeign,
            supplierType: supplier.supplierType,
            primaryItemCategory: categories[0] || supplier.supplierType || "General",
            itemCategories: categories,
            avgLeadTimeDays: currentSnap.avgLeadTimeDays,
            leadTimeTargetDays,
            leadTimeScore: normalizeLeadTimeScore(currentSnap.avgLeadTimeDays, leadTimeTargetDays),
            fulfillmentPct: currentSnap.fulfillmentPct,
            otdPct: currentSnap.otdPct,
            qualityPct: currentSnap.qualityPct,
            kpiScore: effectiveScore,
            priorScore: rollingPrior !== null ? Math.round(rollingPrior * 10) / 10 : null,
            scoreDelta:
                rollingRecent !== null && rollingPrior !== null
                    ? Math.round((rollingRecent - rollingPrior) * 10) / 10
                    : null,
            tendency,
            status,
            statusReason,
            hasIncompleteData,
            missingKpiMetrics,
            eligiblePoCount: uniquePoIds.size,
            openPoCount: openPoIds.size,
            overduePoCount: overduePoIds.size,
            pendingDueDatePoCount: pendingDueDatePoIds.size,
            receiptCount: sReceipts.length,
            orderedQty,
            receivedQty,
            acceptedQty,
            rejectedQty,
            quarantinedQty,
            totalPoValue,
            openQuarantineCount,
            memoCount: sMemos.length,
            memoTotalAmount,
            exceptionCount: supplierExceptions.length,
            hasCriticalException,
            lastReceiptDate,
            monthlyHistory
        };

        allRows.push(row);
        exceptions.push(...supplierExceptions);

        // Emit operational alerts (Section 8)
        if (row.avgLeadTimeDays !== null && row.avgLeadTimeDays > row.leadTimeTargetDays) {
            alerts.push({
                id: `al-lead-${supplier.id}`,
                type: "Lead-Time Breach",
                severity: row.avgLeadTimeDays > row.leadTimeTargetDays * 1.5 ? "critical" : "warning",
                supplierId: supplier.id,
                supplierName: supplier.name,
                metricValue: `${row.avgLeadTimeDays.toFixed(1)}d vs ${row.leadTimeTargetDays}d target`,
                description: `Average lead time exceeds target by ${(row.avgLeadTimeDays - row.leadTimeTargetDays).toFixed(1)} days.`,
                recipient: "Buyer & Supplier Owner"
            });
        }
        if (row.fulfillmentPct !== null && row.fulfillmentPct < policy.targets.fulfillmentPct) {
            alerts.push({
                id: `al-fill-${supplier.id}`,
                type: "Low Fulfillment",
                severity: row.fulfillmentPct < 90 ? "critical" : "warning",
                supplierId: supplier.id,
                supplierName: supplier.name,
                metricValue: `${row.fulfillmentPct.toFixed(1)}% (Target ≥${policy.targets.fulfillmentPct}%)`,
                description: `Accepted quantity fulfillment is below the ${policy.targets.fulfillmentPct}% policy threshold.`,
                recipient: "Buyer, Warehouse & Supplier Owner"
            });
        }
        if (row.tendency === "Declining") {
            alerts.push({
                id: `al-trend-${supplier.id}`,
                type: "Declining Tendency",
                severity: "warning",
                supplierId: supplier.id,
                supplierName: supplier.name,
                metricValue: `${row.scoreDelta !== null ? `${row.scoreDelta.toFixed(1)} pts` : "Declining"}`,
                description: "Rolling supplier KPI score declined beyond configured tolerance.",
                recipient: "Procurement Head & Supplier Owner"
            });
        }
        if (row.overduePoCount > 0) {
            alerts.push({
                id: `al-overdue-${supplier.id}`,
                type: "Critical Supply Risk",
                severity: "critical",
                supplierId: supplier.id,
                supplierName: supplier.name,
                metricValue: `${row.overduePoCount} overdue PO${row.overduePoCount > 1 ? "s" : ""}`,
                description: "Open purchase orders have passed their required delivery date.",
                recipient: "Procurement, Planning & Production"
            });
        }
    }

    // Sort rows: rated suppliers by KPI score descending, tie-breaking by total transaction activity, then alphabetically
    allRows.sort((a, b) => {
        if (a.kpiScore !== null && b.kpiScore !== null && b.kpiScore !== a.kpiScore) {
            return b.kpiScore - a.kpiScore;
        }
        if (a.kpiScore !== null && b.kpiScore === null) return -1;
        if (b.kpiScore !== null && a.kpiScore === null) return 1;
        const aActivity = a.eligiblePoCount + a.receiptCount;
        const bActivity = b.eligiblePoCount + b.receiptCount;
        if (bActivity !== aActivity) return bActivity - aActivity;
        return a.supplierName.localeCompare(b.supplierName);
    });

    const visibleSupplierIds = new Set<number>(allRows.map((r) => r.supplierId));
    const filteredPoLines = periodPoLines.filter((l) => visibleSupplierIds.has(l.supplierId));
    const filteredReceipts = periodReceipts.filter((r) => visibleSupplierIds.has(r.supplierId));

    // Aggregate KPI Summary Cards + Prior Period Deltas
    const leadVals = allRows.map((r) => r.avgLeadTimeDays).filter((v): v is number => v !== null);
    const fillVals = allRows.map((r) => r.fulfillmentPct).filter((v): v is number => v !== null);
    const otdVals = allRows.map((r) => r.otdPct).filter((v): v is number => v !== null);

    const avg = (nums: number[]): number | null =>
        nums.length > 0 ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null;

    const avgLeadTimeDays = avg(leadVals);
    const avgFulfillmentPct = avg(fillVals);
    const avgOtdPct = avg(otdVals);

    // Prior period averages across visible suppliers
    const priorLeads: number[] = [];
    const priorFills: number[] = [];
    const priorOtds: number[] = [];
    for (const sid of visibleSupplierIds) {
        const sup = supplierMap.get(sid);
        const target = sup?.isForeign
            ? policy.targets.leadTimeDaysImported
            : policy.targets.leadTimeDaysDomestic;
        const snap = computeSupplierSnapshot(
            priorPoBySupplier.get(sid) || [],
            priorReceiptsBySupplier.get(sid) || [],
            target,
            filters.leadTimeMode,
            policy
        );
        if (snap.avgLeadTimeDays !== null) priorLeads.push(snap.avgLeadTimeDays);
        if (snap.fulfillmentPct !== null) priorFills.push(snap.fulfillmentPct);
        if (snap.otdPct !== null) priorOtds.push(snap.otdPct);
    }

    const priorAvgLead = avg(priorLeads);
    const priorAvgFill = avg(priorFills);
    const priorAvgOtd = avg(priorOtds);

    const summary: KpiSummaryMetrics = {
        avgLeadTimeDays,
        leadTimeDeltaDays:
            avgLeadTimeDays !== null && priorAvgLead !== null
                ? Math.round((avgLeadTimeDays - priorAvgLead) * 10) / 10
                : null,
        avgFulfillmentPct,
        fulfillmentDeltaPct:
            avgFulfillmentPct !== null && priorAvgFill !== null
                ? Math.round((avgFulfillmentPct - priorAvgFill) * 10) / 10
                : null,
        avgOtdPct,
        otdDeltaPct:
            avgOtdPct !== null && priorAvgOtd !== null
                ? Math.round((avgOtdPct - priorAvgOtd) * 10) / 10
                : null,
        improvingCount: allRows.filter((r) => r.tendency === "Improving").length,
        decliningCount: allRows.filter((r) => r.tendency === "Declining").length,
        atRiskCount: allRows.filter((r) => r.status === "At Risk").length,
        preferredCount: allRows.filter((r) => r.status === "Preferred").length,
        watchlistCount: allRows.filter((r) => r.status === "Watchlist").length,
        unratedCount: allRows.filter((r) => r.status === "Unrated").length,
        totalSuppliers: allRows.length,
        ratedSuppliers: allRows.filter((r) => r.kpiScore !== null).length
    };

    // Aggregate 12-month trend series across visible suppliers
    const trendSeries: SupplierMonthlyHistoryPoint[] = monthKeys.map((mk, idx) => {
        const scores: number[] = [];
        const leads: number[] = [];
        const fills: number[] = [];
        const otds: number[] = [];
        let receiptCount = 0;

        for (const r of allRows) {
            const point = r.monthlyHistory[idx];
            if (!point) continue;
            if (point.score !== null) scores.push(point.score);
            if (point.leadTimeDays !== null) leads.push(point.leadTimeDays);
            if (point.fulfillmentPct !== null) fills.push(point.fulfillmentPct);
            if (point.otdPct !== null) otds.push(point.otdPct);
            receiptCount += point.receiptCount;
        }

        return {
            monthKey: mk,
            monthLabel: formatMonthLabel(mk),
            score: avg(scores),
            leadTimeDays: avg(leads),
            fulfillmentPct: avg(fills),
            otdPct: avg(otds),
            targetScore: policy.targets.scoreTarget,
            receiptCount
        };
    });

    return {
        rows: allRows,
        summary,
        trendSeries,
        alerts,
        exceptions,
        filteredPoLines,
        filteredReceipts
    };
}
