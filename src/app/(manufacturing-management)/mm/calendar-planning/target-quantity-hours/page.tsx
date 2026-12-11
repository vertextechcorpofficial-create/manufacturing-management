import TargetQuantityHoursModule from "@/modules/manufacturing-management/calendar-planning/target-quantity-hours/TargetQuantityHoursModule";
import { CalendarPlanningPageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function TargetQuantityHoursPage() {
    return (
        <CalendarPlanningPageShell submoduleTitle="Target Quantity & Hours">
            <TargetQuantityHoursModule />
        </CalendarPlanningPageShell>
    );
}
