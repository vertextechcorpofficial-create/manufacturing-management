export const PLANNING_STAGES = [
    "job_order_request",
    "material_check",
    "capacity_and_schedule",
    "standard_cost_estimate",
    "release_approval"
] as const;

export type PlanningStage = (typeof PLANNING_STAGES)[number];

export const JOB_ORDER_SUBMODULE_SLUGS = {
    register: "job-order-register",
    request: "job-order-request",
    materialCheck: "material-check",
    capacityAndSchedule: "capacity-and-schedule",
    standardCostEstimate: "standard-cost-estimate",
    releaseApproval: "release-approval"
} as const;

export type JobOrderSubmoduleSlug = (typeof JOB_ORDER_SUBMODULE_SLUGS)[keyof typeof JOB_ORDER_SUBMODULE_SLUGS];

export interface JobOrderStageMeta {
    stage: PlanningStage;
    stepNumber: number;
    slug: JobOrderSubmoduleSlug;
    label: string;
    shortLabel: string;
    description: string;
}

export const JOB_ORDER_STAGE_FLOW: readonly JobOrderStageMeta[] = [
    {
        stage: "job_order_request",
        stepNumber: 1,
        slug: JOB_ORDER_SUBMODULE_SLUGS.request,
        label: "Job order request",
        shortLabel: "Request",
        description: "Select Sales Order demand or Buffer JO and configure header parameters."
    },
    {
        stage: "material_check",
        stepNumber: 2,
        slug: JOB_ORDER_SUBMODULE_SLUGS.materialCheck,
        label: "Material check",
        shortLabel: "Materials",
        description: "Review BOM, select sub-assembly versions, and verify material sufficiency."
    },
    {
        stage: "capacity_and_schedule",
        stepNumber: 3,
        slug: JOB_ORDER_SUBMODULE_SLUGS.capacityAndSchedule,
        label: "Capacity and schedule",
        shortLabel: "Capacity",
        description: "Verify routing workload, shift schedule, and assign operators."
    },
    {
        stage: "standard_cost_estimate",
        stepNumber: 4,
        slug: JOB_ORDER_SUBMODULE_SLUGS.standardCostEstimate,
        label: "Standard cost estimate",
        shortLabel: "Cost Estimate",
        description: "Review material spend, labor, overhead, and target selling price comparison."
    },
    {
        stage: "release_approval",
        stepNumber: 5,
        slug: JOB_ORDER_SUBMODULE_SLUGS.releaseApproval,
        label: "Release approval",
        shortLabel: "Release",
        description: "Final review, release summary print, and Release & Initialize."
    }
] as const;

const KNOWN_SUBMODULE_SLUG_SET = new Set<string>(Object.values(JOB_ORDER_SUBMODULE_SLUGS));

export function normalizePlanningStage(value: unknown): PlanningStage | null {
    const raw = String(value ?? "").trim().toLowerCase();
    if (!raw) return null;
    if ((PLANNING_STAGES as readonly string[]).includes(raw)) {
        return raw as PlanningStage;
    }
    return null;
}

export function planningStageIndex(stage: PlanningStage | null | undefined): number {
    if (!stage) return -1;
    return PLANNING_STAGES.indexOf(stage);
}

/**
 * Returns the next sequential stage a Draft JO needs to complete.
 * `planning_stage` stores the last completed stage:
 * - job_order_request -> next is material_check
 * - material_check -> next is capacity_and_schedule
 * - capacity_and_schedule -> next is standard_cost_estimate
 * - standard_cost_estimate -> next is release_approval
 * - release_approval -> ready for final release in release_approval
 */
export function resolveNextPlanningStage(completedStage: unknown): PlanningStage {
    const normalized = normalizePlanningStage(completedStage);
    if (!normalized) return "material_check";
    const idx = planningStageIndex(normalized);
    if (idx < 0) return "material_check";
    return PLANNING_STAGES[Math.min(idx + 1, PLANNING_STAGES.length - 1)];
}

/**
 * Strict sequential gating check:
 * A target stage is unlocked iff the JO's completed stage is at least the immediately preceding stage.
 * Users may revisit earlier completed stages, but cannot skip ahead.
 */
export function isStageUnlocked(completedStage: unknown, targetStage: PlanningStage): boolean {
    if (targetStage === "job_order_request") return true;
    const normalized = normalizePlanningStage(completedStage);
    if (!normalized) {
        // Legacy Drafts without a stage checkpoint default to unlocked through release_approval
        return true;
    }
    const completedIdx = planningStageIndex(normalized);
    const targetIdx = planningStageIndex(targetStage);
    return targetIdx <= completedIdx + 1;
}

export function getStageMeta(stage: PlanningStage): JobOrderStageMeta {
    return JOB_ORDER_STAGE_FLOW.find((item) => item.stage === stage) ?? JOB_ORDER_STAGE_FLOW[0];
}

export function getStageMetaBySlug(slug: string): JobOrderStageMeta | undefined {
    return JOB_ORDER_STAGE_FLOW.find((item) => item.slug === slug);
}

/**
 * Dynamically derives the parent module base path from the current browser pathname
 * without hardcoding `/mm/job-order-management`.
 */
export function resolveModuleBasePath(currentPathname: string | null | undefined): string {
    const clean = String(currentPathname || "").replace(/\/+$/, "");
    if (!clean) return ".";
    const segments = clean.split("/").filter(Boolean);
    const last = segments[segments.length - 1] || "";
    if (KNOWN_SUBMODULE_SLUG_SET.has(last)) {
        segments.pop();
    }
    return `/${segments.join("/")}`;
}

/**
 * Builds a sibling sub-module URL dynamically from the current pathname and optional query params.
 */
export function buildSubmoduleHref(
    currentPathname: string | null | undefined,
    targetSlug: JobOrderSubmoduleSlug,
    query?: Record<string, string | number | null | undefined>
): string {
    const base = resolveModuleBasePath(currentPathname);
    const params = new URLSearchParams();
    if (query) {
        for (const [key, value] of Object.entries(query)) {
            if (value !== null && value !== undefined && String(value).trim() !== "") {
                params.set(key, String(value));
            }
        }
    }
    const qs = params.toString();
    const path = base === "." ? `./${targetSlug}` : `${base}/${targetSlug}`;
    return qs ? `${path}?${qs}` : path;
}

/**
 * Centralized API endpoint resolver for Job Order Management.
 * Uses configurable env override if present, defaulting to the module's own API route.
 */
export function getJobOrderApiUrl(query?: Record<string, string | number | boolean | null | undefined>): string {
    const base = (process.env.NEXT_PUBLIC_JOB_ORDER_API_PATH || "/api/manufacturing/job-order-management").replace(/\/+$/, "");
    if (!query) return base;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
        if (value !== null && value !== undefined && String(value).trim() !== "") {
            params.set(key, String(value));
        }
    }
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
}
