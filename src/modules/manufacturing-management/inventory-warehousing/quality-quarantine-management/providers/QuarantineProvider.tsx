"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { quarantineApi } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine-api";
import type {
  QuarantineLookupData,
  QuarantineRegisterFilters,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

interface QuarantineContextValue {
  filters: QuarantineRegisterFilters;
  setFilters: React.Dispatch<React.SetStateAction<QuarantineRegisterFilters>>;
  resetFilters: () => void;
  selectedCaseId: number | null;
  setSelectedCaseId: (id: number | null) => void;
  labelCaseId: number | null;
  setLabelCaseId: (id: number | null) => void;
  isCreateOpen: boolean;
  setIsCreateOpen: (open: boolean) => void;
  lookups: QuarantineLookupData;
  isLoadingLookups: boolean;
  refreshKey: number;
  triggerRefresh: () => void;
}

const DEFAULT_FILTERS: QuarantineRegisterFilters = {
  search: "",
  source_type: "ALL",
  item_type: "ALL",
  severity: "ALL",
  status: "ALL",
  branch_id: "ALL",
  aging_bucket: "ALL",
  page: 1,
  limit: 20,
};

const EMPTY_LOOKUPS: QuarantineLookupData = {
  time_zone: "Asia/Manila",
  branches: [],
  users: [],
  departments: [],
  suppliers: [],
  defect_reasons: [],
  products: [],
  onhand_lots: [],
};

const QuarantineContext = createContext<QuarantineContextValue | null>(null);

export function QuarantineProvider({ children }: { children: React.ReactNode }) {
  const [filters, setFilters] = useState<QuarantineRegisterFilters>(DEFAULT_FILTERS);
  const [selectedCaseId, setSelectedCaseId] = useState<number | null>(null);
  const [labelCaseId, setLabelCaseId] = useState<number | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [lookups, setLookups] = useState<QuarantineLookupData>(EMPTY_LOOKUPS);
  const [isLoadingLookups, setIsLoadingLookups] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    quarantineApi
      .getLookups()
      .then((data) => {
        if (active && data) setLookups(data);
      })
      .catch(() => {
        // Keep empty lookups on error
      })
      .finally(() => {
        if (active) setIsLoadingLookups(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
  }, []);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  return (
    <QuarantineContext.Provider
      value={{
        filters,
        setFilters,
        resetFilters,
        selectedCaseId,
        setSelectedCaseId,
        labelCaseId,
        setLabelCaseId,
        isCreateOpen,
        setIsCreateOpen,
        lookups,
        isLoadingLookups,
        refreshKey,
        triggerRefresh,
      }}
    >
      {children}
    </QuarantineContext.Provider>
  );
}

export function useQuarantineContext(): QuarantineContextValue {
  const ctx = useContext(QuarantineContext);
  if (!ctx) {
    throw new Error("useQuarantineContext must be used inside QuarantineProvider.");
  }
  return ctx;
}
