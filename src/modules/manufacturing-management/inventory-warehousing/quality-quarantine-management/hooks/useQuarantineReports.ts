"use client";

import { useCallback, useEffect, useState } from "react";
import { quarantineApi } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine-api";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import type { QuarantineReportSummary } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

export function useQuarantineReports(enabled: boolean) {
  const { refreshKey } = useQuarantineContext();
  const [reports, setReports] = useState<QuarantineReportSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!enabled) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await quarantineApi.getReports();
      setReports(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load quarantine reports.");
    } finally {
      setIsLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return { reports, isLoading, error, refresh: load };
}
