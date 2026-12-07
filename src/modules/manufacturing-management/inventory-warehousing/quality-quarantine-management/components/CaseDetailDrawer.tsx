"use client";

import React, { useState } from "react";
import { Printer, Lock, RotateCcw, Ban } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import { useQuarantineCase } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/hooks/useQuarantineCase";
import {
  formatCurrencyPHP,
  formatDateTimeDisplay,
  formatEnumLabel,
  formatQty,
  formatStatusLabel,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";
import { InspectionTestingPanel } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/InspectionTestingPanel";
import { DispositionApprovalPanel } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/DispositionApprovalPanel";
import { ExecutionPostingPanel } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/ExecutionPostingPanel";

export function CaseDetailDrawer() {
  const { selectedCaseId, setSelectedCaseId, setLabelCaseId, lookups } = useQuarantineContext();
  const {
    detail,
    isLoading,
    isSubmitting,
    error,
    postHold,
    recordInspection,
    submitDisposition,
    decideApproval,
    executePosting,
    reopenCase,
    cancelDraft,
  } = useQuarantineCase(selectedCaseId);

  const [holdLocationOverride, setHoldLocationOverride] = useState<string | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const holdLocation = holdLocationOverride ?? detail?.quarantine_location ?? "";

  return (
    <Sheet open={selectedCaseId !== null} onOpenChange={(open) => !open && setSelectedCaseId(null)}>
      <SheetContent className="w-full overflow-y-auto p-6 sm:max-w-4xl">
        <SheetHeader>
          <div className="flex items-center justify-between pr-6">
            <div>
              <SheetTitle className="font-mono text-lg">
                {detail ? detail.case_no : "Quarantine Case"}
              </SheetTitle>
              <SheetDescription className="text-sm">
                {detail
                  ? `${formatEnumLabel(detail.source_type)} · ${formatEnumLabel(detail.item_type)}`
                  : "Loading case details..."}
              </SheetDescription>
            </div>
            {detail && (
              <div className="flex items-center gap-2">
                <Badge variant="outline">{formatStatusLabel(detail.status)}</Badge>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => setLabelCaseId(detail.id)}
                >
                  <Printer className="mr-1 h-3.5 w-3.5" /> Label
                </Button>
              </div>
            )}
          </div>
        </SheetHeader>

        {error && (
          <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        {isLoading || !detail ? (
          <div className="py-12 text-center text-xs text-muted-foreground">
            Loading quarantine case...
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Draft Hold Action Bar */}
            {detail.status === "DRAFT" && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50/60 p-3 text-xs">
                <Input
                  value={holdLocation}
                  onChange={(e) => setHoldLocationOverride(e.target.value)}
                  placeholder="Quarantine Bin / Cage"
                  className="h-8 max-w-[200px] bg-background text-xs"
                />
                <Button
                  size="sm"
                  className="h-8"
                  disabled={isSubmitting}
                  onClick={() =>
                    postHold({
                      quarantine_location: (holdLocation || detail.quarantine_location || "").trim(),
                    })
                  }
                >
                  <Lock className="mr-1.5 h-3.5 w-3.5" /> Post Quarantine Hold
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 text-red-600"
                  disabled={isSubmitting}
                  onClick={() => cancelDraft()}
                >
                  <Ban className="mr-1.5 h-3.5 w-3.5" /> Cancel Draft
                </Button>
              </div>
            )}

            {/* Closed Case Controlled Reopen Bar */}
            {detail.status === "CLOSED" && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-3 text-xs">
                <Input
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder="Reason for controlled reopening (min 5 chars)..."
                  className="h-8 flex-1 bg-background text-xs"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8"
                  disabled={isSubmitting || reopenReason.trim().length < 5}
                  onClick={async () => {
                    await reopenCase({ reason: reopenReason.trim(), authority_level: "QA_MANAGER" });
                    setReopenReason("");
                  }}
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Reopen Case
                </Button>
              </div>
            )}

            <Tabs defaultValue="overview">
              <TabsList className="grid w-full grid-cols-5 h-10">
                <TabsTrigger value="overview" className="text-sm">Overview</TabsTrigger>
                <TabsTrigger value="inspection" className="text-sm">Inspection</TabsTrigger>
                <TabsTrigger value="disposition" className="text-sm">Disposition</TabsTrigger>
                <TabsTrigger value="execution" className="text-sm">Execution</TabsTrigger>
                <TabsTrigger value="audit" className="text-sm">Audit Trail</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="mt-4 space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-md border p-3 sm:grid-cols-3">
                  <div>
                    <div className="text-xs text-muted-foreground">Branch</div>
                    <div className="font-medium">{detail.branch_name}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Quarantine Location</div>
                    <div className="font-medium">{detail.quarantine_location || "Unassigned"}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Severity / Defect</div>
                    <div className="font-medium">
                      {detail.severity} · {detail.defect_code}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">QA Owner</div>
                    <div className="font-medium">{detail.owner_name}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Target Decision</div>
                    <div className="font-medium">{detail.target_decision_date?.slice(0, 10)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Exposure Value</div>
                    <div className="font-mono font-semibold">
                      {formatCurrencyPHP(detail.total_exposure_value)}
                    </div>
                  </div>
                </div>

                {detail.description && (
                  <div className="rounded-md border p-3">
                    <div className="mb-1 text-[10px] font-semibold uppercase text-muted-foreground">
                      Description / Findings
                    </div>
                    <div>{detail.description}</div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="font-semibold">Affected Stock ({detail.stock_items.length})</div>
                  {detail.stock_items.map((si) => (
                    <div key={si.id} className="rounded-md border p-2.5 flex justify-between">
                      <div>
                        <div className="font-medium">
                          {si.product_code ? `${si.product_code} — ` : ""}
                          {si.product_name}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Lot: {si.lot_no || "N/A"} · Serial: {si.serial_no || "N/A"} · Condition:{" "}
                          {formatEnumLabel(si.stock_condition)}
                        </div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="font-semibold">Hold: {formatQty(si.qty_remaining_hold)}</div>
                        <div className="text-xs text-muted-foreground">
                          Affected: {formatQty(si.qty_affected)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="inspection" className="mt-3">
                <InspectionTestingPanel
                  detail={detail}
                  isSubmitting={isSubmitting}
                  onRecordInspection={recordInspection}
                />
              </TabsContent>

              <TabsContent value="disposition" className="mt-3">
                <DispositionApprovalPanel
                  detail={detail}
                  isSubmitting={isSubmitting}
                  onSubmitDisposition={submitDisposition}
                  onDecideApproval={decideApproval}
                />
              </TabsContent>

              <TabsContent value="execution" className="mt-3">
                <ExecutionPostingPanel
                  detail={detail}
                  isSubmitting={isSubmitting}
                  onExecutePosting={executePosting}
                />
              </TabsContent>

              <TabsContent value="audit" className="mt-4 space-y-2.5 text-sm">
                {detail.approvals.length === 0 ? (
                  <div className="rounded-md border border-dashed p-6 text-center text-muted-foreground">
                    No approval or audit actions recorded yet.
                  </div>
                ) : (
                  detail.approvals.map((a) => (
                    <div key={a.id} className="rounded-md border p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{formatEnumLabel(a.action_type)}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatDateTimeDisplay(a.created_at, lookups.time_zone)}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        By {a.acted_by_name} {a.authority_level ? `(${a.authority_level})` : ""}
                      </div>
                      {a.comments && <div className="mt-1">{a.comments}</div>}
                    </div>
                  ))
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
