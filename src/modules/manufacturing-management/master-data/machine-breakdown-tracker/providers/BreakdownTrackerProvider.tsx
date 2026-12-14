"use client";

import React, { createContext, useContext } from "react";
import { useBreakdownTracker } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/hooks/useBreakdownTracker";
import type { BreakdownViewTab } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.types";

type BreakdownTrackerContextValue = ReturnType<typeof useBreakdownTracker>;

const BreakdownTrackerContext = createContext<BreakdownTrackerContextValue | null>(null);

export function BreakdownTrackerProvider({
    initialView = "floor",
    children,
}: {
    initialView?: BreakdownViewTab;
    children: React.ReactNode;
}) {
    const value = useBreakdownTracker(initialView);
    return (
        <BreakdownTrackerContext.Provider value={value}>
            {children}
        </BreakdownTrackerContext.Provider>
    );
}

export function useBreakdownTrackerContext(): BreakdownTrackerContextValue {
    const ctx = useContext(BreakdownTrackerContext);
    if (!ctx) {
        throw new Error(
            "useBreakdownTrackerContext must be used inside BreakdownTrackerProvider"
        );
    }
    return ctx;
}
