"use client";

import React from "react";
import { AlertTriangle, Clock, DollarSign, PackageX, ShieldAlert, CheckSquare } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import {
  formatCurrencyPHP,
  formatQty,
} from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/services/quarantine.helpers";
import type { QuarantineKpis } from "@/modules/manufacturing-management/inventory-warehousing/quality-quarantine-management/types/quarantine.types";

interface QuarantineKpiCardsProps {
  kpis: QuarantineKpis;
  isLoading: boolean;
}

export function QuarantineKpiCards({ kpis, isLoading }: QuarantineKpiCardsProps) {
  const cards = [
    {
      label: "Open Cases",
      caption: "Active holds",
      value: isLoading ? "—" : kpis.open_cases.toLocaleString(),
      icon: ShieldAlert,
      iconBg: "bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400",
    },
    {
      label: "Quarantined Qty",
      caption: "Units blocked",
      value: isLoading ? "—" : formatQty(kpis.quarantined_qty),
      icon: PackageX,
      iconBg: "bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400",
    },
    {
      label: "Value Exposure",
      caption: "Current stock at risk",
      value: isLoading ? "—" : formatCurrencyPHP(kpis.total_exposure_value),
      icon: DollarSign,
      iconBg: "bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400",
    },
    {
      label: "Critical Open",
      caption: "Immediate escalation",
      value: isLoading ? "—" : kpis.critical_open_cases.toLocaleString(),
      icon: AlertTriangle,
      iconBg: "bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400",
    },
    {
      label: "Pending Approval",
      caption: "Awaiting QA sign-off",
      value: isLoading ? "—" : kpis.pending_approval_cases.toLocaleString(),
      icon: CheckSquare,
      iconBg: "bg-purple-50 text-purple-600 dark:bg-purple-950/50 dark:text-purple-400",
    },
    {
      label: "Overdue Decisions",
      caption: "Past target date",
      value: isLoading ? "—" : kpis.overdue_cases.toLocaleString(),
      icon: Clock,
      iconBg: "bg-orange-50 text-orange-600 dark:bg-orange-950/50 dark:text-orange-400",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card key={card.label} className="py-0 gap-0 shadow-xs">
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-muted-foreground">{card.label}</span>
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${card.iconBg}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-bold tracking-tight text-foreground">
                {card.value}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">{card.caption}</div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
