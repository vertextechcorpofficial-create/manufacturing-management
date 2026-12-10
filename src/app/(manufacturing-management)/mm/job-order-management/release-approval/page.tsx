import { JobOrderPageShell } from "../_components/JobOrderPageShell";
import { ReleaseApprovalSubModule } from "@/modules/manufacturing-management/job-order-management/sub-modules/ReleaseApprovalSubModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ReleaseApprovalPage() {
    return (
        <JobOrderPageShell pageTitle="Release approval">
            <ReleaseApprovalSubModule />
        </JobOrderPageShell>
    );
}
