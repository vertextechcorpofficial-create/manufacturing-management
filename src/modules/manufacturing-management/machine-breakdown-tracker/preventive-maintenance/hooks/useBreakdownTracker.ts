"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
    API_BASE,
    MAX_MEDIA_UPLOAD_BYTES,
    MAX_MEDIA_UPLOAD_MB,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";
import { SPARE_PARTS_API_BASE } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.constants";
import type {
    CreateTicketInput,
    TicketPatchInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.schema";
import type {
    CreatePurchaseRequestInput,
    CustodyActionInput,
    PartPatchInput,
    PurchaseRequestPatchInput,
    ReceiveDeliveryInput,
    RegisterPartInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.schema";
import type {
    CreatePmHolidayInput,
    CreatePmRegistrationInput,
    PmOccurrencePatchInput,
    PmRegistrationPatchInput,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import type {
    AuthenticatedActor,
    BreakdownTicket,
    BreakdownViewTab,
    MachineItem,
    MediaAttachmentInput,
    RoutingInfo,
    SfeSyncResult,
    TechnicianOption,
    TrackerSnapshot,
    WorkStationInfo,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";
import type {
    PurchaseRequest,
    SparePart,
    SparePartCustodyDoc,
    SparePartReceipt,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";
import type {
    PmHoliday,
    PmOccurrence,
    PmRegistration,
    PmSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.types";
import { BUILTIN_PH_HOLIDAYS } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.constants";

const PM_API_BASE = `${API_BASE}/pm`;

const EMPTY_SPARE_PARTS: SparePartsSnapshot = {
    parts: [],
    custody: [],
    movements: [],
    purchaseRequests: [],
    receipts: [],
    custodyDocs: [],
    suppliers: [],
};

const EMPTY_PM: PmSnapshot = {
    registrations: [],
    occurrences: [],
    holidays: BUILTIN_PH_HOLIDAYS,
};

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
        ...init,
        headers: {
            "Content-Type": "application/json",
            ...(init?.headers ?? {}),
        },
    });
    const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        details?: string[];
        data?: unknown;
    };
    if (!res.ok) {
        const msg =
            json.details && json.details.length > 0
                ? `${json.error ?? "Validation error"}: ${json.details.join("; ")}`
                : json.error || `Request failed (${res.status})`;
        throw new Error(msg);
    }
    return json as T;
}

export interface UseBreakdownTrackerOptions {
    loadParts?: boolean;
    loadPm?: boolean;
}

export function useBreakdownTracker(options: UseBreakdownTrackerOptions = {}) {
    const shouldLoadParts = options.loadParts ?? true;
    const shouldLoadPm = options.loadPm ?? true;
    const [machines, setMachines] = useState<MachineItem[]>([]);
    const [workStations, setWorkStations] = useState<WorkStationInfo[]>([]);
    const [routes, setRoutes] = useState<RoutingInfo[]>([]);
    const [tickets, setTickets] = useState<BreakdownTicket[]>([]);
    const [technicians, setTechnicians] = useState<TechnicianOption[]>([]);
    const [currentUser, setCurrentUser] = useState<AuthenticatedActor>({
        id: null,
        name: "Operator",
        role: "User",
    });
    const [lastSyncedAt, setLastSyncedAt] = useState<string>(() => new Date().toISOString());

    const [activeView, setActiveView] = useState<BreakdownViewTab>("floor");
    const [isLoading, setIsLoading] = useState(true);
    const [isSyncing, setIsSyncing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [nowMs, setNowMs] = useState<number>(() => Date.now());

    // Spare parts state (Phase 2)
    const [spareParts, setSpareParts] = useState<SparePartsSnapshot>(EMPTY_SPARE_PARTS);
    const [partsError, setPartsError] = useState<string | null>(null);

    // Preventive Maintenance state (Phase 3)
    const [pm, setPm] = useState<PmSnapshot>(EMPTY_PM);
    const [pmError, setPmError] = useState<string | null>(null);

    // Live 1s ticker for open ticket downtime clocks
    useEffect(() => {
        const timer = setInterval(() => {
            setNowMs(Date.now());
        }, 1000);
        return () => clearInterval(timer);
    }, []);

    const loadSnapshot = useCallback(async (silent = false) => {
        if (!silent) setIsLoading(true);
        setError(null);
        try {
            const res = await apiJson<{ data: TrackerSnapshot }>(API_BASE);
            const snap = res.data;
            setMachines(snap.machines ?? []);
            setWorkStations(snap.workStations ?? []);
            setRoutes(snap.routes ?? []);
            setTickets(snap.tickets ?? []);
            setTechnicians(snap.technicians ?? []);
            if (snap.currentUser) setCurrentUser(snap.currentUser);
            setLastSyncedAt(snap.lastSyncedAt || new Date().toISOString());
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load Machine Breakdown Tracker.";
            setError(msg);
        } finally {
            if (!silent) setIsLoading(false);
        }
    }, []);

    const loadSpareParts = useCallback(async () => {
        setPartsError(null);
        try {
            const res = await apiJson<{ data: SparePartsSnapshot }>(SPARE_PARTS_API_BASE);
            setSpareParts(res.data && Array.isArray(res.data.parts) ? res.data : EMPTY_SPARE_PARTS);
        } catch (err) {
            setPartsError(
                err instanceof Error ? err.message : "Failed to load Spare Parts data."
            );
        }
    }, []);

    const loadPm = useCallback(async () => {
        setPmError(null);
        try {
            const res = await apiJson<{ data: PmSnapshot }>(PM_API_BASE);
            setPm({ ...EMPTY_PM, ...(res.data ?? {}) });
        } catch (err) {
            setPmError(
                err instanceof Error ? err.message : "Failed to load Preventive Maintenance data."
            );
        }
    }, []);

    useEffect(() => {
        void loadSnapshot(false);
        if (shouldLoadParts) void loadSpareParts();
        if (shouldLoadPm) void loadPm();
    }, [loadSnapshot, loadSpareParts, loadPm, shouldLoadParts, shouldLoadPm]);

    // Overlay "maintenance" (Planned PM) status on running machines with an in-progress PM
    const effectiveMachines = useMemo<MachineItem[]>(() => {
        const inProgressAssetIds = new Set(
            pm.occurrences.filter((o) => o.status === "inprogress").map((o) => o.assetId)
        );
        if (inProgressAssetIds.size === 0) return machines;
        return machines.map((m) =>
            m.status === "running" && inProgressAssetIds.has(m.id)
                ? { ...m, status: "maintenance" }
                : m
        );
    }, [machines, pm.occurrences]);

    const refreshSfe = useCallback(async () => {
        if (isSyncing) return;
        setIsSyncing(true);
        try {
            const res = await apiJson<{ data: SfeSyncResult }>(`${API_BASE}/sfe-sync`, {
                method: "POST",
            });
            await loadSnapshot(true);
            setLastSyncedAt(res.data.syncedAt);
            toast.success(res.data.message);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Shop Floor Execution sync failed.");
        } finally {
            setIsSyncing(false);
        }
    }, [isSyncing, loadSnapshot]);

    const createTicket = useCallback(
        async (input: CreateTicketInput): Promise<BreakdownTicket> => {
            const res = await apiJson<{ data: BreakdownTicket }>(`${API_BASE}/tickets`, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await loadSnapshot(true);
            return res.data;
        },
        [loadSnapshot]
    );

    const patchTicket = useCallback(
        async (ticketId: number, input: TicketPatchInput): Promise<BreakdownTicket> => {
            const res = await apiJson<{ data: BreakdownTicket }>(`${API_BASE}/tickets/${ticketId}`, {
                method: "PATCH",
                body: JSON.stringify(input),
            });
            await Promise.all([loadSnapshot(true), loadSpareParts()]);
            return res.data;
        },
        [loadSnapshot, loadSpareParts]
    );

    const registerPart = useCallback(
        async (input: RegisterPartInput): Promise<SparePart> => {
            const res = await apiJson<{ data: SparePart }>(SPARE_PARTS_API_BASE, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await loadSpareParts();
            return res.data;
        },
        [loadSpareParts]
    );

    const patchPart = useCallback(
        async (partId: number, input: PartPatchInput): Promise<SparePart> => {
            const res = await apiJson<{ data: SparePart }>(`${SPARE_PARTS_API_BASE}/${partId}`, {
                method: "PATCH",
                body: JSON.stringify(input),
            });
            await loadSpareParts();
            return res.data;
        },
        [loadSpareParts]
    );

    const createPurchaseRequest = useCallback(
        async (input: CreatePurchaseRequestInput): Promise<PurchaseRequest> => {
            const res = await apiJson<{ data: PurchaseRequest }>(
                `${SPARE_PARTS_API_BASE}/purchase-requests`,
                {
                    method: "POST",
                    body: JSON.stringify(input),
                }
            );
            await loadSpareParts();
            return res.data;
        },
        [loadSpareParts]
    );

    const patchPurchaseRequest = useCallback(
        async (prId: number, input: PurchaseRequestPatchInput): Promise<PurchaseRequest> => {
            const res = await apiJson<{ data: PurchaseRequest }>(
                `${SPARE_PARTS_API_BASE}/purchase-requests/${prId}`,
                {
                    method: "PATCH",
                    body: JSON.stringify(input),
                }
            );
            await loadSpareParts();
            return res.data;
        },
        [loadSpareParts]
    );

    const receiveDelivery = useCallback(
        async (input: ReceiveDeliveryInput): Promise<SparePartReceipt> => {
            const res = await apiJson<{ data: SparePartReceipt }>(
                `${SPARE_PARTS_API_BASE}/receipts`,
                {
                    method: "POST",
                    body: JSON.stringify(input),
                }
            );
            await loadSpareParts();
            return res.data;
        },
        [loadSpareParts]
    );

    const custodyAction = useCallback(
        async (input: CustodyActionInput): Promise<SparePartCustodyDoc> => {
            const res = await apiJson<{ data: SparePartCustodyDoc }>(
                `${SPARE_PARTS_API_BASE}/custody`,
                {
                    method: "POST",
                    body: JSON.stringify(input),
                }
            );
            await Promise.all([loadSpareParts(), loadSnapshot(true)]);
            return res.data;
        },
        [loadSpareParts, loadSnapshot]
    );

    const createPmRegistration = useCallback(
        async (input: CreatePmRegistrationInput): Promise<PmRegistration> => {
            const res = await apiJson<{ data: PmRegistration }>(PM_API_BASE, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await loadPm();
            return res.data;
        },
        [loadPm]
    );

    const patchPmRegistration = useCallback(
        async (regId: number, input: PmRegistrationPatchInput): Promise<PmRegistration> => {
            const res = await apiJson<{ data: PmRegistration }>(
                `${PM_API_BASE}/registrations/${regId}`,
                {
                    method: "PATCH",
                    body: JSON.stringify(input),
                }
            );
            await loadPm();
            return res.data;
        },
        [loadPm]
    );

    const patchPmOccurrence = useCallback(
        async (
            occId: number,
            input: PmOccurrencePatchInput
        ): Promise<{ occurrence: PmOccurrence; followUpTicketNo: string | null }> => {
            const res = await apiJson<{
                data: { occurrence: PmOccurrence; followUpTicketNo: string | null };
            }>(`${PM_API_BASE}/occurrences/${occId}`, {
                method: "PATCH",
                body: JSON.stringify(input),
            });
            await Promise.all([loadPm(), loadSpareParts(), loadSnapshot(true)]);
            return res.data;
        },
        [loadPm, loadSpareParts, loadSnapshot]
    );

    const createPmHoliday = useCallback(
        async (input: CreatePmHolidayInput): Promise<PmHoliday> => {
            const res = await apiJson<{ data: PmHoliday }>(`${PM_API_BASE}/holidays`, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await loadPm();
            return res.data;
        },
        [loadPm]
    );

    const deletePmHoliday = useCallback(
        async (holidayId: number): Promise<void> => {
            await apiJson<{ ok: boolean }>(`${PM_API_BASE}/holidays?id=${holidayId}`, {
                method: "DELETE",
            });
            await loadPm();
        },
        [loadPm]
    );

    const uploadMediaFile = useCallback(async (file: File): Promise<MediaAttachmentInput> => {
        if (file.size > MAX_MEDIA_UPLOAD_BYTES) {
            throw new Error(
                `"${file.name}" exceeds the ${MAX_MEDIA_UPLOAD_MB} MB maximum upload limit.`
            );
        }
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch(`${API_BASE}/media`, {
            method: "POST",
            body: fd,
        });
        const json = (await res.json().catch(() => ({}))) as {
            data?: MediaAttachmentInput;
            error?: string;
        };
        if (!res.ok || !json.data) {
            throw new Error(json.error || "Failed to upload file.");
        }
        return json.data;
    }, []);

    return {
        machines: effectiveMachines,
        workStations,
        routes,
        tickets,
        technicians,
        currentUser,
        lastSyncedAt,
        nowMs,
        activeView,
        setActiveView,
        isLoading,
        isSyncing,
        error,
        reload: loadSnapshot,
        refreshSfe,
        createTicket,
        patchTicket,
        uploadMediaFile,
        spareParts,
        partsError,
        reloadSpareParts: loadSpareParts,
        registerPart,
        patchPart,
        createPurchaseRequest,
        patchPurchaseRequest,
        receiveDelivery,
        custodyAction,
        pm,
        pmError,
        reloadPm: loadPm,
        createPmRegistration,
        patchPmRegistration,
        patchPmOccurrence,
        createPmHoliday,
        deletePmHoliday,
    };
}
