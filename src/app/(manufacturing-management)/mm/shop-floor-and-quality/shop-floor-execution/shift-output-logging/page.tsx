import { ShopFloorTerminalPageShell } from "../_page-shell";
import ShiftOutputLoggingModule from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/shift-output-logging/ShiftOutputLoggingModule";

export const metadata = {
    title: "Shift Output & Material Usage | Shop Floor Terminal",
    description: "Record shift output, floor material usage, shift closure reports, and submitted shift history.",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ShiftOutputLoggingPage({
    searchParams,
}: {
    searchParams: Promise<{ joId?: string; jo?: string; id?: string; tab?: string }>;
}) {
    const resolved = await searchParams;
    const rawId = resolved?.joId || resolved?.id || "";
    const parsedId = Number(rawId);
    const initialJobOrderId = Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null;
    const initialJobOrderNo = resolved?.jo || null;
    const initialTab = resolved?.tab === "history" ? "history" : "record";

    return (
        <ShopFloorTerminalPageShell pageLabel="Shift Output & Material Usage">
            <ShiftOutputLoggingModule
                initialJobOrderId={initialJobOrderId}
                initialJobOrderNo={initialJobOrderNo}
                initialTab={initialTab}
            />
        </ShopFloorTerminalPageShell>
    );
}
