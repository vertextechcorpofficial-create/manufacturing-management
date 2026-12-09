"use client";

import React, { createContext, useContext } from "react";
import { useBreakdownTracker } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/hooks/useBreakdownTracker";

type BreakdownTrackerContextValue = ReturnType<typeof useBreakdownTracker>;

const BreakdownTrackerContext = createContext<BreakdownTrackerContextValue | null>(null);

export function BreakdownTrackerProvider({ children }: { children: React.ReactNode }) {
    const value = useBreakdownTracker();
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
