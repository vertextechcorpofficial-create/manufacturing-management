import { JobOrderPageShell } from "../_components/JobOrderPageShell";
import { MaterialCheckSubModule } from "@/modules/manufacturing-management/job-order-management/sub-modules/MaterialCheckSubModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function MaterialCheckPage() {
    return (
        <JobOrderPageShell pageTitle="Material check">
            <MaterialCheckSubModule />
        </JobOrderPageShell>
    );
}
