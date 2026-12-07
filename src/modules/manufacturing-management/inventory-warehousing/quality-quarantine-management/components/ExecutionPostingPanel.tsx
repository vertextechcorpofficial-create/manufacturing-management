"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatDateTimeDisplay,
  formatEnumLabel,
  formatQty,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import type { ExecutePostingInput } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.schema";
import type {
  QuarantineCaseDetail,
  QuarantineDispositionRow,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

interface ExecutionPostingPanelProps {
  detail: QuarantineCaseDetail;
  isSubmitting: boolean;
  onExecutePosting: (payload: ExecutePostingInput) => Promise<unknown>;
}

function DispositionExecutionRow({
  disp,
  isSubmitting,
  onExecutePosting,
}: {
  disp: QuarantineDispositionRow;
  isSubmitting: boolean;
  onExecutePosting: (payload: ExecutePostingInput) => Promise<unknown>;
}) {
  const { lookups } = useQuarantineContext();
  const remaining = Math.max(0, Number(disp.quantity) - Number(disp.executed_quantity));
  const [execQty, setExecQty] = useState(String(remaining));
  const [destination, setDestination] = useState(disp.destination_location ?? "");
  const [disposalMethod, setDisposalMethod] = useState(disp.disposal_method ?? "");
  const [certRef, setCertRef] = useState(disp.disposal_certificate_ref ?? "");
  const [rtvOrJobRef, setRtvOrJobRef] = useState(
    disp.rtv_reference ?? disp.rework_job_order_ref ?? ""
  );

  const canExecute =
    remaining > 0 &&
    (disp.execution_status === "APPROVED" || disp.execution_status === "PARTIALLY_EXECUTED");

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault();
    const idempotencyKey = `POST-${disp.case_id}-${disp.id}-${Date.now()}`;
    await onExecutePosting({
      disposition_id: disp.id,
      execute_quantity: Number(execQty),
      idempotency_key: idempotencyKey,
      destination_location: destination || null,
      disposal_method: disposalMethod || null,
      disposal_certificate_ref: certRef || null,
      rtv_reference: disp.disposition_type === "RETURN_TO_SUPPLIER" ? rtvOrJobRef || null : null,
      rework_job_order_ref: disp.disposition_type === "REWORK" ? rtvOrJobRef || null : null,
    });
  };

  return (
    <div className="rounded-md border p-3.5 space-y-3 text-sm">
      <div className="flex items-center justify-between">
        <div>
          <span className="font-semibold">{formatEnumLabel(disp.disposition_type)}</span>
          <span className="ml-2 text-muted-foreground">
            Approved: {formatQty(disp.quantity)} · Executed: {formatQty(disp.executed_quantity)} · Remaining: {formatQty(remaining)}
          </span>
        </div>
        <Badge variant="outline" className="text-[10px]">
          {formatEnumLabel(disp.execution_status)}
        </Badge>
      </div>

      {disp.posting_reference && (
        <div className="text-xs text-emerald-700">
          Posted Ref: <span className="font-mono">{disp.posting_reference}</span> (
          {formatDateTimeDisplay(disp.posting_date, lookups.time_zone)})
        </div>
      )}

      {canExecute && (
        <form onSubmit={handlePost} className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-4">
          <div className="space-y-1">
            <Label className="text-xs font-medium">Execute Qty *</Label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              max={remaining}
              required
              value={execQty}
              onChange={(e) => setExecQty(e.target.value)}
              className="h-9 w-full text-sm"
            />
          </div>

          {disp.disposition_type === "SCRAP_DISPOSE" ? (
            <>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Disposal Method *</Label>
                <Input
                  required
                  value={disposalMethod}
                  onChange={(e) => setDisposalMethod(e.target.value)}
                  placeholder="Incineration / Certified Scrap"
                  className="h-9 w-full text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Certificate / Evidence Ref *</Label>
                <Input
                  required
                  value={certRef}
                  onChange={(e) => setCertRef(e.target.value)}
                  placeholder="CERT-2026-..."
                  className="h-9 w-full text-sm"
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <Label className="text-xs font-medium">Destination Bin / Area</Label>
                <Input
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="e.g. FG-WH-01"
                  className="h-9 w-full text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">RTV / Rework Order Ref</Label>
                <Input
                  value={rtvOrJobRef}
                  onChange={(e) => setRtvOrJobRef(e.target.value)}
                  placeholder="Optional ref"
                  className="h-9 w-full text-sm"
                />
              </div>
            </>
          )}

          <div className="flex items-end">
            <Button type="submit" size="sm" className="h-8 w-full" disabled={isSubmitting}>
              {isSubmitting ? "Posting..." : "Post Execution"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function ExecutionPostingPanel({
  detail,
  isSubmitting,
  onExecutePosting,
}: ExecutionPostingPanelProps) {
  if (detail.dispositions.length === 0) {
    return (
      <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
        Submit and approve a disposition before execution posting.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {detail.dispositions.map((d) => (
        <DispositionExecutionRow
          key={d.id}
          disp={d}
          isSubmitting={isSubmitting}
          onExecutePosting={onExecutePosting}
        />
      ))}
    </div>
  );
}
