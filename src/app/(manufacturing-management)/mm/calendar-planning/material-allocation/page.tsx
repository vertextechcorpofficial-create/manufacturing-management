import MaterialAllocationModule from "@/modules/manufacturing-management/calendar-planning/material-allocation/MaterialAllocationModule";
import { CalendarPlanningPageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function MaterialAllocationPage() {
    return (
        <CalendarPlanningPageShell submoduleTitle="Material Allocation">
            <MaterialAllocationModule />
        </CalendarPlanningPageShell>
    );
}
