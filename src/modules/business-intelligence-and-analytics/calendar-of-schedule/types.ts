export type CalendarTab =
    | "target-qty"
    | "material-allocation"
    | "machine-assignment"
    | "so-assignment"
    | "calendar-summary";

export type CalendarViewMode = "day" | "week" | "month";

export type ShiftOption = "Day Shift" | "Mid Shift" | "Night Shift";

export const SHIFT_OPTIONS: ShiftOption[] = ["Day Shift", "Mid Shift", "Night Shift"];

export interface BomIngredientItem {
    bomId: number;
    routeId: number;
    materialProductId: number;
    materialCode: string;
    materialName: string;
    quantityPerBase: number;
    wastageFactorPct: number;
    uomLabel: string;
    availableStock: number;
}

export interface ProductRouteStep {
    routeId: number;
    sequenceOrder: number;
    operationId: number;
    operationName: string;
    defaultWorkCenterId: number;
    defaultWorkCenterName: string;
    setupTimeHours: number;
    runTimeHours: number;
}

export interface ProductVersionOption {
    versionId: number;
    versionName: string;
    baseQuantity: number;
    isPrimary: boolean;
    defaultWorkCenterId: number | null;
}

export interface FinishedGoodOption {
    id: number;
    code: string;
    name: string;
    stdUnitsPerHour: number;
    baseQuantity: number;
    materialName: string;
    materialRatioKgPerUnit: number;
    availableStockKg: number;
    uomLabel: string;
    bomIngredients: BomIngredientItem[];
    routes: ProductRouteStep[];
    activeVersions: ProductVersionOption[];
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
    productIds: number[];
    productCode: string;
    productName: string;
    quantity: number;
    dueDate: string;
    status: string;
}

export interface ScheduledRun {
    id: string;
    jobOrderNo?: string;
    date: string; // YYYY-MM-DD (Production Date)
    dueDate?: string; // YYYY-MM-DD
    productId: number;
    versionId?: number | null;
    productCode: string;
    productName: string;
    targetQty: number;
    plannedHours: number;
    hoursPerShift?: number;
    autoSyncHours: boolean;
    workCenterId: number;
    shift: ShiftOption;
    allocatedKg: number;
    ingredientAllocations?: Record<number, number>; // materialProductId -> allocatedQty
    routeWorkCenters?: Record<number, number>; // routeId -> workCenterId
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
    date: string; // Production Date
    dueDate: string;
    productId: number;
    versionId: number;
    targetQty: number;
    plannedHours: number;
    hoursPerShift: number;
    autoSyncHours: boolean;
    workCenterId?: number;
    shift?: ShiftOption;
    linkedSoId?: string | null;
}
