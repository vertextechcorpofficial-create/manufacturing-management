"use client";

import { useCallback, useEffect, useState } from "react";
import { quarantineApi } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine-api";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import type {
  QuarantineKpis,
  QuarantineRegisterItem,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

const EMPTY_KPIS: QuarantineKpis = {
  open_cases: 0,
  quarantined_qty: 0,
  total_exposure_value: 0,
  overdue_cases: 0,
  critical_open_cases: 0,
  pending_approval_cases: 0,
};

const FILTER_DEBOUNCE_MS = 350;

export function useQuarantineRegister() {
  const { filters, refreshKey } = useQuarantineContext();
  const [items, setItems] = useState<QuarantineRegisterItem[]>([]);
  const [total, setTotal] = useState(0);
  const [kpis, setKpis] = useState<QuarantineKpis>(EMPTY_KPIS);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await quarantineApi.listRegister(filters);
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setKpis(data.kpis ?? EMPTY_KPIS);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load quarantine register.");
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      void load();
    }, FILTER_DEBOUNCE_MS);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [load, refreshKey]);

  return { items, total, kpis, isLoading, error, refresh: load };
}
