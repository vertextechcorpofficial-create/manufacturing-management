import { JobOrderPageShell } from "../_components/JobOrderPageShell";
import { StandardCostEstimateSubModule } from "@/modules/manufacturing-management/job-order-management/sub-modules/StandardCostEstimateSubModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function StandardCostEstimatePage() {
    return (
        <JobOrderPageShell pageTitle="Standard cost estimate">
            <StandardCostEstimateSubModule />
        </JobOrderPageShell>
    );
}
