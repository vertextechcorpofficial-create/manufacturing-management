"use client";

import React from "react";
import { Printer } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import { useQuarantineCase } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/hooks/useQuarantineCase";
import {
  formatDateTimeDisplay,
  formatQty,
  formatStatusLabel,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";

export function QuarantineLabelModal() {
  const { labelCaseId, setLabelCaseId, lookups } = useQuarantineContext();
  const { detail, isLoading } = useQuarantineCase(labelCaseId);

  return (
    <Dialog open={labelCaseId !== null} onOpenChange={(open) => !open && setLabelCaseId(null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Quarantine Hold Label</DialogTitle>
        </DialogHeader>

        {isLoading || !detail ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            Loading label details...
          </div>
        ) : (
          <div className="rounded-lg border-2 border-red-600 bg-white p-4 text-black shadow-sm">
            <div className="border-b-2 border-red-600 pb-2 text-center">
              <div className="text-lg font-black tracking-widest text-red-700">
                QUALITY QUARANTINE HOLD
              </div>
              <div className="text-[11px] font-semibold uppercase tracking-wide">
                DO NOT ISSUE, TRANSFER, SELL, OR CONSUME
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-y-2 text-xs">
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">Case No.</div>
                <div className="font-mono text-sm font-bold">{detail.case_no}</div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">Status</div>
                <div className="font-bold">{formatStatusLabel(detail.status)}</div>
              </div>
              <div className="col-span-2">
                <div className="text-[10px] font-semibold uppercase text-gray-500">Item</div>
                <div className="font-semibold">
                  {detail.primary_product_code ? `${detail.primary_product_code} — ` : ""}
                  {detail.primary_product_name || "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">Lot / Serial</div>
                <div className="font-mono font-semibold">{detail.primary_lot_no || "N/A"}</div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">Hold Qty</div>
                <div className="font-mono font-bold">
                  {formatQty(detail.total_remaining_hold_qty)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">Location</div>
                <div className="font-semibold">{detail.quarantine_location || "Unassigned"}</div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">Severity</div>
                <div className="font-bold text-red-700">{detail.severity}</div>
              </div>
              <div className="col-span-2">
                <div className="text-[10px] font-semibold uppercase text-gray-500">Defect / Reason</div>
                <div className="font-medium">{detail.defect_code}</div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">Date Detected</div>
                <div>{formatDateTimeDisplay(detail.detected_at, lookups.time_zone)}</div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-gray-500">QA Owner</div>
                <div>{detail.owner_name}</div>
              </div>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setLabelCaseId(null)}>
            Close
          </Button>
          <Button onClick={() => window.print()} disabled={!detail}>
            <Printer className="mr-1.5 h-4 w-4" />
            Print Label
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
