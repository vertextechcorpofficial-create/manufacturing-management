import LineItemMachineAssignmentModule from "@/modules/business-intelligence-and-analytics/calendar-of-schedule/line-item-machine-assignment/LineItemMachineAssignmentModule";
import { CalendarOfSchedulePageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function LineItemMachineAssignmentPage() {
    return (
        <CalendarOfSchedulePageShell submoduleTitle="Line Item Machine Assignment">
            <LineItemMachineAssignmentModule />
        </CalendarOfSchedulePageShell>
    );
}
