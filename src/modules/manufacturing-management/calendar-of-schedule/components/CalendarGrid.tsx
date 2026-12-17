import React from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type {
    CalendarFilterMode,
    CalendarSortMode,
    DailyBreakdownItem,
    IncomingShipment,
    JobOrder,
    PlanningRunItem,
    UnscheduledSalesOrderItem
} from "../types";
import { isJobOrderStatus, JOB_ORDER_STATUS } from "../../job-order-status";

interface CalendarGridProps {
    currentDate: Date;
    jobOrders: JobOrder[];
    shipments: IncomingShipment[];
    planningRuns: PlanningRunItem[];
    unscheduledSalesOrders: UnscheduledSalesOrderItem[];
    filterMode: CalendarFilterMode;
    sortMode: CalendarSortMode;
    loadingShipments: boolean;
    handleSelectJO: (jo: JobOrder) => void;
    handleSelectShipment: (ship: IncomingShipment) => void;
    handleSelectPlanningRun: (run: PlanningRunItem) => void;
    handleSelectSO: (so: UnscheduledSalesOrderItem) => void;
    nextMonth: () => void;
    prevMonth: () => void;
    handleResetDate: () => void;
}

type CellPill = {
    key: string;
    category: "draft" | "posted" | "so" | "eta" | "jo-run" | "jo-due";
    sortLabel: string;
    node: React.ReactNode;
};

const CATEGORY_PRIORITY: Record<CalendarSortMode, Record<CellPill["category"], number>> = {
    default: { posted: 1, draft: 2, so: 3, eta: 4, "jo-run": 5, "jo-due": 6 },
    "planning-first": { draft: 1, posted: 2, so: 3, "jo-run": 4, "jo-due": 5, eta: 6 },
    "so-first": { so: 1, draft: 2, posted: 3, "jo-run": 4, "jo-due": 5, eta: 6 },
    "jo-first": { "jo-run": 1, "jo-due": 2, posted: 3, draft: 4, so: 5, eta: 6 },
    "eta-first": { eta: 1, posted: 2, draft: 3, so: 4, "jo-run": 5, "jo-due": 6 },
    alpha: { draft: 0, posted: 0, so: 0, eta: 0, "jo-run": 0, "jo-due": 0 }
};

