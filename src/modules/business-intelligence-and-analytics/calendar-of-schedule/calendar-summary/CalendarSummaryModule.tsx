"use client";

import CalendarOfScheduleModule from "../CalendarOfScheduleModule";

export default function CalendarSummaryModule() {
    return (
        <CalendarOfScheduleModule
            activeTab="calendar-summary"
            apiEndpoint="/api/bia/calendar-of-schedule/calendar-summary"
        />
    );
}
