import { isValidTimeZone } from "@/lib/datetime";
import {
    QARevisionScheduleSummary,
    QATemplateAggregate,
    RevisionLifecycleStatus,
    TemplateLifecycleStatus,
} from "./types";

const DATE_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getTodayYmdInZone(timeZone: string | null | undefined, now: Date = new Date()): string {
    const tz = timeZone && isValidTimeZone(timeZone) ? timeZone : "Asia/Manila";
    try {
        return new Intl.DateTimeFormat("en-CA", {
            timeZone: tz,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).format(now);
    } catch {
        return new Intl.DateTimeFormat("en-CA", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).format(now);
    }
}

export function isFutureEffectiveDate(
    effectiveDate: string | null | undefined,
    timeZone: string | null | undefined
): boolean {
    const trimmed = (effectiveDate || "").trim();
    if (!DATE_YMD_RE.test(trimmed)) return false;
    const todayYmd = getTodayYmdInZone(timeZone);
    return trimmed > todayYmd;
}

export function getMinEffectiveDate(
    previousEffectiveDate: string | null | undefined,
    timeZone: string | null | undefined
): string {
    const todayYmd = getTodayYmdInZone(timeZone);
    const prev = (previousEffectiveDate || "").trim();
    if (DATE_YMD_RE.test(prev) && prev > todayYmd) {
        return prev;
    }
    return todayYmd;
}

export interface RevisionLifecycleComputation<T extends QARevisionScheduleSummary> {
    byRevisionId: Map<number, RevisionLifecycleStatus>;
    activeRevision: T | null;
    scheduledRevision: T | null;
    templateStatus: TemplateLifecycleStatus;
    scheduledEffectiveDate: string | null;
}

export function computeRevisionStatuses<T extends QARevisionScheduleSummary>(
    revisions: T[],
    isActive: boolean,
    timeZone: string | null | undefined
): RevisionLifecycleComputation<T> {
    const byRevisionId = new Map<number, RevisionLifecycleStatus>();
    const sorted = [...revisions].sort((a, b) => b.revision_id - a.revision_id);

    if (!isActive) {
        for (const rev of sorted) {
            byRevisionId.set(rev.revision_id, "archived");
        }
        return {
            byRevisionId,
            activeRevision: null,
            scheduledRevision: null,
            templateStatus: "archived",
            scheduledEffectiveDate: null,
        };
    }

    const todayYmd = getTodayYmdInZone(timeZone);
    let activeRevision: T | null = null;
    let scheduledRevision: T | null = null;

    for (const rev of sorted) {
        const eff = (rev.effective_date || "").trim();
        const isFuture = DATE_YMD_RE.test(eff) && eff > todayYmd;

        if (!isFuture && activeRevision === null) {
            activeRevision = rev;
            byRevisionId.set(rev.revision_id, "active");
        } else if (isFuture && activeRevision === null && scheduledRevision === null) {
            scheduledRevision = rev;
            byRevisionId.set(rev.revision_id, "scheduled");
        } else {
            byRevisionId.set(rev.revision_id, "obsolete");
        }
    }

    const templateStatus: TemplateLifecycleStatus =
        activeRevision === null && scheduledRevision !== null ? "scheduled" : "active";

    return {
        byRevisionId,
        activeRevision,
        scheduledRevision,
        templateStatus,
        scheduledEffectiveDate: scheduledRevision?.effective_date || null,
    };
}

export interface TemplateLifecycleSummary {
    status: TemplateLifecycleStatus;
    activeRevisionCode: string | null;
    scheduledRevisionCode: string | null;
    scheduledEffectiveDate: string | null;
}

export function computeTemplateLifecycle(
    tpl: Pick<
        QATemplateAggregate,
        "is_active" | "revision" | "current_revision_id" | "effective_date" | "revisions" | "revision_summaries"
    >,
    timeZone: string | null | undefined
): TemplateLifecycleSummary {
    const sourceRevs: QARevisionScheduleSummary[] =
        Array.isArray(tpl.revisions) && tpl.revisions.length > 0
            ? tpl.revisions
            : Array.isArray(tpl.revision_summaries) && tpl.revision_summaries.length > 0
              ? tpl.revision_summaries
              : [
                    {
                        revision_id: tpl.current_revision_id ?? 1,
                        revision_code: tpl.revision || "1",
                        effective_date: tpl.effective_date,
                    },
                ];

    const computed = computeRevisionStatuses(sourceRevs, tpl.is_active, timeZone);

    return {
        status: computed.templateStatus,
        activeRevisionCode: computed.activeRevision?.revision_code ?? null,
        scheduledRevisionCode: computed.scheduledRevision?.revision_code ?? null,
        scheduledEffectiveDate: computed.scheduledEffectiveDate,
    };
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
