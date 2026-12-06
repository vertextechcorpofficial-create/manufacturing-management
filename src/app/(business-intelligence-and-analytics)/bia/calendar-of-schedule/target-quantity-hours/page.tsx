import TargetQuantityHoursModule from "@/modules/business-intelligence-and-analytics/calendar-of-schedule/target-quantity-hours/TargetQuantityHoursModule";
import { CalendarOfSchedulePageShell } from "../_page-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function TargetQuantityHoursPage() {
    return (
        <CalendarOfSchedulePageShell submoduleTitle="Target Quantity & Hours">
            <TargetQuantityHoursModule />
        </CalendarOfSchedulePageShell>
    );
}
