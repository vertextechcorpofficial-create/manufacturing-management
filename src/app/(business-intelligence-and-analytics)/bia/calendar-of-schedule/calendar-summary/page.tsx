import CalendarSummaryModule from "@/modules/business-intelligence-and-analytics/calendar-of-schedule/calendar-summary/CalendarSummaryModule";
import { CalendarOfSchedulePageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function CalendarSummaryPage() {
    return (
        <CalendarOfSchedulePageShell submoduleTitle="Calendar Summary">
            <CalendarSummaryModule />
        </CalendarOfSchedulePageShell>
    );
}
