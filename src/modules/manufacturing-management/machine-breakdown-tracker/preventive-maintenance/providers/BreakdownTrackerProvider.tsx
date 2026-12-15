"use client";

import React, { createContext, useContext } from "react";
import {
    useBreakdownTracker,
    type UseBreakdownTrackerOptions,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/hooks/useBreakdownTracker";

type BreakdownTrackerContextValue = ReturnType<typeof useBreakdownTracker>;

const BreakdownTrackerContext = createContext<BreakdownTrackerContextValue | null>(null);

interface BreakdownTrackerProviderProps extends UseBreakdownTrackerOptions {
    children: React.ReactNode;
}

export function BreakdownTrackerProvider({
    children,
    loadParts = true,
    loadPm = true,
}: BreakdownTrackerProviderProps) {
    const value = useBreakdownTracker({ loadParts, loadPm });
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
