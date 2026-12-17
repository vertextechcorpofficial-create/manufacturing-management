import { CATEGORY_PREFIX } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.constants";
import type {
    PurchaseRequest,
    PurchaseRequestAdjustment,
    PurchaseRequestLine,
    SparePart,
    SparePartCustody,
    SparePartMovement,
    SparePartReceipt,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import { parseTs } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.helpers";

const DAY_MS = 24 * 60 * 60 * 1000;

export function todayYmd(now = new Date()): string {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function addDaysYmd(baseYmd: string, days: number): string {
    const d = new Date(`${baseYmd}T00:00:00`);
    d.setDate(d.getDate() + days);
    return todayYmd(d);
}

export function daysBetweenYmd(fromYmd: string, toYmd: string): number | null {
    if (!fromYmd || !toYmd) return null;
    const a = Date.parse(`${fromYmd}T00:00:00`);
    const b = Date.parse(`${toYmd}T00:00:00`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.round((b - a) / DAY_MS);
}

export function movementEffect(m: Pick<SparePartMovement, "movementType" | "qty">): number {
    if (m.movementType === "in") return m.qty;
    if (m.movementType === "out") return -m.qty;
    return 0; // memo: used from technician custody, storeroom balance unchanged
}

export function custodyForTechnician(
    partId: number,
    technicianName: string | null | undefined,
    custodyList: SparePartCustody[]
): number {
    if (!technicianName) return 0;
    const row = custodyList.find(
        (c) => c.partId === partId && c.technicianName === technicianName
    );
    return row ? Math.max(0, row.qty) : 0;
}

export function custodyTotalForPart(partId: number, custodyList: SparePartCustody[]): number {
    return custodyList
        .filter((c) => c.partId === partId && c.qty > 0)
        .reduce((sum, c) => sum + c.qty, 0);
}

export function onHandForPart(part: SparePart, custodyList: SparePartCustody[]): number {
    return part.storeroomQty + custodyTotalForPart(part.id, custodyList);
}

export function availableForTechnician(
    part: SparePart,
    technicianName: string | null | undefined,
    custodyList: SparePartCustody[]
): number {
    return part.storeroomQty + custodyForTechnician(part.id, technicianName, custodyList);
}

export function prLineOutstanding(line: Pick<PurchaseRequestLine, "qty" | "receivedQty">): number {
    return Math.max(0, line.qty - line.receivedQty);
}

export function isPrOpen(pr: Pick<PurchaseRequest, "status">): boolean {
    return pr.status === "open" || pr.status === "partial";
}

export function onOrderForPart(partId: number, purchaseRequests: PurchaseRequest[]): number {
    return purchaseRequests
        .filter(isPrOpen)
        .reduce(
            (sum, pr) =>
                sum +
                pr.lines
                    .filter((l) => l.partId === partId)
                    .reduce((s, l) => s + prLineOutstanding(l), 0),
            0
        );
}

export function isPartLowStock(part: SparePart, custodyList: SparePartCustody[]): boolean {
    return onHandForPart(part, custodyList) < part.maintainingLevel;
}

export function toOrderForPart(
    part: SparePart,
    custodyList: SparePartCustody[],
    purchaseRequests: PurchaseRequest[]
): number {
    return Math.max(
        0,
        part.maintainingLevel -
            onHandForPart(part, custodyList) -
            onOrderForPart(part.id, purchaseRequests)
    );
}

export function usedInLastDays(
    partId: number,
    days: number,
    movements: SparePartMovement[],
    nowMs = Date.now()
): number {
    const cutoff = nowMs - days * DAY_MS;
    return movements
        .filter((m) => m.partId === partId && parseTs(m.movedAt) >= cutoff)
        .reduce((sum, m) => {
            if (m.movementKind === "used") return sum + m.qty;
            if (m.movementKind === "returned") return sum - m.qty;
            return sum;
        }, 0);
}

export function buildLedgerForPart(
    partId: number,
    movements: SparePartMovement[]
): Array<SparePartMovement & { balanceAfter: number }> {
    const sorted = movements
        .filter((m) => m.partId === partId)
        .sort((a, b) => parseTs(a.movedAt) - parseTs(b.movedAt) || a.id - b.id);
    let balance = 0;
    return sorted.map((m) => {
        balance += movementEffect(m);
        return { ...m, balanceAfter: balance };
    });
}

export function adjustmentSignedAmount(adj: Pick<PurchaseRequestAdjustment, "amount" | "sign">): number {
    return (adj.sign < 0 ? -1 : 1) * Math.abs(Number(adj.amount) || 0);
}

export function prTotals(
    lines: Array<{ qty: number; unitCost: number }>,
    adjustments: Array<{ amount: number; sign: 1 | -1 }>
): { subtotal: number; fees: number; deductions: number; total: number } {
    const subtotal = lines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.unitCost) || 0), 0);
    const fees = adjustments
        .filter((a) => a.sign > 0)
        .reduce((sum, a) => sum + Math.abs(Number(a.amount) || 0), 0);
    const deductions = adjustments
        .filter((a) => a.sign < 0)
        .reduce((sum, a) => sum + Math.abs(Number(a.amount) || 0), 0);
    return { subtotal, fees, deductions, total: subtotal + fees - deductions };
}

export function lastPurchaseForPart(
    partId: number,
    receipts: SparePartReceipt[]
): { unitCost: number; receivedDate: string; supplierName: string; receiptNo: string } | null {
    let best: {
        unitCost: number;
        receivedDate: string;
        supplierName: string;
        receiptNo: string;
        ts: number;
    } | null = null;

    for (const r of receipts) {
        const ts = parseTs(r.createdAt) || Date.parse(`${r.receivedDate}T00:00:00`) || 0;
        for (const l of r.lines) {
            if (l.partId === partId && (!best || ts > best.ts)) {
                best = {
                    unitCost: l.unitCost,
                    receivedDate: r.receivedDate,
                    supplierName: r.supplierName,
                    receiptNo: r.receiptNo,
                    ts,
                };
            }
        }
    }
    if (!best) return null;
    return {
        unitCost: best.unitCost,
        receivedDate: best.receivedDate,
        supplierName: best.supplierName,
        receiptNo: best.receiptNo,
    };
}

export function suggestItemCode(category: string, existingParts: SparePart[]): string {
    const prefix = CATEGORY_PREFIX[category] || "PRT";
    const usedCodes = new Set(existingParts.map((p) => p.itemCode.toUpperCase()));
    let n = existingParts.filter((p) => p.category === category).length + 1;
    let candidate = `${prefix}-${String(n).padStart(4, "0")}`;
    while (usedCodes.has(candidate)) {
        n += 1;
        candidate = `${prefix}-${String(n).padStart(4, "0")}`;
    }
    return candidate;
}

export function partParticularDefault(part: Pick<SparePart, "name" | "mfrPartNo">): string {
    if (part.mfrPartNo && !part.name.includes(part.mfrPartNo)) {
        return `${part.name} (${part.mfrPartNo})`;
    }
    return part.name;
}

export function formatMoney(amount: number): string {
    return (Number(amount) || 0).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

export function formatDateShortYmd(ymdStr: string | null | undefined): string {
    if (!ymdStr) return "—";
    const d = new Date(`${ymdStr.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(d.getTime())) return ymdStr;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
