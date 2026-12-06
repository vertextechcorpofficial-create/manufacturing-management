"use client";

import CalendarOfScheduleModule from "../CalendarOfScheduleModule";

export default function LineItemMachineAssignmentModule() {
    return (
        <CalendarOfScheduleModule
            activeTab="machine-assignment"
            apiEndpoint="/api/bia/calendar-of-schedule/line-item-machine-assignment"
        />
    );
}
