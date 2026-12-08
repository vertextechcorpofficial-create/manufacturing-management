"use client";

import React, { useMemo } from "react";
import { RotateCcw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  SearchableSelect,
  type SearchableOption,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/components/SearchableSelect";
import { useQuarantineContext } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/providers/QuarantineProvider";
import type {
  DefectSeverity,
  QuarantineItemType,
  QuarantineRegisterFilters,
  QuarantineSourceType,
  QuarantineStatus,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

const STATUS_OPTIONS: SearchableOption[] = [
  { value: "ALL", label: "All Statuses" },
  { value: "OPEN", label: "All Open" },
  { value: "DRAFT", label: "Draft" },
  { value: "QUARANTINED", label: "Quarantined" },
  { value: "UNDER_INSPECTION", label: "Under Inspection" },
  { value: "AWAITING_RESULTS", label: "Awaiting Results" },
  { value: "FOR_DISPOSITION_APPROVAL", label: "For Approval" },
  { value: "APPROVED_FOR_RELEASE", label: "Approved: Release" },
  { value: "APPROVED_FOR_REWORK", label: "Approved: Rework" },
  { value: "APPROVED_FOR_RETURN", label: "Approved: Return" },
  { value: "APPROVED_FOR_DOWNGRADE", label: "Approved: Downgrade" },
  { value: "APPROVED_FOR_DISPOSAL", label: "Approved: Disposal" },
  { value: "PARTIALLY_DISPOSED", label: "Partially Disposed" },
  { value: "CLOSED", label: "Closed" },
  { value: "CANCELLED", label: "Cancelled" },
];

const SOURCE_OPTIONS: SearchableOption[] = [
  { value: "ALL", label: "All Sources" },
  { value: "PURCHASE_RECEIVING_QA", label: "Purchase Receiving QA" },
  { value: "PRODUCTION_JOB_ORDER_QA", label: "Production / JO QA" },
  { value: "WAREHOUSE_INSPECTION", label: "Warehouse Inspection" },
  { value: "CUSTOMER_RETURN_COMPLAINT", label: "Customer Return" },
  { value: "RECALL_QUALITY_ALERT", label: "Recall / Alert" },
  { value: "MANUAL_QUALITY_HOLD", label: "Manual Hold" },
];

const ITEM_TYPE_OPTIONS: SearchableOption[] = [
  { value: "ALL", label: "All Item Types" },
  { value: "FINISHED_GOODS", label: "Finished Goods" },
  { value: "RAW_MATERIALS", label: "Raw Materials" },
  { value: "PACKAGING_MATERIALS", label: "Packaging Materials" },
  { value: "SEMI_FINISHED_GOODS", label: "Semi-Finished Goods" },
];

const SEVERITY_OPTIONS: SearchableOption[] = [
  { value: "ALL", label: "All Severity" },
  { value: "CRITICAL", label: "Critical" },
  { value: "MAJOR", label: "Major" },
  { value: "MINOR", label: "Minor" },
];

const AGING_OPTIONS: SearchableOption[] = [
  { value: "ALL", label: "All Aging" },
  { value: "OVERDUE", label: "Overdue Only" },
  { value: "0_7", label: "0–7 Days" },
  { value: "8_15", label: "8–15 Days" },
  { value: "16_30", label: "16–30 Days" },
  { value: "OVER_30", label: "Over 30 Days" },
];

export function QuarantineFilterBar() {
  const { filters, setFilters, resetFilters, lookups } = useQuarantineContext();

  const branchOptions = useMemo<SearchableOption[]>(
    () => [
      { value: "ALL", label: "All Branches" },
      ...lookups.branches.map((b) => ({ value: String(b.id), label: b.name })),
    ],
    [lookups.branches]
  );

  const hasActiveFilters =
    Boolean(filters.search?.trim()) ||
    (filters.status ?? "ALL") !== "ALL" ||
    (filters.source_type ?? "ALL") !== "ALL" ||
    (filters.item_type ?? "ALL") !== "ALL" ||
    (filters.severity ?? "ALL") !== "ALL" ||
    (filters.aging_bucket ?? "ALL") !== "ALL" ||
    (filters.branch_id ?? "ALL") !== "ALL";

  const hasBranches = lookups.branches.length > 0;

  return (
    <div className="space-y-2.5 rounded-lg border bg-card p-3">
      {/* Row 1: Search + Conditional Reset */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            value={filters.search ?? ""}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, search: e.target.value, page: 1 }))
            }
            placeholder="Search by case no. (e.g. QC-2026-000001)..."
            className="pl-9 h-10 w-full text-sm"
          />
        </div>

        {hasActiveFilters && (
          <Button
            variant="outline"
            size="sm"
            onClick={resetFilters}
            className="h-10 px-3.5 shrink-0 text-sm"
          >
            <RotateCcw className="mr-1.5 h-4 w-4" />
            Reset
          </Button>
        )}
      </div>

      {/* Row 2: Evenly Distributed Filter Dropdowns */}
      <div
        className={`grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 ${
          hasBranches ? "lg:grid-cols-6" : "lg:grid-cols-5"
        }`}
      >
        <SearchableSelect
          value={filters.status ?? "ALL"}
          onValueChange={(v) =>
            setFilters((prev) => ({
              ...prev,
              status: v as QuarantineStatus | "ALL" | "OPEN",
              page: 1,
            }))
          }
          options={STATUS_OPTIONS}
          placeholder="Status"
          searchPlaceholder="Search status..."
        />

        <SearchableSelect
          value={filters.source_type ?? "ALL"}
          onValueChange={(v) =>
            setFilters((prev) => ({
              ...prev,
              source_type: v as QuarantineSourceType | "ALL",
              page: 1,
            }))
          }
          options={SOURCE_OPTIONS}
          placeholder="Source"
          searchPlaceholder="Search source..."
        />

        <SearchableSelect
          value={filters.item_type ?? "ALL"}
          onValueChange={(v) =>
            setFilters((prev) => ({
              ...prev,
              item_type: v as QuarantineItemType | "ALL",
              page: 1,
            }))
          }
          options={ITEM_TYPE_OPTIONS}
          placeholder="Item Type"
          searchPlaceholder="Search item type..."
        />

        <SearchableSelect
          value={filters.severity ?? "ALL"}
          onValueChange={(v) =>
            setFilters((prev) => ({
              ...prev,
              severity: v as DefectSeverity | "ALL",
              page: 1,
            }))
          }
          options={SEVERITY_OPTIONS}
          placeholder="Severity"
          searchPlaceholder="Search severity..."
        />

        <SearchableSelect
          value={filters.aging_bucket ?? "ALL"}
          onValueChange={(v) =>
            setFilters((prev) => ({
              ...prev,
              aging_bucket: v as QuarantineRegisterFilters["aging_bucket"],
              page: 1,
            }))
          }
          options={AGING_OPTIONS}
          placeholder="Aging"
          searchPlaceholder="Search aging..."
        />

        {hasBranches && (
          <SearchableSelect
            value={filters.branch_id ?? "ALL"}
            onValueChange={(v) =>
              setFilters((prev) => ({ ...prev, branch_id: v, page: 1 }))
            }
            options={branchOptions}
            placeholder="Branch"
            searchPlaceholder="Search branch..."
          />
        )}
      </div>
    </div>
  );
}
