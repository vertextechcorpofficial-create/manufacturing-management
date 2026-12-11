import AssignmentOfSoModule from "@/modules/manufacturing-management/calendar-planning/assignment-of-so/AssignmentOfSoModule";
import { CalendarPlanningPageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function AssignmentOfSoPage() {
    return (
        <CalendarPlanningPageShell submoduleTitle="Assignment of SO">
            <AssignmentOfSoModule />
        </CalendarPlanningPageShell>
    );
}
