"use client";

import CalendarPlanningModule from "../CalendarPlanningModule";

export default function MaterialAllocationModule() {
    return (
        <CalendarPlanningModule
            activeTab="material-allocation"
            apiEndpoint="/api/manufacturing/calendar-planning/material-allocation"
        />
    );
}
