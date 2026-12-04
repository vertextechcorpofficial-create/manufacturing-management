export type CalendarTab =
    | "target-qty"
    | "material-allocation"
    | "machine-assignment"
    | "so-assignment"
    | "calendar-summary";

export type CalendarViewMode = "day" | "week" | "month";

export type ShiftOption = "Day Shift" | "Mid Shift" | "Night Shift";

export const SHIFT_OPTIONS: ShiftOption[] = ["Day Shift", "Mid Shift", "Night Shift"];

export interface FinishedGoodOption {
    id: number;
    code: string;
    name: string;
    stdUnitsPerHour: number;
    materialName: string;
    materialRatioKgPerUnit: number;
    availableStockKg: number;
    uomLabel: string;
}

export interface WorkCenterOption {
    id: number;
    name: string;
    dailyCapacityHours: number;
}

export interface SalesOrderOption {
    id: string;
    orderId: number;
    orderNo: string;
    customerName: string;
    productId: number;
    productCode: string;
    productName: string;
    quantity: number;
    dueDate: string;
    status: string;
}

export interface ScheduledRun {
    id: string;
    jobOrderNo?: string;
    date: string; // YYYY-MM-DD
    productId: number;
    productCode: string;
    productName: string;
    targetQty: number;
    plannedHours: number;
    autoSyncHours: boolean;
    workCenterId: number;
    shift: ShiftOption;
    allocatedKg: number;
    linkedSoId: string | null; // null => Buffer Stock
    status?: string;
}

export interface CalendarWorkspacePayload {
    runs: ScheduledRun[];
    products: FinishedGoodOption[];
    workCenters: WorkCenterOption[];
    salesOrders: SalesOrderOption[];
}

export interface RunFormInput {
    id?: string;
    date: string;
    workCenterId: number;
    shift: ShiftOption;
    productId: number;
    targetQty: number;
    plannedHours: number;
    autoSyncHours: boolean;
    linkedSoId: string | null;
}
