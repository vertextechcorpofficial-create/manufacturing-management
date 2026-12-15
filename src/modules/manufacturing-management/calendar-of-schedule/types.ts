import type { CanonicalJobOrderStatus } from "../job-order-status";

export interface DailyBreakdownItem {
    day: number;
    date: string;
    status: string;
    quantity: number;
}

export interface RoutingStep {
    routing_id: number;
    sequence_order: number;
    operation_name: string;
    duration_hours: number;
}

export interface JobOrder {
    jo_id: string;
    order_no: string;
    product_id: number;
    product_name: string;
    quantity: number;
    due_date: string;
    status: CanonicalJobOrderStatus;
    is_batched?: boolean;
    bom?: unknown;
    routings?: RoutingStep[];
    shiftOption?: string;
    dailyBreakdown?: DailyBreakdownItem[] | null;
}

export interface IncomingShipment {
    shipment_id: number;
    reference_number: string;
    purchase_order_no?: string;
    shipper: string;
    carrier: string;
    estimated_delivery_date: string;
    actual_delivery_date?: string;
    status: string;
    notes?: string;
    lead_time_receiving?: string;
    date_received?: string;
    created_at?: string;
}

export type CalendarFilterMode = "all" | "planning" | "jo" | "shipments";

export type CalendarSortMode =
    | "default"
    | "planning-first"
    | "so-first"
    | "jo-first"
    | "eta-first"
    | "alpha";

export interface PlanningRunItem {
    id: string;
    runCode: string;
    scheduleDate: string;
    dueDate: string;
    productId: number;
    productCode: string;
    productName: string;
    targetQty: number;
    plannedHours: number;
    shift: string;
    hoursPerShift: number;
    workCenterName: string;
    linkedSoNo: string | null;
    status: "Active" | "Released";
}

export interface UnscheduledSalesOrderItem {
    id: string;
    orderNo: string;
    customerName: string;
    productCode: string;
    productName: string;
    quantity: number;
    dueDate: string;
    status: string;
}

export interface CalendarPlanningFeedResponse {
    planningRuns: PlanningRunItem[];
    unscheduledSalesOrders: UnscheduledSalesOrderItem[];
}
