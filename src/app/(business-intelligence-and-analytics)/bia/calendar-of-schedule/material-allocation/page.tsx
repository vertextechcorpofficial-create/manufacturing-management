import MaterialAllocationModule from "@/modules/business-intelligence-and-analytics/calendar-of-schedule/material-allocation/MaterialAllocationModule";
import { CalendarOfSchedulePageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function MaterialAllocationPage() {
    return (
        <CalendarOfSchedulePageShell submoduleTitle="Material Allocation">
            <MaterialAllocationModule />
        </CalendarOfSchedulePageShell>
    );
}
