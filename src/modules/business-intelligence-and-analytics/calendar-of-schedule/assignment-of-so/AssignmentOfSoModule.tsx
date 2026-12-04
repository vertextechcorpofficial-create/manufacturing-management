"use client";

import CalendarOfScheduleModule from "../CalendarOfScheduleModule";

export default function AssignmentOfSoModule() {
    return (
        <CalendarOfScheduleModule
            activeTab="so-assignment"
            apiEndpoint="/api/bia/calendar-of-schedule/assignment-of-so"
        />
    );
}
