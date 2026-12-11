import LineItemMachineAssignmentModule from "@/modules/manufacturing-management/calendar-planning/line-item-machine-assignment/LineItemMachineAssignmentModule";
import { CalendarPlanningPageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function LineItemMachineAssignmentPage() {
    return (
        <CalendarPlanningPageShell submoduleTitle="Line Item Machine Assignment">
            <LineItemMachineAssignmentModule />
        </CalendarPlanningPageShell>
    );
}
