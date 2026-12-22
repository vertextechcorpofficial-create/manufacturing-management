"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { History, ListChecks } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type {
    CurrencyOption,
    ItemLandedCostRow,
    KpiMetrics,
    SupplierOption,
} from "../types";
import { formatPhp } from "../utils/format";
import { AuditHistoryTab } from "./AuditHistoryTab";
import { InlineQuoteEditor } from "./InlineQuoteEditor";

export type WorkspaceTab = "quotes" | "history";

interface ItemWorkspaceModalProps {
    item: ItemLandedCostRow | null;
    activeTab: WorkspaceTab;
    timeZone: string;
    suppliers: SupplierOption[];
    currencies: CurrencyOption[];
    actorRoleLabel: string;
    onRequestClose: () => void;
    onRequestTabChange: (tab: WorkspaceTab) => void;
    onDirtyChange: (productId: number, isDirty: boolean) => void;
    onSaved: (item: ItemLandedCostRow, kpis: KpiMetrics, timeZone: string) => void;
}

export function ItemWorkspaceModal({
    item,
    activeTab,
    timeZone,
    suppliers,
    currencies,
    actorRoleLabel,
    onRequestClose,
    onRequestTabChange,
    onDirtyChange,
    onSaved,
}: ItemWorkspaceModalProps) {
    const isRm = item?.productTypeId === 389;
    const activeCountBadgeClass =
        (item?.activeSupplierCount ?? 0) >= 3
            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
            : (item?.activeSupplierCount ?? 0) >= 1
              ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
              : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300";

    return (
        <Dialog
            open={item !== null}
            onOpenChange={(open) => {
                if (!open) onRequestClose();
            }}
        >
            <DialogContent className="flex h-[85vh] max-h-[840px] w-[96vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl lg:max-w-6xl xl:max-w-[1260px]">
                {item ? (
                    <>
                        {/* Unified Item Summary Header + 2-Tab Switcher */}
                        <DialogHeader className="shrink-0 border-b bg-card px-6 py-4 pr-12 text-left">
                            <div className="flex flex-wrap items-center justify-between gap-4">
                                <div className="min-w-0">
                                    <DialogTitle className="truncate text-lg font-semibold text-foreground">
                                        {item.productName}
                                    </DialogTitle>
                                    <DialogDescription asChild>
                                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                            <span className="font-mono text-[11px] font-medium text-foreground">
                                                {item.productCode}
                                            </span>
                                            <Badge
                                                variant="outline"
                                                className={cn(
                                                    "px-2 py-0 text-[10px] font-semibold",
                                                    isRm
                                                        ? "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                                                        : "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300"
                                                )}
                                            >
                                                {item.productTypeName || "-"}
                                            </Badge>
                                            <span>{item.uom}</span>
                                            <span>·</span>
                                            <span>
                                                Median:{" "}
                                                <strong className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                                    {item.supplierMedianPhp
                                                        ? formatPhp(item.supplierMedianPhp, 4)
                                                        : "No Median"}
                                                </strong>
                                            </span>
                                            <Badge
                                                variant="outline"
                                                className={cn(
                                                    "px-2 py-0 text-[10px] font-semibold tabular-nums",
                                                    activeCountBadgeClass
                                                )}
                                            >
                                                {item.activeSupplierCount} active
                                            </Badge>
                                        </div>
                                    </DialogDescription>
                                </div>

                                {/* 2-Tab Pill Switcher */}
                                <div
                                    className="inline-flex shrink-0 items-center rounded-lg border bg-muted/40 p-0.5"
                                    role="tablist"
                                    aria-label="Item workspace views"
                                >
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={activeTab === "quotes"}
                                        onClick={() => onRequestTabChange("quotes")}
                                        className={cn(
                                            "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-all",
                                            activeTab === "quotes"
                                                ? "bg-background text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground"
                                        )}
                                    >
                                        <ListChecks className="h-3.5 w-3.5" />
                                        Supplier Quotes
                                        <span
                                            className={cn(
                                                "rounded-full px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                                                activeTab === "quotes"
                                                    ? "bg-muted text-foreground"
                                                    : "bg-muted/70 text-muted-foreground"
                                            )}
                                        >
                                            {item.quotes.length}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={activeTab === "history"}
                                        onClick={() => onRequestTabChange("history")}
                                        className={cn(
                                            "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-all",
                                            activeTab === "history"
                                                ? "bg-background text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground"
                                        )}
                                    >
                                        <History className="h-3.5 w-3.5" />
                                        Audit History
                                    </button>
                                </div>
                            </div>
                        </DialogHeader>

                        {/* Smooth Tab Content Area */}
                        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                            <AnimatePresence mode="wait" initial={false}>
                                {activeTab === "quotes" ? (
                                    <motion.div
                                        key={`quotes-${item.productId}`}
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -4 }}
                                        transition={{ duration: 0.16, ease: "easeOut" }}
                                        className="flex min-h-0 flex-1 flex-col"
                                    >
                                        <InlineQuoteEditor
                                            item={item}
                                            suppliers={suppliers}
                                            currencies={currencies}
                                            actorRoleLabel={actorRoleLabel}
                                            onCancel={onRequestClose}
                                            onDirtyChange={onDirtyChange}
                                            onSaved={onSaved}
                                        />
                                    </motion.div>
                                ) : (
                                    <motion.div
                                        key={`history-${item.productId}`}
                                        initial={{ opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -4 }}
                                        transition={{ duration: 0.16, ease: "easeOut" }}
                                        className="flex min-h-0 flex-1 flex-col"
                                    >
                                        <AuditHistoryTab
                                            item={item}
                                            timeZone={timeZone}
                                            active={activeTab === "history"}
                                        />
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
