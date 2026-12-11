"use client";

import CalendarPlanningModule from "../CalendarPlanningModule";

export default function CalendarSummaryModule() {
    return (
        <CalendarPlanningModule
            activeTab="calendar-summary"
            apiEndpoint="/api/manufacturing/calendar-planning/calendar-summary"
        />
    );
}
