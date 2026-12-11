"use client";

import CalendarPlanningModule from "../CalendarPlanningModule";

export default function TargetQuantityHoursModule() {
    return (
        <CalendarPlanningModule
            activeTab="target-qty"
            apiEndpoint="/api/manufacturing/calendar-planning/target-quantity-hours"
        />
    );
}
