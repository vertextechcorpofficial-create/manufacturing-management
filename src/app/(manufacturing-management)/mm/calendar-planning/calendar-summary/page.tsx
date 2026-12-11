import CalendarSummaryModule from "@/modules/manufacturing-management/calendar-planning/calendar-summary/CalendarSummaryModule";
import { CalendarPlanningPageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function CalendarSummaryPage() {
    return (
        <CalendarPlanningPageShell submoduleTitle="Calendar Summary">
            <CalendarSummaryModule />
        </CalendarPlanningPageShell>
    );
}
