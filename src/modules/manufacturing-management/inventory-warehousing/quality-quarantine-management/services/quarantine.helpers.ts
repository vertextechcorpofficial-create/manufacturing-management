import type {
  DispositionType,
  QuarantineStatus,
  QuarantineStockItemRow,
  QuarantineDispositionRow,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

export const OPEN_QUARANTINE_STATUSES: ReadonlySet<QuarantineStatus> = new Set([
  "DRAFT",
  "QUARANTINED",
  "UNDER_INSPECTION",
  "AWAITING_RESULTS",
  "FOR_DISPOSITION_APPROVAL",
  "APPROVED_FOR_RELEASE",
  "APPROVED_FOR_REWORK",
  "APPROVED_FOR_RETURN",
  "APPROVED_FOR_DOWNGRADE",
  "APPROVED_FOR_DISPOSAL",
  "PARTIALLY_DISPOSED",
]);

export const APPROVED_STATUSES: ReadonlySet<QuarantineStatus> = new Set([
  "APPROVED_FOR_RELEASE",
  "APPROVED_FOR_REWORK",
  "APPROVED_FOR_RETURN",
  "APPROVED_FOR_DOWNGRADE",
  "APPROVED_FOR_DISPOSAL",
  "PARTIALLY_DISPOSED",
]);

export function formatCaseNo(year: number, sequence: number): string {
  const padded = String(Math.max(1, sequence)).padStart(6, "0");
  return `QC-${year}-${padded}`;
}

export function computeExposureValue(qtyAffected: number, unitCost: number): number {
  const val = Number(qtyAffected) * Number(unitCost);
  return Number.isFinite(val) ? Math.round(val * 10000) / 10000 : 0;
}

export function computeNetQualityCost(
  reworkCost: number,
  writeOffValue: number,
  supplierRecovery: number
): number {
  const net = Number(reworkCost) + Number(writeOffValue) - Number(supplierRecovery);
  return Number.isFinite(net) ? Math.round(net * 10000) / 10000 : 0;
}

export function computeAgingDays(detectedAt: string, closedAt?: string | null): number {
  const start = new Date(detectedAt);
  if (Number.isNaN(start.getTime())) return 0;
  const end = closedAt ? new Date(closedAt) : new Date();
  const diffMs = Math.max(0, end.getTime() - start.getTime());
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

export function getAgingBucket(agingDays: number): "0_7" | "8_15" | "16_30" | "OVER_30" {
  if (agingDays <= 7) return "0_7";
  if (agingDays <= 15) return "8_15";
  if (agingDays <= 30) return "16_30";
  return "OVER_30";
}

export function isCaseOverdue(targetDecisionDate: string, status: QuarantineStatus): boolean {
  if (status === "CLOSED" || status === "CANCELLED") return false;
  const target = new Date(`${targetDecisionDate.slice(0, 10)}T23:59:59`);
  if (Number.isNaN(target.getTime())) return false;
  return Date.now() > target.getTime();
}

export function computeOverdueDays(targetDecisionDate: string): number {
  const target = new Date(`${targetDecisionDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return 0;
  const diffMs = Date.now() - target.getTime();
  return diffMs > 0 ? Math.floor(diffMs / (1000 * 60 * 60 * 24)) : 0;
}

export function mapDispositionToApprovedStatus(
  dispositions: Array<{ disposition_type: DispositionType }>
): QuarantineStatus {
  if (dispositions.length === 0) return "FOR_DISPOSITION_APPROVAL";
  const primary = dispositions[0].disposition_type;
  switch (primary) {
    case "RELEASE":
      return "APPROVED_FOR_RELEASE";
    case "REWORK":
      return "APPROVED_FOR_REWORK";
    case "RETURN_TO_SUPPLIER":
      return "APPROVED_FOR_RETURN";
    case "DOWNGRADE_ALTERNATE_USE":
      return "APPROVED_FOR_DOWNGRADE";
    case "SCRAP_DISPOSE":
      return "APPROVED_FOR_DISPOSAL";
    case "CONTINUE_HOLD":
    default:
      return "QUARANTINED";
  }
}

export function reconcileDispositionQuantities(
  stockItems: Pick<QuarantineStockItemRow, "qty_affected">[],
  dispositions: Pick<QuarantineDispositionRow, "quantity">[]
): { totalAffected: number; totalAssigned: number; isBalanced: boolean; delta: number } {
  const totalAffected = stockItems.reduce((sum, item) => sum + Number(item.qty_affected || 0), 0);
  const totalAssigned = dispositions.reduce((sum, d) => sum + Number(d.quantity || 0), 0);
  const delta = Math.round((totalAssigned - totalAffected) * 10000) / 10000;
  return {
    totalAffected: Math.round(totalAffected * 10000) / 10000,
    totalAssigned: Math.round(totalAssigned * 10000) / 10000,
    isBalanced: Math.abs(delta) < 0.0001,
    delta,
  };
}

export function formatStatusLabel(status: QuarantineStatus): string {
  return status
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function formatEnumLabel(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Returns current date/time formatted as MySQL DATETIME `YYYY-MM-DD HH:mm:ss`
 * in the configured IANA timezone (e.g. "Asia/Manila").
 */
export function nowInTimeZoneSql(timeZone = "Asia/Manila"): string {
  const tz = timeZone && timeZone.trim() ? timeZone.trim() : "Asia/Manila";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(new Date());

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
    const hour = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}:${get("second")}`;
  } catch {
    return new Date().toISOString().slice(0, 19).replace("T", " ");
  }
}

/**
 * Formats a MySQL/ISO datetime string as `MM-DD-YYYY hh:mm AM/PM`
 * in the configured timezone without double-shifting local strings.
 */
export function formatDateTimeDisplay(
  value: string | null | undefined,
  timeZone = "Asia/Manila"
): string {
  if (!value) return "—";
  const raw = String(value).trim();
  if (!raw) return "—";

  // If the string already has no timezone offset (saved in local time `YYYY-MM-DD HH:mm:ss` or `YYYY-MM-DDTHH:mm:ss`),
  // format its wall-clock components directly as MM-DD-YYYY hh:mm AM/PM.
  const localMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (localMatch) {
    const [, yyyy, mm, dd, hhStr, min] = localMatch;
    const hh24 = Number(hhStr);
    const ampm = hh24 >= 12 ? "PM" : "AM";
    const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
    return `${mm}-${dd}-${yyyy} ${String(hh12).padStart(2, "0")}:${min} ${ampm}`;
  }

  // Otherwise (e.g. ISO string with Z or offset), convert to configured timezone
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).formatToParts(parsed);

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("month")}-${get("day")}-${get("year")} ${get("hour")}:${get("minute")} ${get("dayPeriod")}`;
  } catch {
    return raw;
  }
}

/**
 * Truncates a numeric value to `decimals` places WITHOUT rounding off.
 */
export function truncateDecimalString(
  value: number | string | null | undefined,
  decimals = 3
): string {
  if (value === null || value === undefined || value === "") {
    return `0.${"0".repeat(decimals)}`;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return `0.${"0".repeat(decimals)}`;
  }

  const isNegative = num < 0;
  const absStr = Math.abs(num).toFixed(Math.max(decimals + 4, 8));
  const [intPart, fracPart = ""] = absStr.split(".");
  const truncatedFrac = fracPart.slice(0, decimals).padEnd(decimals, "0");
  const formattedInt = Number(intPart).toLocaleString("en-US");
  return `${isNegative ? "-" : ""}${formattedInt}.${truncatedFrac}`;
}

export function formatQty(value: number | string | null | undefined): string {
  return truncateDecimalString(value, 3);
}

export function formatCurrencyPHP(value: number | string | null | undefined): string {
  return `₱${truncateDecimalString(value, 3)}`;
}
