import { redirect } from "next/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ShopFloorExecutionTerminalRootPage({
    searchParams,
}: {
    searchParams: Promise<{ id?: string; jo?: string; joId?: string }>;
}) {
    const resolved = await searchParams;
    const params = new URLSearchParams();
    if (resolved?.id) params.set("id", resolved.id);
    if (resolved?.joId) params.set("joId", resolved.joId);
    if (resolved?.jo) params.set("jo", resolved.jo);
    const qs = params.toString();
    redirect(`/mm/shop-floor-and-quality/shop-floor-execution/job-order-queue${qs ? `?${qs}` : ""}`);
}
