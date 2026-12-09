import { isValidTimeZone } from "@/lib/datetime";

export function isFutureEffectiveDate(
    effectiveDate: string | null | undefined,
    timeZone: string | null
): boolean {
    const trimmed = (effectiveDate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
    try {
        const tz = timeZone && isValidTimeZone(timeZone) ? timeZone : undefined;
        const todayYmd = new Intl.DateTimeFormat("en-CA", {
            timeZone: tz,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).format(new Date());
        return trimmed > todayYmd;
    } catch {
        return false;
    }
}

export function getCoverageBadgeClass(percent: number): string {
    if (percent >= 100) {
        return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    }
    if (percent >= 80) {
        return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
    }
    return "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300";
}

export function getCoverageTextClass(percent: number): string {
    if (percent >= 100) return "text-emerald-700 dark:text-emerald-300";
    if (percent >= 80) return "text-amber-600 dark:text-amber-400";
    return "text-red-600 dark:text-red-400";
}

export function getCoverageBarClass(percent: number): string {
    if (percent >= 100) return "bg-emerald-600 dark:bg-emerald-400";
    if (percent >= 80) return "bg-amber-500";
    return "bg-red-600 dark:bg-red-500";
}
