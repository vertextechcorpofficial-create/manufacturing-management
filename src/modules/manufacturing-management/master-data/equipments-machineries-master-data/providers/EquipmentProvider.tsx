"use client";

import React, { createContext, useContext } from "react";
import { useEquipmentModule } from "../hooks/useEquipment";

type EquipmentContextValue = ReturnType<typeof useEquipmentModule>;

const EquipmentContext = createContext<EquipmentContextValue | null>(null);

export function EquipmentProvider({ children }: { children: React.ReactNode }) {
    const value = useEquipmentModule();
    return <EquipmentContext.Provider value={value}>{children}</EquipmentContext.Provider>;
}

export function useEquipmentContext(): EquipmentContextValue {
    const ctx = useContext(EquipmentContext);
    if (!ctx) {
        throw new Error("useEquipmentContext must be used inside EquipmentProvider");
    }
    return ctx;
}
