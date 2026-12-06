"use client";

import { useCallback, useEffect, useState } from "react";
import type {
    CreateDocumentInput,
    CreateEquipmentPayload,
    CreateMeterReadingInput,
    CreateTransferInput,
    EquipmentDashboardSummary,
    EquipmentDocumentRecord,
    EquipmentLifecycleEventRecord,
    EquipmentLookups,
    EquipmentMeterReadingRecord,
    EquipmentRecord,
    EquipmentTransferRecord,
    StatusTransitionInput,
    UpdateEquipmentPayload,
} from "../types/equipment.schema";

const API_BASE = "/api/manufacturing/master-data/equipments-machineries-master-data";

export interface EquipmentFilters {
    search: string;
    class_id: string;
    status: string;
    criticality: string;
    branch_id: string;
    department_id: string;
    work_center_id: string;
    available_only: boolean;
}

export interface EquipmentProfileData {
    equipment: EquipmentRecord;
    transfers: EquipmentTransferRecord[];
    documents: EquipmentDocumentRecord[];
    meters: EquipmentMeterReadingRecord[];
    events: EquipmentLifecycleEventRecord[];
}

const DEFAULT_FILTERS: EquipmentFilters = {
    search: "",
    class_id: "",
    status: "",
    criticality: "",
    branch_id: "",
    department_id: "",
    work_center_id: "",
    available_only: false,
};

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
        ...init,
        headers: {
            "Content-Type": "application/json",
            ...(init?.headers || {}),
        },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
        const msg = json.details?.length
            ? `${json.error}: ${json.details.join("; ")}`
            : json.error || `Request failed (${res.status})`;
        throw new Error(msg);
    }
    return json as T;
}

export function useEquipmentModule() {
    const [records, setRecords] = useState<EquipmentRecord[]>([]);
    const [summary, setSummary] = useState<EquipmentDashboardSummary | null>(null);
    const [lookups, setLookups] = useState<EquipmentLookups | null>(null);
    const [filters, setFilters] = useState<EquipmentFilters>(DEFAULT_FILTERS);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchLookups = useCallback(async () => {
        try {
            const res = await apiJson<{ data: EquipmentLookups }>(`${API_BASE}/lookups`);
            setLookups(res.data);
        } catch (err) {
            console.error("Failed to load equipment lookups:", err);
        }
    }, []);

    const refresh = useCallback(
        async (overrideFilters?: EquipmentFilters) => {
            const active = overrideFilters ?? filters;
            setIsLoading(true);
            setError(null);
            try {
                const sp = new URLSearchParams({ include_summary: "true" });
                if (active.search) sp.set("search", active.search);
                if (active.class_id) sp.set("class_id", active.class_id);
                if (active.status) sp.set("status", active.status);
                if (active.criticality) sp.set("criticality", active.criticality);
                if (active.branch_id) sp.set("branch_id", active.branch_id);
                if (active.department_id) sp.set("department_id", active.department_id);
                if (active.work_center_id) sp.set("work_center_id", active.work_center_id);
                if (active.available_only) sp.set("available_only", "true");

                const res = await apiJson<{ data: EquipmentRecord[]; summary: EquipmentDashboardSummary }>(
                    `${API_BASE}?${sp.toString()}`
                );
                setRecords(res.data || []);
                setSummary(res.summary || null);
            } catch (err) {
                setError(err instanceof Error ? err.message : "Failed to load equipment master data");
            } finally {
                setIsLoading(false);
            }
        },
        [filters]
    );

    useEffect(() => {
        void fetchLookups();
    }, [fetchLookups]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const fetchProfile = useCallback(async (id: number): Promise<EquipmentProfileData> => {
        const res = await apiJson<{ data: EquipmentProfileData }>(`${API_BASE}/${id}`);
        return res.data;
    }, []);

    const createRecord = useCallback(
        async (input: CreateEquipmentPayload) => {
            const res = await apiJson<{ data: EquipmentRecord }>(API_BASE, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await refresh();
            return res.data;
        },
        [refresh]
    );

    const updateRecord = useCallback(
        async (id: number, input: UpdateEquipmentPayload) => {
            const res = await apiJson<{ data: EquipmentRecord }>(`${API_BASE}/${id}`, {
                method: "PATCH",
                body: JSON.stringify(input),
            });
            await refresh();
            return res.data;
        },
        [refresh]
    );

    const transitionStatus = useCallback(
        async (id: number, input: StatusTransitionInput) => {
            const res = await apiJson<{ data: EquipmentRecord }>(`${API_BASE}/${id}/status`, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await refresh();
            return res.data;
        },
        [refresh]
    );

    const transferEquipment = useCallback(
        async (id: number, input: CreateTransferInput) => {
            const res = await apiJson<{ data: EquipmentTransferRecord }>(`${API_BASE}/${id}/transfer`, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await refresh();
            return res.data;
        },
        [refresh]
    );

    const addDocument = useCallback(
        async (id: number, input: CreateDocumentInput) => {
            const res = await apiJson<{ data: EquipmentDocumentRecord }>(`${API_BASE}/${id}/documents`, {
                method: "POST",
                body: JSON.stringify(input),
            });
            await refresh();
            return res.data;
        },
        [refresh]
    );

    const addMeterReading = useCallback(
        async (id: number, input: CreateMeterReadingInput) => {
            const res = await apiJson<{ data: EquipmentMeterReadingRecord }>(`${API_BASE}/${id}/meters`, {
                method: "POST",
                body: JSON.stringify(input),
            });
            return res.data;
        },
        []
    );

    const resetFilters = useCallback(() => {
        setFilters(DEFAULT_FILTERS);
    }, []);

    return {
        records,
        summary,
        lookups,
        filters,
        setFilters,
        resetFilters,
        isLoading,
        error,
        refresh,
        fetchProfile,
        createRecord,
        updateRecord,
        transitionStatus,
        transferEquipment,
        addDocument,
        addMeterReading,
    };
}
