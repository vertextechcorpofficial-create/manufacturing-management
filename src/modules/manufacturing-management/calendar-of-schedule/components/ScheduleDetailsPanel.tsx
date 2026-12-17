import React from "react";
import Link from "next/link";
import { Anchor, CalendarCheck, ClipboardList, Cpu, ExternalLink, FileSpreadsheet } from "lucide-react";
import type {
    DailyBreakdownItem,
    IncomingShipment,
    JobOrder,
    PlanningRunItem,
    RoutingStep,
    UnscheduledSalesOrderItem
} from "../types";
import { displayJobOrderStatus, isJobOrderStatus, JOB_ORDER_STATUS } from "../../job-order-status";

interface ScheduleDetailsPanelProps {
    selectedJO: JobOrder | null;
    setSelectedJO: (jo: JobOrder | null) => void;
    selectedShipment: IncomingShipment | null;
    setSelectedShipment: (ship: IncomingShipment | null) => void;
    selectedPlanningRun: PlanningRunItem | null;
    setSelectedPlanningRun: (run: PlanningRunItem | null) => void;
    selectedSO: UnscheduledSalesOrderItem | null;
    setSelectedSO: (so: UnscheduledSalesOrderItem | null) => void;
}

export function ScheduleDetailsPanel({
    selectedJO,
    setSelectedJO,
    selectedShipment,
    setSelectedShipment,
    selectedPlanningRun,
    setSelectedPlanningRun,
    selectedSO,
    setSelectedSO
}: ScheduleDetailsPanelProps) {
    // 1. BIA Calendar Planning Run (To Plan Draft or Planned Posted)
    if (selectedPlanningRun) {
        const isPosted = selectedPlanningRun.status === "Released";
        return (
            <div className="border rounded-xl bg-card p-5 shadow-sm space-y-4 animate-in fade-in duration-200">
                <div className="flex justify-between items-start border-b pb-3">
                    <div>
                        <h4 className="text-xs font-extrabold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                            {isPosted ? (
                                <CalendarCheck className="h-4 w-4 text-indigo-600" />
                            ) : (
                                <ClipboardList className="h-4 w-4 text-amber-600" />
                            )}
                            {isPosted ? "Planned (Posted Run)" : "To Plan (Draft Run)"}
                        </h4>
                        <p className="text-[10px] text-muted-foreground">
                            Run Code: {selectedPlanningRun.runCode}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setSelectedPlanningRun(null)}
                        className="text-muted-foreground hover:text-foreground text-xs font-semibold"
                    >
                        Close
                    </button>
                </div>

                <div className="space-y-3.5 text-xs">
                    <div className="space-y-1">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                            Finished Good SKU
                        </span>
                        <span className="font-bold text-foreground block">
                            {selectedPlanningRun.productCode} — {selectedPlanningRun.productName}
                        </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 border bg-muted/15 p-3 rounded-lg text-[11px]">
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Target Qty
                            </span>
                            <span className="font-extrabold text-foreground">
                                {selectedPlanningRun.targetQty.toLocaleString()} PCS
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Planned Hours
                            </span>
                            <span className="font-bold text-foreground">
                                {selectedPlanningRun.plannedHours} hrs ({selectedPlanningRun.shift})
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Schedule Date
                            </span>
                            <span className="font-bold text-foreground">
                                {selectedPlanningRun.scheduleDate}
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Due Date
                            </span>
                            <span className="font-bold text-foreground">
                                {selectedPlanningRun.dueDate}
                            </span>
                        </div>
                        <div className="col-span-2 pt-2 border-t mt-1 flex justify-between items-center">
                            <span className="text-muted-foreground font-bold uppercase text-[9px]">
                                Planning Status:
                            </span>
                            <span
                                className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                                    isPosted
                                        ? "bg-indigo-500/10 text-indigo-700 border-indigo-500/20"
                                        : "bg-amber-500/10 text-amber-800 border-amber-500/30"
                                }`}
                            >
                                {isPosted ? "Planned (Posted)" : "To Plan (Active)"}
                            </span>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                        <div>
                            <span className="text-[9px] font-bold text-muted-foreground uppercase block">
                                Work Center
                            </span>
                            <span className="font-semibold text-foreground block">
                                {selectedPlanningRun.workCenterName}
                            </span>
                        </div>
                        <div>
                            <span className="text-[9px] font-bold text-muted-foreground uppercase block">
                                Linked Sales Order
                            </span>
                            <span className="font-semibold text-foreground block">
                                {selectedPlanningRun.linkedSoNo || "Buffer Stock"}
                            </span>
                        </div>
                    </div>

                    <Link
                        href="/bia/calendar-of-schedule/target-quantity-hours"
                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                    >
                        Open in Calendar Planning
                        <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                </div>
            </div>
        );
    }

    // 2. Unscheduled Sales Order (SO To Plan)
    if (selectedSO) {
        return (
            <div className="border rounded-xl bg-card p-5 shadow-sm space-y-4 animate-in fade-in duration-200">
                <div className="flex justify-between items-start border-b pb-3">
                    <div>
                        <h4 className="text-xs font-extrabold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                            <FileSpreadsheet className="h-4 w-4 text-purple-600" />
                            SO To Plan (Unscheduled)
                        </h4>
                        <p className="text-[10px] text-muted-foreground">Order: {selectedSO.orderNo}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setSelectedSO(null)}
                        className="text-muted-foreground hover:text-foreground text-xs font-semibold"
                    >
                        Close
                    </button>
                </div>

                <div className="space-y-3.5 text-xs">
                    <div className="space-y-1">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                            Customer
                        </span>
                        <span className="font-bold text-foreground block">{selectedSO.customerName}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 border bg-muted/15 p-3 rounded-lg text-[11px]">
                        <div className="col-span-2">
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Primary Product
                            </span>
                            <span className="font-bold text-foreground">
                                {selectedSO.productCode} — {selectedSO.productName}
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Ordered Qty
                            </span>
                            <span className="font-extrabold text-foreground">
                                {selectedSO.quantity.toLocaleString()} PCS
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Due Date
                            </span>
                            <span className="font-bold text-foreground">{selectedSO.dueDate || "N/A"}</span>
                        </div>
                    </div>

                    <Link
                        href="/bia/calendar-of-schedule/assignment-of-so"
                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                    >
                        Open in Calendar Planning
                        <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                </div>
            </div>
        );
    }

    // 3. Job Order Details
    if (selectedJO) {
        return (
            <div className="border rounded-xl bg-card p-5 shadow-sm space-y-4 animate-in fade-in duration-200">
                <div className="flex justify-between items-center border-b pb-3">
                    <div>
                        <h4 className="text-xs font-extrabold text-foreground uppercase tracking-wider flex items-center gap-1">
                            <Cpu className="h-4 w-4 text-primary" />
                            Job Order details
                        </h4>
                        <p className="text-[10px] text-muted-foreground">ID: {selectedJO.jo_id}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setSelectedJO(null)}
                        className="text-muted-foreground hover:text-foreground text-xs font-semibold"
                    >
                        Close
                    </button>
                </div>

                <div className="space-y-3.5 text-xs">
                    <div className="space-y-1">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                            Finished Good SKU
                        </span>
                        <span className="font-bold text-foreground block">{selectedJO.product_name}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 border bg-muted/15 p-3 rounded-lg text-[11px]">
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Committed Qty
                            </span>
                            <span className="font-extrabold text-foreground">{selectedJO.quantity} PCS</span>
                        </div>
                        <div>
                            <span className="text-muted-foreground font-bold block uppercase text-[9px]">
                                Due Date
                            </span>
                            <span className="font-bold text-foreground">{selectedJO.due_date}</span>
                        </div>
                        <div className="col-span-2 pt-2 border-t mt-2 flex justify-between items-center">
                            <span className="text-muted-foreground font-bold uppercase text-[9px]">
                                Alloc Status:
                            </span>
                            <span
                                className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                    isJobOrderStatus(
                                        selectedJO.status,
                                        JOB_ORDER_STATUS.PROCEED,
                                        JOB_ORDER_STATUS.RELEASED
                                    )
                                        ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                                        : isJobOrderStatus(selectedJO.status, JOB_ORDER_STATUS.SHORTAGE)
                                        ? "bg-destructive/10 text-destructive border border-destructive/20"
                                        : "bg-muted text-muted-foreground border"
                                }`}
                            >
                                {displayJobOrderStatus(selectedJO.status)}
                            </span>
                        </div>
                    </div>

                    <div className="space-y-1.5 border-t pt-3">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                            Ref Sales Orders
                        </span>
                        <p className="text-[11px] font-semibold text-foreground italic">
                            &quot;{selectedJO.order_no}&quot;
                        </p>
                    </div>

                    {selectedJO.dailyBreakdown && selectedJO.dailyBreakdown.length > 0 && (
                        <div className="space-y-2 border-t pt-3">
                            <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                                Daily production breakdown
                            </span>
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                {selectedJO.dailyBreakdown.map((run: DailyBreakdownItem) => (
                                    <div
                                        key={run.day}
                                        className="flex justify-between items-center bg-muted/20 border p-2 rounded-lg text-[10px]"
                                    >
                                        <div className="flex flex-col">
                                            <span className="font-bold text-foreground">
                                                Day {run.day} ({run.date})
                                            </span>
                                            <span className="text-[8px] text-muted-foreground uppercase font-bold">
                                                {run.status}
                                            </span>
                                        </div>
                                        <span className="font-extrabold text-primary">
                                            {run.quantity.toLocaleString()} PCS
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {selectedJO.routings && selectedJO.routings.length > 0 && (
                        <div className="space-y-2 border-t pt-3">
                            <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                                Floor routing timeline
                            </span>
                            <div className="relative pl-3 border-l-2 border-emerald-500/30 space-y-2.5">
                                {selectedJO.routings.map((rout: RoutingStep) => (
                                    <div key={rout.routing_id} className="relative text-[10px]">
                                        <div className="absolute -left-[18px] top-1 h-2.5 w-2.5 rounded-full bg-emerald-500 border border-card" />
                                        <div className="flex justify-between font-bold text-foreground">
                                            <span>
                                                Step {rout.sequence_order}: {rout.operation_name}
                                            </span>
                                            <span className="text-muted-foreground">
                                                {rout.duration_hours} Hrs
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // 4. Incoming Shipment Details
    if (selectedShipment) {
        return (
            <div className="border rounded-xl bg-card p-5 shadow-sm space-y-4 animate-in fade-in duration-200">
                <div className="flex justify-between items-center border-b pb-3">
                    <div>
                        <h4 className="text-xs font-extrabold text-foreground uppercase tracking-wider flex items-center gap-1">
                            <Anchor className="h-4 w-4 text-sky-600" />
                            Incoming Cargo Details
                        </h4>
                        <p className="text-[10px] text-muted-foreground">
                            PO/BL: {selectedShipment.reference_number}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setSelectedShipment(null)}
                        className="text-muted-foreground hover:text-foreground text-xs font-semibold"
                    >
                        Close
                    </button>
                </div>

                <div className="space-y-3.5 text-xs">
                    <div className="space-y-1">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                            Supplier / Shipper
                        </span>
                        <span className="font-bold text-foreground block">
                            {selectedShipment.shipper || "N/A"}
                        </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 border bg-muted/15 p-3 rounded-lg text-[11px]">
                        <div>
                            <span className="text-muted-foreground block font-bold uppercase text-[9px]">
                                Transit Carrier
                            </span>
                            <span className="font-bold text-foreground">
                                {selectedShipment.carrier || "N/A"}
                            </span>
                        </div>
                        <div>
                            <span className="text-muted-foreground block font-bold uppercase text-[9px]">
                                Shipment Status
                            </span>
                            <span className="font-bold text-sky-600 block">{selectedShipment.status}</span>
                        </div>
                        <div className="col-span-2 pt-2 border-t mt-2">
                            <span className="text-muted-foreground block font-bold uppercase text-[9px]">
                                Estimated Time of Arrival (ETA)
                            </span>
                            <span className="font-bold text-foreground block">
                                {selectedShipment.lead_time_receiving?.split("T")[0] ||
                                    selectedShipment.estimated_delivery_date?.split("T")[0] ||
                                    selectedShipment.date_received?.split("T")[0] ||
                                    "No ETA"}
                            </span>
                        </div>
                    </div>

                    {selectedShipment.notes && (
                        <div className="space-y-1 border-t pt-3">
                            <span className="text-[10px] font-bold text-muted-foreground uppercase block">
                                Vessel/Log Notes
                            </span>
                            <p className="text-[11px] text-foreground italic">
                                &quot;{selectedShipment.notes}&quot;
                            </p>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    return (
        <div className="border border-dashed rounded-xl p-8 text-center text-muted-foreground text-xs">
            Select a <strong>To Plan / Planned</strong> run, <strong>SO To Plan</strong>,{" "}
            <strong>Job Order</strong>, or <strong>Incoming Cargo</strong> pill in the calendar grid
            to view full details.
        </div>
    );
}
