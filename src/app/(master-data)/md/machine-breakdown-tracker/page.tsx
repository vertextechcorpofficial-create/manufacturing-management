import { redirect } from "next/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TAB_ROUTES: Record<string, string> = {
    floor: "/mm/machine-breakdown-tracker/floor-status",
    report: "/mm/overview-and-planning/report-breakdown",
    board: "/mm/machine-breakdown-tracker/repair-board",
    parts: "/mm/machine-breakdown-tracker/spare-parts",
    pm: "/mm/machine-breakdown-tracker/preventive-maintenance",
    reports: "/mm/machine-breakdown-tracker/mbt-reports",
};

export default async function MachineBreakdownTrackerPage({
    searchParams,
}: {
    searchParams: Promise<{ tab?: string; machineId?: string; jo?: string; step?: string }>;
}) {
    const resolvedSearch = await searchParams;
    const tab = String(resolvedSearch?.tab || "").trim().toLowerCase();
    const targetPath = TAB_ROUTES[tab] ?? TAB_ROUTES.floor;

    const forwarded = new URLSearchParams();
    if (resolvedSearch?.machineId) forwarded.set("machineId", resolvedSearch.machineId);
    if (resolvedSearch?.jo) forwarded.set("jo", resolvedSearch.jo);
    if (resolvedSearch?.step) forwarded.set("step", resolvedSearch.step);

    const qs = forwarded.toString();
    redirect(qs ? `${targetPath}?${qs}` : targetPath);
}
