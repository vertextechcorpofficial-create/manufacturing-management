import CalendarPlanningModule from "@/modules/manufacturing-management/calendar-planning/CalendarPlanningModule";
import { CalendarPlanningPageShell } from "./_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function CalendarPlanningPage() {
    return (
        <CalendarPlanningPageShell>
            <CalendarPlanningModule activeTab="target-qty" />
        </CalendarPlanningPageShell>
    );
}
