import { useCallback, useState } from "react";
import { BarcodePrintSettings } from "../types";

const STORAGE_KEY = "lot-registry-barcode-print-settings";

export const DEFAULT_BARCODE_SETTINGS: BarcodePrintSettings = {
    layout: "portrait",
    paper: "A4",
    customWidthMm: 50,
    customHeightMm: 30,
    columns: 3,
    gapMm: 4,
    showBorder: true,
    zoom: 100,
    showBarcodeNumber: true,
    showLotName: true,
    showBranch: false,
    showCapacity: false
};

function readStored(): BarcodePrintSettings {
    if (typeof window === "undefined") return DEFAULT_BARCODE_SETTINGS;
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_BARCODE_SETTINGS;
        return { ...DEFAULT_BARCODE_SETTINGS, ...JSON.parse(raw) };
    } catch {
        return DEFAULT_BARCODE_SETTINGS;
    }
}

export function useBarcodePrintSettings() {
    const [settings, setSettings] = useState<BarcodePrintSettings>(readStored);

    const update = useCallback((patch: Partial<BarcodePrintSettings>) => {
        setSettings((prev) => {
            const next = { ...prev, ...patch };
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            } catch {
                // preferences only; ignore storage errors
            }
            return next;
        });
    }, []);

    return { settings, update };
}
