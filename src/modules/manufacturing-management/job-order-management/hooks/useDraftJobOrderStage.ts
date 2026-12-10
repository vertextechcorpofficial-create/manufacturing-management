"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { isJobOrderStatus, JOB_ORDER_STATUS } from "../../job-order-status";
import type { ProductionMetricsInput } from "../../planning-engineering/utils/production-metrics";
import {
    type JobOrderSubmoduleSlug,
    type PlanningStage,
    buildSubmoduleHref,
    getJobOrderApiUrl,
    isStageUnlocked,
    normalizePlanningStage
} from "../stage-config";

export interface OperatorRecord {
    user_id?: number;
    id?: number;
    user_fname?: string;
    first_name?: string;
    user_lname?: string;
    last_name?: string;
    user_position?: string;
    role?: string;
}

export interface SubAssemblyVersionRecord {
    version_id: number;
    version_name?: string;
    status?: string;
    base_quantity?: number;
    expected_yield_percentage?: number;
}

export interface BomRecord {
    version_id?: number;
    base_quantity?: number | string;
    uom_id?: number | { unit_id?: number; id?: number } | null;
    expected_yield_percentage?: number | null;
    custom_overhead?: number | null;
    labor_positions?: ProductionMetricsInput["laborPositions"];
    overhead_items?: ProductionMetricsInput["overheadItems"];
    [key: string]: unknown;
}

export interface RoutingStepRecord {
    sequence_order?: number | string;
    operation_name?: string | null;
    operation?: { operation_name?: string | null } | null;
    work_center_name?: string | null;
    work_center?: {
        work_center_name?: string | null;
        overhead_cost_per_hour?: number | string | null;
        capacity_per_hour?: number | string | null;
    } | null;
    setup_time_hours?: number | string | null;
    run_time_hours?: number | string | null;
    step_batch_size?: number | string | null;
}

export interface ComponentProductRef {
    product_id?: number;
    product_name?: string;
    product_code?: string;
    kilograms_per_inventory_unit?: number | null;
}

export interface ComponentRecord {
    component_product_id?: ComponentProductRef | number | null;
    product_id?: ComponentProductRef | number | null;
    product_name?: string;
    quantity_required?: number | string;
    wastage_factor_percentage?: number | string;
    cost_per_unit?: number | string;
    unit_cost?: number | string;
    uom?: string;
    unit_of_measurement?: string;
    kilograms_per_unit?: number | null;
}

export interface InventoryRecord {
    product_id?: number;
    main_store_on_hand?: number | string;
    available?: number | string;
}

export interface DraftJobOrderRecord {
    job_order_id?: number;
    id?: number;
    jo_id: string;
    job_order_no?: string;
    product_id: number;
    product_name: string;
    branch_id: number;
    quantity: number;
    target_quantity?: number;
    due_date?: string | null;
    start_date?: string | null;
    shift_option?: string | number | null;
    priority?: number;
    remarks?: string;
    status: string;
    planning_stage?: string | null;
    planning_batch_id?: string | null;
    sub_assembly_version_map?: Record<number, number> | string | null;
    assigned_personnel?: Record<number, number[]>;
    assignedPersonnel?: Record<number, number[]>;
    bom?: { version_id?: number | null } | null;
    version_name?: string;
    unit_of_measurement?: string;
    uom_id?: number | null;
    sales_orders?: unknown[];
    parent_job_order_id?: number | null;
}

export interface WizardDetailsPayload {
    bom: BomRecord | null;
    routings: RoutingStepRecord[];
    components: ComponentRecord[];
    inventories: Record<number, InventoryRecord>;
    subAssemblyBoms: Record<number, ComponentRecord[]>;
    subAssemblyRoutings: Record<number, RoutingStepRecord>;
    subAssemblyVersions: Record<number, SubAssemblyVersionRecord[]>;
    selectedSubAssemblyVersions: Record<number, number>;
}

function normalizeInventoryMap(value: unknown): Record<number, InventoryRecord> {
    if (!Array.isArray(value)) return (value as Record<number, InventoryRecord>) || {};
    return value.reduce<Record<number, InventoryRecord>>((map, item) => {
        const record = item as InventoryRecord | null | undefined;
        const productId = Number(record?.product_id);
        if (productId > 0 && record) map[productId] = record;
        return map;
    }, {});
}

export function parseSubAssemblyVersionMap(raw: unknown): Record<number, number> {
    if (!raw) return {};
    let parsed = raw;
    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return {};
        }
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        const prodId = Number(k);
        const verId = Number(v);
        if (Number.isSafeInteger(prodId) && prodId > 0 && Number.isSafeInteger(verId) && verId > 0) {
            out[prodId] = verId;
        }
    }
    return out;
}

