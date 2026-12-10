import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
    displayJobOrderStatus,
    JOB_ORDER_STATUS,
    jobOrderStatusDescription,
    normalizeJobOrderStatus,
} from "../job-order-status";

const STATUS_STYLES: Record<string, string> = {
    [JOB_ORDER_STATUS.DRAFT]: "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-400",
    [JOB_ORDER_STATUS.FOR_PICKING]: "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-400",
    [JOB_ORDER_STATUS.PICKED]: "bg-cyan-500/10 text-cyan-700 border-cyan-500/30 dark:text-cyan-400",
    [JOB_ORDER_STATUS.IN_PRODUCTION]: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-400",
    [JOB_ORDER_STATUS.ON_HOLD]: "bg-orange-500/10 text-orange-700 border-orange-500/30 dark:text-orange-400",
    [JOB_ORDER_STATUS.QA_HOLD]: "bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-400",
    [JOB_ORDER_STATUS.PRODUCTION_COMPLETED]: "bg-indigo-500/10 text-indigo-700 border-indigo-500/30 dark:text-indigo-400",
    [JOB_ORDER_STATUS.FOR_QA_RECONCILIATION]: "bg-violet-500/10 text-violet-700 border-violet-500/30 dark:text-violet-400",
    [JOB_ORDER_STATUS.FOR_CLOSING]: "bg-teal-500/10 text-teal-700 border-teal-500/30 dark:text-teal-400",
    [JOB_ORDER_STATUS.CLOSED]: "bg-slate-500/10 text-slate-700 border-slate-500/30 dark:text-slate-400",
    [JOB_ORDER_STATUS.CANCELLED]: "bg-destructive/10 text-destructive border-destructive/30",
};

export function JobOrderStatusBadge({
    status,
    className,
    showDescription = true,
}: {
    status?: string | null;
    className?: string;
    showDescription?: boolean;
}) {
    const normalized = normalizeJobOrderStatus(status);
    const style = (normalized && STATUS_STYLES[normalized]) || "bg-muted text-muted-foreground border-border";
    return (
        <Badge
            variant="outline"
            className={cn("text-[10px] font-semibold", style, className)}
            title={showDescription ? jobOrderStatusDescription(status) : undefined}
        >
            {displayJobOrderStatus(status)}
        </Badge>
    );
}
