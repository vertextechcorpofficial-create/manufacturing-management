import CalendarOfScheduleModule from "@/modules/business-intelligence-and-analytics/calendar-of-schedule/CalendarOfScheduleModule";
import { CalendarOfSchedulePageShell } from "./_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function CalendarOfSchedulePage() {
    return (
        <CalendarOfSchedulePageShell>
            <CalendarOfScheduleModule activeTab="target-qty" />
        </CalendarOfSchedulePageShell>
    );
}
