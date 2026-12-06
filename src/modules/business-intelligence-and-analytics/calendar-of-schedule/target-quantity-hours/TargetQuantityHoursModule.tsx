"use client";

import CalendarOfScheduleModule from "../CalendarOfScheduleModule";

export default function TargetQuantityHoursModule() {
    return (
        <CalendarOfScheduleModule
            activeTab="target-qty"
            apiEndpoint="/api/bia/calendar-of-schedule/target-quantity-hours"
        />
    );
}
