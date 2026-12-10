"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import PlanningEngineeringModule from "../../planning-engineering/PlanningEngineeringModule";
import { useDraftJobOrderStage } from "../hooks/useDraftJobOrderStage";
import { JOB_ORDER_SUBMODULE_SLUGS, buildSubmoduleHref } from "../stage-config";

export function JobOrderRequestSubModule() {
    const pathname = usePathname();
    const {
        activeJob,
        batchId
    } = useDraftJobOrderStage("job_order_request");

    return (
        <PlanningEngineeringModule
            initialTab="demand"
            mode="request"
            headerTitle="Job order request"
            headerSubtitle="Select Sales Order demand lines (single or multi-JO consolidation) or create a Buffer JO, configure Step 1 header parameters, and save as Draft to proceed to Material check."
            headerPrimaryAction={
                activeJob ? (
                    <Button asChild size="sm" variant="secondary" className="h-9 whitespace-nowrap">
                        <Link
                            href={buildSubmoduleHref(pathname, JOB_ORDER_SUBMODULE_SLUGS.materialCheck, {
                                jo: activeJob.job_order_id ?? activeJob.jo_id,
                                batch: batchId || undefined
                            })}
                        >
                            Proceed to Material check
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                        </Link>
                    </Button>
                ) : undefined
            }
        />
    );
}
