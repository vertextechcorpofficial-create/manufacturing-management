import { JobOrderPageShell } from "../_components/JobOrderPageShell";
import { JobOrderRequestSubModule } from "@/modules/manufacturing-management/job-order-management/sub-modules/JobOrderRequestSubModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function JobOrderRequestPage() {
    return (
        <JobOrderPageShell pageTitle="Job order request">
            <JobOrderRequestSubModule />
        </JobOrderPageShell>
    );
}
