import type { BadOrderSourceType, DispositionAction, DispositionQueueStatus } from "../types";

export function formatDateTime(value: string | null | undefined): string {
    if (!value) return "—";
    const normalized = value.includes("T") ? value : value.replace(" ", "T");
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en-PH", {
        year: "numeric",
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

export function formatQuantity(value: number, uom?: string): string {
    const formatted = new Intl.NumberFormat("en-PH", {
        maximumFractionDigits: 2,
    }).format(value);
    return uom ? `${formatted} ${uom}` : formatted;
}

export function getSourceLabel(sourceType: BadOrderSourceType): string {
    switch (sourceType) {
        case "PURCHASE_ORDER":
            return "Purchase Order";
        case "JOB_ORDER":
            return "Job Order";
        case "SALES_RETURN":
            return "Sales Return";
    }
}

export function getSourceBadgeClass(sourceType: BadOrderSourceType): string {
    switch (sourceType) {
        case "PURCHASE_ORDER":
            return "bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800";
        case "JOB_ORDER":
            return "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800";
        case "SALES_RETURN":
            return "bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800";
    }
}

export function getStatusBadgeClass(status: DispositionQueueStatus): string {
    switch (status) {
        case "Pending":
            return "bg-red-100 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800";
        case "Partial":
            return "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800";
        case "Completed":
            return "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800";
    }
}

export function getActionBadgeClass(action: DispositionAction): string {
    switch (action) {
        case "REWORK":
            return "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300";
        case "REJECT":
            return "bg-red-100 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300";
        case "APPROVE":
            return "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300";
    }
}
