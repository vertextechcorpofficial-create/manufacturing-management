"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import PlanningEngineeringModule from "../../planning-engineering/PlanningEngineeringModule";
import {
    JOB_ORDER_SUBMODULE_SLUGS,
    buildSubmoduleHref,
    getStageMeta,
    resolveNextPlanningStage
} from "../stage-config";

export function JobOrderRegisterSubModule() {
    const pathname = usePathname();
    const router = useRouter();

    const handleContinuePlanningStage = (jobOrder: {
        job_order_id?: number;
        id?: number;
        jo_id?: string;
        planning_stage?: string | null;
        planning_batch_id?: string | null;
    }) => {
        const nextStage = resolveNextPlanningStage(jobOrder?.planning_stage);
        const nextMeta = getStageMeta(nextStage);
        const joId = jobOrder?.job_order_id ?? jobOrder?.id ?? jobOrder?.jo_id;
        router.push(
            buildSubmoduleHref(pathname, nextMeta.slug, {
                jo: joId,
                batch: jobOrder?.planning_batch_id || undefined
            })
        );
    };

    return (
        <PlanningEngineeringModule
            initialTab="queue"
            mode="register"
            headerTitle="Job order register"
            headerSubtitle="Overview of active, draft, in-production, and cancelled Job Orders. Filter by Draft in Job Order Queue to continue any JO at its next sequential planning stage."
            headerPrimaryAction={
                <Button asChild size="sm" className="h-9 whitespace-nowrap">
                    <Link href={buildSubmoduleHref(pathname, JOB_ORDER_SUBMODULE_SLUGS.request)}>
                        <PlusCircle className="mr-1.5 h-4 w-4" />
                        New Job order request
                    </Link>
                </Button>
            }
            onContinuePlanningStage={handleContinuePlanningStage}
        />
    );
}
