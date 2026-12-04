"use client";

import CalendarOfScheduleModule from "../CalendarOfScheduleModule";

export default function MaterialAllocationModule() {
    return (
        <CalendarOfScheduleModule
            activeTab="material-allocation"
            apiEndpoint="/api/bia/calendar-of-schedule/material-allocation"
        />
    );
}
