"use client";

import CalendarPlanningModule from "../CalendarPlanningModule";

export default function LineItemMachineAssignmentModule() {
    return (
        <CalendarPlanningModule
            activeTab="machine-assignment"
            apiEndpoint="/api/manufacturing/calendar-planning/line-item-machine-assignment"
        />
    );
}
