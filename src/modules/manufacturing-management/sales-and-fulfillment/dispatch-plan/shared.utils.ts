import type { DispatchPlanStatus, SalesOrderStatus } from "./shared.types";
import { formatDateTime, formatDateTime24h } from "./utils/date";
import { formatInZone, isValidTimeZone } from "@/lib/datetime";

export { formatDateTime, formatDateTime24h };

export function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "-";
  return `₱${Number(value).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTimeDisplay(
  value: string | null | undefined,
  timeZone?: string | null
): string {
  return formatInZone(value, timeZone);
}

export function toDateTimeLocalValue(
  value: string | null | undefined,
  timeZone?: string | null
): string {
  if (!value || !isValidTimeZone(timeZone)) return "";
  const formatted = formatInZone(value, timeZone);
  if (!formatted || formatted === "-") return "";
  return formatted.replace(" ", "T").slice(0, 16);
}

/**
 * Converts a `datetime-local` wall-clock value (`YYYY-MM-DDTHH:mm`) in the configured
 * IANA `timeZone` into a UTC ISO-8601 string for database persistence.
 * Returns empty string if `localValue` or `timeZone` is invalid.
 */
export function dateTimeLocalToUtcIso(
  localValue: string | null | undefined,
  timeZone?: string | null
): string {
  if (!localValue || !isValidTimeZone(timeZone)) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    localValue.trim()
  );
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? "0");

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (Number.isNaN(targetAsUtc)) return "";

  const toOffsetMs = (utcMs: number): number | null => {
    const zonedStr = formatInZone(new Date(utcMs), timeZone);
    const zm = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(zonedStr);
    if (!zm) return null;
    const zonedAsUtc = Date.UTC(
      Number(zm[1]),
      Number(zm[2]) - 1,
      Number(zm[3]),
      Number(zm[4]),
      Number(zm[5]),
      Number(zm[6])
    );
    return zonedAsUtc - utcMs;
  };

  const offset1 = toOffsetMs(targetAsUtc);
  if (offset1 === null) return "";
  let candidateMs = targetAsUtc - offset1;

  const offset2 = toOffsetMs(candidateMs);
  if (offset2 !== null && offset2 !== offset1) {
    candidateMs = targetAsUtc - offset2;
  }

  return new Date(candidateMs).toISOString();
}

export function formatUserFriendlyError(
  error: unknown,
  fallback = "An unexpected error occurred."
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
      ? error
      : (error as { message?: string; error?: string })?.message ||
        (error as { message?: string; error?: string })?.error ||
        fallback;

  const lower = raw.toLowerCase();
  if (
    lower.includes("under pressure") ||
    lower.includes("service_unavailable") ||
    lower.includes("unavailable") ||
    lower.includes("503")
  ) {
    return "System / API Under Pressure. Please retry in a few moments.";
  }
  if (
    lower.includes("unauthorized") ||
    lower.includes("forbidden") ||
    lower.includes("session expired") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    return "Session expired or unauthorized. Please re-authenticate.";
  }
  if (lower.includes("404") || lower.includes("not found")) {
    return "Requested record or resource was not found.";
  }
  if (raw.startsWith("Directus GET") || raw.includes("failed (HTTP")) {
    return "System / API Under Pressure. Please retry in a few moments.";
  }
  return raw;
}

export function getDispatchStatusBadgeStyle(status: DispatchPlanStatus | string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "For Approval":
      return {
        label: "For Approval",
        className:
          "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
      };
    case "For Clearance":
      return {
        label: "For Clearance",
        className:
          "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
      };
    case "For Dispatch":
    case "For Inbound":
      return {
        label: status,
        className:
          "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800",
      };
    case "Posted":
      return {
        label: "Posted",
        className:
          "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
      };
    case "Reject":
      return {
        label: "Reject",
        className:
          "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
      };
    default:
      return {
        label: status || "-",
        className: "bg-muted text-muted-foreground border-border",
      };
  }
}

/**
 * Maps every `sales_order.order_status` enum value to a distinct, accessible badge style.
 */
export function getOrderStatusBadgeStyle(status: SalesOrderStatus | string | null | undefined): {
  label: string;
  className: string;
} {
  switch (status) {
    case "Draft":
      return {
        label: "Draft",
        className:
          "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300 dark:border-slate-700",
      };
    case "Pending":
    case "For Approval":
      return {
        label: status,
        className:
          "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
      };
    case "For Consolidation":
    case "For Production":
      return {
        label: status,
        className:
          "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800",
      };
    case "In Production":
      return {
        label: "In Production",
        className:
          "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/40 dark:text-fuchsia-300 dark:border-fuchsia-800",
      };
    case "For Picking":
      return {
        label: "For Picking",
        className:
          "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800",
      };
    case "For Invoicing":
      return {
        label: "For Invoicing",
        className:
          "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
      };
    case "For Loading":
      return {
        label: "For Loading",
        className:
          "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800",
      };
    case "For Shipping":
      return {
        label: "For Shipping",
        className:
          "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700",
      };
    case "En Route":
      return {
        label: "En Route",
        className:
          "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800",
      };
    case "Dispatched":
      return {
        label: "Dispatched",
        className:
          "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
      };
    case "Partially Delivered":
      return {
        label: "Partially Delivered",
        className:
          "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800",
      };
    case "Delivered":
      return {
        label: "Delivered",
        className:
          "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
      };
    case "On Hold":
    case "For Revision":
      return {
        label: status,
        className:
          "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800",
      };
    case "For Cancellation":
    case "Cancelled":
    case "Not Fulfilled":
      return {
        label: status,
        className:
          "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
      };
    default:
      return {
        label: status || "-",
        className: "bg-muted text-muted-foreground border-border",
      };
  }
}
