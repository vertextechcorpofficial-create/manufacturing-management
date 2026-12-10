import { ShopFloorTerminalPageShell } from "../_page-shell";
import JobOrderQueueModule from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/job-order-queue/JobOrderQueueModule";

export const metadata = {
    title: "Production Queue | Shop Floor Terminal",
    description: "Review active production orders, readiness, and floor lifecycle controls.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function JobOrderQueuePage({
    searchParams,
}: {
    searchParams: Promise<{ id?: string; jo?: string; joId?: string }>;
}) {
    const resolved = await searchParams;
    const highlightQuery = resolved?.jo || resolved?.joId || resolved?.id || "";

    return (
        <ShopFloorTerminalPageShell pageLabel="Production Queue">
            <JobOrderQueueModule initialSearch={highlightQuery} />
        </ShopFloorTerminalPageShell>
    );
}
