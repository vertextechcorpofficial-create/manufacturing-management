import { JobOrderPageShell } from "../_components/JobOrderPageShell";
import { CapacityAndScheduleSubModule } from "@/modules/manufacturing-management/job-order-management/sub-modules/CapacityAndScheduleSubModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function CapacityAndSchedulePage() {
    return (
        <JobOrderPageShell pageTitle="Capacity and schedule">
            <CapacityAndScheduleSubModule />
        </JobOrderPageShell>
    );
}
