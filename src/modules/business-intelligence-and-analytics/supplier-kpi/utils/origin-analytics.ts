import type {
    OriginBreakdownItem,
    OriginMetric,
    SupplierKpiAlert,
    SupplierKpiPolicyConfig,
    SupplierKpiRow
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

export function computeOriginBreakdown(
    rows: SupplierKpiRow[],
    metric: OriginMetric,
    policy: SupplierKpiPolicyConfig
): {
    items: OriginBreakdownItem[];
    concentrationAlerts: SupplierKpiAlert[];
} {
    const map = new Map<
        string,
        {
            country: string;
            isVerified: boolean;
            supplierCount: number;
            receiptQty: number;
            poValue: number;
        }
    >();

    for (const row of rows) {
        const key = row.origin || "Unverified";
        const existing = map.get(key) || {
            country: key,
            isVerified: row.isOriginVerified,
            supplierCount: 0,
            receiptQty: 0,
            poValue: 0
        };
        existing.supplierCount += 1;
        existing.receiptQty += row.receivedQty;
        existing.poValue += row.totalPoValue;
        map.set(key, existing);
    }

    const raw = Array.from(map.values());
    const getMetricValue = (item: (typeof raw)[number]): number => {
        if (metric === "receiptQty") return item.receiptQty;
        if (metric === "poValue") return item.poValue;
        return item.supplierCount;
    };

    const total = raw.reduce((sum, item) => sum + getMetricValue(item), 0);

    const items: OriginBreakdownItem[] = raw
        .map((item) => {
            const val = getMetricValue(item);
            const sharePct = total > 0 ? Math.round((val / total) * 1000) / 10 : 0;
            const isConcentrated =
                raw.length > 1 && sharePct > policy.thresholds.originConcentrationPct;
            return {
                ...item,
                sharePct,
                isConcentrated
            };
        })
        .sort((a, b) => getMetricValue(b) - getMetricValue(a));

    const concentrationAlerts: SupplierKpiAlert[] = items
        .filter((i) => i.isConcentrated)
        .map((i) => ({
            id: `al-conc-${i.country}`,
            type: "Origin Concentration",
            severity: "warning",
            supplierId: null,
            supplierName: i.country,
            metricValue: `${i.sharePct.toFixed(1)}% share`,
            description: `${i.country} exceeds the ${policy.thresholds.originConcentrationPct}% source-of-origin concentration threshold.`,
            recipient: "Procurement Head & Management"
        }));

    return { items, concentrationAlerts };
}
