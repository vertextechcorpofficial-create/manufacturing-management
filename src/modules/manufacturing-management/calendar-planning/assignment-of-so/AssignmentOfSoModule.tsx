"use client";

import CalendarPlanningModule from "../CalendarPlanningModule";

export default function AssignmentOfSoModule() {
    return (
        <CalendarPlanningModule
            activeTab="so-assignment"
            apiEndpoint="/api/manufacturing/calendar-planning/assignment-of-so"
        />
    );
}
