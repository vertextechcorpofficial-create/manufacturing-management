import { ShopFloorTerminalPageShell } from "../_page-shell";
import WorkstationOperatorsModule from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/workstation-operators/WorkstationOperatorsModule";

export const metadata = {
    title: "Floor Execution | Shop Floor Terminal",
    description: "Run production steps, manage workstation operators and timers, and monitor the shift timeline.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkstationOperatorsPage({
    searchParams,
}: {
    searchParams: Promise<{ joId?: string; jo?: string; id?: string; tab?: string }>;
}) {
    const resolved = await searchParams;
    const rawId = resolved?.joId || resolved?.id || "";
    const parsedId = Number(rawId);
    const initialJobOrderId = Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null;
    const initialJobOrderNo = resolved?.jo || null;
    const initialTab = resolved?.tab || "steps";

    return (
        <ShopFloorTerminalPageShell pageLabel="Floor Execution">
            <WorkstationOperatorsModule
                initialJobOrderId={initialJobOrderId}
                initialJobOrderNo={initialJobOrderNo}
                initialTab={initialTab}
            />
        </ShopFloorTerminalPageShell>
    );
}
