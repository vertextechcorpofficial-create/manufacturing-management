"use client";

import React, { useState } from "react";
import { Plus, RefreshCw, BarChart3, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  QuarantineProvider,
  useQuarantineContext,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import { useQuarantineRegister } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/hooks/useQuarantineRegister";
import { QuarantineKpiCards } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/QuarantineKpiCards";
import { QuarantineFilterBar } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/QuarantineFilterBar";
import { QuarantineRegisterTable } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/QuarantineRegisterTable";
import { CreateQuarantineModal } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/CreateQuarantineModal";
import { CaseDetailDrawer } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/CaseDetailDrawer";
import { QuarantineLabelModal } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/QuarantineLabelModal";
import { QuarantineReportsView } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/QuarantineReportsView";

function QualityQuarantineWorkspace() {
  const [activeTab, setActiveTab] = useState<"register" | "reports">("register");
  const {
    filters,
    setFilters,
    setIsCreateOpen,
    setSelectedCaseId,
    setLabelCaseId,
    triggerRefresh,
  } = useQuarantineContext();
  const { items, total, kpis, isLoading, error } = useQuarantineRegister();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "register" | "reports")}
        >
          <TabsList className="h-10">
            <TabsTrigger value="register" className="text-sm px-4">
              <ClipboardList className="mr-2 h-4 w-4" />
              Quarantine Register
            </TabsTrigger>
            <TabsTrigger value="reports" className="text-sm px-4">
              <BarChart3 className="mr-2 h-4 w-4" />
              Reports &amp; Analytics
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9 px-3.5 text-sm" onClick={triggerRefresh}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button size="sm" className="h-9 px-4 text-sm" onClick={() => setIsCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            New Quarantine Case
          </Button>
        </div>
      </div>

      <QuarantineKpiCards kpis={kpis} isLoading={isLoading} />

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <Tabs value={activeTab}>
        <TabsContent value="register" className="mt-0 space-y-3">
          <QuarantineFilterBar />
          <QuarantineRegisterTable
            items={items}
            total={total}
            page={filters.page ?? 1}
            limit={filters.limit ?? 20}
            isLoading={isLoading}
            onPageChange={(page) => setFilters((prev) => ({ ...prev, page }))}
            onSelectCase={(id) => setSelectedCaseId(id)}
            onPrintLabel={(id) => setLabelCaseId(id)}
          />
        </TabsContent>

        <TabsContent value="reports" className="mt-0">
          <QuarantineReportsView enabled={activeTab === "reports"} />
        </TabsContent>
      </Tabs>

      <CreateQuarantineModal />
      <CaseDetailDrawer />
      <QuarantineLabelModal />
    </div>
  );
}

export default function QualityQuarantineModule() {
  return (
    <QuarantineProvider>
      <QualityQuarantineWorkspace />
    </QuarantineProvider>
  );
}
