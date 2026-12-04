import AssignmentOfSoModule from "@/modules/business-intelligence-and-analytics/calendar-of-schedule/assignment-of-so/AssignmentOfSoModule";
import { CalendarOfSchedulePageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function AssignmentOfSoPage() {
    return (
        <CalendarOfSchedulePageShell submoduleTitle="Assignment of SO">
            <AssignmentOfSoModule />
        </CalendarOfSchedulePageShell>
    );
}
