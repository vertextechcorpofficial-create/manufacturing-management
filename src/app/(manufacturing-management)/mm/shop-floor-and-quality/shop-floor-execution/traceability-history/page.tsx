import { ShopFloorTerminalPageShell } from "../_page-shell";
import TraceabilityHistoryModule from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/traceability-history/TraceabilityHistoryModule";

export const metadata = {
    title: "Traceability & Activity History | Shop Floor Terminal",
    description: "Review material batch traceability, stock movements, and chronological order activity history.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function TraceabilityHistoryPage({
    searchParams,
}: {
    searchParams: Promise<{ joId?: string; jo?: string; id?: string; tab?: string }>;
}) {
    const resolved = await searchParams;
    const rawId = resolved?.joId || resolved?.id || "";
    const parsedId = Number(rawId);
    const initialJobOrderId = Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null;
    const initialJobOrderNo = resolved?.jo || null;
    const initialTab =
        resolved?.tab === "movements" || resolved?.tab === "history" ? resolved.tab : "batches";

    return (
        <ShopFloorTerminalPageShell pageLabel="Traceability & History">
            <TraceabilityHistoryModule
                initialJobOrderId={initialJobOrderId}
                initialJobOrderNo={initialJobOrderNo}
                initialTab={initialTab}
            />
        </ShopFloorTerminalPageShell>
    );
}