export function useDraftJobOrderStage(stage: PlanningStage) {
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const joParam = searchParams.get("jo") || "";
    const batchParam = searchParams.get("batch") || "";

    const [allDraftJobs, setAllDraftJobs] = useState<DraftJobOrderRecord[]>([]);
    const [loadingJobs, setLoadingJobs] = useState(true);
    const [jobsError, setJobsError] = useState<string | null>(null);

    const [details, setDetails] = useState<WizardDetailsPayload | null>(null);
    const [loadingDetails, setLoadingDetails] = useState(false);
    const [detailsError, setDetailsError] = useState<string | null>(null);

    const [operators, setOperators] = useState<OperatorRecord[]>([]);
    const [savingStage, setSavingStage] = useState(false);
    const [releasing, setReleasing] = useState(false);

    const loadDraftJobs = useCallback(async () => {
        setLoadingJobs(true);
        setJobsError(null);
        try {
            const res = await fetch(getJobOrderApiUrl(), { cache: "no-store" });
            const payload = await res.json().catch(() => null);
            if (!res.ok) {
                throw new Error(typeof payload?.error === "string" ? payload.error : "Failed to load Draft Job Orders.");
            }
            if (!Array.isArray(payload)) {
                throw new Error("Job Order API returned an invalid response.");
            }
            const drafts = (payload as DraftJobOrderRecord[]).filter((job) =>
                isJobOrderStatus(job.status, JOB_ORDER_STATUS.DRAFT) && !job.parent_job_order_id
            );
            setAllDraftJobs(drafts);
        } catch (err) {
            setJobsError(err instanceof Error ? err.message : "Failed to load Draft Job Orders.");
        } finally {
            setLoadingJobs(false);
        }
    }, []);

    useEffect(() => {
        void loadDraftJobs();
    }, [loadDraftJobs]);

    useEffect(() => {
        let active = true;
        fetch(getJobOrderApiUrl({ action: "users" }))
            .then((r) => (r.ok ? r.json() : []))
            .then((data) => {
                if (active && Array.isArray(data)) setOperators(data);
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, []);

    const activeJob = useMemo(() => {
        if (joParam) {
            const found = allDraftJobs.find((job) =>
                String(job.job_order_id || job.id || "") === joParam
                || String(job.jo_id || job.job_order_no || "").toLowerCase() === joParam.toLowerCase()
            );
            if (found) return found;
        }
        if (batchParam) {
            const foundInBatch = allDraftJobs.find((job) => job.planning_batch_id === batchParam);
            if (foundInBatch) return foundInBatch;
        }
        return null;
    }, [allDraftJobs, joParam, batchParam]);

    const effectiveBatchId = batchParam || activeJob?.planning_batch_id || null;

    const batchJobs = useMemo(() => {
        if (!effectiveBatchId) return activeJob ? [activeJob] : [];
        return allDraftJobs.filter((job) => job.planning_batch_id === effectiveBatchId);
    }, [allDraftJobs, effectiveBatchId, activeJob]);

    const eligibleJobsForStage = useMemo(() => {
        return allDraftJobs.filter((job) => isStageUnlocked(job.planning_stage, stage));
    }, [allDraftJobs, stage]);

    const stageUnlocked = useMemo(() => {
        if (!activeJob) return true;
        return isStageUnlocked(activeJob.planning_stage, stage);
    }, [activeJob, stage]);

    const loadWizardDetails = useCallback(async (job: DraftJobOrderRecord) => {
        const productId = Number(job.product_id || 0);
        const bomId = Number(job.bom?.version_id || 0);
        const branchId = Number(job.branch_id || 0);
        const qty = Number(job.quantity ?? job.target_quantity ?? 1);
        if (!productId) return;
        if (!Number.isSafeInteger(branchId) || branchId <= 0) {
            setDetailsError("This Draft Job Order is missing a valid Target Branch.");
            setDetails(null);
            return;
        }

        setLoadingDetails(true);
        setDetailsError(null);
        try {
            const isBuffer = !Array.isArray(job.sales_orders) || job.sales_orders.length === 0;
            const url = getJobOrderApiUrl({
                action: "wizard-step-2",
                productId,
                bomId: bomId || "",
                branchId,
                isBuffer: isBuffer ? true : undefined,
                usePhysicalOnHand: !isBuffer ? true : undefined,
                reservationAware: true,
                requestedQuantity: qty,
                plannedQuantity: qty
            });
            const res = await fetch(url, { cache: "no-store" });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                throw new Error(data?.error || `Failed to load recipe & material details (${res.status}).`);
            }
            const savedSubVersions = parseSubAssemblyVersionMap(job.sub_assembly_version_map);
            setDetails({
                bom: data?.bom ?? null,
                routings: Array.isArray(data?.routings) ? data.routings : [],
                components: Array.isArray(data?.components) ? data.components : [],
                inventories: normalizeInventoryMap(data?.inventories),
                subAssemblyBoms: data?.subAssemblyBoms || {},
                subAssemblyRoutings: data?.subAssemblyRoutings || {},
                subAssemblyVersions: data?.subAssemblyVersions || {},
                selectedSubAssemblyVersions: {
                    ...(data?.selectedSubAssemblyVersions || {}),
                    ...savedSubVersions
                }
            });
        } catch (err) {
            setDetailsError(err instanceof Error ? err.message : "Failed to load recipe details.");
            setDetails(null);
        } finally {
            setLoadingDetails(false);
        }
    }, []);

    useEffect(() => {
        if (activeJob && stageUnlocked) {
            void loadWizardDetails(activeJob);
        } else {
            setDetails(null);
        }
    }, [activeJob, stageUnlocked, loadWizardDetails]);

    const selectJob = useCallback((jobOrId: DraftJobOrderRecord | number | string) => {
        const id = typeof jobOrId === "object"
            ? (jobOrId.job_order_id ?? jobOrId.jo_id)
            : jobOrId;
        const batch = typeof jobOrId === "object" ? jobOrId.planning_batch_id : effectiveBatchId;
        const params = new URLSearchParams();
        if (id) params.set("jo", String(id));
        if (batch) params.set("batch", String(batch));
        router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }, [pathname, router, effectiveBatchId]);

    const saveStageAndContinue = useCallback(async (
        data: Record<string, unknown>,
        nextSlug?: JobOrderSubmoduleSlug
    ): Promise<boolean> => {
        if (!activeJob) return false;
        const jobOrderId = Number(activeJob.job_order_id ?? activeJob.id ?? 0);
        if (!jobOrderId) {
            toast.error("Job Order ID is missing.");
            return false;
        }
        setSavingStage(true);
        try {
            const res = await fetch(getJobOrderApiUrl(), {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "save-planning-stage",
                    joId: jobOrderId,
                    stage,
                    data
                })
            });
            const payload = await res.json().catch(() => null);
            if (!res.ok || payload?.success === false) {
                throw new Error(payload?.error || "Failed to save planning stage.");
            }
            toast.success(`${activeJob.jo_id} saved and advanced.`);
            await loadDraftJobs();
            if (nextSlug) {
                router.push(buildSubmoduleHref(pathname, nextSlug, {
                    jo: jobOrderId,
                    batch: effectiveBatchId || undefined
                }));
            }
            return true;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save planning stage.");
            return false;
        } finally {
            setSavingStage(false);
        }
    }, [activeJob, stage, loadDraftJobs, router, pathname, effectiveBatchId]);

    const releaseActiveJob = useCallback(async (jobOrderId: number, joLabel: string): Promise<boolean> => {
        setReleasing(true);
        try {
            const res = await fetch(getJobOrderApiUrl(), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "initialize",
                    joId: jobOrderId,
                    usePhysicalOnHand: true
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.success === false) {
                const errorMsg = data.error || `Failed to release ${joLabel}.`;
                const isShortfall = data.code === "MATERIAL_SHORTAGE" || /Still insufficient raw materials|material reservations are short/i.test(errorMsg);
                if (!isShortfall) {
                    toast.error(errorMsg);
                    return false;
                }
                if (window.confirm(`${errorMsg}\n\nDo you want to forcibly release ${joLabel} anyway?`)) {
                    const forceRes = await fetch(getJobOrderApiUrl(), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            action: "initialize",
                            joId: jobOrderId,
                            usePhysicalOnHand: true,
                            force: true,
                            overrideReason: "Authorized planning shortage override"
                        })
                    });
                    const forceData = await forceRes.json().catch(() => ({}));
                    if (!forceRes.ok || forceData.success === false) {
                        toast.error(forceData.error || `Force release failed for ${joLabel}.`);
                        return false;
                    }
                    toast.success(`${joLabel} forcibly released and initialized.`);
                    await loadDraftJobs();
                    return true;
                }
                return false;
            }
            toast.success(`${joLabel} released and initialized.`);
            await loadDraftJobs();
            return true;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : `Failed to release ${joLabel}.`);
            return false;
        } finally {
            setReleasing(false);
        }
    }, [loadDraftJobs]);

    return {
        allDraftJobs,
        eligibleJobsForStage,
        activeJob,
        batchId: effectiveBatchId,
        batchJobs,
        stageUnlocked,
        completedStage: normalizePlanningStage(activeJob?.planning_stage),
        loadingJobs,
        jobsError,
        reloadJobs: loadDraftJobs,
        details,
        setDetails,
        loadingDetails,
        detailsError,
        reloadDetails: () => activeJob && loadWizardDetails(activeJob),
        operators,
        selectJob,
        savingStage,
        saveStageAndContinue,
        releasing,
        releaseActiveJob
    };
}