export function CalendarGrid({
    currentDate,
    jobOrders,
    shipments,
    planningRuns,
    unscheduledSalesOrders,
    filterMode,
    sortMode,
    loadingShipments,
    handleSelectJO,
    handleSelectShipment,
    handleSelectPlanningRun,
    handleSelectSO,
    nextMonth,
    prevMonth,
    handleResetDate
}: CalendarGridProps) {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const monthNames = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    ];

    const firstDayIndex = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();

    const daysArray: (number | null)[] = [];
    for (let i = 0; i < firstDayIndex; i++) daysArray.push(null);
    for (let i = 1; i <= totalDays; i++) daysArray.push(i);

    const showPlanning = filterMode === "all" || filterMode === "planning";
    const showJO = filterMode === "all" || filterMode === "jo";
    const showShipments = filterMode === "all" || filterMode === "shipments";

    return (
        <div className="border rounded-xl bg-card shadow-sm overflow-hidden flex flex-col relative">
            {loadingShipments && (
                <div className="absolute inset-0 bg-background/30 backdrop-blur-xs z-30 flex items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
            )}

            {/* Calendar Month Selector Header */}
            <div className="flex justify-between items-center px-6 py-4 bg-muted/15 border-b">
                <div className="flex items-center gap-2">
                    <CalendarIcon className="h-5 w-5 text-primary" />
                    <span className="font-extrabold text-foreground text-sm tracking-tight">
                        {monthNames[month]} {year}
                    </span>
                </div>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={prevMonth}
                        className="p-1.5 rounded-lg border hover:bg-muted text-muted-foreground transition-all"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={handleResetDate}
                        className="px-3 py-1 border hover:bg-muted text-xs font-semibold text-muted-foreground rounded-lg transition-all"
                    >
                        Today
                    </button>
                    <button
                        type="button"
                        onClick={nextMonth}
                        className="p-1.5 rounded-lg border hover:bg-muted text-muted-foreground transition-all"
                    >
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {/* Color-Coded Legend */}
            <div className="flex flex-wrap items-center gap-4 px-5 py-2 border-b bg-muted/5 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400 border border-amber-500" />
                    To Plan (Draft Run)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-500 border border-indigo-600" />
                    Planned (Posted Run)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-purple-400 border border-dashed border-purple-600" />
                    SO To Plan (Due Date)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 border border-emerald-600" />
                    Job Orders
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-sky-500 border border-sky-600" />
                    Incoming ETAs
                </span>
            </div>

            {/* Weekday Titles */}
            <div className="grid grid-cols-7 border-b text-center py-2 bg-muted/5 font-bold text-[10px] text-muted-foreground uppercase tracking-wider">
                <div>Sun</div>
                <div>Mon</div>
                <div>Tue</div>
                <div>Wed</div>
                <div>Thu</div>
                <div>Fri</div>
                <div>Sat</div>
            </div>

            {/* Calendar Cells */}
            <div className="grid grid-cols-7 divide-x divide-y min-h-[500px]">
                {daysArray.map((dayNum, index) => {
                    if (dayNum === null) {
                        return <div key={`empty-${index}`} className="p-2 bg-muted/5" />;
                    }

                    const cellMonthStr = String(month + 1).padStart(2, "0");
                    const cellDayStr = String(dayNum).padStart(2, "0");
                    const cellDateStr = `${year}-${cellMonthStr}-${cellDayStr}`;

                    const pills: CellPill[] = [];

                    // 1. BIA Calendar Planning runs (To Plan drafts & Planned posted runs)
                    if (showPlanning) {
                        for (const run of planningRuns) {
                            if (run.scheduleDate !== cellDateStr) continue;
                            const isPosted = run.status === "Released";
                            pills.push({
                                key: `plan-${run.id}`,
                                category: isPosted ? "posted" : "draft",
                                sortLabel: run.productCode,
                                node: (
                                    <button
                                        key={`plan-${run.id}`}
                                        type="button"
                                        onClick={() => handleSelectPlanningRun(run)}
                                        className={`w-full text-left truncate px-1.5 py-0.5 rounded text-[10px] font-semibold transition-transform hover:scale-98 ${
                                            isPosted
                                                ? "bg-indigo-500/10 text-indigo-700 border border-indigo-500/30"
                                                : "bg-amber-500/10 text-amber-800 border border-dashed border-amber-500/40"
                                        }`}
                                        title={`${isPosted ? "Planned (Posted)" : "To Plan (Draft)"}: ${run.productCode} — ${run.targetQty.toLocaleString()} units`}
                                    >
                                        {isPosted ? `✓ Plan: ${run.productCode}` : `To Plan: ${run.productCode}`}
                                    </button>
                                )
                            });
                        }

                        // 2. Unscheduled Sales Orders (SO To Plan)
                        for (const so of unscheduledSalesOrders) {
                            if (so.dueDate !== cellDateStr) continue;
                            pills.push({
                                key: `so-${so.id}`,
                                category: "so",
                                sortLabel: so.orderNo,
                                node: (
                                    <button
                                        key={`so-${so.id}`}
                                        type="button"
                                        onClick={() => handleSelectSO(so)}
                                        className="w-full text-left truncate px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-500/10 text-purple-700 border border-dashed border-purple-500/40 transition-transform hover:scale-98"
                                        title={`SO To Plan: ${so.orderNo} (${so.customerName})`}
                                    >
                                        SO To Plan: {so.orderNo}
                                    </button>
                                )
                            });
                        }
                    }

                    // 3. Incoming Shipments (ETAs)
                    if (showShipments) {
                        for (const ship of shipments) {
                            const deliveryDate =
                                ship.lead_time_receiving ||
                                ship.estimated_delivery_date ||
                                ship.actual_delivery_date ||
                                ship.date_received ||
                                ship.created_at ||
                                "";
                            if (deliveryDate.split("T")[0] !== cellDateStr) continue;
                            pills.push({
                                key: `ship-${ship.shipment_id}`,
                                category: "eta",
                                sortLabel: ship.reference_number,
                                node: (
                                    <button
                                        key={`ship-${ship.shipment_id}`}
                                        type="button"
                                        onClick={() => handleSelectShipment(ship)}
                                        className="w-full text-left truncate px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/10 text-sky-600 border border-sky-500/20 transition-transform hover:scale-98"
                                        title={`Cargo ETA: ${ship.reference_number} (${ship.status})`}
                                    >
                                        🚢 {ship.reference_number}
                                    </button>
                                )
                            });
                        }
                    }

                    // 4. Job Order Daily Runs & Due Dates
                    if (showJO) {
                        for (const jo of jobOrders) {
                            if (jo.dailyBreakdown && Array.isArray(jo.dailyBreakdown)) {
                                const matchedRun = jo.dailyBreakdown.find(
                                    (run: DailyBreakdownItem) => run.date === cellDateStr
                                );
                                if (matchedRun) {
                                    let runStatusBg =
                                        "bg-primary/5 text-primary border-primary/20 hover:bg-primary/10";
                                    if (matchedRun.status === "Finished" || matchedRun.status === "Completed") {
                                        runStatusBg =
                                            "bg-emerald-500/10 text-emerald-500 border-emerald-500/20 hover:bg-emerald-500/20";
                                    } else if (
                                        matchedRun.status === "Ongoing" ||
                                        matchedRun.status === "In Progress"
                                    ) {
                                        runStatusBg =
                                            "bg-amber-500/10 text-amber-500 border-amber-500/20 hover:bg-amber-500/20";
                                    }
                                    pills.push({
                                        key: `jo-run-${jo.jo_id}-${matchedRun.day}`,
                                        category: "jo-run",
                                        sortLabel: jo.jo_id,
                                        node: (
                                            <button
                                                key={`jo-run-${jo.jo_id}-${matchedRun.day}`}
                                                type="button"
                                                onClick={() => handleSelectJO(jo)}
                                                className={`w-full text-left truncate px-1.5 py-0.5 rounded text-[9px] font-medium border ${runStatusBg} transition-transform hover:scale-98`}
                                                title={`JO Production Run: Day ${matchedRun.day} of ${jo.jo_id} (${matchedRun.quantity.toLocaleString()} units) - Status: ${matchedRun.status}`}
                                            >
                                                🛠️ Day {matchedRun.day}: {jo.jo_id.replace("JO-", "")} (
                                                {matchedRun.quantity.toLocaleString()})
                                            </button>
                                        )
                                    });
                                }
                            }

                            if (jo.due_date === cellDateStr) {
                                let bgClass = "bg-muted text-muted-foreground border-border";
                                if (isJobOrderStatus(jo.status, JOB_ORDER_STATUS.PROCEED, JOB_ORDER_STATUS.RELEASED)) {
                                    bgClass = "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
                                } else if (isJobOrderStatus(jo.status, JOB_ORDER_STATUS.SHORTAGE)) {
                                    bgClass = "bg-destructive/10 text-destructive border-destructive/20";
                                }
                                pills.push({
                                    key: `jo-${jo.jo_id}`,
                                    category: "jo-due",
                                    sortLabel: jo.jo_id,
                                    node: (
                                        <button
                                            key={`jo-${jo.jo_id}`}
                                            type="button"
                                            onClick={() => handleSelectJO(jo)}
                                            className={`w-full text-left truncate px-1.5 py-0.5 rounded text-[10px] font-semibold border ${bgClass} transition-transform hover:scale-98`}
                                            title={`Job Order Due: ${jo.jo_id} - ${jo.product_name}`}
                                        >
                                            🏁 Due: {jo.jo_id.replace("JO-", "")}
                                        </button>
                                    )
                                });
                            }
                        }
                    }

                    // Apply selected sort mode
                    const prio = CATEGORY_PRIORITY[sortMode];
                    pills.sort((a, b) => {
                        if (sortMode === "alpha") {
                            return a.sortLabel.localeCompare(b.sortLabel);
                        }
                        const diff = prio[a.category] - prio[b.category];
                        return diff !== 0 ? diff : a.sortLabel.localeCompare(b.sortLabel);
                    });

                    const today = new Date();
                    const isToday =
                        today.getDate() === dayNum &&
                        today.getMonth() === month &&
                        today.getFullYear() === year;

                    return (
                        <div
                            key={dayNum}
                            className="p-2 min-h-[96px] flex flex-col justify-between hover:bg-muted/10 transition-colors"
                        >
                            <span
                                className={`h-5 w-5 rounded-full flex items-center justify-center text-xs font-bold ${
                                    isToday
                                        ? "bg-primary text-primary-foreground font-black"
                                        : "text-foreground"
                                }`}
                            >
                                {dayNum}
                            </span>

                            <div className="space-y-1 mt-2 flex-1 flex flex-col justify-end">
                                {pills.map((p) => p.node)}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
