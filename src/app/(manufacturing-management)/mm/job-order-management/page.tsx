import { JobOrderPageShell } from "./_components/JobOrderPageShell";
import { JobOrderRegisterSubModule } from "@/modules/manufacturing-management/job-order-management/sub-modules/JobOrderRegisterSubModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function JobOrderManagementRootPage() {
    return (
        <JobOrderPageShell pageTitle="Job order register">
            <JobOrderRegisterSubModule />
        </JobOrderPageShell>
    );
}
